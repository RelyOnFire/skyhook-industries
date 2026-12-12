"""Production camera picker, paint activity and resource ownership checks."""
from playwright.sync_api import expect


def choose_camera_option(trigger, value):
    trigger.click()
    trigger.page.get_by_role('listbox').locator(f'[role="option"][data-value="{value}"]').click()


# Count actual screen clears/presentations rather than every rAF callback in
# React, Playwright, or another widget. A worker message is a work submission.
CAMERA_PROBE = r"""(() => {
    const stats = window.cameraProbe = {orbital:0, overview:0, jobs:0, workers:0, glCreated:0, glLive:0, windows:0, modals:0, fullscreen:0};
    const still = window.cameraStill = {requested:0, presented:0, revision:0, earthWorker:false, lastPaint:performance.now()};
    const requests = new WeakMap(), bitmaps = new WeakMap();
    function paint() { stats.orbital++; still.lastPaint=performance.now(); }
    function watch(obj, name, onCall) {
        const original = obj[name];
        if (!original) return;
        obj[name] = function(...args) { onCall(this,args); return original.apply(this,args); };
    }
    watch(CanvasRenderingContext2D.prototype,'fillRect',(ctx,[x,y,w,h])=>{
        if (!x && !y && w===ctx.canvas.width && h===ctx.canvas.height &&
                ctx.canvas.parentElement?.classList.contains('orbital-host')) paint();
    });
    watch(CanvasRenderingContext2D.prototype,'drawImage',(ctx,[source,x,y])=>{
        if(bitmaps.has(source) && ctx.canvas.parentElement?.classList.contains('orbital-host')) {
            const frame=bitmaps.get(source);
            still.presented=frame.sequence; still.revision=frame.revision;
        }
        if(!x && !y && source instanceof HTMLCanvasElement &&
                ctx.canvas.closest('.system-frame')) stats.overview++;
    });
    if(window.WebGL2RenderingContext)watch(WebGL2RenderingContext.prototype,'clear',(ctx,[mask])=>{
        if ((mask & ctx.COLOR_BUFFER_BIT) && ctx.canvas.parentElement?.classList.contains('orbital-host')) paint();
    });
    const contexts = new WeakSet(), getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(kind,...args) {
        const ctx = getContext.call(this,kind,...args);
        if (ctx && kind==='webgl2' && !contexts.has(ctx)) {
            contexts.add(ctx); stats.glCreated++; stats.glLive++;
            this.addEventListener('webglcontextlost',()=>stats.glLive--,{once:true});
        }
        return ctx;
    };
    const cameraWorkers = new WeakSet();
    window.Worker = class extends Worker {
        constructor(url, options) {
            super(url, options);
            if (/\/(earth-ground|globe)-worker[-.]/.test(String(url))) {
                cameraWorkers.add(this); stats.workers++;
                this.addEventListener('message',({data})=>{
                    if (data.bitmap && requests.has(this)) bitmaps.set(data.bitmap,requests.get(this));
                });
            }
        }
    };
    watch(Worker.prototype,'terminate', worker=>{ if (cameraWorkers.delete(worker)) stats.workers--; });
    watch(Worker.prototype,'postMessage', (worker,[data])=>{
        if (!cameraWorkers.has(worker)) return;
        stats.jobs++;
        if (data?.site) still.earthWorker=data.site==='earth';
        if (data?.lens) requests.set(worker,{sequence:++still.requested,revision:data.id});
    });
    watch(window,'open',()=>stats.windows++);
    watch(HTMLDialogElement.prototype,'showModal',()=>stats.modals++);
    watch(Element.prototype,'requestFullscreen',()=>stats.fullscreen++);
})();"""


def wait_for_earth_still(page):
    # The base Earth surface is visible before the observation and regional
    # maps finish decoding. Each adds one revision to the terrain worker.
    # Require the final bitmap on screen before measuring a paused camera.
    page.wait_for_function("""() => {
        const s=window.cameraStill;
        return (!s.earthWorker || s.revision>=3) && s.requested===s.presented && performance.now()-s.lastPaint>200;
    }""",timeout=20000)


def activity(page, milliseconds=700):
    before = page.evaluate('({...window.cameraProbe})')
    page.wait_for_timeout(milliseconds)
    after = page.evaluate('({...window.cameraProbe})')
    return {key: after[key] - before[key] for key in after}


