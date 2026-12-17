#!/usr/bin/env python3
"""항구 출연진(office-cast-harbor) 런타임 시트를 만든다.

원본: Google Flow(Nano Banana 3 / Omni 1.2 Flash)로 그린 걷기 시트 2304×1536(256×384 칸, 9열×4행, 발 기준선 376,
행 순서 아래·왼쪽·오른쪽·위). 런타임은 128×192 칸(발 y=188)을 쓰므로 정확히 절반으로 줄인다.

  python3 scripts/build-virtual-studio-office-cast-harbor.py --source <원본 폴더>/cast/out   # <키>/walk.png 를 읽어 다시 만든다
  python3 scripts/build-virtual-studio-office-cast-harbor.py --check                        # manifest 해시·크기·발 기준선만 검사

작업 자세(work.webp, 512×576 = 128×192 칸 4열×3행)는 아직 없다. 같은 폴더에 넣고 manifest의 work 항목을 채우면
런타임이 자동으로 앉은 자세를 쓴다(없으면 걷기 시트의 선 자세로 의자 곁에 선다).
"""
from __future__ import annotations

import argparse, hashlib, json, subprocess, sys, tempfile
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "apps/web/public/assets/virtual-studio/office-cast-harbor"
# 순서가 곧 STUDIO_CREW_KEYS 순서다(앞 두 명은 예전부터 있던 키라 저장된 아바타 번호가 바뀌지 않는다).
KEYS = ("nia", "junseo", "pado", "meok", "byeot", "teo", "gak", "hoek", "dan", "pan", "gyeol", "mal", "ul", "bit", "kong", "chaek", "hang")
COLS, ROWS = 9, 4
SRC_CELL, CELL = (256, 384), (128, 192)
FOOT_Y = 188
MAX_BYTES = 600 * 1024


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def clean_specks(cell):
    """칸 안에서 몸과 떨어진 2% 미만 얼룩을 지운다(numpy 배열, 제자리 수정)."""
    import numpy as np
    mask = cell[..., 3] > 12
    h, w = mask.shape
    labels = np.zeros((h, w), int)
    sizes = [0]
    for y, x in zip(*np.nonzero(mask)):
        if labels[y, x]:
            continue
        n = len(sizes); labels[y, x] = n; queue = deque([(y, x)]); count = 0
        while queue:
            i, j = queue.popleft(); count += 1
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    u, v = i + di, j + dj
                    if 0 <= u < h and 0 <= v < w and mask[u, v] and not labels[u, v]:
                        labels[u, v] = n; queue.append((u, v))
        sizes.append(count)
    if len(sizes) < 3:
        return
    big = max(sizes)
    bad = [i for i, s in enumerate(sizes) if i and s < big * 0.02]
    if bad:
        cell[np.isin(labels, bad)] = 0


def foot_rows(image) -> list[int]:
    """칸마다 가장 아래 불투명 행(칸 안 y)."""
    import numpy as np
    alpha = np.array(image.convert("RGBA"))[..., 3]
    rows = []
    for r in range(ROWS):
        for c in range(COLS):
            cell = alpha[r * CELL[1]:(r + 1) * CELL[1], c * CELL[0]:(c + 1) * CELL[0]]
            ys = np.nonzero((cell > 40).any(axis=1))[0]
            rows.append(int(ys.max()) if len(ys) else -1)
    return rows


def webp(png: Path, dest: Path, budget: int = MAX_BYTES) -> None:
    """무손실을 먼저 쓰고, 사람당 600KB(걷기+미리보기)를 넘으면 고품질 손실(알파는 무손실)로 낮춘다."""
    subprocess.run(["cwebp", "-quiet", "-lossless", "-z", "9", str(png), "-o", str(dest)], check=True)
    for quality in ("94", "90", "86"):
        if dest.stat().st_size <= budget:
            return
        subprocess.run(["cwebp", "-quiet", "-q", quality, "-alpha_q", "100", "-m", "6", "-sharp_yuv", str(png), "-o", str(dest)], check=True)


