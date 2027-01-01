"""PC 키보드 검색, 지도 분할 화면과 반응형 전환, 탑승 안내를 검증한다."""
from playwright.sync_api import sync_playwright
import datetime
import os
from pathlib import Path

if os.getenv("SHOTS"):
    Path(os.environ["SHOTS"]).mkdir(parents=True,exist_ok=True)
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    t=b.new_page(viewport={'width':1366,'height':820},locale='ko-KR',timezone_id='Asia/Seoul')
    t.set_default_timeout(8000)
    t.clock.install(time=datetime.datetime.fromisoformat('2026-12-12T08:00:00+09:00'))
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.goto(os.getenv('URL','http://127.0.0.1:8789/NIMBYRAILMETRO/'))
    t.get_by_text('지금 운행 중').wait_for()
    def snap(k):
        t.wait_for_timeout(200)
        print(k,t.evaluate('''[document.body.scrollWidth,document.documentElement.scrollHeight,document.querySelector("canvas")?.clientWidth,document.querySelector("canvas")?.clientHeight]'''),flush=True)
        assert t.evaluate('document.documentElement.scrollWidth <= innerWidth'), k
        if os.getenv('SHOTS'): t.screenshot(path=os.path.join(os.environ['SHOTS'],k+'.png'))
    def tab(n): t.locator(f'nav [data-tab="{n}"]').click()
    def click(n): t.get_by_text(n,exact=True).first.click()
    def find(n): t.fill('#q',n);t.keyboard.press('Enter')
    snap('home')
    t.keyboard.press('Control+k')
    find('수원')
    snap('station')
    click('지도')
    snap('sheet')
    assert t.locator('.stationSheet.expanded').is_visible()
    for w in (960,959,412,1440):
        t.set_viewport_size({'width':w,'height':800})
        snap(str(w))
        canvas=t.locator('.mapStage canvas').bounding_box()
        panel=t.locator('.stationSheet').bounding_box()
        assert t.locator('nav .pcFind').is_visible() == (w>=960)
        if w>=960: assert canvas['x']+canvas['width']<=panel['x']+1
    t.mouse.move(450,350)
    t.mouse.wheel(0,-100)
    t.mouse.down()
    t.mouse.move(540,420,steps=6)
    t.mouse.up()
    t.keyboard.press('Escape')
    t.keyboard.press('Escape')
    t.locator('.stationSheet').wait_for(state='detached')
    snap('map2')
    tab(3);snap('live')
    tab(4);snap('more')
    tab(2);snap('plan')
    click('출발역');find('서울');click('도착역');find('수원');click('경로 찾기')
    t.locator('#timeline').wait_for()
    snap('results')
    click('탑승 안내 시작');snap('ride')
    assert not errors, errors
