# Planetary surfaces

Local visualization assets used by Tether Lab and Expeditions. Public attribution:
`/lab/method/#imagery`. Lighting, shape and orientation are display choices and do
not enter any physical model. No runtime hotlinks or texture requests per tick.

| Asset | Source / credit | Original download |
| --- | --- | --- |
| earth.webp | NASA Earth Observatory, Reto Stöckli and Blue Marble: Next Generation team; January 2004 | https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-base/january/world.200401.3x5400x2700.jpg |
| earth-launch-atlantic.webp | Same NASA team and month; geographic detail for the Earth launch view | https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-base/january/world.200401.3x21600x10800.jpg |
| earth-orbit-atlantic.webp | CIRA/NOAA, GOES-19 Advanced Baseline Imager, via NASA GIBS. One daylight GeoColor scan on 10 September 2026 at 17:30 UTC includes both the surface and its observed clouds. | [NASA Worldview scan](https://worldview.earthdata.nasa.gov/?p=geographic&l=GOES-East_ABI_GeoColor&t=2026-09-10-T17%3A30%3A00Z&v=-85,0,-45,40) · [NOAA product guide](https://www.star.nesdis.noaa.gov/goes/documents/QuickGuide_CIRA_Geocolor_20171019.pdf) |
| moon.webp | NASA/GSFC Scientific Visualization Studio, Ernie Wright, LROC and LOLA; CGI Moon Kit, 2025 color map | https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_2k.jpg |
| moon-launch-hadley.webp | NASA/GSFC/Arizona State University, Apollo 15 low-Sun controlled NAC mosaic B | https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_ROI_APOLLO15LOB_E259N0038_5M |
| mars.webp | Solar System Scope / INOVE, CC BY 4.0 | https://www.solarsystemscope.com/textures/download/2k_mars.jpg |
| earth-clouds.webp | Solar System Scope / INOVE, CC BY 4.0 | https://www.solarsystemscope.com/textures/download/2k_earth_clouds.jpg |
| mercury.webp | Solar System Scope / INOVE, CC BY 4.0 | https://www.solarsystemscope.com/textures/download/2k_mercury.jpg |
| ceres.webp | NASA VTAD, Ceres 3D model, Dawn imagery | https://assets.science.nasa.gov/content/dam/science/psd/solar/2023/09/c/Ceres_1_1000.glb |
| phobos.webp | NASA/JPL/Solar System Simulator, Viking imagery processed by USGS | https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/mars---phobos/Mars%20-%20Phobos.jpg |

Sources checked 27 September 2026. Solar System Scope's attribution license is
https://creativecommons.org/licenses/by/4.0/; author and texture documentation:
https://www.solarsystemscope.com/textures/. Their maps include artistic processing
and filled gaps; they are not raw scientific measurements. NASA source pages:
https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/,
https://svs.gsfc.nasa.gov/4720/,
https://science.nasa.gov/resource/ceres-3d-model/,
https://science.nasa.gov/3d-resources/mars-phobos/.

The orbital Atlantic scan covers 85° W to 45° W and 0° to 40° N in EPSG:4326,
with north at the top. Four adjoining 20° NASA GIBS tiles from the same scan
were joined and reduced to a 3200 × 3200 WebP at quality 90. One output pixel
spans 0.0125° on both axes, about 1.39 km north–south and 1.22 km east–west at
the pickup latitude.

Processing: the base-color PNG (`ceres_diff.jpg` image name) was extracted unchanged
from the Ceres GLB's image bufferView. Each source was resized with Sharp to 2048 px
wide, except Earth at 4096 px, without enlargement or cropping, and encoded as WebP
quality 92 (cloud mask: quality 90). The source Phobos map is 1440 × 720 and retains that resolution.
No invented craters, albedo-derived displacement or added topography.

The Earth launch view additionally uses a **3900 × 3300** regional crop from the
21600 × 10800 January source, retaining its native nominal 2 km/pixel resolution.
Bounds: 105° W–40° W, 0°–55° N; WebP quality 92, no enlargement or reprojection.
Reproduce with `node scripts/prepare-launch-earth.mjs /path/to/source.jpg` after
downloading the listed NASA image. The regional mesh and global base share the
same geodetic coordinates on an oblate WGS84 surface. Its 20 m display offset
prevents depth fighting; it does not represent terrain height. The cloud image is
used as a linear transparency mask, not an opaque grayscale colour layer.
Anisotropic filtering improves the shallow horizon view. These optional assets
load only when the launch viewer opens; the existing globe is the fallback if
regional imagery fails. The shared Earth texture and other experiments are unchanged.

`python scripts/render-planets.py` renders the checked-in maps to the transparent
1024 px WebP globes in `public/planets/` using the installed Three.js and Playwright
Chromium. Those inexpensive static assets serve SVG/canvas views. The interactive
3D studios load the full maps and apply their existing simulation-driven rotation.

The lunar launch ground uses a **4096 × 4096** native crop of the LROC Apollo 15
low-Sun controlled NAC mosaic B, product `NAC_ROI_APOLLO15LOB_E259N0038_5M`.
The archive's 12395 × 14768 pyramid supplies level 5 (6198 × 7384), at nominal
10 m/pixel. Crop: left 1024, top 1536, width/height 4096; WebP quality 78.
Run `node scripts/prepare-launch-moon.mjs` to reproduce from public archive tiles,
or pass a cached assembled 4096 px PNG. No enlargement, repetition, painted
craters or albedo-derived displacement is applied. Photographed lighting is
retained; it is not treated as a measured albedo/height field. The curved mesh
uses a 20 m display offset and fades into the global map as the camera widens.
The global globe places the corridor against a mid-latitude Hadley reference
(about 26.206° N, 3.635° E), avoiding the old polar convergence. This is visual
placement of an illustrative launcher, not a surveyed site or a terrain solution.
The asset loads only on opening and repaints a paused frame when ready. On failure,
the globally textured Moon remains available. Sources checked 5 October 2026.

The guided handoff's fixed horizon (`public/handoff/earth-limb.webp`) is an
illustrative projection of the same credited Blue Marble and cloud maps.
Rebuild with `python scripts/render-handoff-earth.py` (Pillow and NumPy).
The capture head and cargo bus are original, enlarged hardware studies.
`blender -b -t 4 -P scripts/render-handoff-hardware.py` renders both transparent
layers. Their pose, size and appearance are illustrative; measured flight
positions and the altitude readout come from the Earth simulation.

The homepage uses a 1536 × 768 derivative of the Earth and cloud maps credited above. Rebuild it with `node scripts/prepare-overview-earth.mjs`.

The archived fixed Earth horizon plate uses NASA astronaut photograph **ISS047-E-069406**,
20 April 2016, by the Expedition 47 crew aboard the International Space Station.
The Bahamas, Cuba and the Florida peninsula are visible in this southward view.
[NASA image record](https://images.nasa.gov/details/iss047e069406) ·
[original 4928 × 3280 JPEG](https://images-assets.nasa.gov/image/iss047e069406/iss047e069406~orig.jpg).
`python scripts/prepare-orbital-plates.py` builds the 3200 × 2000 optical plate
at `public/expeditions/orbit/earth.webp`. Empty space above the photographed
limb is extended and the lower frame cropped. The archived Moon plate frames the actual
far-side horizon and Leonov crater photographed during Apollo 16 in April 1972.
NASA JSC, **AS16-118-18964** ·
[NASA image record](https://images.nasa.gov/details/as16-118-18964) ·
[original 4123 × 4123 scan](https://images-assets.nasa.gov/image/as16-118-18964/as16-118-18964~orig.jpg).
The same script projects the credited Mercury and Ceres maps into fixed-lens plates
for the archived fixed camera. At Phobos the camera looks back toward the anchored end of
the tether. Both renderers use a local 2560 × 2560 crop of
[PIA10368, Phobos from 6,800 Kilometers](https://www.jpl.nasa.gov/images/pia10368-phobos-from-6800-kilometers-color/),
a HiRISE colour photograph taken by Mars Reconnaissance Orbiter on 23 March
2008. Credit NASA/JPL-Caltech/University of Arizona. The optical plate removes
the detector footprint in dark sky and rotates the source to match the
sunward side of the rig. The framing is illustrative, and the original angular
size through the HiRISE telescope is independent of this camera’s field of view.
The local Viking-map rendering supplies the backdrop if the photograph is
unavailable. Optics, light and camera motion
are illustrative. The exterior bus and commissioned tether hardware are
original 3D models. `scripts/render-orbital-hardware.py` renders transparent
software layers from those same meshes, materials and equipment markings.

The Expeditions orbital feeds project the mapped surface from the moving tip or survey hub.
Earth uses the GOES-19 observation in the Atlantic and the global surface and cloud maps elsewhere.
The Moon, Mercury and Ceres feeds use 4096 × 1408 equirectangular strips between
61.875° S and 61.875° N, covering the entire accessible horizon of each model.
For all three, resize the original equirectangular map to 4096 × 2048, keep rows
320–1727 inclusive, and encode to WebP quality 90. The smaller global maps also
support devices with a limited texture size and the main-thread software renderer.

| Asset | Source and credit |
| --- | --- |
| moon-orbit.webp | [2025 CGI Moon Kit 4096 px sRGB map](https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_16bit_srgb_4k.tif), NASA/GSFC, Ernie Wright, LROC and LOLA |
| mercury-orbit.webp | [8192 px Mercury texture](https://www.solarsystemscope.com/textures/download/8k_mercury.jpg), Solar System Scope / INOVE, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| ceres-orbit.webp | 4096 px diffuse map embedded in the [NASA VTAD Ceres model](https://science.nasa.gov/resource/ceres-3d-model/), Dawn imagery |

The Phobos Mars-facing berth uses the 8192 × 4096
[Solar System Scope Mars map](https://www.solarsystemscope.com/textures/download/8k_mars.jpg)
by Solar System Scope / INOVE, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The local atlas retains all longitudes from the equator to 22.5° S. To reproduce
the cropped atlas, camera lookup and still frame, pass the downloaded JPEG to
`python scripts/prepare-marsward-camera.py`. The south-facing lens begins
at 68° W. Rays meet a sphere 3,389.5 km in radius from a 150 km altitude. Limb
haze is illustrative. The terrain time-lapse advances 24 modeled seconds per viewing second
relative to the rotating Martian surface. The two example berths use
a 5,824.42 km Mars-facing arm and a 3,000 km outward arm.
