"""외부 지도 서버에 요청을 보내지 않고 타일 장애와 복구를 재현한다."""
import os
from collections import Counter
from pathlib import Path
from playwright.sync_api import sync_playwright

image = (Path(__file__).resolve().parents[1] / '192.png').read_bytes()
url = os.getenv('URL', 'http://127.0.0.1:8789/NIMBYRAILMETRO/')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
    for width in (412, 1440):
        t = browser.new_page(viewport={'width':width, 'height':820}, service_workers='block')
        errors = []
        t.on('pageerror', lambda error: errors.append(str(error)))
        attempts = Counter()
        def tile(route):
            key = route.request.url
            attempts[key] += 1
            if attempts[key] <= (1 if width == 412 else 3):
                route.abort()
            else:
                route.fulfill(body=image, content_type='image/png')
        t.route('https://tile.openstreetmap.org/**', tile)
        t.goto(url)
        t.get_by_text('지금 운행 중').wait_for()
        if width == 412:
            t.locator('nav [data-tab="1"]').click()
            t.get_by_text('지리 지도 보기').click()
            selector = '.mapStage > .mapCredit'
        else:
            t.keyboard.press('Control+k')
            t.fill('#q','수원')
            t.keyboard.press('Enter')
            t.get_by_text('지도',exact=True).first.click()
            selector = '.stationPreview .mapCredit'
            t.locator(selector+' button').click(timeout=30000)
        t.wait_for_function('''selector=>{
          const credit=document.querySelector(selector)?.dataset;
          return Number(credit?.tiles)>0 && credit.tiles===credit.total;
        }''',arg=selector, timeout=20000)
        assert not errors, errors
        assert max(attempts.values()) == (2 if width == 412 else 4)
        print(width,len(attempts),'tiles recovered')
        t.close()
    browser.close()
