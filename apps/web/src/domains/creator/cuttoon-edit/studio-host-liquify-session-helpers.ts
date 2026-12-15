/**
 * 리퀴파이 커밋 — 브러시 획과 복원·매끄럽게·효과 양을 같은 Worker 굽기·`patchEl` 커밋 경로로 실행한다.
 *
 * StudioCuttoonEditorHost(파일 크기 래칫 기준선)에서 획 커밋 본문을 동작 그대로 옮기고, 그 커밋이
 * Worker가 만든 스트로크 필드를 누적 세션에 남기게 했다. 복원·매끄럽게는 세션의 누적 필드만 고쳐 원본에서
 * 한 번 다시 굽고 `patchEl` 한 번으로 반영하므로 버튼 한 번이 실행 취소 기록 하나다. 필드 합성·보정은
 * 모두 리퀴파이 Worker 안에서 하고, 이 모듈은 세션 상태 몇 개를 보관·갱신만 한다. 실행 취소로 이전
 * 결과로 돌아가면 그 결과의 세션 상태를 다시 찾아 이어 쓴다.
 *
 * 사용자가 리퀴파이 획을 처음 확정할 때 `loadStudioLiquifySessionCommitRuntime` 으로 지연 로드된다.
 * 호스트가 정적으로 읽는 것은 `studio-host-liquify-session-store.ts`(상태 훅·의존성 타입)뿐이다.
 */
import { createStudioPixelEditCanvas } from "../studio-legacy-editor-runtime-helpers";
import {
  readStudioLiquifyAdjustTarget,
  rememberStudioLiquifyAdjustAmount,
} from "../liquify/studio-liquify-adjust-store";
import { pushStudioLiquifySession } from "../liquify/studio-liquify-session-history";
import { studioLiquifyStrokeDynamicsOptions } from "../liquify/studio-liquify-stroke-dynamics-store";
import { thinStudioLiquifyPointsForApply } from "../filter/liquify-stroke-sampling";
import {
  loadStudioLiquifyBrowserRuntime,
  loadStudioPixelEditBrushRuntime,
} from "../project/page-editor-runtime-loaders";
import { findStudioLiquifySession } from "./studio-host-liquify-session-store";

import type { MutableRefObject } from "react";
import type {
  StudioLiquifyAdjustState,
  StudioLiquifyRefinementSession,
  StudioLiquifySessionRefineMode,
} from "../liquify/studio-liquify-session-state";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { El } from "../studio-element-model";
import type { StudioLiquifyMode } from "../filter/liquify-contract";
import type { StudioRasterRetouchNormalizedPoint } from "../workspace/retouch-raster-gesture";
import type { StudioLiquifySessionStore } from "./studio-host-liquify-session-store";

export interface StudioLiquifyCommitDeps {
  readonly busy: boolean;
  readonly abortRef: MutableRefObject<AbortController | null>;
  readonly elementsRef: { readonly current: readonly El[] };
  readonly surfaceReviewLocked: boolean;
  readonly isLocked: (element: El) => boolean;
  readonly captureMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly isContentMutationLocked: (elementId: string) => boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly patchEl: (elementId: string, patch: Partial<El>) => boolean;
  readonly expectStudioRasterImagePresentation: (input: { readonly elementId: string; readonly src: string }) => void;
  /** 실패 안내. 오류 객체가 메시지를 갖지 않으면 호출자가 정한 기본 문구를 쓴다. */
  readonly reportFailure: (error: unknown) => void;
  /** 캔버스 표시 px 반경(LIQUIFY_RADIUS_RANGE). */
  readonly radius: number;
  /** 0..100(%). 획 강도이자 복원·매끄럽게의 양이다. */
  readonly strength: number;
  /** 커밋 시점의 현재 페이지 id(요소 id 는 페이지마다 따로다). */
  readonly pageId: () => string;
  readonly sessionStore: StudioLiquifySessionStore;
}

/** 굽는 동안 요소가 다른 편집으로 바뀌었으면 결과를 버린다(그 이미지 위에 덮어쓰지 않는다). */
function stillShows(deps: StudioLiquifyCommitDeps, elementId: string, src: string): boolean {
  const latest = deps.elementsRef.current.find((element) => element.id === elementId);
  return latest?.type === "image" && latest.src === src;
}

function isAbort(controller: AbortController, error: unknown): boolean {
  return controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
}

