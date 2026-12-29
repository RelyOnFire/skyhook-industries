#!/usr/bin/env python3
"""Launch smoke and real file transfers between two isolated site origins.

Use --browser firefox or webkit for the other browser engines. Linux WebKit
coverage is useful compatibility evidence, not a physical Safari/iOS test.
"""
import argparse
from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    out = ROOT / 'qa/browser/site-launch' / args.browser
    out.mkdir(parents=True, exist_ok=True)
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(ROOT / 'dist'))) for _ in range(2)]
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    origin, destination = [f'http://127.0.0.1:{server.server_port}' for server in servers]
    report = {'browser': args.browser, 'origins': [origin, destination], 'checks': [], 'errors': []}

    def done(message):
        report['checks'].append(message)
        print('PASS', message, flush=True)

    try:
        with sync_playwright() as p:
            options = {'headless': True}
            if args.executable:
                options['executable_path'] = args.executable
            browser = getattr(p, args.browser).launch(**options)
            report['version'] = browser.version
            context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce', accept_downloads=True)
            page = context.new_page()
            page.set_default_timeout(20000)
            page.on('pageerror', lambda error: report['errors'].append(str(error)))

            def saved():
                expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()

            def records():
                return page.evaluate("""async () => {
                    const db = await new Promise((ok, no) => {
                        const r = indexedDB.open('skyhook-campaigns', 1);
                        r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
                    });
                    return await new Promise((ok, no) => {
                        const r = db.transaction('worlds').objectStore('worlds').getAll();
                        r.onsuccess = () => { db.close(); ok(r.result); }; r.onerror = () => no(r.error);
                    });
                }""")

            def ready_studio():
                expect(page.get_by_role('button', name='Full-run debrief', exact=True)).to_be_enabled(timeout=90000)

            def download(button, name):
                with page.expect_download() as event:
                    button.click()
                path = out / name
                event.value.save_as(path)
                return path, json.loads(path.read_text())

            def welcome_hydration(welcome_context, saved_name=None, inspect_images=False):
                """Hold application JavaScript so the actual server-rendered layout is observable."""
                welcome = welcome_context.new_page()
                welcome.set_viewport_size({'width': 320, 'height': 600})
                welcome.set_default_timeout(20000)
                held_scripts, errors, planets = [], [], []
                holding = True

                def scripts(route):
                    if holding and route.request.resource_type == 'script':
                        held_scripts.append(route)
                    else:
                        route.continue_()

                welcome.route('**/*', scripts)
                welcome.on('pageerror', lambda error: errors.append(str(error)))
                welcome.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
                welcome.on('request', lambda request: planets.append(urlsplit(request.url).path) if urlsplit(request.url).path.startswith('/planets/') else None)
                try:
                    welcome.goto(origin + '/lab/campaign/', wait_until='commit')
                    expect(welcome.locator('main h1')).to_have_text('A foothold. Then a network.')
                    expect(welcome.locator('.campaign-start')).to_have_css('display', 'flex')
                    # System fonts need no download; WebKit can keep fonts.ready
                    # pending while these script requests are deliberately held.
                    controls = [
                        welcome.get_by_label('Name your network', exact=True),
                        welcome.get_by_role('button', name='Start new network', exact=True),
                        welcome.get_by_role('button', name='Import campaign backup', exact=True),
                    ]
                    for control in controls:
                        expect(control).to_be_disabled()
                    expect(welcome.get_by_role('button', name='Play simulation', exact=True)).to_have_count(0)
                    before = [control.bounding_box() for control in controls]
                    assert all(before), 'Server-rendered welcome controls are missing'
                    assert held_scripts, 'Hydration was not held for the server-rendered layout check'
                    assert not planets, f'Welcome loaded planet imagery before hydration: {planets}'
                    holding = False
                    for script in held_scripts:
                        script.continue_()
                    for control in controls:
                        expect(control).to_be_enabled()
                    if saved_name:
                        expect(welcome.locator('.campaign-recent button')).to_contain_text('Continue ' + saved_name)
                    else:
                        expect(welcome.locator('.campaign-recent button')).to_have_count(0)
                    # Enabled controls prove React committed the save result.
                    # Geometry has no transition and bounding_box flushes layout.
                    after = [control.bounding_box() for control in controls]
                    for index, (a, b) in enumerate(zip(before, after)):
                        assert b and all(abs(a[key] - b[key]) <= 1 for key in ['x', 'y', 'width', 'height']), f'Welcome control {index} moved on hydration: {a} -> {b}'
                    assert not errors, f'Welcome hydration errors: {errors}'

                    if inspect_images:
                        welcome.wait_for_load_state('networkidle')
                        map_visual = welcome.locator('.map-visual')
                        assert map_visual.bounding_box()['y'] >= 600, 'This check requires the welcome map below the viewport'
                        assert not planets, f'Below-fold welcome imagery was fetched: {planets}'
                        expect(map_visual.locator('image[href^="/planets/"]')).to_have_count(0)
                        expected = {f'/planets/{body}.webp' for body in ['earth', 'moon', 'mars', 'mercury', 'phobos']}
                        # SVG nodes can commit before Firefox starts their image
                        # requests; an earlier networkidle state can still be set.
                        # Listen before scrolling, and require every actual request.
                        with ExitStack() as image_requests:
                            for path in expected:
                                image_requests.enter_context(welcome.expect_request(lambda request, path=path: urlsplit(request.url).path == path))
                            map_visual.scroll_into_view_if_needed()
                            expect(map_visual.locator('image[href^="/planets/"]')).to_have_count(len(expected))
                        welcome.wait_for_load_state('networkidle')
                        assert set(planets) == expected, f'Visible welcome map did not fetch the established detailed imagery: {planets}'
                        welcome.screenshot(path=str(out / 'campaign-welcome-320.png'), full_page=True)
                    assert not errors, f'Welcome errors: {errors}'
                except Exception:
                    welcome.screenshot(path=str(out / 'welcome-failure.png'), full_page=True)
                    raise
                finally:
                    welcome.close()

            try:
                page.set_viewport_size({'width': 390, 'height': 844})
                page.goto(origin + '/about/#principles')
                page.get_by_role('link', name='research library', exact=True).click()
                expect(page.locator('main h1')).to_have_text('Research library')
                downloads = page.locator('main a[download]')
                expect(downloads).to_have_count(5)
                for link in downloads.all():
                    path = link.get_attribute('href')
                    with page.expect_download() as event:
                        link.click()
                    assert event.value.failure() is None, path
                    assert event.value.path().read_bytes() == (ROOT / 'public' / path.lstrip('/')).read_bytes(), path
                done('All five papers download intact from the library at phone width')

                page.set_viewport_size({'width': 320, 'height': 720})
                page.goto(origin + '/research/transport-economics/?loss=0&demand=46')
                expect(page.locator('.tr-bars button').first).to_contain_text('12 tanker flights')
                page.get_by_role('button', name='Cheap rockets').click()
                expect(page.locator('.tr-finding')).to_contain_text('Starship sets the lowest')
                page.get_by_role('button', name='1,000 ships').click()
                expect(page.locator('.tr-bars button').first).to_contain_text('12,632 tanker flights')
                page.get_by_role('button', name='Derated Zylon').click()
                expect(page.locator('.tr-bars button:disabled')).to_have_count(3)
                page.get_by_role('button', name='Reference', exact=True).click()
                page.locator('.tr-switch button').nth(2).click()
                expect(page.locator('.tr-parity')).to_contain_text('per tanker flight')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.locator('#inputs summary').nth(1).click()
                page.get_by_label('Gross mass at pickup (t)').fill('60')
                expect(page.locator('.tr-bars button:disabled')).to_have_count(3)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.set_viewport_size({'width': 390, 'height': 844})
                done('Mars freight assumptions, pricing, mass exclusion and narrow layout')

                page.goto(origin + '/research/orbital-recovery/')
                expect(page.locator('.rc-status')).to_contain_text('turns back at 20.8')
                page.get_by_role('button', name='Powered trial', exact=True).click()
                expect(page.locator('.rc-status h2')).to_have_text('Three consecutive recoveries')
                page.get_by_role('button', name='Cycle 3').click()
                page.get_by_label('Trace quantity').select_option('spin')
                page.get_by_label('Inspect flight sample').press('Home')
                expect(page.locator('.rc-read')).to_contain_text('0 min')
                page.get_by_role('button', name='400 km depot').click()
                expect(page.locator('.rc-status h2')).to_have_text('Three consecutive recoveries')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.get_by_role('link', name='Price these inputs').click()
                expect(page.get_by_role('button', name='Require recovery')).to_have_attribute('aria-pressed', 'true')
                expect(page.locator('.tr-bars button:disabled')).to_have_count(0)
                page.get_by_role('button', name='Reference', exact=True).click()
                expect(page.locator('.tr-bars button:disabled')).to_have_count(3)
                page.get_by_role('button', name='Prescribed motion').click()
                expect(page.locator('.tr-bars button:disabled')).to_have_count(0)
                done('Recovery cycles, trace controls, both release targets and freight gating')

                # Keep study navigation and HTTP caching separate from the first-visit launch checks.
                capture_page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
                capture_page.on('pageerror', lambda error: report['errors'].append(str(error)))
                capture_page.goto(origin + '/lab/')
                study_entry = capture_page.get_by_role('link', name='Check capture loads for the last simulated design')
                expect(study_entry).to_be_visible(timeout=90000)
                selected_design = study_entry.get_attribute('href')
                assert selected_design.startswith('/lab/capture/?d=')
                study_entry.click()
                study = capture_page.get_by_role('region', name='Set the contact conditions')
                speed = study.get_by_label('Closing speed error (m/s)', exact=True)
                stroke = study.get_by_label('Available stopping stroke (m)', exact=True)
                direction = study.get_by_label('Direction at contact', exact=True)
                energy = study.locator('.capture-energy')
                expect(speed).to_be_enabled()
                expect(study.get_by_role('heading', name='Stroke and force budget exceeded')).to_be_visible()
                reference_energy = float(energy.inner_text().split()[0])
                speed.fill('4')
                expect(study.get_by_role('heading', name='Within the ideal work budget')).to_be_visible()
                assert abs(float(energy.inner_text().split()[0]) * 4 - reference_energy) < 0.1
                direction.select_option('across')
                assert float(energy.inner_text().split()[0]) < reference_energy / 4
                stroke.fill('0')
                expect(study.get_by_role('alert')).to_be_visible()
                expect(energy).to_have_count(0)
                stroke.fill('2')
                capture_page.get_by_role('link', name='Test the assumption', exact=True).click()
                expect(stroke).to_have_value('2')
                expect(speed).to_have_value('4')
                case_link = study.get_by_role('link', name='Permalink to these inputs').get_attribute('href')
                capture_page.goto(origin + case_link)
                expect(speed).to_have_value('4')
                expect(stroke).to_have_value('2')
                expect(direction).to_have_value('across')
                for width in [320, 1440]:
                    capture_page.set_viewport_size({'width': width, 'height': 900})
                    assert not capture_page.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), f'Capture study overflow at {width}'
                done('Capture study uses the flown design, updates its work budget, rejects zero stroke and restores a shared case')
                capture_page.close()

                page.set_viewport_size({'width': 1440, 'height': 1000})
                for path in ['/', '/system/', '/lab/', '/lab/campaign/', '/help/']:
                    response = page.goto(origin + path, wait_until='networkidle')
                    assert response and response.ok, f'Failed route: {path}'
                    expect(page.locator('main h1')).to_have_count(1)
                    expect(page.locator('.brand-wordmark')).to_be_visible()
                    expect(page.get_by_role('link', name='Help & saves', exact=True)).to_have_attribute('href', '/help/')
                    expect(page.get_by_role('link', name='Feedback', exact=True)).to_have_attribute('href', '/contact/#feedback')
                    if path == '/lab/':
                        ready_studio()
                    if path == '/lab/campaign/':
                        expect(page.get_by_role('button', name='Start new network', exact=True)).to_be_enabled()
                    for width in [1440, 320]:
                        page.set_viewport_size({'width': width, 'height': 1000})
                        page.evaluate('async () => { await document.fonts.ready; }')
                        assert not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), f'Overflow: {path} at {width}'
                    page.set_viewport_size({'width': 1440, 'height': 1000})
                done('Homepage, illustrated flight, worker-driven Studio, Expeditions and help load at desktop and narrow-phone widths')

                for width in [1440, 320]:
                    page.set_viewport_size({'width': width, 'height': 1000})
                    page.screenshot(path=str(out / f'help-{width}.png'), full_page=True)
                expect(page.locator('main h1')).to_have_text('Keep your progress.')
                for topic in ['campaign-saves', 'studio-designs', 'troubleshooting']:
                    expect(page.locator('#' + topic)).to_have_count(1)
                question = page.locator('.help-answer').first
                question.locator('summary').focus()
                page.keyboard.press('Enter')
                expect(question).to_have_attribute('open', '')
                expect(question.locator('p')).to_be_visible()
                page.keyboard.press('Space')
                expect(question).not_to_have_attribute('open', '')
                internal_links = page.locator('main a[href^="/"]').evaluate_all('(links) => [...new Set(links.map(a => a.getAttribute("href")))]')
                for href in internal_links:
                    parts = urlsplit(href)
                    assert page.request.get(origin + parts.path).ok, f'Help destination missing: {href}'
                page.goto(origin + '/contact/#feedback', wait_until='networkidle')
                expect(page.locator('#feedback')).to_be_visible()
                done('Help topics, keyboard disclosures and feedback destinations work')

                native = browser.new_page(java_script_enabled=False, viewport={'width': 320, 'height': 1000})
                native.goto(origin + '/help/', wait_until='networkidle')
                expect(native.locator('#campaign-saves')).to_contain_text('Download backup')
                expect(native.locator('#studio-designs')).to_contain_text('Export JSON')
                native.locator('.help-answer').first.locator('summary').click()
                expect(native.locator('.help-answer').first.locator('p')).to_be_visible()
                assert not native.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                native.goto(origin + '/lab/campaign/', wait_until='networkidle')
                expect(native.locator('main h1')).to_have_text('A foothold. Then a network.')
                expect(native.locator('.campaign-welcome')).to_contain_text('Build toward the Sun.')
                expect(native.locator('.campaign-js-note')).to_contain_text('JavaScript')
                expect(native.locator('.campaign-js-note a[href="/lab/campaign/method/"]')).to_be_visible()
                expect(native.get_by_label('Name your network', exact=True)).to_be_disabled()
                expect(native.get_by_role('button', name='Start new network', exact=True)).to_be_disabled()
                expect(native.get_by_role('button', name='Import campaign backup', exact=True)).to_be_disabled()
                expect(native.get_by_role('button', name='Play simulation', exact=True)).to_have_count(0)
                expect(native.locator('image[href^="/planets/"]')).to_have_count(0)
                assert not native.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                native.close()
                done('Save help, troubleshooting and the complete Expeditions introduction remain readable without JavaScript; play controls stay inactive')

                fresh_context = browser.new_context(viewport={'width': 320, 'height': 600}, reduced_motion='reduce')
                welcome_hydration(fresh_context, inspect_images=True)
                fresh_context.close()
                done('Delayed hydration keeps narrow-phone welcome controls in place; detailed planet imagery waits until the map enters view')

                page.set_viewport_size({'width': 1440, 'height': 1000})
                page.goto(origin + '/lab/campaign/', wait_until='networkidle')
                expect(page.get_by_role('button', name='Import campaign backup', exact=True)).to_be_enabled()
                page.locator('input[type=file]').set_input_files(str(ROOT / 'tests/fixtures/campaign-v9.json'))
                saved()
                source_record = records()[0]
                page.get_by_role('button', name='Your saves', exact=True).click()
                campaign_file, envelope = download(page.get_by_role('button', name='Download backup', exact=True), 'campaign-transfer.json')
                assert envelope['state'] == source_record['state']
                old = json.loads((ROOT / 'tests/fixtures/campaign-v9.json').read_text())['state']
                assert envelope['state']['day'] == old['day']
                assert envelope['state']['commerce']['credits'] == old['commerce']['credits']
                assert envelope['state']['flights'] == old['flights']
                assert envelope['state']['services'] == old['services']

                page.goto(destination + '/lab/campaign/', wait_until='networkidle')
                expect(page.get_by_role('button', name='Start new network', exact=True)).to_be_enabled()
                assert records() == [], 'Distinct origins unexpectedly shared campaign storage'
                page.get_by_role('button', name='Start new network', exact=True).click()
                saved()
                expect(page.locator('.has-world .map-visual image[href^="/planets/"]')).to_have_count(5)
                assert set(page.locator('.has-world .map-visual image').evaluate_all('(images) => images.map(image => image.getAttribute("href"))')) == {f'/planets/{body}.webp' for body in ['earth', 'moon', 'mars', 'mercury', 'phobos']}
                previous = records()[0]
                page.locator('input[type=file]').set_input_files(str(campaign_file))
                saved()
                destination_records = records()
                assert len(destination_records) == 2
                assert next(r for r in destination_records if r['id'] == previous['id']) == previous
                imported = next(r for r in destination_records if r['id'] != previous['id'])
                assert imported['id'] != source_record['id']
                assert imported['state'] == {**envelope['state'], 'id': imported['id'], 'revision': 0}
                page.reload(wait_until='networkidle')
                page.get_by_role('button', name='Load ' + imported['state']['name'], exact=True).click()
                saved()
                assert records() == destination_records
                page.goto(origin + '/lab/campaign/', wait_until='networkidle')
                expect(page.get_by_role('button', name='Load ' + source_record['state']['name'], exact=True)).to_be_enabled()
                assert records() == [source_record]
                done('A genuine cross-origin campaign export/import preserves time, cargo, orders and credits; creates a separate durable slot and leaves both original saves intact')

                welcome_hydration(context, saved_name=source_record['state']['name'])
                done('Finding an existing saved network adds Continue without moving the name, start or import controls')

                key = 'skyhook-lab-design-v2'
                page.goto(origin + '/lab/', wait_until='networkidle')
                ready_studio()
                page.get_by_role('button', name='Mission', exact=True).click()
                page.get_by_label('Payload per delivery value', exact=True).fill('2')
                page.get_by_role('button', name='Save', exact=True).click()
                source_design = json.loads(page.evaluate('(key) => localStorage.getItem(key)', key))
                assert source_design['payloadT'] == 2
                design_file, exported_design = download(page.get_by_role('button', name='Export JSON', exact=True), 'studio-transfer.json')
                assert exported_design == source_design

                page.goto(destination + '/lab/', wait_until='networkidle')
                ready_studio()
                assert page.evaluate('(key) => localStorage.getItem(key)', key) is None
                page.get_by_role('button', name='Save', exact=True).click()
                existing_design = page.evaluate('(key) => localStorage.getItem(key)', key)
                assert json.loads(existing_design) != source_design
                page.locator('input[type=file]').set_input_files(str(design_file))
                ready_studio()
                page.get_by_role('button', name='Mission', exact=True).click()
                expect(page.get_by_label('Payload per delivery value', exact=True)).to_have_value('2')
                assert page.evaluate('(key) => localStorage.getItem(key)', key) == existing_design, 'Import silently overwrote saved design'
                page.get_by_role('button', name='Save', exact=True).click()
                assert json.loads(page.evaluate('(key) => localStorage.getItem(key)', key)) == source_design
                page.reload(wait_until='networkidle')
                ready_studio()
                page.get_by_role('button', name='Load', exact=True).click()
                ready_studio()
                page.get_by_role('button', name='Mission', exact=True).click()
                expect(page.get_by_label('Payload per delivery value', exact=True)).to_have_value('2')
                page.goto(origin + '/lab/', wait_until='networkidle')
                ready_studio()
                assert json.loads(page.evaluate('(key) => localStorage.getItem(key)', key)) == source_design
                done('Earth Studio v2 JSON transfers across origins; import updates visible inputs, explicit Save persists them, and the original design survives')

                for width, relay in [(1280, 'earth'), (375, 'moon')]:
                    page.set_viewport_size({'width':width, 'height':900})
                    page.goto(origin+'/research/materials/',wait_until='networkidle')
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                    expect(page.locator('.samples article')).to_have_count(10)
                    page.locator('.basis button').last.click()
                    expect(page.locator('.comparison strong')).to_contain_text('3.72')
                    page.locator('.basis button').first.click()
                    page.locator('.factors input').nth(1).fill('100')
                    expect(page.locator('.comparison strong')).to_contain_text('1.86')
                    page.get_by_role('button',name='Use derated Zylon HM').click()
                    expect(page.locator('.comparison strong')).to_contain_text('1.39')
                    expect(page.locator('#sample-poly button',has_text='Load in Tether Lab')).to_be_disabled()
                    expect(page.locator('td[data-clear]')).to_have_count(14)
                    page.locator('.observatory select').last.select_option(relay)
                    page.locator('.actions a').first.click()
                    expect(page.get_by_text('Minimum simulated margin',exact=False).first).to_contain_text('1.394 MJ/kg',timeout=30000)
                    assert json.loads(page.evaluate('(key) => localStorage.getItem(key)', key)) == source_design
                done('Observatory retention reaches Earth and lunar Studio without overwriting the saved design')

                assert not report['errors'], report['errors']
                report['status'] = 'passed'
            except Exception as error:
                report['status'] = 'failed'
                report['failure'] = str(error)
                page.screenshot(path=str(out / 'failure.png'), full_page=True)
                raise
            finally:
                browser.close()
    except Exception as error:
        report.setdefault('status', 'failed')
        report.setdefault('failure', str(error))
        raise
    finally:
        (out / 'report.json').write_text(json.dumps(report, indent=2))
        for server in servers:
            server.shutdown()


if __name__ == '__main__':
    main()
