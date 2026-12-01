#!/usr/bin/env python3
"""툰스튜디오 데스크톱 설치 프로그램 아이콘을 생성한다.

`apps/mobile/resources/icon.png`(1024x1024)를 원본으로
`apps/desktop/assets/icon.ico`(Windows, 여러 크기)와
`apps/desktop/assets/icon.icns`(macOS, 여러 크기)를 만든다.
icns는 macOS iconutil 없이 순수 Python으로 만든다(PNG 요소를 담는 컨테이너).

사용법:
    python3 apps/desktop/scripts/generate-desktop-icons.py
    python3 apps/desktop/scripts/generate-desktop-icons.py --icon path/to/icon.png

Pillow가 필요하고 없으면 설치 방법을 안내하고 종료한다.
생성 뒤에는 파일 앞부분을 다시 읽어 형식을 검증한다.
"""

import argparse
import io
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
DEFAULT_ICON = ROOT.parent / "mobile" / "resources" / "icon.png"
ICO_SIZES = [16, 32, 48, 64, 128, 256]
# icns 요소: (크기, OSType). 10.7 이상에서 PNG 요소를 허용한다.
ICNS_ELEMENTS = [
    (16, b"icp4"),
    (32, b"icp5"),
    (64, b"icp6"),
    (128, b"ic07"),
    (256, b"ic08"),
    (512, b"ic09"),
    (1024, b"ic10"),
]


def png_bytes(image: Image.Image, size: int) -> bytes:
    resized = image.resize((size, size), Image.LANCZOS)
    buffer = io.BytesIO()
    resized.save(buffer, format="PNG")
    return buffer.getvalue()


def write_icns(image: Image.Image, output: Path) -> None:
    elements = b""
    for size, ostype in ICNS_ELEMENTS:
        data = png_bytes(image, size)
        elements += ostype + struct.pack(">I", 8 + len(data)) + data
    with output.open("wb") as handle:
        handle.write(b"icns" + struct.pack(">I", 8 + len(elements)) + elements)


def read_png_size(data: bytes) -> tuple[int, int]:
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("PNG 서명이 아닙니다")
    width, height = struct.unpack(">II", data[16:24])
    return width, height


def verify_icns(path: Path) -> None:
    raw = path.read_bytes()
    if raw[:4] != b"icns":
        raise ValueError(f"icns 서명이 아닙니다: {path}")
    total = struct.unpack(">I", raw[4:8])[0]
    if total != len(raw):
        raise ValueError(f"icns 전체 길이가 파일 크기와 다릅니다: {path}")
    offset = 8
    found: dict[bytes, tuple[int, int]] = {}
    while offset < len(raw):
        ostype = raw[offset : offset + 4]
        length = struct.unpack(">I", raw[offset + 4 : offset + 8])[0]
        found[ostype] = read_png_size(raw[offset + 8 : offset + length])
        offset += length
    for size, ostype in ICNS_ELEMENTS:
        if found.get(ostype) != (size, size):
            raise ValueError(f"icns 요소가 없습니다: {ostype} {size}x{size}")
    print(f"검증됨: {path} (요소 {len(found)}개)")


def verify_ico(path: Path) -> None:
    raw = path.read_bytes()
    if raw[:4] != b"\x00\x00\x01\x00":
        raise ValueError(f"ICO 서명이 아닙니다: {path}")
    count = struct.unpack("<H", raw[4:6])[0]
    sizes = set()
    for index in range(count):
        entry = raw[6 + index * 16 : 6 + (index + 1) * 16]
        width = entry[0] or 256
        height = entry[1] or 256
        sizes.add((width, height))
    for size in ICO_SIZES:
        if (size, size) not in sizes:
            raise ValueError(f"ICO 크기가 없습니다: {size}x{size}")
    print(f"검증됨: {path} (크기 {count}개)")


def main() -> int:
    parser = argparse.ArgumentParser(description="데스크톱 설치 프로그램 아이콘 생성")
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
    ico_path = args.out_dir / "icon.ico"
    icon.save(ico_path, format="ICO", sizes=[(size, size) for size in ICO_SIZES])
    print(f"생성됨: {ico_path}")
    icns_path = args.out_dir / "icon.icns"
    write_icns(icon, icns_path)
    print(f"생성됨: {icns_path}")
    verify_ico(ico_path)
    verify_icns(icns_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