function beginCommit(deps: StudioLiquifyCommitDeps): AbortController | null {
  if (deps.busy || deps.abortRef.current) return null;
  const controller = new AbortController();
  deps.abortRef.current = controller;
  deps.setBusy(true);
  return controller;
}

function endCommit(deps: StudioLiquifyCommitDeps, controller: AbortController): void {
  if (deps.abortRef.current !== controller) return;
  deps.abortRef.current = null;
  deps.setBusy(false);
}

/** 브러시 획 하나를 굽고 커밋한다. 커밋된 획의 변위 필드는 복원·매끄럽게 세션에 누적된다. */
export async function runStudioLiquifyStrokeCommit(
  deps: StudioLiquifyCommitDeps,
  elementId: string,
  points: readonly StudioRasterRetouchNormalizedPoint[],
  mode: StudioLiquifyMode,
): Promise<void> {
  if (deps.busy || deps.abortRef.current) return;
  const target = deps.elementsRef.current.find((element) => element.id === elementId);
  if (!target || target.type !== "image" || deps.surfaceReviewLocked || deps.isLocked(target)) return;
  const applyPoints = thinStudioLiquifyPointsForApply(points);
  const mutationTicket = deps.captureMutationTicket();
  const controller = beginCommit(deps);
  if (!controller) return;
  try {
    const [
      { bakeLiquifyStrokeToCanvasWithField },
      { encodeStudioRetouchCanvasPng, loadStudioRetouchSourceImage, studioRetouchSourceDimensions },
    ] = await Promise.all([loadStudioLiquifyBrowserRuntime(), loadStudioPixelEditBrushRuntime()]);
    const img = await loadStudioRetouchSourceImage(target.src, controller.signal);
    if (controller.signal.aborted) return;
    const { width: w, height: h } = studioRetouchSourceDimensions(img);
    const devicePts = applyPoints.map((p) => ({
      x: p.x * w, y: p.y * h, ...(p.pressure === undefined ? {} : { pressure: p.pressure }),
    }));
    const radiusDevice = (deps.radius / Math.max(1, target.width)) * w;
    // 요소가 어떤 세션 상태의 결과 그대로면(실행 취소로 돌아온 경우 포함) 그 누적 필드 위에 잇는다.
    const sourceSrc = target.src;
    const pageId = deps.pageId();
    const previous = findStudioLiquifySession(deps.sessionStore.sessionsRef.current, pageId, target);
    const continues = previous !== null && previous.width === w && previous.height === h;
    const out = await bakeLiquifyStrokeToCanvasWithField(
      continues ? previous.field : null,
      img, w, h, devicePts, radiusDevice, deps.strength / 100, createStudioPixelEditCanvas,
      {
        flipX: target.flipped ?? false, flipY: target.flippedY ?? false,
        mode, stabilizer: 0.18, spacingRatio: 0.4, signal: controller.signal,
        ...studioLiquifyStrokeDynamicsOptions("commit"),
      },
    );
    if (!out?.canvas) return;
    const src = await encodeStudioRetouchCanvasPng(out.canvas as HTMLCanvasElement, { signal: controller.signal });
    if (!deps.canApplyMutation(mutationTicket)) return;
    if (src === target.src || !stillShows(deps, target.id, target.src) || deps.isContentMutationLocked(target.id)) {
      return;
    }
    // 정확한 표시 기대와 세션 갱신은 patchEl 이 실제로 반영했을 때만 한다.
    if (deps.patchEl(target.id, { src } as Partial<El>)) {
      deps.expectStudioRasterImagePresentation({ elementId: target.id, src });
      const sessions = deps.sessionStore.sessionsRef.current;
      if (!out.field) {
        deps.sessionStore.publish(sessions.filter((session) => session.elementId !== target.id));
        return;
      }
      // 합성에 실패(범위 한도)하면 이 획 직전 이미지를 원본으로 새 세션을 연다.
      const composed = continues && out.fieldComposed === true;
      deps.sessionStore.publish(pushStudioLiquifySession(sessions, {
        pageId,
        elementId: target.id,
        baseSrc: composed ? previous.baseSrc : sourceSrc,
        resultSrc: src,
        width: w,
        height: h,
        field: out.field,
        hasDisplacement: out.fieldHasDisplacement ?? true,
      }));
    }
  } catch (error) {
    if (isAbort(controller, error)) return;
    console.error("Failed to apply liquify stroke:", error);
    deps.reportFailure(error);
  } finally {
    endCommit(deps, controller);
  }
}

