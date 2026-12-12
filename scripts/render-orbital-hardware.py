"""Bake the live orbital camera meshes to transparent Cycles optical layers.

From the repo root, after npm install, with @napi-rs/canvas available to Node:
    blender -b -t 4 -P scripts/render-orbital-hardware.py
An optional site name after -- regenerates only that site's two mount states.
The camera frame, focal length and principal point match orbital-fallback.ts.
"""

import base64
import json
from math import radians, tan
from pathlib import Path
import subprocess
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/expeditions/orbit"
# Bundle the same typed meshes as the live camera. The tiny DOM shim only
# supplies drawing surfaces for its procedural materials and engraved nameplate.
EXPORT = r"""
const fs=require('node:fs');
const {createCanvas}=require(require.resolve('@napi-rs/canvas',{paths:[process.cwd()]}));
global.document={createElement(){return createCanvas(1,1)}};
const {createOrbitalHardware}=require('./rig.cjs');
const [site, state, dir]=process.argv.slice(2);
const rig=createOrbitalHardware(site,state==='guide');
const b64=a=>Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength).toString('base64');
const parts=rig.group.children.map(({geometry:g,material:m},i)=>{
 const images={};
 for (const [k,t] of [['colorMap',m.map],['reliefMap',m.bumpMap]]) {
  if(t){const file=dir+'/'+i+'-'+k+'.png';fs.writeFileSync(file,t.image.toBuffer('image/png'));images[k]=file;}
 }
 return {p:b64(g.attributes.position),n:b64(g.attributes.normal),uv:b64(g.attributes.uv),
   name:m.name,color:m.color.toArray(),metal:m.metalness,rough:m.roughness,repeat:m.map?.repeat.toArray()||[1,1],...images};
});
fs.writeFileSync(dir+'/mesh.json',JSON.stringify(parts));
"""


def geometry(parts):
    for i, part in enumerate(parts):

        def attribute(name, dim):
            return np.frombuffer(base64.b64decode(part[name]), dtype="<f4").reshape(-1, dim)

        vertices, normals, uv = attribute("p", 3), attribute("n", 3), attribute("uv", 2)
        num = len(vertices)
        mesh = bpy.data.meshes.new(part["name"])
        mesh.vertices.add(num)
        mesh.vertices.foreach_set("co", vertices.reshape(-1))
        mesh.loops.add(num)
        mesh.loops.foreach_set("vertex_index", np.arange(num, dtype="i"))
        mesh.polygons.add(num // 3)
        mesh.polygons.foreach_set("loop_start", np.arange(0, num, 3, dtype="i"))
        mesh.polygons.foreach_set("use_smooth", np.ones(num // 3, dtype=bool))
        mesh.update(calc_edges=True)
        mesh.normals_split_custom_set_from_vertices(normals)
        mesh.uv_layers.new().data.foreach_set("uv", uv.reshape(-1))
        obj = bpy.data.objects.new(part["name"], mesh)
        bpy.context.scene.collection.objects.link(obj)
        mat = bpy.data.materials.new(part["name"])
        mat.use_nodes = True
        nt = mat.node_tree
        shader = nt.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (*part["color"], 1)
        shader.inputs["Metallic"].default_value = part["metal"]
        shader.inputs["Roughness"].default_value = part["rough"]
        mesh.materials.append(mat)

        def texture(k):
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = bpy.data.images.load(part[k])
            uv_node = nt.nodes.new("ShaderNodeTexCoord")
            tiled = nt.nodes.new("ShaderNodeVectorMath")
            tiled.operation = "MULTIPLY"
            tiled.inputs[1].default_value = (*part["repeat"], 1)
            nt.links.new(uv_node.outputs["UV"], tiled.inputs[0])
            nt.links.new(tiled.outputs[0], t.inputs[0])
            return t

        if part.get("colorMap"):
            tex = texture("colorMap")
            mult = nt.nodes.new("ShaderNodeMixRGB")
            mult.blend_type = "MULTIPLY"
            mult.inputs[0].default_value = 1
            nt.links.new(tex.outputs["Color"], mult.inputs[1])
            mult.inputs[2].default_value = (*part["color"], 1)
            nt.links.new(mult.outputs[0], shader.inputs["Base Color"])
        if part.get("reliefMap"):
            tex = texture("reliefMap")
            tex.image.colorspace_settings.name = "Non-Color"
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Distance"].default_value = 0.006
            bump.inputs["Strength"].default_value = 0.4
            nt.links.new(tex.outputs["Color"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], shader.inputs["Normal"])


def render(parts, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    geometry(parts)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 4
    scene.world = bpy.data.worlds.new("Planet reflection")
    scene.world.use_nodes = True
    nt = scene.world.node_tree
    bg = nt.nodes.get("Background")
    bg.inputs[0].default_value = (0.24, 0.32, 0.4, 1)
    bg.inputs[1].default_value = 0.58
    d = bpy.data.lights.new("Sunlight", "SUN")
    d.energy = 3.55
    d.angle = radians(0.55)
    d.color = (1, 0.965, 0.91)
    obj = bpy.data.objects.new("Sunlight", d)
    scene.collection.objects.link(obj)
    obj.rotation_euler = Vector((0.70, -0.65, -0.4)).to_track_quat("-Z", "Y").to_euler()
    bounce = bpy.data.lights.new("Earthshine", "AREA")
    bounce.energy = 90
    bounce.shape = "DISK"
    bounce.size = 6
    bounce.color = (0.65, 0.79, 1)
    lamp = bpy.data.objects.new("Earthshine", bounce)
    scene.collection.objects.link(lamp)
    lamp.location = (-2, -3, 1)
    lamp.rotation_euler = (
        (Vector((1, -0.6, -2.3)) - lamp.location).to_track_quat("-Z", "Y").to_euler()
    )
    cam = bpy.data.cameras.new("Exterior optic")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 32
    cam.lens = 16 / tan(radians(40))
    cam.shift_x = 0.25
    cam.shift_y = -0.10
    eye = bpy.data.objects.new("Exterior optic", cam)
    scene.collection.objects.link(eye)
    scene.camera = eye
    scene.render.resolution_x = 2200
    scene.render.resolution_y = 1600
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 93
    scene.view_settings.view_transform = "AgX"
    scene.render.filepath = str(OUTPUT / (name + ".webp"))
    bpy.ops.render.render(write_still=True)


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    (tmp / "export.cjs").write_text(EXPORT)
    subprocess.run(
        [
            str(ROOT / "node_modules/.bin/esbuild"),
            "src/campaign/system-view/orbital-hardware.ts",
            "--bundle",
            "--platform=node",
            "--format=cjs",
            "--outfile=" + str(tmp / "rig.cjs"),
        ],
        cwd=ROOT,
        check=True,
    )
    sites = (
        sys.argv[sys.argv.index("--") + 1 :]
        if "--" in sys.argv
        else ["earth", "moon", "phobos", "mercury", "ceres"]
    )
    OUTPUT.mkdir(exist_ok=True, parents=True)
    for site in sites:
        for state in ["guide", "survey"]:
            subprocess.run(
                ["node", str(tmp / "export.cjs"), site, state, str(tmp)], cwd=ROOT, check=True
            )
            render(json.loads((tmp / "mesh.json").read_text()), site + "-" + state)
