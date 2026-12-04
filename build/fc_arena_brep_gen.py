
import math
import sys
import FreeCAD
import Part
import MeshPart
import numpy as np

V = FreeCAD.Vector

def make_pointed_arch_prism(span_w, jamb_h, arch_rise, z0, depth):
    """Exact two-centered Gothic pointed arch solid extruded along +Z from z0 to z0+depth."""
    hw = span_w * 0.5
    # Two-centered circle geometry: circle through (-hw, jamb_h) and (0, jamb_h + arch_rise) with horizontal center on y=jamb_h
    # Solve (cx + hw)^2 = cx^2 + arch_rise^2  =>  cx = (arch_rise^2 - hw^2) / (2 * hw)  (for pointed arch, arch_rise > hw*0.5)
    # Use smooth 3-point Part.Arc on each side for unconditional geometric stability!
    p_bl = V(-hw, -0.05, z0)
    p_br = V(hw, -0.05, z0)
    p_jr = V(hw, jamb_h, z0)
    p_jl = V(-hw, jamb_h, z0)
    p_top = V(0.0, jamb_h + arch_rise, z0)

    mid_r = V(hw * 0.56, jamb_h + arch_rise * 0.64, z0)
    mid_l = V(-hw * 0.56, jamb_h + arch_rise * 0.64, z0)

    edges = [
        Part.LineSegment(p_bl, p_br).toShape(),
        Part.LineSegment(p_br, p_jr).toShape(),
        Part.Arc(p_jr, mid_r, p_top).toShape(),
        Part.Arc(p_top, mid_l, p_jl).toShape(),
        Part.LineSegment(p_jl, p_bl).toShape(),
    ]
    wire = Part.Wire(edges)
    face = Part.Face(wire)
    return face.extrude(V(0.0, 0.0, depth))

def tessellate(shape, lin_def=0.045, ang_def=0.22):
    m = MeshPart.meshFromShape(Shape=shape, LinearDeflection=lin_def, AngularDeflection=ang_def, Relative=False)
    pts, tris = m.Topology
    verts = np.array([[p.x, p.y, p.z] for p in pts], dtype=np.float32)
    faces = np.array(tris, dtype=np.int32)
    return verts, faces

import os
out_npz = os.environ["BREP_OUT_NPZ"]
store = {}

# 1. Monumental Gothic Gatehouse Wall with 3-stepped B-Rep boolean archivolts, blind side arcades & chain winch pockets (`step_356_shot_1`)
wall = Part.makeBox(11.8, 8.8, 2.1, V(-5.9, 0.0, -1.05))
# Full through-opening so recessed dark-iron Bull Gate contrasts crisply inside the stone jamb!
wall = wall.cut(make_pointed_arch_prism(4.42, 3.82, 2.52, -1.25, 2.50))
# 3 Concentric Stepped Gothic Archivolt Recesses on -Z (front) and +Z (back)
for step_i, (sw, jh, ar, dp) in enumerate([(5.6, 4.1, 2.95, 0.24), (5.15, 3.98, 2.78, 0.44), (4.75, 3.88, 2.62, 0.64)]):
    wall = wall.cut(make_pointed_arch_prism(sw, jh, ar, -1.10, dp + 0.05))
    wall = wall.cut(make_pointed_arch_prism(sw, jh, ar, 1.05 - dp, dp + 0.05))
# Flanking Blind Pointed Wall Arcades (`step_356_shot_1` left & right of chains)
for sx in (-4.25, 4.25):
    blind_outer = make_pointed_arch_prism(2.35, 2.85, 1.45, -1.10, 0.28)
    blind_outer.translate(V(sx, 0.0, 0.0))
    wall = wall.cut(blind_outer)
    blind_inner = make_pointed_arch_prism(1.85, 2.70, 1.22, -1.10, 0.48)
    blind_inner.translate(V(sx, 0.0, 0.0))
    wall = wall.cut(blind_inner)
# Projecting Rectangular Stone Chain-Winch Housings (`step_356_shot_1` top of drawbridge chains)
for sx in (-2.55, 2.55):
    hood = Part.makeBox(0.86, 1.25, 0.62, V(sx - 0.43, 5.15, -1.52))
    pocket = Part.makeBox(0.50, 0.82, 0.55, V(sx - 0.25, 5.28, -1.56))
    wall = wall.fuse(hood.cut(pocket))
