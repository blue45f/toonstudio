#!/usr/bin/env python3
"""툰스튜디오 모바일 스플래시 원본을 생성한다.

`resources/icon.png`(1024x1024)를 2732x2732 캔버스 가운데에 올려
`@capacitor/assets`가 사용하는 Paper 주간·남색 야간 원본을 만든다.
`--platform-outputs`는 Capacitor 생성 후 주간 이미지의 기기별 로고 크기를 맞춘다.

사용법:
    python3 scripts/generate-splash-source.py

Pillow가 필요하고 없으면 설치 방법을 안내하고 종료한다.
"""

import sys
from argparse import ArgumentParser
from pathlib import Path

try:
    from PIL import Image, ImageDraw, PngImagePlugin
except ImportError:  # pragma: no cover - 환경 의존 분기
    print(
        "Pillow가 필요합니다. 'pip install pillow' 또는 "
        "'pip3 install pillow'로 설치한 뒤 다시 실행하세요.",
        file=sys.stderr,
    )
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
PAPER = "#f7f5ef"
NIGHT = "#10182d"
CANVAS_SIZE = 2732
ICON_SIZE = 1024
ANDROID_SPLASH_SIZES = {
    "drawable": (320, 480),
    "drawable-port-ldpi": (240, 320),
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
    "drawable-land-ldpi": (320, 240),
    "drawable-land-mdpi": (480, 320),
    "drawable-land-hdpi": (800, 480),
    "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960),
    "drawable-land-xxxhdpi": (1920, 1280),
}


def write_paper_splash(icon: Image.Image, path: Path, size: tuple[int, int], mark_size: int) -> None:
    width, height = size
    center = ((width - mark_size) // 2, (height - mark_size) // 2)
    mask_size = mark_size * 4
    metadata = PngImagePlugin.PngInfo()
    metadata.add(b"sRGB", b"\x00")
    with (
        icon.resize((mark_size, mark_size), Image.Resampling.LANCZOS) as mark,
        Image.new("L", (mask_size, mask_size)) as large_mask,
        Image.new("RGB", size, PAPER) as canvas,
    ):
        ImageDraw.Draw(large_mask).rounded_rectangle(
            (0, 0, mask_size - 1, mask_size - 1),
            radius=round(mask_size * 0.22),
            fill=255,
        )
        with large_mask.resize(mark.size, Image.Resampling.LANCZOS) as mask:
            canvas.paste(mark, center, mask)
        canvas.save(path, pnginfo=metadata)


def write_platform_splashes(icon: Image.Image) -> None:
    android = ROOT / "android/app/src/main/res"
    for directory, size in ANDROID_SPLASH_SIZES.items():
        write_paper_splash(icon, android / directory / "splash.png", size, size[0] // 5)

    ios = ROOT / "ios/App/App/Assets.xcassets/Splash.imageset"
    for scale in (1, 2, 3):
        write_paper_splash(
            icon,
            ios / f"Default@{scale}x~universal~anyany.png",
            (CANVAS_SIZE, CANVAS_SIZE),
            204,
        )


def main() -> int:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--platform-outputs", action="store_true", help="주간 Android·iOS 이미지 적용")
    args = parser.parse_args()

    resources = ROOT / "resources"
    icon_path = resources / "icon.png"
    if not icon_path.is_file():
        print(f"아이콘 원본이 없습니다: {icon_path}", file=sys.stderr)
        return 1
    with Image.open(icon_path) as source, source.convert("RGB") as icon:
        if icon.size != (ICON_SIZE, ICON_SIZE):
            print(f"아이콘 원본 크기가 1024x1024가 아닙니다: {icon.size}", file=sys.stderr)
            return 1
        if args.platform_outputs:
            write_platform_splashes(icon)
        else:
            size = (CANVAS_SIZE, CANVAS_SIZE)
            write_paper_splash(icon, resources / "splash.png", size, ICON_SIZE)
            offset = (CANVAS_SIZE - ICON_SIZE) // 2
            with Image.new("RGB", size, NIGHT) as canvas:
                canvas.paste(icon, (offset, offset))
                canvas.save(resources / "splash-dark.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
