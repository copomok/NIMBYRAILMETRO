"""실행 중인 정적 서버에서 실제 화면과 오프라인 경로 검색을 확인한다."""
import datetime
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(os.environ.get('SHOTS','/tmp/metro-shots'))
out.mkdir(exist_ok=True)
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    t=b.new_page(has_touch=True,is_mobile=True,viewport={'width':412,'height':880},timezone_id='Asia/Seoul',locale='ko-KR')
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
    def pick(n):
        t.fill('#q',n)
        t.locator('#list button').first.click()
    def select(label,v):
        t.get_by_label(label,exact=True).select_option(label=v)
    def check_zoom_anchor():
        canvas=t.locator('canvas')
        r=canvas.bounding_box()
        x,y=r['width']/2,r['height']/2
        # 현재 역을 화면 중심에서 옮긴 다음, 역을 중심으로 확대한다.
        t.mouse.move(r['x']+20,r['y']+90)
        t.mouse.down()
        t.mouse.move(r['x']+70,r['y']+50)
        t.mouse.up()
        x+=50
        y-=40
        def check(px,py):
            t.wait_for_timeout(100)
            tip=t.locator('.panelActions').evaluate("""e=>[parseFloat(e.style.left)+parseFloat(e.style.getPropertyValue('--tip')),parseFloat(e.style.top)]""")
            assert abs(tip[0]-px)<1 and abs(tip[1]-py)<1,(tip,px,py)
        check(x,y)
        session=t.context.new_cdp_session(t)
        def touch(kind,span=0,move=0):
            points=[dict(id=i,x=r['x']+x+move+d,y=r['y']+y) for i,d in enumerate([-span,span])] if span else []
            session.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=points))
        before=canvas.screenshot()
        touch('touchStart',24)
        touch('touchMove',42)
        check(x,y)
        assert canvas.screenshot()!=before
        touch('touchMove',48,-12)
        check(x-12,y)
        touch('touchEnd')
        session.detach()
        canvas.dispatch_event('wheel',dict(clientX=r['x']+x-12,clientY=r['y']+y,deltaY=-120))
        check(x-12,y)
        canvas.dispatch_event('dblclick',dict(clientX=r['x']+x-12,clientY=r['y']+y))
        check(x-12,y)
        # 화면 중심을 기준으로 축소하면 이동한 역의 중심 대비 거리도 함께 줄어든다.
        canvas.dispatch_event('wheel',dict(clientX=r['x']+r['width']/2,clientY=r['y']+r['height']/2,deltaY=120))
        check(r['width']/2+38/1.2,r['height']/2-40/1.2)
    for w in (320,360,384,768,1280,int(os.environ.get("WIDTH","412"))):
        t.set_viewport_size({'width':w,'height':880})
        snap('home'+str(w))
    click('역명 · 노선명 검색')
    t.fill('#q','ㅅㅇ')
    snap('search')
    pick('수원')
    assert '매산동' in t.locator('.stationLocation').inner_text()
    assert '행정동 주소' not in t.locator('.stationLocation').inner_text()
    from urllib.parse import unquote
    link=unquote(t.locator('.stationLocation a').get_attribute('href'))
    assert link.startswith('https://map.kakao.com/link/map/수원역,37.266') and ',127.000' in link
    if os.getenv('TEST_RAILLINK'):
        t.locator('.railLink').click()
        frame=t.frame_locator('.railDetail iframe')
        title=frame.locator('.station-profile-title h2')
        title.wait_for(timeout=20000)
        assert title.inner_text()=='수원'
        snap('rail-detail')
        t.locator('.railDetail button').click()
        t.locator('.railDetail').wait_for(state='detached')
    snap('station')
    assert t.locator('.boardTitle .tag').all_text_contents()==['경부선','성남화성선','장호원선']
    assert t.locator('.lineBoard').first.locator('.direction button:first-child').all_text_contents()==['서호공원 방면','곡정 방면']
    assert t.locator('.lineBoard').last.locator('.side').count()==1
    t.locator('.lineBoard').first.locator('.direction button:first-child').last.click()
    def check_order():
        assert t.locator('.headings>div').first.inner_text().startswith('서호공원 방면')
        assert t.locator('.headings>div').last.inner_text().startswith('곡정 방면')
    check_order()
    select('방면','경부선 · 서호공원 방면')
    check_order()
    select('방면','장호원선 · 곡정 방면')
    assert t.locator('.headings>div').last.inner_text().startswith('곡정 방면')
    assert not t.locator('.hour>div:first-child button').count()
    snap('terminal-table')
    select('방면','경부선 · 곡정 방면')
    check_order()
    t.locator('.sheetTitle button').first.click()
    assert t.locator('header .back').is_visible()
    click('☆ 저장')
    click('역 정보')
    snap('facilities')
    click('주변 역')
    snap('near')
    click('홈')
    click('역명 · 노선명 검색')
    pick('수원')
    click('전체 시간표 · 첫차 및 막차')
    assert t.locator('#soon').bounding_box()['y']<800
    assert not t.locator('.stationBand,.arrivals').count()
    snap('table')
    t.locator('#soon button').click()
    snap('trip-clock')
    t.locator('.sheetTitle button').first.click()
    t.evaluate('scrollTo(0,0)')
    snap('firstlast')
    t.locator('.filters input').check()
    assert t.locator('.hour button').count()>0
    assert t.locator('.hour button:not(:has(.express))').count()==0
    snap('express')
    click('간략')
    snap('compact')
    t.locator('.filters input').uncheck()
    t.locator('.jumps button').last.click()
    snap('last')
    t.locator('.jumps button').first.click()
    click('노선도')
    snap('map')
    def precision():
        click('지리 지도 보기')
        t.wait_for_function("Number(document.querySelector('canvas')?.dataset.trackCount)>0")
    precision()
    snap('precision')
    click('노선도 보기')
    click('전체 보기')
    snap('fullmap')
    select('지역','수도권')
    snap('region')
    for area, city in [('영남','대구'), ('수도권','수원')]:
        select('지역',area)
        bar=t.locator('.cityBar')
        assert bar.locator('.cityActive').inner_text()==('부산' if area=='영남' else '서울')
        before=t.locator('canvas').screenshot()
        bar.get_by_text(city,exact=True).click()
        assert before!=t.locator('canvas').screenshot()
        snap('city-'+city)
        bar.get_by_text('권역 전체').click()
        assert t.get_by_label('지역',exact=True).input_value()==area
        snap('overview-'+area)
    select('노선','경부선')
    snap('line')
    click('홈')
    click('역명 · 노선명 검색')
    pick('수원')
    click('지도')
    # 누르는 동안과 포인터가 남아 있을 때 버튼의 원래 색이 유지된다.
    def colors(button):
        return button.evaluate("e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).color]")
    for selector in ['.neighbors button','.panelActions button','.arrivals button','nav button[data-tab]']:
        button=t.locator(selector).first
        original=colors(button)
        button.hover()
        t.mouse.down()
        try:
            assert colors(button)==original,selector
        finally:
            t.mouse.move(1,1)
            t.mouse.up()
        button.hover()
        assert colors(button)==original,selector
    t.mouse.move(1,1)
    snap('panel')
    check_zoom_anchor()
    menu=t.locator('.panelActions').bounding_box()
    assert menu['width']<=176 and menu['height']<=48
    mode=t.locator('.panelMode')
    times=t.locator('.arrivals em').all_text_contents()
    mode.click()
    assert mode.inner_text()=='현위치'
    locations=t.locator('.arrivals em').all_text_contents()
    assert len(locations)==4 and all(x.endswith(('정차','출발','접근','운행 전')) for x in locations)
    def single_line():
        assert t.locator('.arrivals button').evaluate_all("""rows => rows.every(row => {
            const status = row.querySelector('em')
            return getComputedStyle(row).whiteSpace === 'nowrap' &&
                getComputedStyle(status).display === 'inline' &&
                row.scrollWidth <= row.clientWidth
        })""")
    single_line()
    snap('panel-position')
    mode.click()
    single_line()
    assert mode.inner_text()=='시간표' and t.locator('.arrivals em').all_text_contents()==times
    assert t.locator('.panelActions button').all_text_contents()==['출발','경유','도착','상세']
    t.get_by_label('도착 정보 새로고침').click()
    assert t.locator('.panel .arrivals small').all_text_contents()==['서호공원 방면','곡정 방면']
    assert t.locator('.panel .arrivals button').count()==4
    t.locator('.panel .arrivals button').first.click()
    assert t.locator('.schedule .sheetTitle b').inner_text()=='수원 · 경부선'
    assert t.locator('.schedule .headings > div').count()==2
    snap('map-station-table')
    t.locator('.sheetTitle button').first.click()
    assert not any(word in t.locator('.panel').inner_text() for word in ['상행','하행','선로 공유 구간'])
    assert t.evaluate("Math.abs(document.querySelector('.panel').getBoundingClientRect().bottom-document.querySelector('nav').getBoundingClientRect().top)<1")
    assert t.locator('.lineChoices span').all_text_contents()==['경부','성남화성','장호원']
    assert t.locator('.stationBand button').all_text_contents()==['‹ 서호공원','곡정 ›']
    t.locator('.lineChoices').get_by_role('button',name='성남화성선').click()
    assert t.locator('.stationBand button').all_text_contents()==['‹ 팔달문','고색 ›']
    assert t.locator('.arrivals small').all_text_contents()==['팔달문 방면','고색 방면']
    t.locator('.stationBand button').last.click()
    assert t.locator('.stationBand b').inner_text()=='고색'
    t.locator('.stationBand button').first.click()
    assert t.locator('.stationBand b').inner_text()=='수원'
    t.locator('.lineChoices').get_by_role('button',name='장호원선').click()
    assert t.locator('.stationBand button').all_text_contents()==['곡정 ›']
    snap('terminal-panel')
    old_color = t.locator('.arrivals em').first.evaluate('e=>getComputedStyle(e).color')
    t.locator('.panelActions').get_by_text('상세').click()
    t.locator(".stationSheet.expanded").wait_for()
    t.wait_for_timeout(350)
    snap("station-detail-sheet")
    def check_color():
        assert t.locator('.arrivals em').first.evaluate('e=>getComputedStyle(e).color') == old_color
    check_color()
    t.locator('.panelMode').click()
    check_color()
    t.locator('.panelMode').click()
    platforms=t.locator('.platformGuide')
    assert platforms.locator('h3').all_text_contents()==['경부선','장호원선','성남화성선']
    assert '9·10번' in platforms.inner_text()
    platforms.locator('select').select_option('12')
    assert platforms.locator('h3:visible').all_text_contents()==['성남화성선']
    assert '잠실' in platforms.inner_text() and '고색' not in platforms.inner_text()
    platforms.locator('select').select_option('')
    assert platforms.locator('h3:visible').count()==3
    t.locator(".stationSheet").evaluate("s=>s.scrollTop=s.scrollHeight")
    snap("platform-guide")
    t.locator(".stationSheet").evaluate("s=>s.scrollTop=0")
    t.locator('.lineChoices').get_by_role('button',name='성남화성선').click()
    preview=t.locator('.stationPreview')
    t.wait_for_function('''() => ["경부선","장호원선","성남화성선"].every(n =>
      document.querySelector(".stationPreview")?.dataset.lines?.split("|").includes(n))''')
    original=preview.evaluate('p=>p.view')
    preview.locator('[data-zoom="-1"]').click()
    assert preview.evaluate('p=>p.view.level')==original['level']-1
    box=preview.locator('canvas').bounding_box()
    t.mouse.move(box['x']+50,box['y']+60)
    t.mouse.down()
    t.mouse.move(box['x']+90,box['y']+60)
    t.mouse.up()
    assert preview.evaluate('p=>p.view.center')!=original['center']
    preview.locator('[data-zoom="0"]').click()
    assert preview.evaluate('p=>p.view')==original
    t.locator(".stationSheet").evaluate("s=>s.scrollTop=0")
    for side, expected in [('last','고색'),('first','수원')]:
        getattr(t.locator('.stationBand button'),side).click()
        assert t.locator('.stationBand b').inner_text()==expected
        assert t.locator('.stationSheet').evaluate("""s=>s.classList.contains('expanded') &&
          s.offsetHeight > innerHeight * .8 && !s.getAnimations().some(a=>a.transitionProperty==='height')""")
    t.locator('.lineChoices').get_by_role('button',name='장호원선').click()
    session = t.context.new_cdp_session(t)
    def swipe_sheet(distance):
        rect = t.locator(".sheetGrip").bounding_box()
        for i in range(9):
            session.send("Input.dispatchTouchEvent", {
                "type": "touchMove" if i else "touchStart",
                "touchPoints": [{"x": rect["width"]/2, "y": rect["y"]+10+distance*i/8}]
            })
        session.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
        t.wait_for_timeout(350)
    swipe_sheet(150)
    assert not t.locator(".stationSheet.expanded").count()
    swipe_sheet(-150)
    t.locator(".stationSheet.expanded").wait_for()
    t.locator(".sheetTools").get_by_text("시간표", exact=True).click()
    t.locator(".schedule").wait_for()
    t.locator(".sheetTitle button").first.click()
    t.locator(".stationSheet.expanded").wait_for()
    session.detach()
    t.locator(".sheetLinks button").first.click()
    assert t.locator('.boardTitle .tag').first.inner_text()=='장호원선'
    click('경로 검색')
    snap('planner')
    t.locator('.recentStops button').first.click()
    assert t.locator('.journey .place').first.inner_text().endswith('수원')
    t.locator('.reverse').click()
    assert t.locator('.finish').inner_text().endswith('수원')
    click('출발역')
    pick('서울')
    t.locator('.finish').click()
    pick('수원')
    t.fill('input[type=time]','08:00')
    def run():
        click('경로 찾기')
        t.locator('#timeline').wait_for()
    run()
    snap('result')
    t.locator('#timeline').scroll_into_view_if_needed()
    snap('transfer')
    click('지도 보기')
    snap('highlight')
    assert "검색 경로" in t.locator("main").inner_text()
    click("경로 검색")
    t.locator(".resultTabs").get_by_text("닫기").click()
    click("노선도")
    assert "검색 경로" not in t.locator("main").inner_text()
    click("경로 검색")
    assert t.locator(".journey b").all_text_contents()==["출발역","도착역"]
    click("출발역")
    pick("서울")
    click("도착역")
    pick("수원")
    t.fill('input[type=time]','08:00')
    run()
    click('경로 검색')
    for v in ('첫차','막차','최소시간'):
        click('검색 조건 변경')
        select('옵션',v)
        run()
        snap(v)
    click('탑승 안내 시작')
    snap('before')
    assert t.locator('.rideProgress progress').is_visible()
    t.reload()
    click('탑승 안내로 돌아가기')
    assert t.get_by_text('탑승 확인',exact=True).count()==1
    click('탑승 확인')
    t.clock.fast_forward(4*60000)
    click('홈')
    click('탑승 안내로 돌아가기')
    snap('ride')
    t.reload()
    click('탑승 안내로 돌아가기')
    assert t.get_by_text('이동 중',exact=True).count()==1
    t.clock.fast_forward(7*60000)
    click('홈')
    click('탑승 안내로 돌아가기')
    snap('change')
    click('하차 후 환승 대기')
    snap('wait')
    click('다음 열차 탑승 확인')
    t.clock.fast_forward(36*60000)
    click('홈')
    click('탑승 안내로 돌아가기')
    snap('arrival')
    click('열차 위치')
    snap('live')
    t.get_by_role('button',name='다음 노선').click()
    assert t.locator('.liveCard .tag').inner_text()=='개봉서정선'
    assert t.locator('.liveStats b').all_text_contents()==['4:39','23:29','8분','8분']
    assert t.locator('.liveStop').count()==19
    assert t.locator('.liveTrain').count()==int(t.locator('.liveStatus b').inner_text())
    assert t.locator('header').is_visible()
    assert not t.locator('[role=switch],.liveToolbar').count()
    t.get_by_role('button',name='위치 새로고침').click()
    assert t.locator('.liveTrain').count()>0
    t.get_by_role('button',name='이전 노선').click()
    click('노선 목록')
    select('지역','수도권')
    snap('line-list')
    t.locator('.item').filter(has_text='강서선').first.click()
    t.locator('.liveTracks button.liveTrain').first.click()
    snap('train')
    click('이 운행만 추적')
    click('위치 보기')
    snap('tracking')
    click('더보기')
    snap('more')
    select('테마','다크')
    snap('dark')
    click('경로 검색')
    snap('dark-planner')
    click('출발역')
    pick('서울')
    click('도착역')
    pick('수원')
    run()
    snap('dark-result')
    click('더보기')
    click('운행 공지')
    snap('notices')
    assert t.locator('main').inner_text().count('종료 ·')>=2
    click('더보기')
    click('즐겨찾기 · 최근 검색 관리')
    snap('favorites')
    assert t.evaluate('navigator.serviceWorker.ready.then(r=>r.scope.endsWith("/NIMBYRAILMETRO/"))')
    t.context.set_offline(True)
    t.reload()
    t.get_by_text('지금 운행 중').wait_for()
    snap('offline')
    click('경로 검색')
    click('출발역')
    pick('서울')
    click('도착역')
    pick('수원')
    run()
    snap('offline-route')
    t.goto(t.url.split('?')[0]+'?tab=1')
    precision()
    snap('offline-precision')
    t.context.set_offline(False)
    t.wait_for_function('navigator.onLine')
    assert t.locator('aside').inner_text().strip()==''
    for n,line in [('천안','경부선'),('서울','GTX-C'),('김포공항','신강서선'),('공항','광주1호선')]:
        click('홈')
        click('역명 · 노선명 검색')
        pick(n)
        click('지도')
        choices=t.locator('.lineChoices')
        choices.get_by_role('button',name=line,exact=True).click()
        if n=='서울':
            assert choices.evaluate("e=>e.scrollWidth>e.clientWidth && e.scrollLeft>0")
        if n=='김포공항':
            assert choices.locator('[aria-pressed=true]').inner_text()=='신강서'
        if n=='공항':
            for number in ('1','2'):
                sign=choices.get_by_role('button',name='광주'+number+'호선',exact=True)
                assert sign.inner_text()==number
                sign.click()
                assert t.locator('.arrivals').get_attribute('data-line')=='광주'+number+'호선'
        snap('map-'+n)
        if n=='김포공항': check_zoom_anchor()
        if n=='천안':
            pair=t.locator('.neighbors').last
            assert pair.text_content()=='쌍용 / 남천안 ›'
            assert pair.evaluate("e=>e.scrollWidth<=e.clientWidth")
            pair.get_by_text('남천안',exact=False).click()
            assert t.locator('.stationBand b').inner_text()=='남천안'
            canvas=t.locator('canvas')
            rect=canvas.bounding_box()
            t.mouse.move(rect['x']+20,rect['y']+25)
            t.mouse.down()
            t.mouse.move(rect['x']+50,rect['y']+25)
            t.mouse.up()
            assert t.locator('.panel').is_visible()
            canvas.tap(position={'x':rect['width']/2+110,'y':rect['height']/2-100})
            assert not t.locator('.panel,.panelActions').count()
            canvas.tap(position={'x':rect['width']/2+30,'y':rect['height']/2})
            assert t.locator('.stationBand b').inner_text()=='남천안'
            t.get_by_role('button',name='닫기',exact=True).click()
            assert not t.locator('.panel,.panelActions').count()
    for first,second,scheme in [('출발','도착','dark'),('도착','출발','light')]:
        t.emulate_media(color_scheme=scheme)
        t.goto(os.environ.get('URL','http://127.0.0.1:8789/NIMBYRAILMETRO/'))
        t.get_by_text('지금 운행 중').wait_for()
        click('역명 · 노선명 검색')
        pick('천안')
        click('지도')
        t.wait_for_timeout(400)
        snap("map-route-"+scheme)
        t.locator('.panelActions').get_by_text(first).click()
        assert t.locator('nav .on').inner_text()=='노선도'
        assert second+'역 선택' in t.locator('.mapTop').inner_text()
        t.locator('.mapTop .search').click()
        pick('수원')
        click('지도')
        t.locator('.panelActions').get_by_text(second).click()
        t.locator('.summary').wait_for()
        assert t.locator('nav .on').inner_text()=='노선도'
        assert t.locator('.od').inner_text().split()==(['천안','수원'] if first=='출발' else ['수원','천안'])
        snap("map-route-"+scheme+'result')
        # 새로고침 없이 이전 결과를 닫거나 탭만 옮겨 새 경로를 시작한다.
        if first=='출발':
            t.locator('.resultTabs').get_by_text('닫기').click()
        else:
            click('노선도')
        t.locator('canvas').wait_for()
        t.locator('.mapTop .search').click()
        pick('평택')
        click('지도')
        t.locator('.panelActions').get_by_text(first).click()
        assert second+'역 선택' in t.locator('.mapTop').inner_text()
        assert not t.locator('.summary').count()
        t.locator('.mapTop .search').click()
        pick('수원')
        click('지도')
        t.locator('.panelActions').get_by_text(second).click()
        t.locator('.summary').wait_for()
        assert t.locator('.od').inner_text().split()==(['평택','수원'] if first=='출발' else ['수원','평택'])
    print(len(list(out.glob('*.png'))),'screens',errors)
    assert not errors
    b.close()
