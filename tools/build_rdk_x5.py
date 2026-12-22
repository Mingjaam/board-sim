"""Turn the official RDK X5 PCB STEP export into the web model.

Input : assets/cad/rdk_x5_raw.glb   (cascadio conversion of D-Robotics'
        RDK_X5_LPDDR4_4266MHz_V1P0_pcb.stp, 877 solids, no colours, Z up, mm->m)
Output: web/models/glb/rdk_x5.glb   (Y up, origin at PCB centre, lowest point y=0,
        named parts with materials, small parts merged)

The STEP file carries geometry only, so materials are assigned here: named
connectors/ICs by their CAD solid, everything else by size.

    .venv/Scripts/python tools/build_rdk_x5.py
"""
import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial

SRC = 'assets/cad/rdk_x5_raw.glb'
DST = 'web/models/glb/rdk_x5.glb'

# CAD (x along the 85 mm side, y along the 56 mm side, z up, PCB top at z=0, mm)
# -> model (metres, Y up, USB/RJ45 edge facing -Z, lowest point at y=0).
Z_FLOOR = -4.5


def to_model(v_mm):
    v = np.asarray(v_mm, dtype=float)
    out = np.empty_like(v)
    out[:, 0] = -(v[:, 1] - 28.0)
    out[:, 1] = v[:, 2] - Z_FLOOR
    out[:, 2] = -(v[:, 0] - 42.5)
    return out / 1000.0


def mat(name, rgb, metal=0.0, rough=0.6):
    # Colours below are written as sRGB; glTF base colour factors are linear.
    lin = [c ** 2.2 for c in rgb]
    return PBRMaterial(name=name, baseColorFactor=[*lin, 1.0], metallicFactor=metal, roughnessFactor=rough)


M = {
    'pcb': mat('pcb', (0.07, 0.075, 0.085), 0.1, 0.45),
    'nickel': mat('nickel', (0.78, 0.78, 0.76), 1.0, 0.32),
    'gold': mat('gold', (0.95, 0.72, 0.28), 1.0, 0.3),
    'orange': mat('orange', (0.91, 0.36, 0.12), 0.0, 0.55),
    'black_plastic': mat('black_plastic', (0.09, 0.09, 0.1), 0.0, 0.6),
    'ffc': mat('ffc', (0.2, 0.17, 0.15), 0.0, 0.6),
    'beige': mat('beige', (0.85, 0.8, 0.68), 0.0, 0.6),
    'ic': mat('ic', (0.12, 0.12, 0.13), 0.0, 0.42),
    'soc': mat('soc', (0.42, 0.43, 0.45), 0.7, 0.3),
    'shield': mat('shield', (0.72, 0.73, 0.72), 1.0, 0.38),
    'mlcc': mat('mlcc', (0.62, 0.5, 0.36), 0.0, 0.7),
    'chip_r': mat('chip_r', (0.13, 0.13, 0.14), 0.0, 0.7),
    'inductor': mat('inductor', (0.3, 0.3, 0.31), 0.2, 0.8),
}

# CAD solid -> (part id, material). Identified from position/size against the
# datasheet's interface diagram.
NAMED = {
    'NAUO1': ('pcb', 'pcb'),
    'NAUO6': ('rj45', 'nickel'),
    'NAUO5': ('usb_stack_a', 'nickel'),
    'NAUO4': ('usb_stack_b', 'nickel'),
    'NAUO3': ('header40', 'split:orange'),
    'NAUO12': ('hdmi', 'nickel'),
    'NAUO10': ('audio', 'black_plastic'),
    'NAUO60': ('wifi_module', 'shield'),
    'NAUO126': ('soc', 'soc'),
    'NAUO125': ('ram', 'ic'),
    'NAUO7': ('poe_header', 'split:black_plastic'),
    'NAUO8': ('can_term_jumper', 'split:black_plastic'),
    'NAUO9': ('can', 'beige'),
    'NAUO13': ('usbc_power', 'nickel'),
    'NAUO14': ('usbc_device', 'nickel'),
    'NAUO15': ('micro_usb', 'nickel'),
    'NAUO61': ('csi0', 'ffc'),
    'NAUO62': ('csi1', 'ffc'),
    'NAUO122': ('dsi', 'ffc'),
    'NAUO16': ('microsd', 'nickel'),
    'NAUO111': ('wifi_antenna', 'ic'),
    'NAUO118': ('rtc_conn', 'beige'),
}


def split_header(mesh_mm, body):
    """Pin headers are one solid: plastic body (z 0..2.6 mm) vs. metal pins."""
    c = mesh_mm.triangles_center[:, 2]
    is_body = (c > -0.05) & (c < 2.6)
    a = mesh_mm.submesh([np.nonzero(is_body)[0]], append=True)
    b = mesh_mm.submesh([np.nonzero(~is_body)[0]], append=True)
    return [(a, body), (b, 'gold')]


def classify_small(size, zmin):
    """Unnamed solids are plain boxes: passives and ICs."""
    fx, fy = sorted(size[:2])
    h = size[2]
    if fy <= 2.3:                      # 0402..0805 passives
        return 'mlcc' if h >= 0.45 * fx else 'chip_r'
    if h >= 1.6 and fy <= 5.0:          # tall blocky parts: inductors, crystals
        return 'inductor'
    return 'ic'


def finish(mesh_mm, material):
    m = mesh_mm.copy()
    m.vertices = to_model(m.vertices)
    m.visual = trimesh.visual.TextureVisuals(material=M[material])
    return m


scene = trimesh.load(SRC)
out = trimesh.Scene()
merged = {}
report = []
for node in scene.graph.nodes_geometry:
    T, gname = scene.graph[node]
    g = scene.geometry[gname].copy()
    g.apply_transform(T)
    g.vertices = g.vertices * 1000.0          # work in CAD millimetres
    mn, mx = g.vertices.min(0), g.vertices.max(0)
    if node in NAMED:
        pid, mname = NAMED[node]
        pieces = split_header(g, mname.split(':')[1]) if mname.startswith('split:') else [(g, mname)]
        for i, (piece, pm) in enumerate(pieces):
            if len(piece.faces) == 0:
                continue
            out.add_geometry(finish(piece, pm), node_name=pid if i == 0 else f'{pid}__{pm}', geom_name=f'{pid}_{i}')
        report.append((pid, mn, mx))
    else:
        merged.setdefault(classify_small(mx - mn, mn[2]), []).append(g)

for mname, meshes in merged.items():
    big = trimesh.util.concatenate(meshes)
    out.add_geometry(finish(big, mname), node_name=f'misc_{mname}', geom_name=f'misc_{mname}')
    print(f'merged {len(meshes):4d} solids -> misc_{mname}')

out.export(DST)
b = out.bounds * 1000
print('model bounds mm', b.round(2).tolist())
print('\npart            CAD x            y              z   (mm)')
for pid, mn, mx in sorted(report):
    print(f'{pid:16s} {mn[0]:6.2f}..{mx[0]:6.2f}  {mn[1]:6.2f}..{mx[1]:6.2f}  {mn[2]:6.2f}..{mx[2]:6.2f}')
