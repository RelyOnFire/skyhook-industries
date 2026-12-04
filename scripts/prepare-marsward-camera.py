"""Build the Mars-facing berth's equatorial atlas and camera-ray lookup.
Usage: python scripts/prepare-marsward-camera.py /path/to/8k_mars.jpg
"""
from pathlib import Path
import math
import sys
import numpy as np
from PIL import Image

out = Path(__file__).resolve().parents[1] / 'public/expeditions/orbit'
atlas = Image.open(sys.argv[1]).convert('RGB')
assert atlas.size == (8192, 4096)
atlas.crop((0, 2048, 8192, 2560)).save(out/'mars-equatorial.webp', quality=89, method=6)

# Camera faces south from an equatorial station. In this Mars-fixed local frame
# east is left, up is +Y and south is +Z. Range to nearest sphere intersection.
# The nominal 864 × 486 gate sits inside this overscan. The extra rays let the
# operator adjust boresight without sliding an unprojected cylindrical map.
w, h = 1248, 810
nominal_height = 486
column, row = np.meshgrid(np.arange(w)+.5, np.arange(h)+.5)
focal = nominal_height/(2*math.tan(math.radians(27)))
sx, sy = (column-w/2)/focal, (h/2-row)/focal
pitch = math.radians(-18)
length = np.sqrt(sx*sx+sy*sy+1)
east = -sx/length
up = (math.sin(pitch)+sy*math.cos(pitch))/length
south = (math.cos(pitch)-sy*math.sin(pitch))/length
radius, altitude = 3389.5, 150.
eye = 1+altitude/radius
delta = 1-eye**2*(1-up**2)
ground = (up<0)&(delta>=0)
distance = -eye*up-np.sqrt(np.maximum(0,delta))
lat = np.arcsin(np.clip(-distance*south,-1,1))
lon = np.arctan2(distance*east, eye+distance*up)
iy = np.clip(np.round(-lat*4096/math.pi),0,511).astype(int)
ix = np.round(lon*8192/(2*math.pi)).astype(int)%8192
# For missed rays store the strength of the thin dust-scattering limb. For
# hits store just the atlas address relative to the substation longitude.
tangent = np.where(up<0, radius*(eye*np.sqrt(1-up**2)-1), altitude)
glow = np.rint(211*np.exp(-np.maximum(tangent,0)/10.8)).astype(int)
code = np.where(ground, iy*8192+ix, 0x800000+glow)
rgb = np.stack(((code>>16)&255,(code>>8)&255,code&255),axis=-1).astype('uint8')
Image.fromarray(rgb).save(out/'marsward-optics.png', optimize=True)
# Still available immediately on opening the station, and usable when canvas
# readback is unavailable. The moving view uses this same projection.
phase = round((180-68)/360*8192)
samples = np.asarray(atlas)[2048+iy,(phase+ix)%8192].astype(float)
cosine = np.cos(iy*2*math.pi/8192)*np.cos(ix*2*math.pi/8192)
incidence=(eye*cosine-1)/np.sqrt(1+eye*eye-2*eye*cosine)
a = np.where(ground,211*np.maximum(0,1-incidence)**4,glow)[:,:,None]/255.
base = np.where(ground[:,:,None],samples,[0,1,3])
still = np.clip(base*(1-a)+np.array([194,133,98])*a,0,255)
Image.fromarray(still.astype('uint8')).save(out/'marsward-still.webp',quality=92,method=6)
