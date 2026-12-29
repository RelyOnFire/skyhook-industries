"""Bake all viewing directions in the spin plane for the Canvas2D exterior camera.

The spin axis is the panorama's horizontal axis. A row is one angle around
that axis, with horizontal distance measured in tangent-plane units. A rotating
camera can therefore project a row using one scaled drawImage operation.
All input is local, with source imagery credited in public/textures/README.md.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PHOTOS = ROOT / "public/expeditions/orbit"
TEXTURES = ROOT / "public/textures"
WIDTH, HEIGHT, HALF_WIDTH = 2304, 6144, 1.8
FRAMES = {
    "earth": (6371, 6761, 16.5, -79.5, -.16),
    "moon": (1737.4, 1937.4, 4, 148.36, .20),
    "mercury": (2439.7, 2760, 7, -41, -.115),
    "ceres": (469.7, 565, 4, 80, -.115),
}


def image(path):
    return np.asarray(Image.open(path).convert("RGB"))


def sample(texture, u, v, wrap=False):
    height, width = texture.shape[:2]
    x = u * width - .5
    y = np.clip(v * height - .5, 0, height - 1)
    if not wrap:
        x = np.clip(x, 0, width - 1)
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    dx, dy = (x - ix)[..., None], (y - iy)[..., None]
    x0 = ix % width
    x1 = (ix + 1) % width if wrap else np.minimum(ix + 1, width - 1)
    y1 = np.minimum(iy + 1, height - 1)
    return ((1 - dy) * ((1 - dx) * texture[iy, x0] + dx * texture[iy, x1])
            + dy * ((1 - dx) * texture[y1, x0] + dx * texture[y1, x1]))


def axis_matrix(axis, angle):
    c, s = np.cos(angle), np.sin(angle)
    if axis == "x":
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == "y":
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def render(site):
    radius, distance, lat, lon, roll = FRAMES[site]
    lat, lon = np.deg2rad([lat, lon])
    east = np.array([-np.sin(lon), 0, -np.cos(lon)])
    up = np.array([np.cos(lat)*np.cos(lon), np.sin(lat), -np.cos(lat)*np.sin(lon)])
    geo = np.stack((east, up, np.cross(east, up)))
    height = distance / radius
    photo_lens = np.tan(np.deg2rad(27)) * 1.07
    depression = np.arctan(.376 * photo_lens) if site in ("earth", "moon") else .15
    tilt = -np.arccos(1 / height) - depression
    mount = axis_matrix("y", -.055) @ axis_matrix("x", tilt) @ axis_matrix("z", roll)
    sun = np.array([-.72, .64, .34])
    sun /= np.linalg.norm(sun)
    terrain = image(TEXTURES / (site + ".webp"))
    earth = site == "earth"
    clouds = image(TEXTURES / "earth-clouds.webp") if earth else None
    regional = image(TEXTURES / "earth-launch-atlantic.webp") if earth else None
    output = np.empty((HEIGHT, WIDTH, 3), dtype=np.uint8)
    x = (2 * (np.arange(WIDTH) + .5) / WIDTH - 1) * HALF_WIDTH
    for start in range(0, HEIGHT, 32):
        rows = np.arange(start, min(start + 32, HEIGHT))
        theta = ((rows + .5) / HEIGHT - .5) * 2 * np.pi
        local = np.stack(np.broadcast_arrays(x[None, :], -np.sin(theta)[:, None], -np.cos(theta)[:, None]), axis=-1)
        ray = local @ mount.T
        ray /= np.linalg.norm(ray, axis=-1, keepdims=True)
        along = -height * ray[..., 1]
        impact = height * np.sqrt(np.maximum(0, 1 - ray[..., 1]**2))
        hit = (along > 0) & (impact < 1)
        colour = np.full(ray.shape, [1., 2., 4.])
        if hit.any():
            q = ray[hit] * (along[hit] - np.sqrt(1 - impact[hit]**2))[:, None]
            q[:, 1] += height
            n = q @ geo
            u = np.arctan2(-n[:, 2], n[:, 0]) / (2*np.pi) + .5
            v = np.arccos(np.clip(n[:, 1], -1, 1)) / np.pi
            rgb = sample(terrain, u, v, wrap=True)
            light = np.maximum(0, q @ sun)
            if earth:
                ru, rv = (u - 75/360)/(65/360), (v - .5 + 55/180)/(55/180)
                edge = np.minimum.reduce([ru, rv, 1-ru, 1-rv])
                mix = np.clip(edge / .017, 0, 1)[:, None]
                rgb += (sample(regional, ru, rv) - rgb) * mix
                # Preserve broad satellite weather systems; use finer octaves of
                # that same field to break up the low-resolution cloud edges.
                coarse = sample(clouds, u, v, True)[:, :1] / 255
                fine = sample(clouds, (u*6.7+.2)%1, (v*6.7+.71)%1, True)[:, :1] / 255
                fine += .45*sample(clouds, (u*27+.24)%1, (v*27+.09)%1, True)[:, :1]/255
                cloud = np.clip((coarse * (.7 + 1.15*fine) - .08) * 1.5, 0, 1)
                # Ocean radiance in the atmosphere persists even directly below
                # the camera; raw satellite albedo alone makes the sea black.
                sea = np.clip((rgb[:, 2]-rgb[:, 0]-4)/16, 0, 1)[:, None]
                rgb += sea*np.array([17, 44, 71])
                rgb = rgb * (1 - cloud*.91) + np.array([225, 238, 250]) * cloud*.91
                grazing = (1 + np.sum(q*ray[hit], axis=1))**3
                haze = (.31 + .23*light)*grazing
                rgb = rgb*(1-haze[:, None]) + np.array([121, 171, 210])*haze[:, None]
            colour[hit] = rgb * (.45 + .65 * np.sqrt(light))[:, None]
        if earth:
            air = (along > 0) & (impact >= 1)
            colour[air] += np.exp(-(impact[air, None]-1)*radius/13) * np.array([63, 135, 223])
        output[rows] = np.uint8(np.clip(colour + .5, 0, 255))
    Image.fromarray(output).save(PHOTOS / (site + "-swing.webp"), quality=86, method=5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sites", nargs="*", default=list(FRAMES))
    for site in parser.parse_args().sites:
        render(site)
