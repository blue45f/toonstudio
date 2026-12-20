"""장소별 마감 재질에 쓰는 sRGB 색과 기초 도형."""
CONCRETE = "#b8b4ac"
CONCRETE_DARK = "#8f8b84"
STEEL = "#5c6670"
STEEL_LIGHT = "#9fb2bd"
GLASS = "#a8c8d8"
WOOD = "#9a6b42"
WOOD_DARK = "#6e4a2c"
BRICK = "#a15c48"
WHITE = "#eef0ea"
CHARCOAL = "#3c4147"
ROOF_TILE = "#4a4f57"
ACCENT_RED = "#c0453a"
ACCENT_BLUE = "#3a6ea5"
ACCENT_GREEN = "#5d8a5a"
ACCENT_YELLOW = "#e0b84f"
FABRIC = "#7a9e7e"
GROUND = "#a9a49a"
GROUND_GREEN = "#7d9b6a"


def box(cx, cy, cz, sx, sy, sz, color, rot_y=0.0, name="box"):
    return {"shape": "box", "c": (cx, cy, cz), "s": (sx, sy, sz),
            "color": color, "rot": rot_y, "name": name}


def cyl(cx, cy, cz, r, h, color, rot_z=0.0, seg=14, name="cylinder"):
    return {"shape": "cyl", "c": (cx, cy, cz), "s": (r, h),
            "color": color, "rot": rot_z, "seg": seg, "name": name}


def gable(cx, cy, cz, sx, sy, sz, color, name="gable"):
    """X축을 따라 지붕 용마루가 놓인 삼각기둥."""
    return {"shape": "gable", "c": (cx, cy, cz), "s": (sx, sy, sz),
            "color": color, "rot": 0.0, "name": name}


def triangulate_faces(faces):
    tris = []
    for f in faces:
        for i in range(1, len(f) - 1):
            tris.append((f[0], f[i], f[i + 1]))
    return tris


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
