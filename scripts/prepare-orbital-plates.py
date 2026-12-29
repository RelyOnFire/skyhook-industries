"""Rebuild the software camera's optical plates with Pillow and NumPy.

Run from the repository root. Supply the original Earth, Moon and Phobos JPEGs
with their --*-photo arguments for an offline build. Mercury and Ceres use
the site's credited planetary surface maps.
"""

import argparse
import io
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
TEXTURES = ROOT / "public/textures"
OUTPUT = ROOT / "public/expeditions/orbit"
EARTH_SOURCE = "https://images-assets.nasa.gov/image/iss047e069406/iss047e069406~orig.jpg"
MOON_SOURCE = "https://images-assets.nasa.gov/image/as16-118-18964/as16-118-18964~orig.jpg"
PHOBOS_SOURCE = "https://d2pn8kiwq2w21t.cloudfront.net/original_images/jpegPIA10368.jpg"
SIZE = (3200, 2000)


def earth(photo):
    with Image.open(photo) as original:
        w, h = SIZE
        resized = original.convert("RGB").resize(
            (w, round(w * original.height / original.width)), Image.Resampling.LANCZOS
        )
        top = 475
        # Fade out the colour of the photographed sky above the image gate.
        # Smoothing the narrow seam keeps individual sensor pixels from streaking.
        row = np.asarray(resized.crop((0, 0, w, 1)).filter(ImageFilter.GaussianBlur(12)))
        falloff = np.exp((np.arange(top)[:, None, None] - top) / 58)
        edge = np.uint8(np.round(np.array([1, 1, 3]) * (1 - falloff) + row * falloff))
        plate = Image.new("RGB", SIZE)
        plate.paste(Image.fromarray(edge), (0, 0))
        plate.paste(resized, (0, top))
        plate.save(OUTPUT / "earth.webp", quality=91, method=6)


def moon(photo):
    with Image.open(photo) as original:
        w, h = SIZE
        # Centre the photographed limb above the field and retain Leonov crater.
        factor = original.width / w
        top = 540 * factor
        crop = (0, top, original.width, top + h * factor)
        plate = original.convert("RGB").resize(SIZE, Image.Resampling.LANCZOS, box=crop)
        plate.save(OUTPUT / "moon.webp", quality=92, method=6)


def phobos(photo):
    # HiRISE PIA10368. Remove the dark detector footprint in empty sky, then
    # roll the original to put its sunlit flank on the camera's sunward side.
    # Preserve the photographed limb, shadows, colour and handedness.
    with Image.open(photo) as original:
        rgb = original.convert("RGB")
        image = np.asarray(rgb, dtype=np.float32)
        brightness = image.max(axis=2)
        gate = np.clip((brightness - 12) / 22, 0, 1)
        rgb = Image.fromarray(np.uint8(image * gate[:, :, None]))
        rolled = rgb.rotate(155, Image.Resampling.BICUBIC, expand=True)
        # Use the visible limb for framing, ignoring isolated detector pixels.
        bbox = rolled.convert("L").point(lambda v: 255 if v > 24 else 0).getbbox()
        square = max(bbox[2] - bbox[0], bbox[3] - bbox[1]) * 1.035
        cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
        crop = (round(cx-square/2), round(cy-square/2), round(cx+square/2), round(cy+square/2))
        rolled.crop(crop).resize((2560, 2560), Image.Resampling.LANCZOS).save(
            OUTPUT / "phobos.webp", quality=91, method=6
        )


