#!/usr/bin/env python3
"""툰스튜디오 모바일 스플래시 원본을 생성한다.

`resources/icon.png`(1024x1024)를 브랜드 배경색(#10182d) 2732x2732
캔버스 가운데에 올려 `resources/splash.png`와 `resources/splash-dark.png`를
만든다. `@capacitor/assets`가 스플래시 재생성에 쓰는 원본이다.

사용법:
    python3 scripts/generate-splash-source.py

Pillow가 필요하고 없으면 설치 방법을 안내하고 종료한다.
"""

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
BACKGROUND = (0x10, 0x18, 0x2D)
CANVAS_SIZE = 2732
ICON_SIZE = 1024


def main() -> int:
    icon_path = ROOT / "resources" / "icon.png"
    if not icon_path.is_file():
        print(f"아이콘 원본이 없습니다: {icon_path}", file=sys.stderr)
        return 1
    icon = Image.open(icon_path).convert("RGB")
    if icon.size != (ICON_SIZE, ICON_SIZE):
        print(
            f"아이콘 원본 크기가 1024x1024가 아닙니다: {icon.size}",
            file=sys.stderr,
        )
        return 1
    offset = (CANVAS_SIZE - ICON_SIZE) // 2
    for name in ("splash.png", "splash-dark.png"):
        canvas = Image.new("RGB", (CANVAS_SIZE, CANVAS_SIZE), BACKGROUND)
        canvas.paste(icon, (offset, offset))
        output = ROOT / "resources" / name
        canvas.save(output, format="PNG")
        print(f"생성됨: {output} ({CANVAS_SIZE}x{CANVAS_SIZE})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