# Carved Corbel / Machicolation Cornice Frieze along top
cornice = Part.makeBox(12.2, 0.42, 2.46, V(-6.1, 8.42, -1.23))
wall = wall.fuse(cornice)
for cx in np.linspace(-5.6, 5.6, 15):
    corbel = Part.makeBox(0.32, 0.52, 2.38, V(float(cx) - 0.16, 7.95, -1.19))
    wall = wall.fuse(corbel)
store["gothic_gatehouse_wall_v"], store["gothic_gatehouse_wall_f"] = tessellate(wall, 0.065, 0.26)

# 2. Recessed Dark-Iron Bull/Demon Relief Gate Doors (`step_356_shot_1` & `step_177_shot_1`)
door_slab = make_pointed_arch_prism(4.55, 3.85, 2.55, -0.22, 0.36)
# Carve twin recessed Gothic door panels leaving heavy outer frame & central sword-spine stile
for sx in (-1.05, 1.05):
    panel_cut = make_pointed_arch_prism(1.68, 3.35, 1.75, -0.26, 0.14)
    panel_cut.translate(V(sx, 0.26, 0.0))
    door_slab = door_slab.cut(panel_cut)
# Central vertical Gothic sword-blade spine & 10 sweeping diagonal strapwork ribs
spine = Part.makeBox(0.16, 5.95, 0.44, V(-0.08, 0.15, -0.26))
door_slab = door_slab.fuse(spine)
for side in (-1.0, 1.0):
    for r_i, (y0, y1) in enumerate([(0.3, 3.6), (0.9, 4.1), (1.6, 4.5), (2.3, 4.8), (3.0, 5.1)]):
        p_a = V(side * 2.05, y0, -0.23)
        p_b = V(side * 0.18, y1, -0.23)
        rib_len = (p_b - p_a).Length
        rib = Part.makeCylinder(0.055, rib_len, p_a, p_b - p_a)
        door_slab = door_slab.fuse(rib)
store["bull_iron_doors_v"], store["bull_iron_doors_f"] = tessellate(door_slab, 0.05, 0.24)

# 3. Sculpted 3D Minotaur / Horned Bull Skull Relief Medallion (`step_356_shot_1` tympanum)
skull_parts = []
cranium = Part.makeSphere(0.46, V(0.0, 4.55, -0.24))
snout = Part.makeCone(0.36, 0.19, 0.82, V(0.0, 4.50, -0.26), V(0.0, -0.92, -0.38))
brow = Part.makeBox(0.92, 0.22, 0.38, V(-0.46, 4.62, -0.44))
bull_shape = cranium.fuse(snout).fuse(brow)
# Eye sockets boolean cut!
for sx in (-0.24, 0.24):
    eye = Part.makeSphere(0.13, V(sx, 4.52, -0.52))
    bull_shape = bull_shape.cut(eye)
# Swept 3D Curved Bull Horns via multi-section Part.makeLoft!
for side in (-1.0, 1.0):
    wires = []
    horn_pts = [
        (side * 0.34, 4.68, -0.28, 0.17),
        (side * 0.78, 4.76, -0.34, 0.145),
        (side * 1.18, 4.62, -0.38, 0.115),
        (side * 1.42, 4.86, -0.36, 0.085),
        (side * 1.32, 5.22, -0.30, 0.045),
        (side * 1.12, 5.42, -0.26, 0.018),
    ]
    for hx, hy, hz, hr in horn_pts:
        c = Part.makeCircle(hr, V(hx, hy, hz), V(side * 0.6, 0.5, 0.1))
        wires.append(Part.Wire([c]))
    horn_solid = Part.makeLoft(wires, True, False)
    bull_shape = bull_shape.fuse(horn_solid)
store["bull_skull_relief_v"], store["bull_skull_relief_f"] = tessellate(bull_shape, 0.14, 0.50)