def verify_camera_switching(browser, import_world, records, report):
    context = browser.new_context(viewport={'width': 1180, 'height': 820}, reduced_motion='no-preference')
    context.add_init_script(CAMERA_PROBE)
    page = context.new_page()
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    target = button('3D camera target')
    host = page.locator('.orbital-host')
    measured = {}

    def scene_ready():
        expect(host).to_have_attribute('data-surface', 'ready', timeout=20000)
        page.wait_for_load_state('networkidle')

    def dormant(label):
        # Permit a frame in flight to finish before observing a steady state.
        page.wait_for_timeout(300)
        measured[label] = result = activity(page)
        assert result['orbital'] == result['overview'] == result['jobs'] == 0, (label, result)

    try:
        import_world(page, 'late')
        page.add_style_tag(content='html {scroll-behavior:auto !important}')
        before = records(page)
        button('Orbital camera').click()
        target.scroll_into_view_if_needed()
        scene_ready()
        host.scroll_into_view_if_needed()
        wait_for_earth_still(page)
        dormant('paused')
        button('Play camera').click()
        host.scroll_into_view_if_needed()
        measured['playing'] = activity(page)
        assert measured['playing']['orbital'] > 1, measured
        target.click()
        expect(page.get_by_role('listbox')).to_be_visible()
        page.keyboard.press('ArrowDown')
        expect(target).to_have_attribute('data-value', 'earth')
        dormant('mount_picker_open')
        page.keyboard.press('Escape')
        expect(target).to_be_focused()
        expect(page.get_by_role('listbox')).to_have_count(0)
        expect(target).to_have_attribute('data-value', 'earth')
        host.scroll_into_view_if_needed()
        measured['resumed'] = activity(page)
        assert measured['resumed']['orbital'] > 1, measured
        initial_contexts = page.evaluate('window.cameraProbe.glCreated')
        for site in ('moon', 'phobos', 'mercury', 'ceres', 'earth') * 2:
            choose_camera_option(target, site)
            expect(target).to_have_attribute('data-value', site)
        scene_ready()
        assert page.evaluate('window.cameraProbe.glCreated') == initial_contexts
        host.scroll_into_view_if_needed()
        # Scroll to the bottom of the long late-game dashboard. The document
        # stays visible, so only the camera's intersection gate stops drawing.
        page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
        page.wait_for_function("document.querySelector('.orbital-host').getBoundingClientRect().bottom < 0")
        dormant('offscreen')
        host.scroll_into_view_if_needed()
        # Exercise visibilitychange explicitly. Headless Chromium can leave
        # every tab foregrounded, making bring_to_front a poor stand-in here.
        page.evaluate("""Object.defineProperty(document,'hidden',{value:true,configurable:true});
            document.dispatchEvent(new Event('visibilitychange'));""")
        dormant('hidden_event')
        page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
        for _ in range(2):
            button('3D system').click()
            choose_camera_option(target, 'phobos')
            choose_camera_option(target, 'earth')
            choose_camera_option(target, 'system')
            button('Route map').click()
            page.wait_for_function('window.cameraProbe.workers === 0 && window.cameraProbe.glLive === 0')
            button('Orbital camera').click()
        button('3D system').click()
        expect(page.locator('.system-frame canvas')).to_be_visible()
        target.click()
        expect(page.get_by_role('listbox')).to_be_visible()
        page.wait_for_load_state('networkidle')
        dormant('overview_picker_open')
        page.keyboard.press('Escape')
        assert len(context.pages) == 1
        counts = page.evaluate('({...window.cameraProbe})')
        assert counts['windows'] == counts['modals'] == counts['fullscreen'] == 0, counts
        assert records(page) == before
        # Start actual time only after checking save isolation. Toolbar work
        # must suspend a running overview while its logistics clock advances.
        button('Play simulation').click()
        page.locator('.system-frame canvas').scroll_into_view_if_needed()
        measured['overview_playing'] = activity(page)
        assert measured['overview_playing']['overview'] > 1, measured
        target.click()
        dormant('running_overview_picker_open')
        assert len(context.pages) == 1
        report['camera_switching'] = measured
        print('CAMERA SWITCHING', measured, flush=True)
    finally:
        context.close()
