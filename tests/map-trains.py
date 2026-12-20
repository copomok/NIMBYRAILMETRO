"""시간표 기반 지도 아이콘의 이동과 운행 구간 선택을 모바일 Chromium에서 확인한다."""
import datetime
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(os.environ.get('SHOTS','/tmp/metro-shots'))
out.mkdir(exist_ok=True)
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    t=b.new_page(has_touch=True,is_mobile=True,viewport={'width':int(os.getenv('WIDTH','412')),'height':880},timezone_id='Asia/Seoul',locale='ko-KR')
    t.set_default_timeout(6000)
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.clock.install(time=datetime.datetime.fromisoformat('2026-12-12T08:00:00+09:00'))
    t.goto(os.environ.get('URL','http://127.0.0.1:8789/NIMBYRAILMETRO/'))
    t.get_by_text('지금 운행 중').wait_for()
    def click(s):
        t.get_by_text(s,exact=True).first.click()
    def snap(k):
        t.wait_for_timeout(80)
        assert t.evaluate('document.body.scrollWidth<=innerWidth'),k
        t.screenshot(path=out/(k+'.png'))
    # 매 프레임 그려진 원형 열차 좌표를 기록한다.
    t.evaluate("""() => {
      const p = CanvasRenderingContext2D.prototype;
      const arc = p.arc, draw = p.drawImage;
      window.icons = [];
      p.drawImage = function(...args) {
        if (this.canvas.isConnected && args[0] instanceof HTMLCanvasElement)
          window.icons = [];
        return draw.call(this, ...args);
      };
      p.arc = function(...args) {
        if (args[2] === 10 && this.canvas.isConnected) {
          const m = this.getTransform();
          icons.push([m.e,m.f,this.fillStyle]);
        }
        return arc.call(this,...args);
      };
    }""")
    click('노선도')
    t.get_by_label("노선",exact=True).select_option(label="강서선")
    click('열차 표시')
    for mode in ['diagram','geo']:
        if mode == 'geo':
            click('지리 지도 보기')
            t.wait_for_function("Number(document.querySelector('canvas').dataset.trackCount)>0")
            t.locator('.mapCredit').wait_for()
        t.wait_for_function("icons.length>2")
        t.wait_for_timeout(900)
        frames=t.evaluate("""async () => {
          const positions=new Set();
          for(let i=0;i<8;i++) {
            await new Promise(requestAnimationFrame);
            positions.add(JSON.stringify(icons));
          }
          return positions.size;
        }""")
        assert frames>=4, frames
        before = t.evaluate("icons")
        t.clock.fast_forward(12000)
        after = t.evaluate("icons")
        assert before != after and all(i[2] == '#6ccc6c' for i in after)
        snap(mode)
        x,y,_ = next(i for i in after if 25<i[0]<t.viewport_size["width"]-25 and 10<i[1]<430)
        t.locator('canvas').tap(position={'x':x,'y':y})
        card = t.locator('.trainCard')
        card.wait_for()
        t.evaluate("icons = []")
        t.wait_for_function("icons.length === 1")
        assert '강서선' in card.inner_text()
        assert '방면' in card.locator('.trainDetails b').inner_text()
        assert card.locator('.trainDetails small').inner_text() in ['(일반)','(급행)','(특급)']
        status=card.locator('.trainProgress div').inner_text()
        assert ' • ' in status and '도착' in status and '시간표상' not in status
        assert card.locator('.trainProgress strong').inner_text() == card.locator('.trainEnds span').last.inner_text()+'까지 '+card.locator('.trainProgress em').inner_text()
        assert card.locator('.trainProgress em').inner_text().endswith('분')
        assert card.locator('.trainBody').bounding_box()['height'] < 185
        card.get_by_role('button',name='열차 위치로 이동').click()
        snap(mode+'-selected')
        follow=card.locator('.trainFollow')
        follow.click()
        assert follow.get_attribute('aria-pressed')=='true'
        t.clock.fast_forward(10000)
        assert abs(t.evaluate('icons[0][0]')-t.viewport_size['width']/2)<5
        follow.click()
        assert follow.get_attribute('aria-pressed')=='false'
        rect=follow.bounding_box()
        t.mouse.move(rect['x']+20,rect['y']+20)
        t.mouse.down()
        t.clock.fast_forward(650)
        t.mouse.up()
        assert follow.get_attribute('data-locked')=='true'
        snap(mode+'-locked')
        canvas=t.locator('canvas')
        assert card.locator('.trainClose').is_disabled()
        assert t.get_by_text('열차 숨김',exact=True).is_disabled()
        t.mouse.move(110,240)
        t.mouse.down()
        t.mouse.move(210,310,steps=4)
        t.mouse.up()
        session=t.context.new_cdp_session(t)
        for action,xs in [('touchStart',[120,180]),('touchMove',[60,240]),('touchEnd',[])]:
            session.send('Input.dispatchTouchEvent',dict(type=action,touchPoints=[dict(x=x,y=300) for x in xs]))
        session.detach()
        snap(mode+'-zoom')
        assert follow.get_attribute('data-locked')=='true'
        assert abs(t.evaluate('icons[0][0]')-t.viewport_size['width']/2)<1
        if mode=='diagram' and t.viewport_size['width']==412:
            assert t.evaluate('icons.length>1')
        assert t.evaluate('icons.every(([x,y],i)=>icons.slice(0,i).every(([a,b])=>Math.hypot(x-a,y-b)>=22))')
        if mode=='geo':
            segment=card.locator('.trainSegment')
            old=segment.get_attribute('data-index')
            prior=card.locator('.trainEnds span').last.inner_text()
            for i in range(20):
                t.clock.fast_forward(15000)
                if segment.get_attribute('data-index')!=old: break
            assert segment.get_attribute('data-index')!=old
            assert card.locator('.trainEnds span').first.inner_text()==prior
            offsets=segment.evaluate("""el=>{
                const [slide]=el.getAnimations();
                slide.pause();
                const offsets=[0,250,500,750,1000].map(ms=>{
                    slide.currentTime=ms;
                    return (el.getBoundingClientRect().left-el.parentElement.getBoundingClientRect().left)/el.offsetWidth;
                });
                slide.currentTime=0;
                slide.play();
                return offsets;
            }""")
            assert all(abs(x-(4-i)*.15)<.002 for i,x in enumerate(offsets)),offsets
            snap('slide')
            for i in range(8):
                canvas.press('+')
            snap('platform')
            assert follow.get_attribute('data-locked')=='true'
        t.locator('canvas').tap(position={'x':30,'y':50})
        assert follow.get_attribute('data-locked')=='true'
        follow.click()
        assert follow.get_attribute('aria-pressed')=='false'
        if mode == 'geo':
            print(t.locator('.mapCredit').inner_text())
            card.get_by_role('button',name='전체 정차역과 시간표').click()
            t.get_by_text('역별 출발 시간표',exact=True).wait_for()
        else:
            card.get_by_role('button',name='닫기').click()
            assert not card.count()
    assert not errors, errors
    print("열차 이동 및 열차 선택 확인")
