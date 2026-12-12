from playwright.sync_api import sync_playwright
import os

root=os.environ.get('ROOT','http://127.0.0.1:8789/NIMBYRAILTABLE/')
metro=os.environ.get('METRO',root.removesuffix('NIMBYRAILTABLE/')+'NIMBYRAILMETRO/')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page()
    page.goto(root+'manifest.json')
    page.evaluate("navigator.serviceWorker.register('./sw.js').then(r=>r.scope)")
    page.wait_for_function('navigator.serviceWorker.controller!==null',timeout=15000)
    assert page.evaluate('navigator.serviceWorker.controller.scriptURL')==root+'sw.js'
    caches=page.evaluate('caches.keys()')
    assert caches
    page.goto(metro)
    page.wait_for_function('navigator.serviceWorker.controller?.scriptURL.endsWith("/NIMBYRAILMETRO/sw.js")',timeout=15000)
    assert page.evaluate('caches.keys()')==caches
    print(page.evaluate('navigator.serviceWorker.getRegistrations().then(rs=>rs.map(r=>r.scope))'))
    page.context.set_offline(True)
    page.reload()
    page.get_by_text('지금 운행 중').wait_for(timeout=5000)
    page.goto(root+'manifest.json')
    assert page.evaluate('navigator.serviceWorker.controller.scriptURL')==root+'sw.js'
    print('기존 앱 캐시 보존 및 독립 scope 확인')
    browser.close()
