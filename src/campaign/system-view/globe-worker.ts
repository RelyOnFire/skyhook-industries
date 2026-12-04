import { bodies, dot, minus, unit, type Body } from './geometry.js';
import type { GlobeRequest, GlobeResult } from './globes.js';

type Pixels = {
  data: Uint8ClampedArray;
  w: number;
  h: number;
};
const maps = new Map<string, Promise<Pixels>>();
// Earth's network track and the onboard camera share the Blue Marble prime meridian.
const longitude: Record<Body, number> = { earth: 0, moon: .02, mars: .33, phobos: .12, mercury: .20, ceres: .29, sun: 0 };

function load(id: string) {
  let pending = maps.get(id);
  if (!pending) {
    pending = fetch('/textures/' + id + '.webp').then(async (response) => {
      if (!response.ok) throw Error('Missing surface');
      const image = await createImageBitmap(await response.blob());
      // Preserve the shipped source resolution, including 4096 px Earth.
      const surface = new OffscreenCanvas(image.width, image.height);
      const ctx = surface.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0);
      image.close();
      const { width: w, height: h } = surface;
      const data = ctx.getImageData(0, 0, w, h).data;
      surface.width = surface.height = 1;
      return { data, w, h };
    });
    maps.set(id, pending);
  }
  return pending;
}

// Interpolate colour at pixel centres and wrap across the longitude seam.
function sample(m: Pixels, u: number, v: number, out: Float32Array, channels: number) {
  const x = u * m.w - .5, y = Math.max(0, Math.min(m.h - 1, v * m.h - .5));
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const x0 = ix < 0 ? m.w - 1 : ix, x1 = x0 + 1 === m.w ? 0 : x0 + 1, y1 = Math.min(m.h - 1, iy + 1);
  const a = 4 * (iy * m.w + x0), b = 4 * (iy * m.w + x1), c = 4 * (y1 * m.w + x0), d = 4 * (y1 * m.w + x1);
  for (let k = 0; k < channels; k++) {
    const top = (1 - fx) * m.data[a + k] + fx * m.data[b + k];
    const bottom = (1 - fx) * m.data[c + k] + fx * m.data[d + k];
    out[k] = (1 - fy) * top + fy * bottom;
  }
}

async function render({ id, size: n, right, up, front }: GlobeRequest) {
  const earth = id === 'earth';
  const [texture, cloud] = await Promise.all([
    id === 'sun' ? undefined : load(id),
    earth ? load('earth-clouds').catch(() => undefined) : undefined,
  ]);
  const surface = new OffscreenCanvas(n, n);
  const ctx = surface.getContext('2d')!;
  const out = ctx.createImageData(n, n);
  const buf = out.data, rgb = new Float32Array(3), mask = new Float32Array(1);
  const sun = unit(minus(bodies.sun.at, bodies[id].at));
  const lx = dot(sun, right), ly = dot(sun, up), lz = dot(sun, front);
  for (let y = 0; y < n; y++) {
    const ny = 1 - (2 * y + 1) / n, half = Math.sqrt(1 - ny * ny);
    const start = Math.max(0, Math.floor((1 - half) * n * .5)), end = Math.min(n, Math.ceil((1 + half) * n * .5));
    for (let x = start; x < end; x++) {
      const nx = (2 * x + 1) / n - 1, r2 = nx * nx + ny * ny;
      if (r2 >= 1) continue;
      const nz = Math.sqrt(1 - r2), off = 4 * (y * n + x);
      const wx = right[0] * nx + up[0] * ny + front[0] * nz;
      const wy = right[1] * nx + up[1] * ny + front[1] * nz;
      const wz = right[2] * nx + up[2] * ny + front[2] * nz;
      const lon = Math.atan2(-wz, wx) / (2 * Math.PI) + .5 + longitude[id], u = lon - Math.floor(lon);
      const v = Math.acos(Math.max(-1, Math.min(1, wy))) / Math.PI;
      if (id === 'sun') {
        const swirl = Math.sin(u * 32 + 2 * Math.sin(v * 23)) + Math.cos(v * 45 + Math.sin(u * 33));
        const grain = .5 + .5 * Math.sin(u * 370 + swirl * 2.3) * Math.cos(v * 250 + 3 * swirl), limb = .52 + .48 * Math.pow(nz, .45);
        buf[off] = 255;
        buf[off + 1] = (183 + grain * 27 + swirl * 8) * limb;
        buf[off + 2] = (84 + grain * 35 + swirl * 12) * limb;
      } else if (texture) {
        sample(texture, u, v, rgb, 3);
        if (cloud) {
          sample(cloud, u, v, mask, 1);
          const coverage = mask[0] / 255 * .82;
          rgb[0] += (245 - rgb[0]) * coverage;
          rgb[1] += (250 - rgb[1]) * coverage;
          rgb[2] += (252 - rgb[2]) * coverage;
        }
        const incidence = Math.max(0, nx * lx + ny * ly + nz * lz);
        const light = .20 + 1.08 * Math.pow(incidence, .63), rim = earth ? Math.pow(1 - nz, 3) * (.38 + .62 * incidence) : 0;
        buf[off] = rgb[0] * light + rim * 32;
        buf[off + 1] = rgb[1] * light + rim * 119;
        buf[off + 2] = rgb[2] * light + rim * 190;
      }
      buf[off + 3] = Math.min(1, (1 - Math.sqrt(r2)) * n * .52) * 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return surface.transferToImageBitmap();
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async ({ data: request }: MessageEvent<GlobeRequest>) => {
  const result: GlobeResult = { id: request.id, key: request.key };
  try {
    result.image = await render(request);
  } catch {
    // The painter uses the packaged photograph when sampling fails.
  }
  scope.postMessage(result, result.image ? [result.image] : []);
};
