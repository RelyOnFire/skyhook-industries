"""Browser checks for the campaign-connected onboard cameras."""
import base64
import re
from campaign_camera_switching import choose_camera_option
from playwright.sync_api import expect


def check_phobos_landscape(screenshot, page, width, height, commissioned):
    # Examine the visible terrain well left of the foreground hardware. Previously
    # a bright orange Mars filled this area, or a pan put it into black space.
    if commissioned:
        crop = (.44, .42, .11, .08)  # Broadside of the radial anchor, clear of both end berths.
    else:
        crop = (.23, .42, .19, .12) if width > height else (.32, .36, .28, .09)
    stats = page.evaluate("""async ({data,crop}) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + data;
        await img.decode();
        const c = document.createElement('canvas'); c.width = 96; c.height = 48;
        const ctx = c.getContext('2d');
        ctx.drawImage(img,crop[0]*img.width,crop[1]*img.height,crop[2]*img.width,crop[3]*img.height,0,0,c.width,c.height);
        const p = ctx.getImageData(0,0,c.width,c.height).data, rock = [];
        for(let i=0; i<p.length; i+=4) {
          const r=p[i],g=p[i+1],b=p[i+2], light=.2126*r+.7152*g+.0722*b;
          if(light>26 && Math.max(r,g,b)<Math.min(r,g,b)*1.6) rock.push(light);
        }
        rock.sort((a,b)=>a-b);
        const spread = rock.length ? rock[Math.floor(.92*(rock.length-1))]-rock[Math.floor(.08*(rock.length-1))] : 0;
        return {illuminatedRock: rock.length/(p.length/4), terrainContrast: spread};
    }""", {'data': base64.b64encode(screenshot).decode('ascii'), 'crop': crop})
    assert stats['illuminatedRock'] > .43 and stats['terrainContrast'] > 11, f'Phobos terrain is dark, blank or missing: {stats}'
    return stats


def backdrop_motion(page, first, last):
    # Compare visible horizon / terrain, away from the near-camera bus and HUD.
    # A model twinkle, one changing indicator or subpixel ground drift is insufficient.
    return page.evaluate("""async views => {
        const c = document.createElement('canvas'); c.width=112; c.height=84;
        const ctx=c.getContext('2d',{willReadFrequently:true});
        async function pixels(data) {
            const img = new Image(); img.src='data:image/png;base64,'+data; await img.decode();
            ctx.drawImage(img,.075*img.width,.19*img.height,.48*img.width,.52*img.height,0,0,c.width,c.height);
            return ctx.getImageData(0,0,c.width,c.height).data;
        }
        const a=await pixels(views[0]), b=await pixels(views[1]); let sum=0, changed=0;
        for(let i=0;i<a.length;i+=4){
            const d=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
            sum+=d; if(d>10)changed++;
        }
        return {mean:sum/(a.length/4),changed:changed/(a.length/4)};
    }""", [base64.b64encode(frame).decode('ascii') for frame in (first,last)])


def camera_frame(canvas, path=None):
    # Locator screenshots still include overlaid page elements. On a narrow
    # phone the sticky clock can cover the entire terrain sampling region.
    return canvas.screenshot(path=path,style='.campaign-clock, .orbital-slate, .orbital-arm-scale {visibility:hidden!important}')


def exterior_terrain(page, frame, crop=(.035,.12,.54,.76)):
    # Sample the free side of the tip camera, away from the latched bus.
    # This rejects a blank sky (or a static piece of hardware) at mount time.
    return page.evaluate("""async ({data,crop:[x,y,w,h]}) => {
        const image=new Image(); image.src='data:image/png;base64,'+data; await image.decode();
        const canvas=document.createElement('canvas');canvas.width=80;canvas.height=72;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(image,image.width*x,image.height*y,image.width*w,image.height*h,0,0,80,72);
        const pixels=ctx.getImageData(0,0,80,72).data;
        const tones=[]; let red=0,green=0;
        for(let i=0;i<pixels.length;i+=4) {
            tones.push((pixels[i]+pixels[i+1]+pixels[i+2])/3);
            red+=pixels[i]; green+=pixels[i+1];
        }
        tones.sort((a,b)=>a-b);
        return {illuminated:tones.filter(light=>light>17).length/tones.length,
                contrast:tones[Math.floor(tones.length*.9)]-tones[Math.floor(tones.length*.1)],
                red:red/tones.length,green:green/tones.length};
    }""", {'data':base64.b64encode(frame).decode('ascii'),'crop':crop})


