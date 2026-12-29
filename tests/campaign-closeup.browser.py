#!/usr/bin/env python3
"""A cargo departure replay is a read-only view with its own playback clock."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import subprocess
import threading
from campaign_camera_switching import CAMERA_PROBE, choose_camera_option, verify_camera_switching, wait_for_earth_still
from playwright.sync_api import sync_playwright, expect
from campaign_orbital_traffic import (
    backdrop_motion, camera_frame, check_phobos_landscape, exterior_terrain, verify_live_traffic, verify_pickup_and_tracking,
)

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


RECORDS = """async () => {
    const db = await new Promise((ok, no) => {
        const request = indexedDB.open('skyhook-campaigns', 1);
        request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error);
    });
    return await new Promise((ok, no) => {
        const request = db.transaction('worlds').objectStore('worlds').getAll();
        request.onsuccess = () => { db.close(); ok(request.result); };
        request.onerror = () => no(request.error);
    });
}"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--executable')
    parser.add_argument('--switching-only', action='store_true', help='Exercise camera selectors and render suspension')
    parser.add_argument('--operations-only', action='store_true', help='Run the campaign-connected orbital transfers')
    parser.add_argument('--orbital-only', action='store_true', help='Run the orbital camera and network playback regressions')
    parser.add_argument('--origin', help='Check a published branch in an isolated browser profile')
    args = parser.parse_args()
    out = ROOT / 'qa/browser' / ('camera-switching' if args.switching_only else 'orbital-traffic' if args.operations_only else 'orbital-camera' if args.orbital_only else 'campaign-closeup')
    out.mkdir(parents=True, exist_ok=True)
    server = None
    if args.origin:
        origin = args.origin.rstrip('/')
    else:
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(ROOT / 'dist')))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}'
    report = {'origin': origin, 'checks': [], 'errors': []}

    prepared = subprocess.run(['node', '--input-type=module', '-e', """
        import {readFileSync} from 'node:fs';
        import {createCampaign,validateCampaign,dispatch,advance,exportCampaign,addService} from './.lab-test/campaign/model.js';
        let world=createCampaign('closeup-fixture','Departure rehearsal');
        world.ports.earth.level=3;world.fuelT=1000;
        Object.assign(world.ports.moon,{level:3,materialsT:100,equipmentT:20});
        Object.assign(world.ports.phobos,{level:3,materialsT:100,equipmentT:20});
        world=dispatch(world,'earth','moon',7,'tether','equipment');
        world=dispatch(world,'earth','phobos',2,'tug','materials');
        world=advance(world,1);
        world=dispatch(world,'moon','phobos',5,'tether','materials');
        world=advance(world,1);
        world=dispatch(world,'earth','phobos',3,'tether','materials');
        let handoff=createCampaign('camera-operations','Orbital operations');
        handoff.ports.earth.level=3;
        Object.assign(handoff.ports.moon,{level:3,materialsT:50,equipmentT:12});
        handoff.fuelT=200;
        const service=addService(handoff,'moon','earth',6,'tether','materials',3650);
        const earthPickup=addService(handoff,'earth','moon',7,'tether','equipment',3650);
        const port={...handoff,ports:{...handoff.ports,phobos:{...handoff.ports.phobos,level:3}}};
        const tracked=dispatch(port,'earth','phobos',3,'tether','equipment');
        // A second manifest reaches the same port at the same instant.
        const paired=dispatch(tracked,'earth','phobos',1,'tug','materials');
        const trackedArrival=advance(paired,Math.ceil(paired.flights[0].arrival)-1-paired.day);
        const tug=dispatch(handoff,'earth','phobos',3,'tug','equipment');
        const nearArrival=advance(tug,Math.floor(tug.flights[0].arrival)-tug.day);
        const mature=validateCampaign(JSON.parse(readFileSync('tests/fixtures/campaign-v5.json','utf8')).state);
        mature.id='closeup-mirrors';mature.name='Mirror route exclusion';
        // Recreate the reported late-game workload using real scheduled services and production.
        const late=advance(mature,53201-mature.day);
        late.id='camera-playback-fixture';late.name='Orbital camera rehearsal';
        console.log(JSON.stringify({
            cargo:JSON.parse(exportCampaign(world)), mirrors:JSON.parse(exportCampaign(mature)),
            late:JSON.parse(exportCampaign(late)), handoff:JSON.parse(exportCampaign(handoff)),
            service:JSON.parse(exportCampaign(service)), nearArrival:JSON.parse(exportCampaign(nearArrival)),
            earthPickup:JSON.parse(exportCampaign(earthPickup)),trackedArrival:JSON.parse(exportCampaign(trackedArrival))
        }));
    """], cwd=ROOT, text=True, capture_output=True, check=True)
    fixtures = json.loads(prepared.stdout)
    for name, envelope in fixtures.items():
        (out / f'{name}.json').write_text(json.dumps(envelope, indent=2))

    def done(message):
        report['checks'].append(message)
        print('PASS', message, flush=True)

    def import_world(page, name='cargo'):
        page.goto(origin + '/lab/campaign/', wait_until='networkidle')
        expect(page.get_by_role('button', name='Start new network', exact=True)).to_be_enabled()
        page.locator('input[type=file]').set_input_files(str(out / f'{name}.json'))
        expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()
        manager = page.locator('.campaign-save-manager')
        if manager.get_attribute('open') is not None:
            manager.locator(':scope > summary').click()
        dismiss = page.get_by_role('button', name='Dismiss message', exact=True)
        if dismiss.count():
            dismiss.click()

    def records(page):
        return page.evaluate(RECORDS)

    def backup(page, filename):
        page.get_by_role('button', name='Your saves', exact=True).click()
        with page.expect_download() as event:
            page.get_by_role('button', name='Download backup', exact=True).click()
        path = out / filename
        event.value.save_as(path)
        page.locator('.campaign-save-manager > summary').click()
        return path.read_bytes()

    def progress(dialog):
        return dialog.get_by_role('slider', name='Departure progress', exact=True)

    def scrub(dialog, value):
        progress(dialog).evaluate("""(input, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(value));
            input.dispatchEvent(new Event('input', {bubbles: true}));
        }""", value)
        expect(progress(dialog)).to_have_value(str(value))

    def watch(page, flight=1):
        trigger = page.get_by_role('button', name=f'Explore Earth launch for flight {flight}', exact=True)
        trigger.click()
        dialog = page.get_by_role('dialog', name='Earth launch', exact=True)
        expect(dialog).to_be_visible()
        expect(dialog.locator('.departure-header')).to_contain_text(re.compile(rf'Flight {flight}\b', re.I))
        return dialog, trigger

    def sample_overview(canvas, duration_ms):
        # Record projected line, marker and vehicle positions actually issued to the
        # visible canvas. Reading back GPU pixels on each frame stalls software GPUs.
        return canvas.evaluate("""async (source, duration) => {
            const ctx = source.getContext('2d');
            const clock = document.querySelector('[data-testid="campaign-day"]');
            const commands = ['moveTo', 'lineTo', 'fillRect', 'translate', 'rotate'];
            const frames = [];
            for (const [index, command] of commands.entries()) {
                const original = ctx[command];
                ctx[command] = function(...args) {
                    const time = document.timeline.currentTime;
                    let frame = frames.at(-1);
                    if (!frame || frame.time !== time) {
                        frame = {time, day:clock.textContent, hash:2166136261};
                        frames.push(frame);
                    }
                    frame.hash = Math.imul(frame.hash ^ index, 16777619);
                    for (const value of args) {
                        frame.hash = Math.imul(frame.hash ^ Math.round(value * 100), 16777619);
                    }
                    return original.apply(this, args);
                };
            }
            try {
                await new Promise(resolve => setTimeout(resolve, duration));
            } finally {
                for (const command of commands) delete ctx[command];
            }
            const days = new Map();
            let changed = 0;
            for (const [i, frame] of frames.entries()) {
                if (!days.has(frame.day)) days.set(frame.day, new Set());
                days.get(frame.day).add(frame.hash);
                if (i && frame.hash !== frames[i-1].hash) changed++;
            }
            return {frames:frames.length, changed_frames:changed,
                distinct_frames_per_day:Object.fromEntries([...days].map(([d, poses]) => [d, poses.size]))};
        }""", duration_ms)

    def measure_paint_intervals(canvas, duration_ms):
        # Record the frames in which the map itself draws. No pixel readback or
        # forced GPU synchronization during this independent timing window.
        return canvas.evaluate("""async (source, duration) => {
            const ctx = source.getContext('2d');
            const original = ctx.drawImage, times = [];
            ctx.drawImage = function(...args) {
                const frame = document.timeline.currentTime;
                if (frame !== times.at(-1)) times.push(frame);
                return original.apply(this, args);
            };
            const start = performance.now();
            try {
                await new Promise(resolve => setTimeout(resolve, duration));
            } finally {
                delete ctx.drawImage;
            }
            const elapsed = performance.now() - start;
            const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
            const at = q => gaps.length ? +gaps[Math.floor(q * (gaps.length-1))].toFixed(1) : null;
            return {frames:times.length, elapsed_ms:Math.round(elapsed),
                frames_per_sec:+(1000 * times.length / elapsed).toFixed(1),
                median_ms:at(.5), p95_ms:at(.95)};
        }""", duration_ms)

    def verify_playback(page, key):
        overview = page.locator('.system-frame canvas')
        overview.scroll_into_view_if_needed()
        page.wait_for_load_state('networkidle')
        clock = page.get_by_test_id('campaign-day')
        before_day = clock.text_content()
        page.get_by_role('button', name='Play simulation', exact=True).click()
        overview.scroll_into_view_if_needed()
        played = sample_overview(overview, 2350)
        painting = measure_paint_intervals(overview, 2400)
        page.get_by_role('button', name='Pause simulation', exact=True).click()
        expect(page.get_by_role('button', name='Play simulation', exact=True)).to_be_visible()
        overview.scroll_into_view_if_needed()
        page.wait_for_load_state('networkidle')
        page.evaluate('() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))')
        frozen = sample_overview(overview, 420)
        report.setdefault('overview_playback', {})[key] = {'playing': played, 'paint_intervals': painting, 'paused': frozen}
        print('PACING', key, json.dumps(painting), 'GEOMETRY', json.dumps(played), flush=True)
        assert clock.text_content() != before_day, f'Campaign clock never advanced: {played}'
        assert max(played['distinct_frames_per_day'].values(), default=0) >= 3, f'No sustained movement between campaign ticks: {played}'
        assert frozen['changed_frames'] == 0, f'Paused overview still moves: {frozen}'

    def verify_default_renderer(browser):
        context = browser.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
        natural = context.new_page()
        natural.on('pageerror', lambda error: report['errors'].append(str(error)))
        try:
            natural.goto(origin + '/lab/campaign/?view=orbital&site=earth', wait_until='networkidle')
            adapter = natural.evaluate("""() => {
                const gl = document.createElement('canvas').getContext('webgl2');
                if (!gl) return null;
                const ext = gl.getExtension('WEBGL_debug_renderer_info');
                const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
                gl.getExtension('WEBGL_lose_context')?.loseContext();
                return name;
            }""")
            host = natural.locator('[aria-label="Earth orbital camera"]')
            host.scroll_into_view_if_needed()
            expect(host).to_have_attribute('data-surface', 'ready', timeout=30000)
            renderer = host.get_attribute('data-renderer')
            if not adapter or re.search('swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver', adapter, re.I):
                assert renderer == 'software', f'{adapter} unnecessarily used the GPU pipeline'
            else:
                assert renderer in {'webgl', 'software'}
            report['natural_camera_renderer'] = {'adapter': adapter, 'renderer': renderer}
            # Exercise the same public welcome entry as a first-time visitor.
            # Reduced motion initially holds the example. With regular motion
            # the full handling sequence plays without creating a campaign.
            phase = natural.locator('.orbital-slate strong')
            expect(phase).to_have_text('Payload approach')
            expect(natural.get_by_text('Example pass · no campaign loaded', exact=True)).to_be_visible()
            assert records(natural) == []
            natural.emulate_media(reduced_motion='no-preference')
            expect(phase).to_have_text('Carrying payload', timeout=15000)
            expect(host).to_have_attribute('data-framing', 'span')
            held = host.locator('canvas').screenshot()
            expect(phase).to_have_text('Payload released', timeout=15000)
            released = host.locator('canvas').screenshot()
            assert held != released
            natural.get_by_role('button', name='View tether exterior', exact=True).click()
            expect(phase).to_have_text('Earth orbit')
            expect(host).to_have_attribute('data-framing', 'span')
            natural.get_by_role('button', name='Tip camera', exact=True).click()
            expect(host).to_have_attribute('data-framing', 'mount')
            natural.get_by_role('button', name='Full tether', exact=True).click()
            expect(host).to_have_attribute('data-framing', 'span')
            expect(natural.locator('.orbital-arm-scale')).to_contain_text('950 km per arm')
            expect(host.locator('.earth-trace')).to_have_attribute('d', re.compile('^M.+L'))
            natural.get_by_role('button', name='Watch example pickup', exact=True).click()
            expect(phase).to_have_text('Payload approach')
            assert records(natural) == []
            natural.get_by_role('button', name='Follow example payload', exact=True).click()
            expect(natural.locator('.system-instruments')).to_contain_text('3 t')
            natural.get_by_role('button', name='Watch arrival', exact=True).click()
            expect(natural.get_by_role('button', name='3D camera target', exact=True)).to_have_attribute('data-value', 'phobos')
            natural.get_by_role('button', name='Fly example again', exact=True).click()
            expect(natural.locator('.system-instruments')).to_contain_text('3 t')
            natural.get_by_role('button', name='Exit example', exact=True).click()
            natural.emulate_media(reduced_motion='reduce')
            mount = natural.get_by_role('button', name='3D camera target', exact=True)
            choose_camera_option(mount,'phobos')
            stations = natural.get_by_role('region', name='Phobos station cameras')
            expect(stations.get_by_role('button', name='Handoff sequence')).to_have_attribute('aria-pressed','true')
            expect(phase).to_contain_text('Outward terminal')
            phobos = natural.get_by_role('img', name='Phobos orbital camera', exact=True)
            views = []
            for name in ('Mars orbit','Anchor profile','Outward berth','Mars-facing berth'):
                btn = stations.get_by_role('button',name=name,exact=True)
                btn.click()
                expect(btn).to_have_attribute('aria-pressed','true')
                phobos.scroll_into_view_if_needed()
                expect(phobos).to_have_attribute('data-surface','ready')
                natural.wait_for_timeout(300)
                frame = camera_frame(phobos.locator('canvas'),str(out / 'phobos-marsward-cold.png') if name=='Mars-facing berth' else None)
                views.append(frame)
                if name=='Mars-facing berth':
                    terrain = exterior_terrain(natural, frame, (.04,.56,.20,.09))
                    print('MARSWARD', terrain, flush=True)
                    assert terrain['red'] > 100 and terrain['red'] > 1.3*terrain['green'] and terrain['contrast'] > 3, terrain
                    report['marsward_terrain'] = terrain
            assert len(set(views)) == len(views), 'Phobos station controls show identical imagery'
            assert records(natural) == []
            report['welcome_camera'] = 'Opening the camera shows capture, carry and release with no saved network.'

        finally:
            context.close()

    def verify_orbital_camera(browser, graphics, width, height):
        context = browser.new_context(viewport={'width': width, 'height': height}, reduced_motion='no-preference')
        context.add_init_script(CAMERA_PROBE)
        if graphics == 'webgl':
            # Exercise the real GPU pipeline on CI's software GL implementation.
            # Only the reported adapter name changes; all draw calls remain real.
            context.add_init_script("""const original = WebGL2RenderingContext.prototype.getParameter;
                WebGL2RenderingContext.prototype.getParameter = function(p) {
                    return p === 0x9246 ? 'Browser test GPU' : original.call(this, p);
                };""")
        else:
            context.add_init_script("""const original = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
                    return String(kind).includes('webgl') ? null : original.call(this, kind, ...args);
                };""")
        camera = context.new_page()
        textures_loaded = set()
        context.on('response', lambda response: textures_loaded.add(response.url.rsplit('/',1)[-1]) if response.ok else None)
        camera.on('pageerror', lambda error: report['errors'].append(str(error)))
        camera.on('console', lambda msg: report['errors'].append(msg.text) if 'Shader Error' in msg.text else None)
        target = camera.get_by_role('button', name='3D camera target', exact=True)
        try:
            if graphics == 'webgl':
                import_world(camera, 'late')
                fleet = records(camera)[0]['state']
                assert fleet['day'] == 53201 and len(fleet['flights']) >= 25 and fleet['solar']['deployedT'] >= 90000
            else:
                camera.goto(origin + '/lab/campaign/', wait_until='networkidle')
                camera.get_by_role('button', name='Start new network', exact=True).click()
                expect(camera.get_by_text('Saved in this browser', exact=True)).to_be_visible()
                fleet = records(camera)[0]['state']
                assert fleet['flights'] == [] and fleet['solar']['deployedT'] == 0
            camera.get_by_role('button', name='3D system', exact=True).click()
            if graphics == 'webgl':
                verify_playback(camera, 'late-network-1-day-per-sec')
                camera.get_by_label('Simulation speed', exact=True).select_option('30')
                verify_playback(camera, 'late-network-30-days-per-sec')
            else:
                # The only active equipment in a new save is the Earth skyhook.
                choose_camera_option(target, 'earth')
                verify_playback(camera, 'earth-skyhook-only')
                choose_camera_option(target, 'system')
            expect(camera.get_by_text('Saved in this browser', exact=True)).to_be_visible()
            before = records(camera)
            tab = camera.get_by_role('button', name='Orbital camera', exact=True)
            if graphics=='software':
                # Reproduce a phone with only the switch visible at the fold.
                tab.evaluate("el=>el.scrollIntoView({block:'end',behavior:'instant'})")
            tab.click()
            expect(tab).to_have_attribute('aria-pressed', 'true')
            expect(target).to_have_attribute('data-value', 'earth')

            def surface(container, site, renderer):
                host = container.locator(f'[aria-label="{site} orbital camera"][data-renderer]')
                expect(host).to_have_attribute('data-renderer', renderer, timeout=30000)
                expect(host).to_have_attribute('data-surface', 'ready', timeout=30000)
                return host

            earth = surface(camera, 'Earth', graphics)
            expect(earth).to_be_in_viewport()
            earth.locator('canvas').screenshot(path=str(out / f'orbital-earth-{graphics}-{width}.png'))
            camera.get_by_role('button', name='Expand', exact=True).click()
            dialog = camera.get_by_role('dialog', name='Expanded orbital camera', exact=True)
            earth = surface(dialog, 'Earth', graphics)
            canvas = earth.locator('canvas')
            # The dialog can reach fullscreen one frame before the camera
            # allocates its new drawing buffer, including on an idle network.
            camera.wait_for_function("""canvas =>
                Math.abs(canvas.clientWidth - innerWidth) <= 1 &&
                Math.abs(canvas.clientHeight - innerHeight) <= 1 &&
                canvas.width >= .95 * canvas.clientWidth &&
                canvas.height >= .95 * canvas.clientHeight
            """, arg=canvas.element_handle(), timeout=5000)
            size = canvas.evaluate('e => ({w:e.width,h:e.height,displayW:e.clientWidth,displayH:e.clientHeight})')
            assert size['w'] >= .95 * size['displayW'] and size['h'] >= .95 * size['displayH'], size
            assert abs(size['displayW'] - width) <= 1 and abs(size['displayH'] - height) <= 1, size
            report.setdefault('expanded_camera_pixels', {})[graphics] = size
            earth.focus()
            base = canvas.screenshot(path=str(out / f'orbital-earth-{graphics}-expanded.png'))
            earth.press('ArrowRight')
            assert canvas.screenshot() != base, 'Camera failed to respond to a keyboard pan'
            dialog.get_by_role('button', name='Reset angle', exact=True).click()
            speed = dialog.get_by_role('button', name='Rotor speed', exact=True)
            expect(speed).to_have_attribute('data-value', '24')
            choose_camera_option(speed, '1')
            expect(speed).to_have_attribute('data-value', '1')
            choose_camera_option(speed, '24')
            first = canvas.screenshot()
            dialog.get_by_role('button', name='Play camera', exact=True).click()
            pause = dialog.get_by_role('button', name='Pause camera', exact=True)
            expect(pause).to_be_visible()
            camera.wait_for_timeout(2600)
            pause.click()
            expect(dialog.get_by_role('button', name='Play camera', exact=True)).to_be_visible()
            wait_for_earth_still(camera)
            still = canvas.screenshot()
            frozen_paints = camera.evaluate('window.cameraProbe.orbital')
            swing = backdrop_motion(camera, first, still)
            assert swing['changed'] > .10 and swing['mean'] > 3, f'Earth horizon barely moves at viewing speed: {swing}'
            camera.wait_for_timeout(200)
            assert canvas.screenshot() == still, 'Paused orbital preview still moves'
            assert camera.evaluate('window.cameraProbe.orbital') == frozen_paints, 'Paused orbital camera kept painting'
            initial_contexts = camera.evaluate('window.cameraProbe.glCreated')
            choose_camera_option(target, 'phobos')
            phobos = surface(dialog, 'Phobos', graphics)
            photo = phobos.locator('canvas').screenshot(path=str(out / f'orbital-phobos-{graphics}-{width}.png'))
            expect(speed).to_have_count(0)
            assert photo != still, 'Earth and Phobos should have different surfaces'
            if fleet['ports']['phobos']['level']:
                expect(dialog.get_by_role('button',name='Mars orbit',exact=True)).to_have_attribute('aria-pressed','true')
                dialog.get_by_role('button', name='Play camera', exact=True).click()
                camera.wait_for_timeout(1450)
                dialog.get_by_role('button', name='Pause camera', exact=True).click()
                moved=phobos.locator('canvas').screenshot()
                assert moved!=photo, 'The Mars orbit view must move on playback'
                camera.wait_for_timeout(200)
                assert moved==phobos.locator('canvas').screenshot(), 'Mars orbit continued after pause'
                dialog.get_by_role('button',name='Anchor profile',exact=True).click()
                camera.wait_for_timeout(250)
                photo=phobos.locator('canvas').screenshot()
            # Verify the separate body-fixed profile still shows illuminated rock.
            landscape = check_phobos_landscape(camera.screenshot(), camera, width, height, bool(fleet['ports']['phobos']['level']))
            report.setdefault('phobos_landscape', {})[graphics] = landscape
            dialog.get_by_role('button', name='Play camera', exact=True).click()
            camera.wait_for_timeout(1300)
            dialog.get_by_role('button', name='Pause camera', exact=True).click()
            fixed = backdrop_motion(camera, photo, phobos.locator('canvas').screenshot())
            assert fixed['changed'] < .025 and fixed['mean'] < 1, f'Phobos turns relative to the anchor: {fixed}'
            report.setdefault('orbital_motion', {})[graphics] = {'earth': swing, 'phobos': fixed}
            assert not dialog.evaluate('e => e.scrollWidth > e.clientWidth+1')
            assert not camera.evaluate('document.documentElement.scrollWidth > innerWidth+1')
            if graphics == 'webgl':
                assert initial_contexts > 0
                assert camera.evaluate('window.cameraProbe.glCreated') == initial_contexts
                phobos.locator('canvas').evaluate("""canvas => canvas.dispatchEvent(
                    new Event('webglcontextlost', {cancelable: true}))""")
                surface(dialog, 'Phobos', 'software')
            camera.keyboard.press('Escape')
            expect(dialog).not_to_be_visible()
            expect(target).to_have_attribute('data-value', 'phobos')
            if graphics == 'webgl':
                camera.get_by_role('button', name='Route map', exact=True).click()
                camera.wait_for_function('window.cameraProbe.workers === 0 && window.cameraProbe.glLive === 0')
                camera.get_by_role('button', name='Orbital camera', exact=True).click()
                surface(camera, 'Phobos', graphics)
                expect(target).to_have_attribute('data-value', 'phobos')
                camera.get_by_role('button', name='Route map', exact=True).click()
                camera.wait_for_function('window.cameraProbe.workers === 0 && window.cameraProbe.glLive === 0')
                camera.get_by_role('button', name='Orbital camera', exact=True).click()
                surface(camera, 'Phobos', graphics)
            assert records(camera) == before, 'Camera controls or the local preview wrote to the campaign'

            camera.get_by_role('button', name='Play simulation', exact=True).click()
            expect(camera.get_by_role('button', name='Pause camera', exact=True)).to_be_visible()
            camera.get_by_role('button', name='Pause simulation', exact=True).click()
            expect(camera.get_by_role('button', name='Play camera', exact=True)).to_be_visible()
            if graphics == 'software':
                camera.emulate_media(reduced_motion='reduce')
                camera.get_by_role('button', name='Play simulation', exact=True).click()
                expect(camera.get_by_role('button', name='Play camera', exact=True)).to_be_visible()
                camera.get_by_role('button', name='Pause simulation', exact=True).click()
                choose_camera_option(target, 'earth')
                view = surface(camera, 'Earth', graphics).locator('canvas')
                camera.get_by_role('button', name='Play camera', exact=True).click()
                first = view.screenshot()
                camera.wait_for_timeout(380)
                assert first != view.screenshot(), 'Explicit camera playback did not work under reduced motion'
                camera.get_by_role('button', name='Pause camera', exact=True).click()

            # Start from a commissioned, paused campaign on either renderer.
            # The close-ups should immediately show the native surface and
            # respond to the rotor, including on phone-sized fallback cameras.
            if graphics == 'software':
                camera.emulate_media(reduced_motion='no-preference')
                import_world(camera,'late')
                tab.click()
            captured = {}
            for site in ('moon','mercury','ceres'):
                choose_camera_option(target, site)
                exterior = surface(camera, site.title(), graphics).locator('canvas')
                exterior.scroll_into_view_if_needed()
                # Surface readiness includes texture decode. Give the worker
                # its first paint before taking the stationary reference.
                camera.wait_for_timeout(500)
                first = camera_frame(exterior, str(out / f'orbital-{site}-{graphics}.png'))
                terrain = exterior_terrain(camera, first)
                camera.get_by_role('button', name='Play camera', exact=True).click()
                exterior.scroll_into_view_if_needed()
                camera.wait_for_timeout(1400)
                camera.get_by_role('button', name='Pause camera', exact=True).click()
                camera.wait_for_timeout(250)
                last = camera_frame(exterior)
                motion = backdrop_motion(camera, first, last)
                captured[site] = {'surface':terrain, 'motion':motion}
                print('OUTPOST', site, graphics, terrain, motion, flush=True)
                assert site+'-orbit.webp' in textures_loaded, (site,graphics,textures_loaded)
                assert terrain['illuminated'] > .08 and terrain['contrast'] > 7, (site, graphics, terrain)
                assert motion['changed'] > .04 and motion['mean'] > 1, (site, graphics, motion)
            report.setdefault('outpost_motion',{})[graphics] = captured
        except Exception:
            camera.screenshot(path=str(out / f'orbital-{graphics}-failure.png'))
            raise
        finally:
            context.close()

    def capture(page, dialog, name):
        assert not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), 'Page overflows horizontally'
        assert not dialog.evaluate('element => element.scrollWidth > element.clientWidth + 1'), 'Departure dialog overflows horizontally'
        box = dialog.bounding_box()
        assert box and box['x'] >= -1 and box['x'] + box['width'] <= page.viewport_size['width'] + 1
        page.screenshot(path=str(out / name))

    try:
        with sync_playwright() as p:
            options = {'headless': True}
            if args.executable:
                options['executable_path'] = args.executable
            else:
                options['channel'] = 'chromium'
            browser = p.chromium.launch(**options)
            report['browser'] = browser.version
            context = browser.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
            page = context.new_page()
            page.set_default_timeout(20000)
            page.on('pageerror', lambda error: report['errors'].append(str(error)))
            scene_requests = []
            page.on('request', lambda request: scene_requests.append(request.url) if 'DepartureScene' in request.url else None)
            detail_requests = []
            page.on('request', lambda request: detail_requests.append(request.url) if '/textures/earth-launch-atlantic.webp' in request.url else None)
            try:
                if args.switching_only or not args.operations_only:
                    verify_camera_switching(browser, import_world, records, report)
                    done('Camera mount changes stay in-page and pause drawing when hidden, idle, or choosing a view')
                    if args.switching_only:
                        assert not report['errors'], report['errors']
                        report['status'] = 'passed'
                        return
                verify_live_traffic(browser, import_world, records, out, report)
                done('Real manual, scheduled and arriving freight drives the orbital camera, including complete transfers inside one fast campaign tick')
                verify_pickup_and_tracking(browser, import_world, records, out, report)
                done('The pinned Earth camera shows a real pickup and a tracked Phobos delivery continues at the correct terminal')
                if args.operations_only:
                    assert not report['errors'], report['errors']
                    report['status'] = 'passed'
                    return
                verify_default_renderer(browser)
                for graphics, width, height in [('webgl', 1440, 960), ('software', 390, 844)]:
                    verify_orbital_camera(browser, graphics, width, height)
                done('Late-game flights and the Earth skyhook move between campaign ticks, freeze on pause, and the orbital camera works at desktop and phone sizes with and without WebGL')
                if args.orbital_only:
                    assert not report['errors'], report['errors']
                    report['status'] = 'passed'
                    return
                # The inner-system camera reads an established campaign, including its
                # existing mirror deployments. Camera operation cannot write a save.
                observatory = browser.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
                sky = observatory.new_page()
                sky.on('pageerror', lambda error: report['errors'].append(str(error)))
                import_world(sky, 'mirrors')
                sky_before = records(sky)
                fleet = sky_before[0]['state']
                sky.get_by_role('button', name='3D system', exact=True).click()
                target = sky.get_by_role('button', name='3D camera target', exact=True)
                camera_canvas = sky.locator('.system-frame canvas')
                choose_camera_option(target, 'ceres')
                expect(camera_canvas).to_have_accessible_name(re.compile('^Ceres in 3D'))
                expect(sky.locator('.system-instruments')).to_contain_text('Tether capacity')
                choose_camera_option(target, 'swarm')
                expect(sky.locator('.system-instruments')).to_contain_text(f"{fleet['solar']['deployedT']:,} t")
                batch = fleet['solar']['deployments'][0]
                choose_camera_option(target, 'mirror-' + str(batch['id']))
                expect(sky.locator('.system-instruments')).to_contain_text('Mirrors')
                sky.get_by_role('button', name='Expand', exact=True).click()
                sky_dialog = sky.get_by_role('dialog', name='Expanded 3D system')
                expect(sky_dialog).to_be_visible()
                sky_dialog.locator('canvas').press('ArrowRight')
                sky_dialog.get_by_role('button', name='Zoom in', exact=True).click()
                sky.keyboard.press('Escape')
                expect(sky_dialog).not_to_be_visible()
                sky.set_viewport_size({'width': 320, 'height': 800})
                expect(target).to_have_attribute('data-value', 'mirror-' + str(batch['id']))
                assert not sky.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                choose_camera_option(target, 'system')
                sky.locator('.system-view').screenshot(path=str(out / 'network-3d-mobile.png'))
                sky.get_by_role('button', name='Route map', exact=True).click()
                expect(sky.locator('.map-flight.tracked')).to_have_attribute('data-traffic-id', 'mirror-' + str(batch['id']))
                assert records(sky) == sky_before
                observatory.close()
                done('3D network uses the saved outposts, solar swarm and tracked mirror flight at desktop and phone sizes without changing campaign records')

                import_world(page)
                initial = records(page)
                initial_backup = backup(page, 'before-closeup.json')
                expect(page.get_by_role('button', name='Explore Earth launch for flight 1', exact=True)).to_be_visible()
                expect(page.get_by_role('button', name='Explore Earth launch for flight 4', exact=True)).to_be_visible()
                for flight in [2, 3]:
                    expect(page.locator(f'.flight-row[data-traffic-id="cargo-{flight}"]')).to_be_visible()
                    expect(page.get_by_role('button', name=f'Explore Earth launch for flight {flight}', exact=True)).to_have_count(0)
                expect(page.get_by_role('dialog', name='Earth launch', exact=True)).to_have_count(0)
                assert not scene_requests, 'The optional 3D departure bundle loaded before opening a replay'
                assert not detail_requests, 'Regional launch imagery loaded before opening the viewer'
                assert records(page) == initial
                expect(page.get_by_role('button', name='Explore Moon launch for flight 3', exact=True)).to_be_visible()
                done('Earth and Moon tether cargo offer their own departure views; tug traffic does not')

                dialog, trigger = watch(page)
                expect(dialog).to_contain_text('Earth')
                expect(dialog).to_contain_text('Moon')
                expect(dialog).to_contain_text('7 t')
                expect(dialog).to_contain_text('In transit')
                expect(dialog.locator('[data-renderer="webgl"]')).to_be_visible(timeout=30000)
                expect(dialog.locator('[data-earth-detail]')).to_have_attribute('data-earth-detail', 'ready', timeout=30000)
                assert scene_requests, 'Departure replay did not load its optional scene bundle'
                pause = dialog.get_by_role('button', name='Pause close-up', exact=True)
                expect(pause).to_be_visible()
                pause.click()
                expect(dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                dialog.locator('.departure-stage').focus()
                page.keyboard.press('Space')
                expect(dialog.get_by_role('button', name='Pause close-up', exact=True)).to_be_visible()
                page.keyboard.press('Space')
                expect(dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                expect(dialog.locator('.departure-footer')).to_contain_text('Simulation paused')
                assert records(page) == initial, 'Space inside the replay started or changed the paused game'
                for phase in ['Climb', 'Rendezvous', 'Lift', 'Release']:
                    dialog.get_by_role('button', name=phase, exact=True).click()
                    expect(dialog).to_have_attribute('data-phase', phase.lower())
                    expect(dialog.locator('.departure-telemetry')).to_contain_text('km/s')
                    if phase == 'Rendezvous':
                        expect(dialog.locator('.departure-telemetry')).to_contain_text('150 km')
                        expect(dialog.locator('.departure-telemetry')).to_contain_text('4.5 km/s')
                    if phase == 'Lift':
                        expect(dialog.locator('.departure-telemetry')).to_contain_text('Returning')
                    expect(dialog.get_by_role('button', name=phase, exact=True)).to_have_attribute('aria-pressed', 'true')
                    assert records(page) == initial, f'{phase} changed the campaign save'
                    capture(page, dialog, f'{phase.lower()}-1440.png')
                for value in [0, 270, 500, 880, 1000]:
                    scrub(dialog, value)
                    assert records(page) == initial, f'Scrubbing to {value} changed the campaign save'
                replay = dialog.get_by_role('button', name='Replay close-up', exact=True)
                expect(replay).to_be_visible()
                replay.click()
                page.wait_for_function("""() => {
                    const input=document.querySelector('dialog input[aria-label="Departure progress"]');
                    return input && Number(input.value)>0;
                }""", polling=100)
                dialog.get_by_role('button', name='Pause close-up', exact=True).click()
                assert records(page) == initial
                done('WebGL replay, aircraft climb, rendezvous, lift and release, scrubbing and replay controls leave the entire saved record and checkpoints unchanged')

                for width, height in [(1440, 1000), (390, 844), (320, 740)]:
                    page.set_viewport_size({'width': width, 'height': height})
                    dialog.get_by_role('button', name='Rendezvous', exact=True).click()
                    capture(page, dialog, f'capture-{width}.png')
                    expect(dialog.get_by_role('button', name='Close departure', exact=True)).to_be_visible()
                    expect(progress(dialog)).to_be_visible()
                page.set_viewport_size({'width': 1440, 'height': 1000})
                dialog.locator('canvas').evaluate("canvas => canvas.dispatchEvent(new Event('webglcontextlost', {cancelable: true}))")
                expect(dialog.locator('[data-renderer="diagram"]')).to_be_visible()
                assert records(page) == initial
                dialog.get_by_role('button', name='Close departure', exact=True).focus()
                report['focus_cycle'] = []
                for _ in range(14):
                    page.keyboard.press('Tab')
                    focus = page.evaluate("""() => ({
                        tag:document.activeElement.tagName, id:document.activeElement.id,
                        label:document.activeElement.getAttribute('aria-label'),
                        text:document.activeElement.textContent.slice(0,80), hasFocus:document.hasFocus(),
                        inDialog:document.querySelector('dialog').contains(document.activeElement)
                    })""")
                    report['focus_cycle'].append(focus)
                    # Native modal dialogs permit visiting browser chrome. They
                    # must not let Tab reach an underlying page control.
                    assert focus['inDialog'] or (not focus['hasFocus'] and focus['tag'] == 'BODY'), f'Focus escaped to the underlying page: {focus}'
                page.keyboard.press('Escape')
                expect(dialog).not_to_be_visible()
                expect(trigger).to_be_focused()
                assert records(page) == initial
                assert backup(page, 'after-closeup.json') == initial_backup, 'Viewing changed the exported campaign JSON'
                done('desktop and narrow-phone views fit; modal excludes background controls, Escape restores focus, and exported saves remain byte-identical')

                # A true game tick must continue while its separate close-up clock is paused.
                page.get_by_label('Simulation speed', exact=True).select_option('30')
                page.get_by_role('button', name='Play simulation', exact=True).click()
                dialog, _ = watch(page)
                dialog.locator('.departure-stage').focus()
                page.keyboard.press('Space')
                expect(dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                frozen_visual = progress(dialog).input_value()
                expect(dialog).to_contain_text('Delivered', timeout=15000)
                assert progress(dialog).input_value() == frozen_visual, 'Game ticks advanced the paused close-up clock'
                advanced = records(page)[0]['state']
                assert advanced['day'] > initial[0]['state']['day']
                assert all(flight['id'] != 1 for flight in advanced['flights'])
                assert advanced['ports']['moon']['equipmentT'] == initial[0]['state']['ports']['moon']['equipmentT'] + 7
                expect(dialog.locator('.departure-header')).to_contain_text(re.compile(r'Flight 1\b', re.I))
                expect(dialog).to_contain_text('7 t')
                dialog.get_by_role('button', name='Back to network', exact=True).click()
                expect(page.locator('#lab-content')).to_be_focused()
                page.get_by_role('button', name='Pause simulation', exact=True).click()
                expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()
                done('Space controls the close-up without pausing the game; real arrival updates live status while the departure snapshot remains intact')

                fallback_context = browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
                fallback_context.add_init_script("""(() => {
                    const original=HTMLCanvasElement.prototype.getContext;
                    HTMLCanvasElement.prototype.getContext=function(kind,...args) {
                        if (String(kind).includes('webgl')) return null;
                        return original.call(this,kind,...args);
                    };
                })();""")
                fallback = fallback_context.new_page()
                fallback.set_default_timeout(20000)
                fallback.on('pageerror', lambda error: report['errors'].append(str(error)))
                import_world(fallback)
                unchanged = records(fallback)
                fallback_dialog, fallback_trigger = watch(fallback)
                expect(fallback_dialog.locator('[data-renderer="diagram"]')).to_be_visible(timeout=30000)
                expect(fallback_dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                reduced_start = progress(fallback_dialog).input_value()
                fallback.wait_for_timeout(300)
                assert progress(fallback_dialog).input_value() == reduced_start
                fallback_dialog.get_by_role('button', name='Rendezvous', exact=True).click()
                capture(fallback, fallback_dialog, 'fallback-capture-390.png')
                fixed = progress(fallback_dialog).input_value()
                fallback.wait_for_timeout(300)
                assert progress(fallback_dialog).input_value() == fixed
                assert records(fallback) == unchanged
                fallback.keyboard.press('Escape')
                expect(fallback_trigger).to_be_focused()
                assert records(fallback) == unchanged
                done('reduced motion opens paused; WebGL failure keeps a usable diagram and keyboard controls without changing saves')
                fallback_context.close()

                lunar_context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
                lunar = lunar_context.new_page()
                lunar.on('pageerror', lambda error: report['errors'].append(str(error)))
                lunar_scene_requests = []
                lunar.on('request', lambda r: lunar_scene_requests.append(r.url) if 'LunarDepartureScene' in r.url else None)
                import_world(lunar)
                lunar_before = records(lunar)
                assert not lunar_scene_requests, 'Lunar scene loaded before opening the viewer'
                lunar_trigger = lunar.get_by_role('button', name='Explore Moon launch for flight 3', exact=True)
                lunar_trigger.click()
                moon = lunar.get_by_role('dialog', name='Moon launch', exact=True)
                expect(moon).to_contain_text('Phobos')
                expect(moon).to_contain_text('5 t')
                expect(moon).to_contain_text('In transit')
                expect(moon.locator('[data-renderer="webgl"]')).to_be_visible(timeout=30000)
                expect(moon.locator('[data-moon-texture]')).to_have_attribute('data-moon-texture', 'ready', timeout=30000)
                expect(moon.locator('[data-moon-ground]')).to_have_attribute('data-moon-ground', 'ready', timeout=30000)
                assert lunar_scene_requests
                for phase in ['Load', 'Accelerate', 'Coast', 'Capture', 'Swing', 'Release']:
                    moon.get_by_role('button', name=phase, exact=True).click()
                    expect(moon).to_have_attribute('data-phase', phase.lower())
                    if phase == 'Capture':
                        expect(moon.locator('.departure-telemetry')).to_contain_text('50 km')
                        expect(moon.locator('.departure-telemetry')).to_contain_text('0.9 km/s')
                    capture(lunar, moon, f'moon-{phase.lower()}-1440.png')
                for value in [0, 235, 460, 690, 950, 1000]:
                    scrub(moon, value)
                scrub(moon, 259)
                expect(moon.locator('.departure-telemetry')).to_contain_text('Sled braking')
                capture(lunar, moon, 'moon-separation-1440.png')
                scrub(moon, 290)
                expect(moon.locator('.departure-telemetry')).to_contain_text('Sled parked')
                capture(lunar, moon, 'moon-runout-1440.png')
                moon.get_by_role('button', name='Coast', exact=True).click()
                expect(moon.locator('.departure-telemetry')).to_contain_text('Sled parked')
                assert records(lunar) == lunar_before
                for width, height in [(390, 844), (320, 740)]:
                    lunar.set_viewport_size({'width': width, 'height': height})
                    moon.get_by_role('button', name='Accelerate', exact=True).click()
                    capture(lunar, moon, f'moon-accelerate-{width}.png')
                    moon.get_by_role('button', name='Capture', exact=True).click()
                    capture(lunar, moon, f'moon-capture-{width}.png')
                    assert moon.get_by_role('button', name='Accelerate', exact=True).bounding_box()['height'] >= 44
                lunar.set_viewport_size({'width': 1440, 'height': 1000})
                moon.locator('canvas').evaluate("c => c.dispatchEvent(new Event('webglcontextlost', {cancelable:true}))")
                expect(moon.locator('[data-renderer="diagram"]')).to_be_visible()
                capture(lunar, moon, 'moon-context-loss-1440.png')
                lunar.keyboard.press('Escape')
                expect(lunar_trigger).to_be_focused()
                assert records(lunar) == lunar_before
                done('Moon cargo keeps its real manifest; six phases, phone layout, lazy texture and context-loss fallback leave saves unchanged')

                # An always-available concept entry lets existing worlds try it
                # without manufacturing a new Moon shipment or resetting saves.
                lunar.get_by_role('button', name='Explore Moon launch', exact=True).click()
                concept = lunar.get_by_role('dialog', name='Moon launch', exact=True)
                expect(concept).to_have_attribute('data-mode', 'concept')
                expect(concept).to_contain_text('sends no cargo')
                expect(concept.locator('.departure-manifest')).not_to_contain_text('5 t')
                expect(concept.locator('.departure-footer')).not_to_contain_text('Arrives')
                expect(concept.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                lunar.keyboard.press('Escape')
                assert records(lunar) == lunar_before
                lunar.get_by_label('Simulation speed', exact=True).select_option('30')
                lunar.get_by_role('button', name='Play simulation', exact=True).click()
                lunar_trigger.click()
                moon = lunar.get_by_role('dialog', name='Moon launch', exact=True)
                expect(moon.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                frozen = progress(moon).input_value()
                expect(moon.locator('.departure-live')).to_have_text('Delivered', timeout=25000)
                assert progress(moon).input_value() == frozen
                delivered = records(lunar)[0]['state']
                assert not any(f['id'] == 3 for f in delivered['flights'])
                expected_material = lunar_before[0]['state']['ports']['phobos']['materialsT'] + sum(f['cargoT'] for f in lunar_before[0]['state']['flights'] if f['to'] == 'phobos' and f['kind'] == 'materials' and f['arrival'] <= delivered['day'])
                assert delivered['ports']['phobos']['materialsT'] == expected_material
                expect(moon.locator('.departure-header')).to_contain_text('Flight 3')
                moon.get_by_role('button', name='Back to network', exact=True).click()
                lunar.get_by_role('button', name='Pause simulation', exact=True).click()
                expect(lunar.locator('#lab-content')).not_to_contain_text('Not saved')
                done('Moon concept invents no shipment; the paused Moon viewer allows game ticks and real cargo arrival while preserving its opening manifest')
                lunar_context.close()

                moon_fallback_context = browser.new_context(viewport={'width': 320, 'height': 740}, reduced_motion='reduce')
                moon_fallback_context.add_init_script("""(() => {
                    const original=HTMLCanvasElement.prototype.getContext;
                    HTMLCanvasElement.prototype.getContext=function(kind,...args) {
                        return String(kind).includes('webgl') ? null : original.call(this,kind,...args);
                    };
                })();""")
                moon_fallback = moon_fallback_context.new_page()
                moon_fallback.on('pageerror', lambda error: report['errors'].append(str(error)))
                import_world(moon_fallback)
                moon_fallback_before = records(moon_fallback)
                moon_fallback.get_by_role('button', name='Explore Moon launch', exact=True).click()
                moon_diagram = moon_fallback.get_by_role('dialog', name='Moon launch', exact=True)
                expect(moon_diagram.locator('[data-renderer="diagram"]')).to_be_visible(timeout=30000)
                expect(moon_diagram.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                for phase in ['Load', 'Accelerate', 'Coast', 'Capture', 'Swing', 'Release']:
                    moon_diagram.get_by_role('button', name=phase, exact=True).click()
                    expect(moon_diagram).to_have_attribute('data-phase', phase.lower())
                capture(moon_fallback, moon_diagram, 'moon-fallback-320.png')
                assert records(moon_fallback) == moon_fallback_before
                moon_fallback.keyboard.press('Escape')
                expect(moon_fallback.get_by_role('button', name='Explore Moon launch', exact=True)).to_be_focused()
                done('Moon reduced-motion and WebGL constructor failure retain all phase controls, phone layout and saved state')
                moon_fallback_context.close()

                # Regional imagery must repaint a paused frame, and a failed
                # optional request must keep the globally mapped Moon usable.
                ground_context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
                ground = ground_context.new_page()
                ground.on('pageerror', lambda e: report['errors'].append(str(e)))
                held = []
                ground.route('**/textures/moon-launch-hadley.webp', lambda route: held.append(route))
                import_world(ground)
                ground_before = records(ground)
                ground.get_by_role('button', name='Explore Moon launch', exact=True).click()
                ground_dialog = ground.get_by_role('dialog', name='Moon launch', exact=True)
                expect(ground_dialog.locator('[data-renderer="webgl"]')).to_be_visible(timeout=30000)
                expect(ground_dialog.locator('[data-moon-texture]')).to_have_attribute('data-moon-texture', 'ready', timeout=30000)
                expect(ground_dialog.locator('[data-moon-ground]')).to_have_attribute('data-moon-ground', 'loading')
                assert len(held) == 1
                fixed = progress(ground_dialog).input_value()
                before_pixels = ground_dialog.locator('canvas').screenshot()
                held[0].fulfill(path=str(ROOT / 'public/textures/moon-launch-hadley.webp'), content_type='image/webp')
                expect(ground_dialog.locator('[data-moon-ground]')).to_have_attribute('data-moon-ground', 'ready')
                assert ground_dialog.locator('canvas').screenshot() != before_pixels, 'Lunar ground did not repaint the paused frame'
                assert progress(ground_dialog).input_value() == fixed
                assert records(ground) == ground_before
                ground.keyboard.press('Escape')
                ground_context.close()
                failed_context = browser.new_context(viewport={'width': 320, 'height': 740}, reduced_motion='reduce')
                failed_ground = failed_context.new_page()
                failed_ground.on('pageerror', lambda e: report['errors'].append(str(e)))
                failed_ground.route('**/textures/moon-launch-hadley.webp', lambda route: route.abort())
                import_world(failed_ground)
                failed_before = records(failed_ground)
                failed_ground.get_by_role('button', name='Explore Moon launch', exact=True).click()
                failed_dialog = failed_ground.get_by_role('dialog', name='Moon launch', exact=True)
                expect(failed_dialog.locator('[data-moon-ground]')).to_have_attribute('data-moon-ground', 'unavailable', timeout=30000)
                expect(failed_dialog.locator('[data-moon-texture]')).to_have_attribute('data-moon-texture', 'ready', timeout=30000)
                expect(failed_dialog.locator('[data-renderer="webgl"]')).to_be_visible()
                failed_dialog.get_by_role('button', name='Accelerate', exact=True).click()
                capture(failed_ground, failed_dialog, 'moon-ground-unavailable-320.png')
                assert records(failed_ground) == failed_before
                failed_ground.keyboard.press('Escape')
                failed_context.close()
                done('native lunar imagery repaints a paused frame; failure retains the mapped globe, controls and unchanged saves')

                mirror_context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
                mirror_page = mirror_context.new_page()
                mirror_page.on('pageerror', lambda error: report['errors'].append(str(error)))
                import_world(mirror_page, 'mirrors')
                mirror_before = records(mirror_page)
                mirror_rows = mirror_page.locator('.flight-row[data-kind="mirrors"]')
                assert mirror_rows.count() > 0
                expect(mirror_rows.get_by_role('button', name='Earth launch', exact=False)).to_have_count(0)
                mirror_id = fixtures['mirrors']['state']['solar']['deployments'][0]['id']
                mirror_page.get_by_role('button', name=f'Track mirror launch {mirror_id}', exact=True).click()
                expect(mirror_page.get_by_role('dialog', name='Earth launch', exact=True)).to_have_count(0)
                assert records(mirror_page) == mirror_before
                done('solar mirror traffic retains its own tracking and never presents an Earth cargo capture')
                mirror_context.close()

                demo_context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce', accept_downloads=True)
                demo = demo_context.new_page()
                demo.set_default_timeout(20000)
                demo.on('pageerror', lambda error: report['errors'].append(str(error)))
                demo.goto(origin + '/lab/campaign/', wait_until='networkidle')
                demo.get_by_label('Name your network', exact=True).fill('Departure demo')
                demo.get_by_role('button', name='Start new network', exact=True).click()
                expect(demo.get_by_text('Saved in this browser', exact=True)).to_be_visible()

                def demonstration(label):
                    before = records(demo)
                    exported = backup(demo, f'{label}-before.json')
                    entry = demo.get_by_role('button', name='Explore Earth launch', exact=True)
                    expect(entry).to_be_enabled()
                    expect(demo.locator('.map-actions')).to_contain_text('Explore Earth launch')
                    for width, height in [(1440, 1000), (320, 740)]:
                        demo.set_viewport_size({'width': width, 'height': height})
                        entry.scroll_into_view_if_needed()
                        assert not demo.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                        demo.locator('.map-actions').screenshot(path=str(out / f'{label}-entry-{width}.png'))
                        entry.click()
                        concept = demo.get_by_role('dialog', name='Earth launch', exact=True)
                        expect(concept).to_be_visible()
                        expect(concept).to_contain_text('Concept demonstration')
                        expect(concept).to_contain_text('sends no cargo')
                        expect(concept.locator('.departure-header')).to_contain_text(re.compile('HASTOL-INSPIRED CONCEPT', re.I))
                        text = concept.inner_text()
                        assert not re.search(r'\bFlight\s*#?\s*\d', text, re.I), 'The demo invented a shipment identity'
                        assert not re.search(r'\b\d+(?:[.,]\d+)*\s*t\b', text), 'The demo invented a cargo mass'
                        assert not re.search(r'\b(?:Arrives|Arrival|Delivered|In transit)\b', text, re.I), 'The demo claims a shipment timeline'
                        expect(concept.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                        concept.get_by_role('button', name='Rendezvous', exact=True).click()
                        capture(demo, concept, f'{label}-capture-{width}.png')
                        scrub(concept, 880)
                        assert records(demo) == before, 'Viewing or scrubbing the concept demo changed saved state'
                        demo.keyboard.press('Escape')
                        expect(entry).to_be_focused()
                    assert records(demo) == before, 'The concept demo changed the network, revision or checkpoints'
                    assert backup(demo, f'{label}-after.json') == exported, 'The concept demo changed the exported campaign'

                assert records(demo)[0]['state']['day'] == 0
                assert not records(demo)[0]['state']['flights']
                demonstration('fresh-demo')
                demo.set_viewport_size({'width': 1440, 'height': 1000})
                demo.get_by_label('From', exact=True).select_option('earth')
                demo.get_by_label('To', exact=True).select_option('moon')
                demo.get_by_label('Cargo (t)', exact=True).fill('5')
                demo.get_by_role('radio', name='Bootstrap tug').check()
                demo.get_by_role('button', name='Dispatch cargo', exact=True).click()
                expect(demo.get_by_text('Saved in this browser', exact=True)).to_be_visible()
                assert len(records(demo)[0]['state']['flights']) == 1
                assert records(demo)[0]['state']['flights'][0]['mode'] == 'tug'
                expect(demo.get_by_role('button', name='Explore Earth launch for flight 1', exact=True)).to_have_count(0)
                demonstration('tug-only-demo')
                done('persistent map entry opens an explicit concept demo in fresh and tug-only networks without inventing cargo or changing records, exports or time')
                demo_context.close()

                # Late regional imagery must repaint an already paused frame;
                # a failed download must retain the global globe and controls.
                texture_context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
                texture_page = texture_context.new_page()
                texture_page.on('pageerror', lambda error: report['errors'].append(str(error)))
                held = []
                texture_page.route('**/textures/earth-launch-atlantic.webp', lambda route: held.append(route))
                import_world(texture_page)
                texture_before = records(texture_page)
                texture_dialog, _ = watch(texture_page)
                expect(texture_dialog.locator('[data-earth-detail]')).to_have_attribute('data-earth-detail', 'loading')
                expect(texture_dialog.locator('[data-renderer="webgl"]')).to_be_visible()
                expect(texture_dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                scrub(texture_dialog, 45)
                texture_page.evaluate("""async () => {
                    await Promise.all(['/textures/earth.webp','/textures/earth-clouds.webp'].map(src => new Promise((ok,no) => {
                        const image=new Image();image.onload=ok;image.onerror=no;image.src=src;
                    })));
                    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
                }""")
                canvas = texture_dialog.locator('canvas')
                before_image = canvas.screenshot()
                assert len(held) == 1, 'The check must hold the real regional image request'
                held[0].fulfill(response=held[0].fetch())
                expect(texture_dialog.locator('[data-earth-detail]')).to_have_attribute('data-earth-detail', 'ready')
                assert canvas.screenshot() != before_image, 'Late regional imagery did not repaint the paused surface'
                expect(progress(texture_dialog)).to_have_value('45')
                assert records(texture_page) == texture_before
                capture(texture_page, texture_dialog, 'regional-earth-ready-1440.png')
                texture_page.keyboard.press('Escape')
                texture_page.unroute('**/textures/earth-launch-atlantic.webp')
                texture_page.route('**/textures/earth-launch-atlantic.webp', lambda route: route.abort())
                texture_dialog, _ = watch(texture_page)
                expect(texture_dialog.locator('[data-earth-detail]')).to_have_attribute('data-earth-detail', 'unavailable')
                expect(texture_dialog.locator('[data-renderer="webgl"]')).to_be_visible()
                scrub(texture_dialog, 45)
                capture(texture_page, texture_dialog, 'regional-earth-fallback-1440.png')
                texture_dialog.locator('.departure-stage').focus()
                texture_page.keyboard.press('Space')
                expect(texture_dialog.get_by_role('button', name='Pause close-up', exact=True)).to_be_visible()
                texture_page.keyboard.press('Space')
                expect(texture_dialog.get_by_role('button', name='Play close-up', exact=True)).to_be_visible()
                assert records(texture_page) == texture_before
                texture_context.close()
                done('regional imagery loads only on opening, repaints paused ground views on arrival, and retains the globe and controls on failure without save changes')
                # The playable pass has two real perspective renderers. A browser without
                # WebGL should retain all camera stations and the same capture result.
                for graphics, width, height in [('webgl', 1440, 960), ('software', 390, 844)]:
                    pilot = browser.new_context(viewport={'width': width, 'height': height})
                    if graphics == 'software':
                        pilot.add_init_script("""const original = HTMLCanvasElement.prototype.getContext;
                            HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
                                return String(kind).includes('webgl') ? null : original.call(this,kind,...args);
                            };""")
                    station = pilot.new_page()
                    station.on('pageerror', lambda error: report['errors'].append(str(error)))
                    station.on('console', lambda msg: report['errors'].append(msg.text) if 'Shader Error' in msg.text else None)
                    station.goto(origin + '/lab/campaign/capture/', wait_until='networkidle')
                    expect(station.locator('[data-graphics="' + graphics + '"] canvas')).to_be_visible(timeout=30000)
                    assert not station.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
                    views = []
                    for mount in ['Tracking', 'Payload', 'Grapple']:
                        station.get_by_role('button', name=mount, exact=True).click()
                        views.append(station.locator('.flight-canvas canvas').screenshot(
                            path=str(out / f'capture-station-{graphics}-{mount.lower()}.png')))
                    assert len(set(views)) == 3
                    station.get_by_role('button', name='Begin approach').click()
                    station.get_by_role('button', name='Pause', exact=True).click()
                    scope = station.get_by_role('group', name=re.compile('^Aim grapple'))
                    for key, count in [('ArrowRight', 9), ('ArrowUp', 6)]:
                        for _ in range(count):
                            scope.press(key)
                    step = station.get_by_role('button', name='Step 0.05 s')
                    # The slower clock lets us check the same contact in each renderer,
                    # independent of how much wall time the GPU runner takes to paint.
                    for _ in range(62):
                        if station.get_by_text('Capture window open', exact=True).count():
                            break
                        step.click()
                    expect(station.get_by_text('Capture window open', exact=True)).to_be_visible()
                    scope.press('Space')
                    expect(station.get_by_role('heading', name='Cargo secured')).to_be_visible(timeout=20000)
                    expect(station.get_by_role('link', name='Study the axial stopping load')).to_have_attribute('href', re.compile(r'speedMs='))
                    station.get_by_role('button', name='Ride your captured pod').click()
                    station.get_by_role('button', name='Release', exact=True).click()
                    expect(station.get_by_text('Released', exact=True)).to_be_visible()
                    expect(station.get_by_text('FREE COAST', exact=True)).to_be_visible()
                    station.get_by_role('button', name='Back to grapple controls').click()
                    station.get_by_role('button', name='Fly again').click()
                    station.get_by_role('button', name='Insert pin').click()
                    expect(station.get_by_role('heading', name='Eye below the pin')).to_be_visible()
                    for key, outcome in [('ArrowRight', 'Pin would strike the rim'), ('ArrowDown', 'Eye outside the fork')]:
                        station.get_by_role('button', name='Practice with the eye aligned').press('Enter')
                        expect(step).to_be_visible()
                        for _ in range(2):
                            scope.press(key)
                        for _ in range(2):
                            step.press('Enter')
                        station.get_by_role('button', name='Insert pin').press('Enter')
                        expect(station.get_by_role('heading', name=outcome)).to_be_visible()
                        expect(station.get_by_text('Pin held open', exact=True)).to_be_visible()
                        expect(station.get_by_text(re.compile(r'· 0% pin stroke'))).to_be_visible()
                    station.get_by_role('button', name='Practice with the eye aligned').press('Enter')
                    expect(station.get_by_text('Capture window open', exact=True)).to_be_visible()
                    station.get_by_role('button', name='Insert pin').press('Enter')
                    expect(station.get_by_text('Pin seated', exact=True)).to_be_visible(timeout=20000)
                    expect(station.get_by_text(re.compile(r'· 100% pin stroke'))).to_be_visible()
                    station.locator('.flight-screen').screenshot(path=str(out / f'pin-seated-{graphics}.png'))
                    pilot.close()
                done('playable capture succeeds and fails from keyboard input with all three cameras on desktop WebGL and mobile software graphics')
                assert not report['errors'], report['errors']
                report['status'] = 'passed'
            except Exception as error:
                report['status'] = 'failed'
                report['failure'] = str(error)
                page.screenshot(path=str(out / 'failure.png'), full_page=True)
                raise
            finally:
                browser.close()
    finally:
        (out / 'report.json').write_text(json.dumps(report, indent=2))
        if server:
            server.shutdown()


if __name__ == '__main__':
    main()