/**
 * 효과 양 커밋이 쓸 기준과 목표 비율. 효과 양으로 만든 상태면 그 기준을, 아니면 지금 누적 필드를 기준으로
 * 삼는다. 목표가 지금 비율과 같거나 기준으로 삼을 변위가 없으면 null.
 */
function planStudioLiquifyAdjust(session: StudioLiquifyRefinementSession): StudioLiquifyAdjustState | null {
  const amount = readStudioLiquifyAdjustTarget();
  if (amount === (session.adjust?.amount ?? 1)) return null;
  const reference = session.adjust?.reference ?? (session.hasDisplacement ? session.field : null);
  return reference ? { reference, amount } : null;
}

/**
 * 복원·매끄럽게·효과 양 한 번. 선택 이미지가 어떤 세션 상태의 결과 그대로일 때만 실행한다. Worker 가
 * 누적 필드를 패널 강도만큼 고치거나(복원·매끄럽게) 효과 양 기준 필드에 목표 비율을 곱해(Procreate
 * Adjust 의 Amount) 세션 원본에서 다시 굽고, 변위가 모두 사라지면 원본 src 그대로 되돌린다.
 */
export async function runStudioLiquifyRefinementCommit(
  deps: StudioLiquifyCommitDeps,
  elementId: string,
  mode: StudioLiquifySessionRefineMode,
): Promise<void> {
  if (deps.busy || deps.abortRef.current) return;
  const target = deps.elementsRef.current.find((element) => element.id === elementId);
  if (!target || target.type !== "image" || deps.surfaceReviewLocked || deps.isLocked(target)) return;
  const session = findStudioLiquifySession(deps.sessionStore.sessionsRef.current, deps.pageId(), target);
  if (!session) return;
  // 효과 양은 기준에 대한 절대 비율이라 변위가 0 인(0%) 상태에서도 다시 올릴 수 있다.
  const adjust = mode === "adjust" ? planStudioLiquifyAdjust(session) : null;
  if (mode === "adjust" ? adjust === null : !session.hasDisplacement) return;
  const mutationTicket = deps.captureMutationTicket();
  const controller = beginCommit(deps);
  if (!controller) return;
  try {
    const [
      { bakeLiquifySessionRefineToCanvas },
      { encodeStudioRetouchCanvasPng, loadStudioRetouchSourceImage, studioRetouchSourceDimensions },
    ] = await Promise.all([loadStudioLiquifyBrowserRuntime(), loadStudioPixelEditBrushRuntime()]);
    const img = await loadStudioRetouchSourceImage(session.baseSrc, controller.signal);
    if (controller.signal.aborted) return;
    const { width: w, height: h } = studioRetouchSourceDimensions(img);
    if (w !== session.width || h !== session.height) return;
    const out = await bakeLiquifySessionRefineToCanvas(img, w, h, adjust?.reference ?? session.field, {
      mode,
      amount: adjust?.amount ?? deps.strength / 100,
      radiusPx: (deps.radius / Math.max(1, target.width)) * w,
    }, createStudioPixelEditCanvas, { signal: controller.signal });
    if (!out?.field) return;
    const hasDisplacement = out.fieldHasDisplacement === true && out.canvas !== null;
    const src = hasDisplacement
      ? await encodeStudioRetouchCanvasPng(out.canvas as HTMLCanvasElement, { signal: controller.signal })
      : session.baseSrc;
    if (!deps.canApplyMutation(mutationTicket)) return;
    if (src === target.src || !stillShows(deps, target.id, target.src) || deps.isContentMutationLocked(target.id)) {
      return;
    }
    if (deps.patchEl(target.id, { src } as Partial<El>)) {
      deps.expectStudioRasterImagePresentation({ elementId: target.id, src });
      // 효과 양은 같은 기준을 이어 쥐고, 복원·매끄럽게는 그 결과를 새 100% 로 삼는다.
      if (adjust) rememberStudioLiquifyAdjustAmount(src, adjust.amount);
      deps.sessionStore.publish(pushStudioLiquifySession(deps.sessionStore.sessionsRef.current, {
        ...session, resultSrc: src, field: out.field, hasDisplacement, adjust: adjust ?? undefined,
      }));
    }
  } catch (error) {
    if (isAbort(controller, error)) return;
    console.error("Failed to refine liquify displacement:", error);
    deps.reportFailure(error);
  } finally {
    endCommit(deps, controller);
  }
}
