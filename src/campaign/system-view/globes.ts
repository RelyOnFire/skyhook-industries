import { bodies, type Body, type Projection, type Vec } from './geometry.js';

export type GlobeRequest = { id: Body; key: string; size: number; right: Vec; up: Vec; front: Vec };
export type GlobeResult = { id: Body; key: string; image?: ImageBitmap };

type Disc = {
  placeholder: HTMLCanvasElement;
  fallback?: HTMLImageElement;
  failed: boolean;
  image?: ImageBitmap;
  imageKey?: string;
  requested?: GlobeRequest;
  busy: boolean;
  orientation: string;
  turnedAt: number;
  refine?: number;
};

function placeholder(id: Body) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(23, 22, 3, 33, 33, 38);
  glow.addColorStop(0, id === 'sun' ? '#ffebc5' : bodies[id].color);
  glow.addColorStop(1, id === 'sun' ? '#e79b4d' : '#111822');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(32, 32, 31.7, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

// Keep the last textured disc drawable while the worker samples the new camera angle.
export function globePainter(invalidate: () => void) {
  const discs = new Map<Body, Disc>();
  let worker: Worker | undefined;
  let alive = true, suspended = false;

  function fallback(id: Body, disc: Disc) {
    if (id === 'sun' || disc.fallback) return;
    const image = new Image();
    disc.fallback = image;
    image.decoding = 'async';
    image.onload = () => { if (alive) invalidate(); };
    image.src = '/planets/' + id + '.webp';
  }

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    for (const [id, disc] of discs) {
      disc.busy = false;
      fallback(id, disc);
    }
    invalidate();
  }

  function send(disc: Disc) {
    const request = disc.requested;
    if (suspended || !worker || !request || disc.failed || disc.busy || request.key === disc.imageKey) return;
    disc.busy = true;
    try {
      worker.postMessage(request);
    } catch {
      stopWorker();
    }
  }

  try {
    if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function') {
      worker = new Worker(new URL('./globe-worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = stopWorker;
      worker.onmessage = ({ data }: MessageEvent<GlobeResult>) => {
        const disc = discs.get(data.id);
        if (!alive || !disc) {
          data.image?.close();
          return;
        }
        disc.busy = false;
        if (data.image) {
          disc.image?.close();
          disc.image = data.image;
          disc.imageKey = data.key;
          send(disc); // Camera changes during sampling collapse to the newest request.
        } else {
          disc.failed = true;
          fallback(data.id, disc);
        }
        invalidate();
      };
    }
  } catch {
    worker = undefined;
  }

  function get(id: Body, diameter: number, view: Projection): CanvasImageSource {
    let disc = discs.get(id);
    if (!disc) {
      disc = { placeholder: placeholder(id), busy: false, failed: false, orientation: '', turnedAt: -Infinity };
      discs.set(id, disc);
    }
    if (!worker || disc.failed) {
      fallback(id, disc);
      if (disc.fallback?.complete && disc.fallback.naturalWidth) return disc.fallback;
      return disc.image ?? disc.placeholder;
    }

    // Quarter-octave resolution bands avoid resampling for tiny changes in apparent size.
    const band = Math.ceil(4 * Math.log2(Math.max(1, diameter))) / 4;
    const desired = Math.min(1280, Math.max(32, Math.ceil(2 ** band)));
    const orientation = [...view.front, ...view.right].map(v => Math.round(v * 180)).join('/');
    const now = performance.now();
    if (disc.orientation !== orientation) {
      if (disc.orientation) disc.turnedAt = now;
      disc.orientation = orientation;
    }
    const settling = desired > 384 && now - disc.turnedAt < 150;
    if (settling && disc.refine === undefined) {
      const current = disc;
      current.refine = window.setTimeout(() => {
        current.refine = undefined;
        if (alive) invalidate();
      }, 160);
    }
    const size = settling ? 384 : desired;
    const key = size + '/' + orientation;
    if (disc.requested?.key !== key) {
      disc.requested = { id, size, key, right: view.right, up: view.up, front: view.front };
      send(disc);
    }
    return disc.image ?? disc.placeholder;
  }

  function dispose() {
    alive = false;
    worker?.terminate();
    for (const disc of discs.values()) {
      disc.image?.close();
      if (disc.refine !== undefined) clearTimeout(disc.refine);
      if (disc.fallback) disc.fallback.onload = null;
    }
    discs.clear();
  }

  return { get, dispose, suspend(value:boolean){
    suspended=value;
    if(!value)for(const disc of discs.values())send(disc);
  } };
}
