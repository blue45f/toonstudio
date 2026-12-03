import type { StudioMouseWheelAction } from "../studio-app-settings";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const COPY_SCOPE = "StudioCanvasViewportWheel";

/**
 * 캔버스 이름표가 말하는 휠 동작은 실제 휠 설정(`appSettings.mouse.wheel`)과 같아야 한다.
 * 동작 순서는 `planStudioCanvasWheelNavigation`과 같다: 브러시 크기 모드에서는 Shift+휠도
 * 크기 조절이라 가로 이동을 안내하지 않는다.
 */
export function studioCanvasWheelAriaLabel(wheel: StudioMouseWheelAction): string {
  if (wheel === "pan") {
    return translateBilingualPair(
      COPY_SCOPE,
      "작업 캔버스: 휠로 세로 이동, Shift+휠로 가로 이동, H·스페이스·휠 버튼 드래그나 방향키로 자유 이동",
      "Work canvas: wheel scrolls up and down, Shift+wheel scrolls sideways, drag with H, Space or the wheel button, or use the arrow keys to move freely",
    );
  }
  if (wheel === "brush-size") {
    return translateBilingualPair(
      COPY_SCOPE,
      "작업 캔버스: 휠로 브러시 크기 조절, Shift+휠로 5px씩 조절, H·스페이스·휠 버튼 드래그나 방향키로 이동",
      "Work canvas: wheel changes brush size, Shift+wheel changes it 5px at a time, drag with H, Space or the wheel button, or use the arrow keys to move",
    );
  }
  return translateBilingualPair(
    COPY_SCOPE,
    "작업 캔버스: 휠로 확대·축소, Shift+휠로 가로 이동, H·스페이스·휠 버튼 드래그나 방향키로 자유 이동",
    "Work canvas: wheel zooms in and out, Shift+wheel scrolls sideways, drag with H, Space or the wheel button, or use the arrow keys to move freely",
  );
}