def entry(path: Path, width: int, height: int, **extra) -> dict:
    return {"path": path.relative_to(OUT).as_posix(), "width": width, "height": height, "bytes": path.stat().st_size, "sha256": sha(path), **extra}


def build(source: Path) -> None:
    import numpy as np
    from PIL import Image
    people = {}
    with tempfile.TemporaryDirectory() as tmp:
        for key in KEYS:
            src = source / key / "walk.png"
            sheet = np.array(Image.open(src).convert("RGBA"))
            assert sheet.shape[:2] == (SRC_CELL[1] * ROWS, SRC_CELL[0] * COLS), (key, sheet.shape)
            for r in range(ROWS):
                for c in range(COLS):
                    clean_specks(sheet[r * SRC_CELL[1]:(r + 1) * SRC_CELL[1], c * SRC_CELL[0]:(c + 1) * SRC_CELL[0]])
            full = Image.fromarray(sheet)
            walk = full.resize((CELL[0] * COLS, CELL[1] * ROWS), Image.Resampling.LANCZOS)
            preview = Image.new("RGBA", (384, 144))
            for r in range(ROWS):
                idle = full.crop((0, r * SRC_CELL[1], SRC_CELL[0], (r + 1) * SRC_CELL[1])).resize((96, 144), Image.Resampling.LANCZOS)
                preview.paste(idle, (r * 96, 0))
            folder = OUT / key
            folder.mkdir(parents=True, exist_ok=True)
            for name, image in (("preview", preview), ("walk", walk)):
                png = Path(tmp) / f"{key}-{name}.png"
                image.save(png)
                spent = (folder / "preview.webp").stat().st_size if name == "walk" else 0
                webp(png, folder / f"{name}.webp", MAX_BYTES - spent)
            people[key] = {
                "source": {"file": f"{key}/walk.png", "width": 2304, "height": 1536, "sha256": sha(src)},
                "walk": entry(folder / "walk.webp", walk.width, walk.height, columns=COLS, rows=ROWS),
                "preview": entry(folder / "preview.webp", 384, 144, columns=4, rows=1),
                "work": None,
            }
    manifest = {
        "version": 1,
        "createdAt": "2026-12-17",
        "tools": {"generator": "Google Flow", "models": ["Nano Banana 3", "Omni 1.2 Flash"]},
        "builder": "scripts/build-virtual-studio-office-cast-harbor.py",
        "cell": {"width": CELL[0], "height": CELL[1], "footY": FOOT_Y},
        "rows": ["down", "left", "right", "up"],
        "walkColumns": "0 정지 + 1~8 걷기",
        "workSheet": {"width": 512, "height": 576, "columns": 4, "rows": 3, "file": "<키>/work.webp", "status": "pending"},
        "people": people,
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


def check() -> int:
    from PIL import Image
    manifest = json.loads((OUT / "manifest.json").read_text())
    problems = []
    for key in KEYS:
        person = manifest["people"].get(key)
        if not person:
            problems.append(f"{key}: manifest 없음"); continue
        if person["walk"]["bytes"] + person["preview"]["bytes"] > MAX_BYTES: problems.append(f"{key}: 걷기+미리보기 600KB 초과")
        for sheet in ("walk", "preview"):
            item = person[sheet]; path = OUT / item["path"]
            if sha(path) != item["sha256"]: problems.append(f"{key}/{sheet}: 해시 다름")
            if path.stat().st_size > MAX_BYTES: problems.append(f"{key}/{sheet}: 600KB 초과")
            with Image.open(path) as image:
                if image.size != (item["width"], item["height"]): problems.append(f"{key}/{sheet}: 크기 다름")
                if sheet == "walk":
                    off = [y for y in foot_rows(image) if abs(y - FOOT_Y) > 3]
                    if off: problems.append(f"{key}: 발 기준선 벗어난 칸 {len(off)}")
    print("\n".join(problems) or f"ok {len(KEYS)}명")
    return 1 if problems else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if args.source:
        build(args.source)
    sys.exit(check() if args.check or args.source else 0)