def compare_held_frames(page, hardware, software):
    # A lit neutral equipment crate occupies the lower central field at contact.
    # Check its photographed footprint after renderer loss. Different shading is
    # expected, but the same load must remain attached at the same position.
    stats = page.evaluate("""async views => {
        const c = document.createElement('canvas'); c.width=128; c.height=72;
        const ctx=c.getContext('2d',{willReadFrequently:true});
        async function mask(data) {
            const img = new Image(); img.src='data:image/png;base64,'+data; await img.decode();
            function sample(x,y,w,h){
                ctx.drawImage(img,x*img.width,y*img.height,w*img.width,h*img.height,0,0,c.width,c.height);
                const p=ctx.getImageData(0,0,c.width,c.height).data, bits=[];
                for(let i=0;i<p.length;i+=4){
                    const lo=Math.min(p[i],p[i+1],p[i+2]), hi=Math.max(p[i],p[i+1],p[i+2]);
                    bits.push(lo>42 && hi-lo<28);
                }
                return bits;
            }
            return {load:sample(.4,.58,.32,.21), head:sample(.38,0,.24,.18)};
        }
        const [a,b]=await Promise.all(views.map(mask));
        const count=bits=>bits.filter(Boolean).length;
        const intersection=count(a.load.map((v,i)=>v&&b.load[i]));
        const union=count(a.load.map((v,i)=>v||b.load[i]));
        return {loadOverlap:intersection/Math.max(1,union), loadCoverage:union/a.load.length,
            gearAcrossSky:Math.min(count(a.head),count(b.head))/a.head.length};
    }""", [base64.b64encode(view).decode('ascii') for view in (hardware, software)])
    assert stats['loadOverlap']>.55 and stats['loadCoverage']>.23 and stats['gearAcrossSky']>.04, stats
    return stats