# 4. Reusable Carved Gothic Pointed Arcade Bay (`4.0m` span, stepped archivolts + molded hood-rib + keystone + pilaster plinths/capitals, `gold_02`)
bay = Part.makeBox(4.0, 7.6, 0.92, V(-2.0, 0.0, -0.46))
bay = bay.cut(make_pointed_arch_prism(2.85, 4.25, 1.75, -0.60, 1.20))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, -0.50, 0.22))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, 0.28, 0.22))
# Projecting molded Gothic hood-mold arch rib & carved keystone on both faces (`gold_02`!)
for z_face in (-0.54, 0.44):
    hood_outer = make_pointed_arch_prism(3.56, 4.44, 2.14, z_face, 0.10)
    hood_inner = make_pointed_arch_prism(3.26, 4.38, 1.96, z_face - 0.02, 0.14)
    bay = bay.fuse(hood_outer.cut(hood_inner))
bay = bay.fuse(Part.makeBox(0.30, 0.46, 1.14, V(-0.15, 6.24, -0.57)))  # apex keystone boss
# Stepped pier plinth bases & corbelled impost capitals on jambs (`gold_02`!)
for sx in (-1.72, 1.72):
    bay = bay.fuse(Part.makeBox(0.68, 0.42, 1.16, V(sx - 0.34, 0.0, -0.58)))
    bay = bay.fuse(Part.makeBox(0.66, 0.26, 1.14, V(sx - 0.33, 4.18, -0.57)))
bay = bay.fuse(Part.makeBox(4.08, 0.34, 1.16, V(-2.04, 7.30, -0.58)))
for dx in np.linspace(-1.75, 1.75, 7):
    bay = bay.fuse(Part.makeBox(0.22, 0.28, 1.10, V(float(dx) - 0.11, 7.02, -0.55)))
store["gothic_arcade_bay_v"], store["gothic_arcade_bay_f"] = tessellate(bay, 0.15, 0.46)

# 5. Gothic Groin-Vault Ceiling Module (`4.4m x 4.4m` boolean intersecting pointed vaults)
vault_blk = Part.makeBox(4.4, 2.3, 4.4, V(-2.2, 0.0, -2.2))
cut_z = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x.rotate(V(0, 0, 0), V(0, 1, 0), 90.0)
vault_blk = vault_blk.cut(cut_z).cut(cut_x)
store["groin_vault_ceiling_v"], store["groin_vault_ceiling_f"] = tessellate(vault_blk, 0.15, 0.46)

# 6. Pierced Gothic Rose-Window Medallion (`radius=3.0m`, 8 boolean petal & cusp cutouts)
rose_disc = Part.makeCylinder(3.05, 0.38, V(0.0, 0.0, -0.19), V(0.0, 0.0, 1.0))
rose_disc = rose_disc.cut(Part.makeCylinder(0.52, 0.60, V(0.0, 0.0, -0.30), V(0.0, 0.0, 1.0)))
for i in range(8):
    ang = i * (2.0 * math.pi / 8.0)
    ca, sa = math.cos(ang), math.sin(ang)
    c1 = Part.makeCylinder(0.42, 0.60, V(ca * 2.12, sa * 2.12, -0.30), V(0.0, 0.0, 1.0))
    c2 = Part.makeCylinder(0.24, 0.60, V(ca * 1.20, sa * 1.20, -0.30), V(0.0, 0.0, 1.0))
    rose_disc = rose_disc.cut(c1).cut(c2)
store["rose_window_tracery_v"], store["rose_window_tracery_f"] = tessellate(rose_disc, 0.17, 0.52)

# 7. Industrial Root Bay Spotlight Can + 16-Hole Perforated Flange Shroud (`step_234_shot_1` & `step_246_shot_2`)
can_outer = Part.makeCylinder(0.68, 1.35, V(0.0, 0.0, 0.0), V(0.0, -1.0, 0.0))
can_inner = Part.makeCylinder(0.56, 0.55, V(0.0, -0.88, 0.0), V(0.0, -1.0, 0.0))
can_yoke = Part.makeBox(1.56, 0.95, 0.18, V(-0.78, -0.75, -0.09)).cut(
    Part.makeBox(1.32, 0.85, 0.30, V(-0.66, -0.82, -0.15))
)
spot_body = can_outer.cut(can_inner).fuse(can_yoke)
store["spotlight_housing_v"], store["spotlight_housing_f"] = tessellate(spot_body, 0.095, 0.38)

