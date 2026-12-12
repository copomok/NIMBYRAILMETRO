"""임시 프로필로 Chromium 설치 및 오프라인 재실행을 검증한다."""
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = 'http://127.0.0.1:8789/NIMBYRAILMETRO/'
with sync_playwright() as p, TemporaryDirectory() as profile:
    def launch():
        return p.chromium.launch_persistent_context(
            profile, no_viewport=True, executable_path='/usr/bin/chromium',
            args=['--no-sandbox'])
    context = launch()
    tab = context.pages[0]
    tab.goto(root)
    tab.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)')
    session = context.new_cdp_session(tab)
    manifest = session.send('Page.getAppManifest')['manifest']
    assert manifest['id'] == manifest['startUrl'] == manifest['scope'] == root
    assert not session.send('Page.getInstallabilityErrors')['installabilityErrors']
    session.send('PWA.install', {'manifestId': root, 'installUrlOrBundleUrl': root})
    session.send('PWA.getOsAppState', {'manifestId': root})
    context.close()
    context = launch()
    session = context.new_cdp_session(context.pages[0])
    context.set_offline(True)
    with context.expect_page(timeout=8000) as app:
        session.send('PWA.launch', {'manifestId': root})
    tab = app.value
    tab.get_by_text('지금 운행 중').wait_for(timeout=8000)
    assert tab.url == root and not tab.evaluate('navigator.onLine')
    print('설치 및 오프라인 재실행 성공. 독립 창 모드',
          tab.evaluate('matchMedia("(display-mode: standalone)").matches'))
    session.send('PWA.uninstall', {'manifestId': root})
    context.close()