def verify_live_traffic(browser, import_world, records, out, report):
    context = browser.new_context(viewport={'width': 1200, 'height': 820}, reduced_motion='no-preference')
    # Run the first actual transfer through the hardware pipeline even on CI's
    # CPU-backed WebGL adapter. Context loss later exercises the same held load
    # through the software camera without resetting the event or the clock.
    context.add_init_script('const get=WebGL2RenderingContext.prototype.getParameter; WebGL2RenderingContext.prototype.getParameter=function(p){return p===0x9246?"Browser test GPU":get.call(this,p)};')
    page = context.new_page()
    # Install before navigation so the camera's timers, animation frames and
    # performance.now share a clock, including after loading another save.
    page.clock.install(time='2026-01-01T00:00:00Z')
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    camera_tab = page.get_by_role('button', name='Orbital camera', exact=True)
    target = page.get_by_role('button', name='3D camera target', exact=True)
    feed = page.get_by_role('region', name='Orbital traffic', exact=True)

    def has(pattern, timeout=10000):
        expect(feed).to_contain_text(re.compile(pattern, re.I), timeout=timeout)

    def open_site(site, expanded=True):
        camera_tab.click()
        choose_camera_option(target, site)
        if expanded:
            page.get_by_role('button', name='Expand', exact=True).click()
        expect(feed).to_be_visible()

    def camera_action(name):
        page.get_by_role('button', name=name, exact=True).click()

    def saved():
        expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()

    try:
        # Manual launch while the camera is open. The actual manifest should
        # appear even when the campaign clock is paused.
        import_world(page, 'handoff')
        # The screen comparison measures the transfer geometry. Native smooth
        # document scrolling can still be compositing between these distant
        # controls after the fake clock jumps, even with fixed DOM coordinates.
        page.add_style_tag(content='html { scroll-behavior: auto !important; }')
        open_site('earth', expanded=False)
        page.get_by_label('From', exact=True).select_option('earth')
        page.get_by_label('To', exact=True).select_option('moon')
        page.get_by_label('Cargo type', exact=True).select_option('equipment')
        page.get_by_label('Cargo (t)', exact=True).fill('7')
        page.get_by_role('radio', name='Tether corridor').check()
        camera_action('Dispatch cargo')
        saved()
        launched = records(page)
        flight = launched[0]['state']['flights'][0]
        assert flight['kind'] == 'equipment' and flight['cargoT'] == 7 and flight['mode'] == 'tether'
        has(r'flight\s*#?1\b')
        has(r'7\s*t\s+(?:of\s+)?equipment')
        has(r'Earth\s*→\s*Moon')
        camera_action('Expand')
        host = page.get_by_role('img', name='Earth orbital camera', exact=True)
        expect(host).to_have_attribute('data-renderer', 'webgl')
        expect(host).to_have_attribute('data-surface', 'ready')
        # Hold the clock inside the loaded part of the actual eight-second
        # handoff. A slow GPU or input round trip cannot run past the contact.
        page.clock.pause_at('2026-01-01T01:00:00Z')
        camera_action('Play camera')
        expect(page.get_by_role('button', name='Pause camera', exact=True)).to_be_visible()
        page.clock.fast_forward(4900)
        page.clock.run_for(32)
        has(r'Carrying payload')
        camera_action('Pause camera')
        expect(page.get_by_role('button', name='Play camera', exact=True)).to_be_visible()
        page.clock.resume()
        has(r'Carrying payload')
        hardware = page.screenshot(path=str(out / 'live-grapple-webgl.png'))
        host.locator('canvas').evaluate("canvas => canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}))")
        expect(host).to_have_attribute('data-renderer', 'software')
        expect(host).to_have_attribute('data-surface', 'ready')
        has(r'Carrying payload')
        software = page.screenshot(path=str(out / 'live-grapple-software.png'))
        report['held_load_pixels'] = compare_held_frames(page, hardware, software)
        assert records(page) == launched, 'Watching the grapple or losing the graphics context changed the save'
        context.add_init_script('const get=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(kind,...args){return String(kind).includes("webgl")?null:get.call(this,kind,...args)};')

        # A complete Moon-to-Earth flight fits inside one 30-day save step. In
        # the resulting save the manifest no longer exists in the in-flight list.
        # Only the actual step's dispatch and delivery can supply both scenes.
        import_world(page, 'service')
        refs = {r['id'] for r in launched}
        service_before = next(r for r in records(page) if r['id'] not in refs)
        assert not service_before['state']['flights']
        page.get_by_label('Simulation speed', exact=True).select_option('30')
        open_site('earth')
        page.get_by_role('checkbox', name='Follow network traffic', exact=True).check()
        page.clock.pause_at('2026-01-01T02:00:00Z')
        camera_action('Run campaign')
        expect(page.get_by_role('button', name='Pause campaign', exact=True)).to_be_visible()
        # One real campaign timer dispatches the service and delivers the cargo.
        # Subsequent virtual time controls when its two optical shots are drawn.
        page.clock.fast_forward(1010)
        page.clock.run_for(32)
        expect(target).to_have_attribute('data-value', 'moon', timeout=15000)
        has(r'flight\s*#?1\b')
        has(r'6\s*t\s+(?:of\s+)?construction material')
        has(r'Moon\s*→\s*Earth')
        has(r'depart|launch|release')
        page.clock.fast_forward(4900)
        page.clock.run_for(32)
        has(r'Carrying payload')
        page.screenshot(path=str(out / 'live-service-departure.png'))
        page.clock.fast_forward(3300)
        page.clock.run_for(32)
        expect(target).to_have_attribute('data-value', 'earth', timeout=15000)
        has(r'arriv|capture|receiv')
        has(r'flight\s*#?1\b')
        camera_action('Pause campaign')
        expect(page.get_by_role('button', name='Run campaign', exact=True)).to_be_visible()
        page.clock.resume()
        page.screenshot(path=str(out / 'live-service-arrival.png'))
        service_id = service_before['id']
        def current():
            return next(r for r in records(page) if r['id'] == service_id)
        settled = current()
        assert settled['state']['day'] >= 30, settled['state']['day']
        assert not settled['state']['flights']
        service = settled['state']['services'][0]
        assert service['dispatched'] == 1 and service['deliveredT'] == 6, service
        camera_action('Replay last transfer')
        has(r'replay')
        has(r'6\s*t\s+(?:of\s+)?construction material')
        assert current() == settled, 'Local replay mutated the live save or checkpoints'

        # At an uncommissioned site there can still be genuine tug arrivals.
        # They must not acquire a fictional mechanical tether capture.
        page.get_by_role('button', name='Close expanded view', exact=True).click()
        import_world(page, 'nearArrival')
        pending = next(r for r in records(page) if r['id'] not in refs and r['id'] != service_id)
        assert pending['state']['ports']['phobos']['level'] == 0
        assert len(pending['state']['flights']) == 1 and pending['state']['flights'][0]['mode'] == 'tug'
        open_site('phobos', expanded=False)
        camera_action('+30 days')
        saved()
        has(r'flight\s*#?1\b')
        has(r'3\s*t\s+(?:of\s+)?equipment')
        has(r'tug')
        has(r'Earth\s*→\s*Phobos')
        assert not re.search(r'pin seated|tether engaged|jaws closed', feed.inner_text(), re.I)
        report['orbital_transfers']={'manualT':7,'scheduledDeliveredT':service['deliveredT'],'tugDestination':'phobos'}
    except Exception:
        page.screenshot(path=str(out / 'live-traffic-failure.png'))
        (out / 'live-traffic-failure.txt').write_text(page.locator('body').inner_text())
        raise
    finally:
        context.close()