shroud = Part.makeCylinder(0.96, 0.22, V(0.0, -1.18, 0.0), V(0.0, -1.0, 0.0))
shroud = shroud.cut(Part.makeCylinder(0.55, 0.40, V(0.0, -1.10, 0.0), V(0.0, -1.0, 0.0)))
for i in range(12):
    ang = i * (2.0 * math.pi / 12.0)
    hx, hz = math.cos(ang) * 0.78, math.sin(ang) * 0.78
    hole = Part.makeCylinder(0.06, 0.40, V(hx, -1.10, hz), V(0.0, -1.0, 0.0))
    shroud = shroud.cut(hole)
store["spotlight_shroud_v"], store["spotlight_shroud_f"] = tessellate(shroud, 0.095, 0.40)

# 8. Articulated Industrial Robotic Arm Assembly (`step_234_shot_1` & `step_246_shot_2` mid-left)
ped = Part.makeCylinder(0.52, 0.45, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0))
turret = Part.makeCylinder(0.38, 0.55, V(0.0, 0.42, 0.0), V(0.0, 1.0, 0.0))
boom1 = Part.makeBox(0.36, 1.85, 0.46, V(-0.18, 0.80, -0.23))
for hy in (1.15, 1.55, 1.95, 2.30):
    boom1 = boom1.cut(Part.makeCylinder(0.11, 0.60, V(-0.30, hy, 0.0), V(1.0, 0.0, 0.0)))
boom1.rotate(V(0.0, 0.85, 0.0), V(1.0, 0.0, 0.0), 26.0)
elbow = Part.makeCylinder(0.28, 0.52, V(-0.26, 2.38, 0.78), V(1.0, 0.0, 0.0))
boom2 = Part.makeBox(0.26, 1.45, 0.32, V(-0.13, 2.35, 0.62))
for hy in (2.75, 3.15, 3.50):
    boom2 = boom2.cut(Part.makeCylinder(0.08, 0.45, V(-0.22, hy, 0.78), V(1.0, 0.0, 0.0)))
boom2.rotate(V(0.0, 2.38, 0.78), V(1.0, 0.0, 0.0), 68.0)
wrist = Part.makeCylinder(0.16, 0.36, V(0.0, 2.88, 2.02), V(0.0, 0.35, 0.94))
r_arm = ped.fuse(turret).fuse(boom1).fuse(elbow).fuse(boom2).fuse(wrist)
for ca in (0.0, 2.094, 4.188):
    claw = Part.makeBox(0.06, 0.08, 0.38, V(math.cos(ca) * 0.12 - 0.03, 2.98 + math.sin(ca) * 0.12 - 0.04, 2.28))
    r_arm = r_arm.fuse(claw)
store["robot_arm_v"], store["robot_arm_f"] = tessellate(r_arm, 0.095, 0.38)

# 9. Continuous 4-Strut Cloning Vat Structural Rig (`step_234_shot_1` — zero floating pillar caps!)
vat_base = Part.makeCylinder(1.04, 0.46, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0))
vat_base = vat_base.fuse(Part.makeCylinder(1.16, 0.14, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0)))
vat_top = Part.makeCylinder(1.04, 0.48, V(0.0, 4.02, 0.0), V(0.0, 1.0, 0.0))
vat_top = vat_top.fuse(Part.makeCylinder(1.16, 0.14, V(0.0, 4.36, 0.0), V(0.0, 1.0, 0.0)))
# Overhead twin steel feed conduits extending all the way into ceiling bulkhead at y=8.8!
for px in (-0.36, 0.36):
    vat_top = vat_top.fuse(Part.makeCylinder(0.16, 4.45, V(px, 4.45, 0.0), V(0.0, 1.0, 0.0)))
# 4 Continuous Vertical Steel Support Struts bolting vat_base to vat_top!
vat_rig = vat_base.fuse(vat_top)
for ang_deg in (35.0, 145.0, 215.0, 325.0):
    ar = math.radians(ang_deg)
    sx, sz = math.cos(ar) * 0.96, math.sin(ar) * 0.96
    strut = Part.makeBox(0.13, 4.42, 0.16, V(sx - 0.065, 0.05, sz - 0.08))
    vat_rig = vat_rig.fuse(strut)
