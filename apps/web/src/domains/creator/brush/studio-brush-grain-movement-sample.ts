/**
 * 그레인 움직임(Procreate Brush Studio › Grain › Movement)을 픽셀마다 결을 읽는 경로에 잇는 표본 함수.
 *
 * 발자국 결 표본(`resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt`)과 R8 종이 팁 합성은 44차에서 움직임을 따랐다.
 * 팁 알파 맵을 점마다 찍는 경로는 결을 점 좌표로만 읽어 움직임을 몰랐으므로, 점이 속한 dab 의 중심을 함께 받아 같은 기준점
 * 규칙(`resolveStudioBrushGrainMovementAnchor`)으로 결을 읽는다. 움직임이 없으면 예전 호출과 같은 값을 그대로 돌려준다.
 */
import { resolveStudioBrushGrainMovementAnchor } from "./studio-brush-grain-movement";
import {
  resolveNormalizedStudioBrushGrainAlphaMultiplierAt,
  type NormalizedStudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";

/**
 * 움직임이 켜진 결을 읽을 때 쓸 설정. 움직임이 없으면 null 이다. 옮긴 기준점은 획 고정 공간에서 읽으므로 캔버스 고정 결은
 * 공간만 바꾼 사본을 한 번 만들어 둔다(점마다 새로 만들지 않게 획마다 한 번 부른다).
 */
export function studioBrushMovingGrainSettings(
  settings: NormalizedStudioBrushGrainSettings,
): NormalizedStudioBrushGrainSettings | null {
  if (!settings.movement) return null;
  return settings.space === "stroke-fixed" ? settings : { ...settings, space: "stroke-fixed" };
}

/**
 * 점(x, y)의 결 불투명도 배율. moving 은 `studioBrushMovingGrainSettings(settings)` 의 결과다. 움직임이 없으면 예전처럼 획 시작점
 * 기준으로 읽고, 있으면 dab 중심(centerX, centerY) 쪽으로 옮긴 기준점으로 읽는다.
 */
export function resolveStudioBrushGrainAlphaAtDabSample(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  strokeOriginX: number | undefined,
  strokeOriginY: number | undefined,
  strokeSeed: number,
  settings: NormalizedStudioBrushGrainSettings,
  moving: NormalizedStudioBrushGrainSettings | null,
): number {
  if (!moving) {
    return resolveNormalizedStudioBrushGrainAlphaMultiplierAt(x, y, strokeOriginX, strokeOriginY, strokeSeed, settings);
  }
  const anchor = resolveStudioBrushGrainMovementAnchor(settings, centerX, centerY, strokeOriginX, strokeOriginY);
  return resolveNormalizedStudioBrushGrainAlphaMultiplierAt(
    x, y, anchor.strokeOriginX, anchor.strokeOriginY, strokeSeed, moving,
  );
}
