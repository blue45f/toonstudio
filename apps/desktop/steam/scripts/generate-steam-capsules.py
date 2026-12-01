#!/usr/bin/env python3
"""Steam 스토어·라이브러리 캡슐 이미지를 생성한다.

`apps/mobile/resources/icon.png`(1024x1024)를 브랜드 배경색(#10182d) 위에
올려 Steamworks 규격(2026-11-26 확인 기준, 2배 해상도 업로드)에 맞는
캡슐을 만든다. 로고만 담은 초안이며, 정식 아트는 디자이너가 교체한다.
라이브러리 히어로에는 글자를 넣지 않는다(Steam 규칙).

사용법:
    python3 apps/desktop/steam/scripts/generate-steam-capsules.py
    python3 apps/desktop/steam/scripts/generate-steam-capsules.py --icon path/to/icon.png

Pillow가 필요하고 없으면 설치 방법을 안내하고 종료한다.
생성 뒤에는 PNG 앞부분을 다시 읽어 크기를 검증한다.
"""

import argparse
import struct
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - 환경 의존 분기
    print(
        "Pillow가 필요합니다. 'pip install pillow' 또는 "
        "'pip3 install pillow'로 설치한 뒤 다시 실행하세요.",
        file=sys.stderr,
    )
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ICON = ROOT.parent.parent / "mobile" / "resources" / "icon.png"
BACKGROUND = (0x10, 0x18, 0x2D)

# (파일명, 가로, 세로, 아이콘 높이 비율, 투명 배경 여부)
CAPSULES = [
    ("header-capsule.png", 920, 430, 0.72, False),
    ("small-capsule.png", 462, 174, 0.72, False),
    ("main-capsule.png", 1232, 706, 0.72, False),
    ("vertical-capsule.png", 748, 896, 0.42, False),
    ("library-capsule.png", 600, 900, 0.42, False),
    ("library-hero.png", 3840, 1240, 0.62, False),
    ("library-logo.png", 1280, 720, 1.00, True),
    ("community-icon.png", 184, 184, 1.00, False),
    ("page-background.png", 1438, 810, 0.62, False),
]


def read_png_size(path: Path) -> tuple[int, int]:
    raw = path.read_bytes()
    if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"PNG 서명이 아닙니다: {path}")
    width, height = struct.unpack(">II", raw[16:24])
    return width, height


def main() -> int:
    parser = argparse.ArgumentParser(description="Steam 캡슐 이미지 생성")
    parser.add_argument("--icon", type=Path, default=DEFAULT_ICON)
    parser.add_argument("--out-dir", type=Path, default=ROOT / "assets")
    args = parser.parse_args()
    if not args.icon.is_file():
        print(f"아이콘 원본이 없습니다: {args.icon}", file=sys.stderr)
        return 1
    icon = Image.open(args.icon).convert("RGB")
    if icon.size != (1024, 1024):
        print(f"아이콘 원본 크기가 1024x1024가 아닙니다: {icon.size}", file=sys.stderr)
        return 1
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for name, width, height, icon_ratio, transparent in CAPSULES:
        if transparent:
            canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            paste_icon = icon.convert("RGBA")
        else:
            canvas = Image.new("RGB", (width, height), BACKGROUND)
            paste_icon = icon
        icon_size = min(int(height * icon_ratio), width)
        resized = paste_icon.resize((icon_size, icon_size), Image.LANCZOS)
        offset = ((width - icon_size) // 2, (height - icon_size) // 2)
        canvas.paste(resized, offset, resized if transparent else None)
        output = args.out_dir / name
        canvas.save(output, format="PNG")
        actual = read_png_size(output)
        if actual != (width, height):
            print(f"크기 검증 실패: {output} {actual} != {(width, height)}", file=sys.stderr)
            return 1
        print(f"생성됨: {output} ({width}x{height})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
