"""Run against a locally served build after campaign-closeup.browser.py generates late.json."""
import time,os,sys

from playwright.sync_api import sync_playwright,expect
from campaign_camera_switching import CAMERA_PROBE,choose_camera_option,activity

overview='--overview' in sys.argv
counter='overview' if overview else 'orbital'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROME') or None,args=['--disable-webgl'])
    browser=b.new_browser_cdp_session()
    p=b.new_page(viewport={'width':1280,'height':800})
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script(CAMERA_PROBE.replace('stats.'+counter+'++;','stats.'+counter+'++; (window.times??=[]).push(performance.now());'))
    p.goto('http://127.0.0.1:4391/lab/campaign/',wait_until='networkidle')
    btn=lambda n:p.get_by_role('button',name=n,exact=True)
    p.locator('input[type=file]').set_input_files('qa/browser/campaign-closeup/late.json')
    expect(p.get_by_text('Saved in this browser',exact=True)).to_be_visible()
    if p.locator('.campaign-save-manager[open]').count():p.locator('.campaign-save-manager>summary').click()
    if btn('Dismiss message').count():btn('Dismiss message').click()
    p.add_style_tag(content='html{scroll-behavior:auto!important}')
    print('schedule bottom',p.locator('#schedules-heading').evaluate('e=>e.getBoundingClientRect().bottom'),flush=True)
    if overview:
        btn('3D system').click()
        host=p.locator('.system-frame canvas')
        expect(host).to_be_visible()
        btn('Play simulation').click()
    else:
        btn('Orbital camera').click()
        host=p.locator('.orbital-host')
        expect(host).to_have_attribute('data-surface','ready',timeout=30000)
        btn('Play camera').click()
    session=p.context.new_cdp_session(p)
    def sample():
        cpu=sum(i['cpuTime'] for i in browser.send('SystemInfo.getProcessInfo')['processInfo'])
        heap=session.send('Runtime.getHeapUsage')['usedSize']/1e6
        return time.monotonic(),cpu,heap
    target=btn('3D camera target')
    for site in (('earth','phobos','earth') if overview else ('earth','moon','phobos','mercury','ceres','earth')):
        if target.get_attribute('data-value')!=site:choose_camera_option(target,site)
        host.scroll_into_view_if_needed()
        p.wait_for_timeout(2000)
        session.send('HeapProfiler.collectGarbage')
        t,c,h=sample()
        p.evaluate('window.times=[]')
        p.wait_for_timeout(int(sys.argv[1])*1000)
        end,cpu,heap=sample()
        frames=p.evaluate('window.times')
        session.send('HeapProfiler.collectGarbage')
        retained=sample()[2]
        dt=[v-u for u,v in zip(frames,frames[1:])]
        print(site,round(end-t,2),'s CPU%',round(100*(cpu-c)/(end-t),2),'heap MB',round(h,2),round(heap,2),round(retained,2),'fps',round(len(frames)/(end-t),2),'p95ms',sorted(dt)[int(.95*len(dt))] if dt else None,flush=True)
        assert len(frames)>1
        target.click();p.wait_for_timeout(400)
        idle=activity(p)
        assert idle['jobs']==idle[counter]==0,idle
        p.keyboard.press('Escape')
    print(p.evaluate('window.cameraProbe'),errors)
    assert not errors
    b.close()
