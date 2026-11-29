"""Remesh voxel Blender : fusionne les régions de peau en un corps étanche."""
import bpy
import math
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
inp, outp, pitch = argv[0], argv[1], float(argv[2])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.obj(filepath=inp)
imported = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not imported:
    raise SystemExit('aucun maillage importé')
for o in imported:
    o.select_set(True)
obj = imported[0]
bpy.context.view_layer.objects.active = obj

mesh = obj.data
import mathutils
mesh.transform(mathutils.Matrix.Rotation(-math.pi / 2.0, 4, 'X'))
mesh.update()
mesh.remesh_voxel_size = pitch
mesh.remesh_voxel_adaptivity = 0.0
bpy.ops.object.voxel_remesh()

bpy.ops.export_mesh.ply(filepath=outp, use_selection=True)
print('REMESH', obj.name, 'faces', len(mesh.polygons), 'pitch', pitch)