store["cloning_vat_frame_v"], store["cloning_vat_frame_f"] = tessellate(vat_rig, 0.095, 0.38)

# 10. Boolean-Carved Monolithic Lamp Court Throne (`NODE_00` & `NODE_11`)
throne = Part.makeBox(2.5, 1.25, 1.8, V(-1.25, 0.0, -0.9))
throne = throne.cut(Part.makeBox(1.55, 0.58, 1.35, V(-0.775, 0.72, -1.0)))
back_wires = [
    Part.makePolygon([V(-1.18, 1.0, 0.35), V(1.18, 1.0, 0.35), V(1.18, 1.0, 0.88), V(-1.18, 1.0, 0.88), V(-1.18, 1.0, 0.35)]),
    Part.makePolygon([V(-0.82, 5.8, 0.48), V(0.82, 5.8, 0.48), V(0.82, 5.8, 0.82), V(-0.82, 5.8, 0.82), V(-0.82, 5.8, 0.48)]),
]
throne = throne.fuse(Part.makeLoft(back_wires, True, True))
throne = throne.cut(Part.makeCylinder(0.42, 0.35, V(0.0, 3.85, 0.25), V(0.0, 0.0, 1.0)))
store["throne_monolith_v"], store["throne_monolith_f"] = tessellate(throne, 0.035, 0.20)

# 11. Boolean-Slotted Tapered Tide Door Monolith (`prop_tide_lock.glb` & `NODE_14A`)
ob_wires = [
    Part.makePolygon([V(-0.35, 0.30, -0.25), V(0.35, 0.30, -0.25), V(0.35, 0.30, 0.25), V(-0.35, 0.30, 0.25), V(-0.35, 0.30, -0.25)]),
    Part.makePolygon([V(-0.26, 1.42, -0.19), V(0.26, 1.42, -0.19), V(0.26, 1.42, 0.19), V(-0.26, 1.42, 0.19), V(-0.26, 1.42, -0.19)]),
]
ob_shaft = Part.makeLoft(ob_wires, True, True)
# Boolean cut physical sunken top sword slot + front/back Dead Reckoning keyhole rings!
ob_shaft = ob_shaft.cut(Part.makeBox(0.24, 0.36, 0.065, V(-0.12, 1.12, -0.0325)))
for z_s in (-0.26, 0.16):
    ring_cut = Part.makeCylinder(0.155, 0.10, V(0.0, 0.94, z_s), V(0.0, 0.0, 1.0)).cut(
        Part.makeCylinder(0.11, 0.14, V(0.0, 0.94, z_s - 0.02), V(0.0, 0.0, 1.0))
    )
    groove = Part.makeBox(0.045, 0.78, 0.10, V(-0.0225, 0.48, z_s))
    ob_shaft = ob_shaft.cut(ring_cut).cut(groove)
store["tide_door_body_v"], store["tide_door_body_f"] = tessellate(ob_shaft, 0.018, 0.16)

# 12. Boolean-Hollowed Barrel-Vault Chest Hull (`prop_chest_wooden.glb` & `prop_chest_ornate.glb`)
c_base = Part.makeBox(1.00, 0.46, 0.64, V(-0.50, 0.06, -0.32))
c_lid = Part.makeCylinder(0.32, 1.00, V(-0.50, 0.52, 0.0), V(1.0, 0.0, 0.0))
c_lid = c_lid.common(Part.makeBox(1.04, 0.40, 0.68, V(-0.52, 0.50, -0.34)))
chest_solid = c_base.fuse(c_lid)
# Recessed side/front plank panels via boolean cut!
for sz in (-0.34, 0.29):
    for sx in (-0.24, 0.24):
        chest_solid = chest_solid.cut(Part.makeBox(0.34, 0.28, 0.05, V(sx - 0.17, 0.15, sz)))
store["chest_vault_hull_v"], store["chest_vault_hull_f"] = tessellate(chest_solid, 0.018, 0.16)

np.savez_compressed(out_npz, **store)
print(f"[freecad_brep] Built {len(store)//2} OpenCASCADE B-Rep solids -> {out_npz}")