def verify_pickup_and_tracking(browser, import_world, records, out, report):
    context = browser.new_context(viewport={'width': 1120, 'height': 820}, reduced_motion='no-preference')
    page = context.new_page()
    page.clock.install(time='2026-01-01T00:00:00Z')
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    def button(name):
        return page.get_by_role('button', name=name, exact=True)
    target = page.get_by_role('button', name='3D camera target', exact=True)
    traffic = page.get_by_role('region', name='Orbital traffic', exact=True)
    try:
        # Camera-only playback must make a real future pickup discoverable and
        # leave the campaign clock untouched until the player chooses to advance.
        import_world(page, 'earthPickup')
        first = records(page)[0]
        button('Orbital camera').click()
        choose_camera_option(target, 'earth')
        button('Play camera').click()
        expect(traffic).to_contain_text(re.compile(r'paused', re.I))
        pickup = page.get_by_label('Local tether pickups', exact=True)
        expect(pickup).to_contain_text(re.compile(r'Earth.*Moon.*7 t equipment', re.I))
        expect(pickup).to_contain_text('Advances campaign to Day 1')
        watch = button('Watch next pickup')
        expect(watch).to_be_enabled()
        assert records(page)[0] == first
        page.clock.pause_at('2026-01-01T01:00:00Z')
        watch.click()
        expect(traffic).to_contain_text(re.compile(r'Flight 1.*7 t equipment', re.I))
        expect(traffic).to_contain_text('Departure at Earth')
        expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()
        stored = records(page)[0]['state']
        assert stored['day'] == first['state']['services'][0]['nextDay']
        assert stored['flights'][0]['id'] == 1 and stored['flights'][0]['mode'] == 'tether'
        page.clock.fast_forward(4900)
        page.clock.run_for(32)
        expect(traffic).to_contain_text('Carrying payload')
        page.clock.resume()

        button('Follow Flight 1').click()
        expect(target).to_have_attribute('data-value', 'cargo-1')
        expect(page.locator('.system-instruments')).to_contain_text('7 t')

        # Follow flight 1, with a second Phobos arrival at the identical instant.
        # Both leave the manifest in one engine step; retaining the last arrival
        # at the site would display flight 2 (a tug) and lose the grapple shot.
        import_world(page, 'trackedArrival')
        pending = next(r for r in records(page) if r['id'] != first['id'])
        flights = pending['state']['flights']
        assert len(flights) == 2 and flights[0]['arrival'] == flights[1]['arrival']
        assert [f['mode'] for f in flights] == ['tether', 'tug']
        button('Route map').click()
        page.locator('#flight-inspector').get_by_role('button',name='Follow Flight 1',exact=True).click()
        expect(target).to_have_attribute('data-value', 'cargo-1')
        button('Orbital camera').click()
        choose_camera_option(target, 'cargo-1')
        expect(button('3D system')).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('.system-instruments')).to_contain_text('3 t')
        page.clock.pause_at('2026-01-01T02:00:00Z')
        button('Play simulation').click()
        button('Expand').click()
        page.clock.fast_forward(1050)
        page.clock.run_for(32)
        dialog = page.get_by_role('dialog', name='Expanded orbital camera', exact=True)
        expect(dialog).to_be_visible()
        expect(target).to_have_attribute('data-value', 'phobos')
        expect(traffic).to_contain_text(re.compile(r'Flight 1.*3 t equipment', re.I))
        expect(traffic).to_contain_text('Arrival at Phobos')
        # The shot stays at the terminal after it reaches the final phase.
        page.clock.fast_forward(7100)
        page.clock.run_for(32)
        expect(traffic).to_contain_text('Cargo secured')
        page.clock.fast_forward(3200)
        page.clock.run_for(32)
        expect(traffic).to_contain_text('Cargo secured')
        expect(traffic).to_contain_text(re.compile(r'Flight 1.*3 t equipment', re.I))
        page.screenshot(path=str(out / 'tracked-phobos-delivery.png'))
        button('Pause campaign').click()
        page.clock.resume()
        expect(page.get_by_text('Saved in this browser', exact=True)).to_be_visible()
        arrived = next(r['state'] for r in records(page) if r['id'] == pending['id'])
        assert not arrived['flights']
        assert arrived['ports']['phobos']['equipmentT'] == pending['state']['ports']['phobos']['equipmentT'] + 3
        button('Replay this arrival').click()
        expect(traffic).to_contain_text(re.compile(r'Replay.*Flight 1.*3 t equipment', re.I | re.S))
        assert next(r['state'] for r in records(page) if r['id'] == pending['id']) == arrived
        button('Back to 3D system').click()
        expect(page.locator('.system-frame canvas')).to_be_visible()
        expect(button('3D system')).to_have_attribute('aria-pressed', 'true')
        report['tracked_delivery'] = {'flight': 1, 'destination': 'phobos', 'equipmentT': 3}
    except Exception:
        page.screenshot(path=str(out / 'pickup-or-tracking-failure.png'))
        (out / 'pickup-or-tracking-failure.txt').write_text(page.locator('body').inner_text())
        raise
    finally:
        context.close()
