import { resolveStudioWetPaperBakeProgramIdForBrush } from "../../apps/web/src/domains/creator/brush/wet-paper/studio-watercolor-settled-surface";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "../../apps/web/src/domains/creator/brush/wet-paper/studio-wet-paper-programs";

import type { StudioLongBrushQualityFinding, StudioLongBrushQualityFrame, StudioLongBrushQualityResult, StudioLongBrushQualityTransition } from "../studio-brush-long-matrix-quality";
import type { Page } from "playwright";

/** 번짐·백런 및 안료 후광이 실제로 설정된 입자 침전만 정착 번짐의 원고→화면 보정을 적용한다. */
export function studioLongBrushHasSettledDiffusion(brushId: string): boolean {
  const program = resolveStudioWetPaperBakeProgramIdForBrush(brushId);
  if (program === "moxi-sumi-dispersion" || program === "curtis-watercolor-backrun") return true;
  if (program !== "curtis-granulating-wash") return false;
  const { haloPigment, haloWater, capillaryDiffusion } = STUDIO_WET_PAPER_BAKE_PROGRAMS[program];
  return haloPigment > 0 && haloWater > 0 && capillaryDiffusion > 0;
}

export function measureLongBrushBoundsDrift(
  leftBounds: StudioLongBrushQualityFrame["bounds"],
  rightBounds: StudioLongBrushQualityFrame["bounds"],
) {
  return leftBounds && rightBounds
    ? Math.max(
        Math.abs(leftBounds.left - rightBounds.left),
        Math.abs(leftBounds.top - rightBounds.top),
        Math.abs(leftBounds.right - rightBounds.right),
        Math.abs(leftBounds.bottom - rightBounds.bottom),
      )
    : null;
}

export function normalizeWetPaperBounds(
  measured: StudioLongBrushQualityResult["transitions"],
  width: number | undefined,
): StudioLongBrushQualityResult["transitions"] {
  const settledBounds = (value: StudioLongBrushQualityTransition) => (
    width !== undefined && Number.isFinite(width) && width > 0 && value.boundsDriftPx !== null
      ? { ...value, normalizedBoundsDrift: value.boundsDriftPx / Math.max(4, width) }
      : value
  );
  // 물리가 포인터를 뗀 첫 캡처 전에 끝난 경우 두 이미지가 완전히 같아야 정착으로 본다.
  return {
    liveToReleased: measured.releasedToSettled.rawChangedPixels === 0
      ? settledBounds(measured.liveToReleased) : measured.liveToReleased,
    liveToSettled: settledBounds(measured.liveToSettled),
    releasedToSettled: settledBounds(measured.releasedToSettled),
  };
}

export function wetPaperDiffusionFindings(
  frames: StudioLongBrushQualityResult["frames"],
  width: number | undefined,
): StudioLongBrushQualityFinding[] {
  if (width === undefined || !frames.live.bounds || !frames.settled.bounds) return [];
  // 번짐이 설정된 가로 장획은 정착할 때 적어도 한쪽 붓끝 바깥에 안료를 남긴다.
  const extension = Math.max(frames.live.bounds.left - frames.settled.bounds.left,
    frames.settled.bounds.right - frames.live.bounds.right);
  if (extension > 1) return [];
  return [{ level: "error", code: "missing-settled-diffusion", message: "정착 후에도 붓끝 바깥에 안료가 보이지 않습니다." }];
}

const WAIT_MS = 15_000;
/**
 * 붓을 뗀 먹은 마를 때까지 번지다가 최종 그림으로 서서히 바뀌고, 먼저 마르면 최종 그림을 기다리며 멈춰 있기도 한다.
 * 그보다 오래 그대로인 그림만 정착한 그림으로 본다.
 */
export const WET_PAPER_STILL_MS = 4_000;

/** `accepts`가 받아들인 그림이 `stillMs` 동안 바뀌지 않으면 돌려준다. */
export async function waitForWetPaperFrame(
  page: Pick<Page, "waitForTimeout">,
  capture: () => Promise<Buffer>,
  accepts: (frame: Buffer) => boolean | Promise<boolean>,
  failure: string,
  stillMs = 0,
): Promise<Buffer> {
  const deadline = performance.now() + WAIT_MS + stillMs * 5;
  let held: { readonly frame: Buffer; readonly since: number } | null = null;
  do {
    const frame = await capture();
    const at = performance.now();
    if (!held?.frame.equals(frame)) held = await accepts(frame) ? { frame, since: at } : null;
    if (held && at - held.since >= stillMs) return held.frame;
    await page.waitForTimeout(120);
  } while (performance.now() < deadline);
  throw new Error(failure);
}