def linear(rgb):
    return np.where(rgb < 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def encode(rgb):
    rgb = np.clip(rgb, 0, 1)
    rgb = np.where(rgb < 0.0031308, 12.92 * rgb, 1.055 * rgb ** (1 / 2.4) - 0.055)
    return (rgb * 255 + 0.5).astype("uint8")


def planet(site, body, radius, distance, lat, lon):
    # Fixed-framing baseline for a mounted lens. The software camera pans the
    # oversized plates; the WebGL renderer reprojects the full sphere live.
    tex = linear(
        np.asarray(Image.open(TEXTURES / (body + ".webp")).convert("RGB")).astype("float32") / 255
    )
    htex, wtex = tex.shape[:2]
    w, h = SIZE
    lens = np.tan(np.deg2rad(28))
    lat, lon = np.deg2rad([lat, lon])
    eye = np.array([0, distance / radius, 0])
    east = np.array([-np.sin(lon), 0, -np.cos(lon)])
    radial = np.array([np.cos(lat) * np.cos(lon), np.sin(lat), -np.cos(lat) * np.sin(lon)])
    geo = np.stack((east, radial, np.cross(east, radial)))
    dip = np.arccos(radius / distance) + 0.16
    forward = np.array([0, -np.sin(dip), -np.cos(dip)])
    right = np.array([1.0, 0, 0])
    up = np.cross(right, forward)
    roll = -0.14
    right, up = (right * np.cos(roll) + up * np.sin(roll), up * np.cos(roll) - right * np.sin(roll))
    # Airless bodies have a sharp limb.
    sun = np.array([-0.62, 0.68, -0.42])
    sun /= np.linalg.norm(sun)
    sky = np.array([0.00035, 0.0004, 0.00052])
    plate = np.empty((h, w, 3), dtype="uint8")
    for first in range(0, h, 64):
        rows = np.arange(first, min(h, first + 64))[:, None, None]
        sy = (1 - 2 * (rows + 0.5) / h) * lens
        sx = (2 * (np.arange(w)[None, :, None] + 0.5) / w - 1) * lens * w / h
        ray = forward + sx * right + sy * up
        ray /= np.linalg.norm(ray, axis=2, keepdims=True)
        along = -ray @ eye
        disc = 1 - (eye @ eye - along * along)
        ok = (along > 0) & (disc >= 0)
        normal = eye + ray * (along - np.sqrt(np.maximum(0, disc)))[:, :, None]
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        xyz = normal @ geo
        gx = (np.arctan2(-xyz[:, :, 2], xyz[:, :, 0]) / (2 * np.pi) + 0.5) * wtex - 0.5
        gy = (0.5 - np.arcsin(np.clip(xyz[:, :, 1], -1, 1)) / np.pi) * htex - 0.5
        x0 = np.floor(gx).astype(int)
        y0 = np.floor(gy).astype(int)
        dx = (gx - x0)[:, :, None]
        dy = (gy - y0)[:, :, None]
        x = x0 % wtex
        y = np.clip(y0, 0, htex - 1)
        x1 = (x0 + 1) % wtex
        y1 = np.clip(y0 + 1, 0, htex - 1)
        albedo = (tex[y, x] * (1 - dx) + tex[y, x1] * dx) * (1 - dy) + (
            tex[y1, x] * (1 - dx) + tex[y1, x1] * dx
        ) * dy
        incidence = np.maximum(0, normal @ sun)
        emission = np.maximum(0, -(normal * ray).sum(axis=2))
        # A Lommel-Seeliger disk term avoids a waxy Lambertian ball on airless bodies.
        disk = 2 * incidence / np.maximum(0.01, incidence + emission)
        factor = 0.055 + 0.96 * (0.58 * disk + 0.42 * incidence)
        radiance = albedo * factor[:, :, None]
        plate[first : first + len(rows)] = encode(np.where(ok[:, :, None], radiance, sky))
    Image.fromarray(plate).save(OUTPUT / (site + ".webp"), quality=92, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--earth-photo", type=Path)
    parser.add_argument("--moon-photo", type=Path)
    parser.add_argument("--phobos-photo", type=Path)
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    earth(args.earth_photo or io.BytesIO(urlopen(EARTH_SOURCE, timeout=60).read()))
    moon(args.moon_photo or io.BytesIO(urlopen(MOON_SOURCE, timeout=60).read()))
    phobos(args.phobos_photo or io.BytesIO(urlopen(PHOBOS_SOURCE, timeout=60).read()))
    for frame in [
        ("mercury", "mercury", 2439.7, 2760, 7, -41),
        ("ceres", "ceres", 469.7, 565, 4, 80),
    ]:
        planet(*frame)
