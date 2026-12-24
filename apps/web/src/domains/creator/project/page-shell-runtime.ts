import { resolveStudioPointerPredictionPreference, studioPointerPredictionEnvironment, supportsStudioPointerPrediction } from "../canvas/studio-pointer-prediction-capability";
import { anchorTailResultToBubbleTailSpec, computeBubbleAnchorTail, resolveAnchorTargetPoint, type AnchorTargetBounds } from "../lettering/studio-bubble-anchor";
import { hasCustomBubbleShape } from "../lettering/studio-bubble-custom-shape";
import type { BubbleTailSpec } from "../lettering/studio-bubble-path";
import { resolveStudioLiveInkRollout, studioLiveInkRolloutInputFromGlobals } from "../live/studio-live-ink-rollout";
import { studioAutosaveDocumentBusy } from "../storage/autosave-opfs-error";
import { elBounds } from "../workspace/element-geometry";
import { uid } from "../workspace/studio-id";
import { createStudioPagesHistoryCommandJournalClient } from "../workspace/pages-history-command-journal-client";
import { normalizeStudioPublishPackageSettings } from "../publishing/release-package/settings";


import type { StudioLayerLiftWorkflowSession } from "../layer/studio-layer-lift-workflow";
import type {
  StudioLayerLiftDialogPhase,
  StudioLayerLiftReviewOptions,
  StudioLayerLiftReviewPreview,
} from "../layer/StudioLayerLiftDialog";
import type { StudioAsset } from "../assets/asset-library";
import type { FrameEl, El } from "../studio-element-model";
import type { StudioPublishPackageSettings } from "../publishing/release-package/settings";


// 포인터 이벤트 기반 툴링의 모듈 레벨 상태 계산값을 컴포넌트 본문에서 분리한다.
export const STUDIO_VISIBLE_LIVE_INK_ROLLOUT = resolveStudioLiveInkRollout(
  studioLiveInkRolloutInputFromGlobals(
    import.meta.env.VITE_STUDIO_LIVE_INK_BACKEND,
    import.meta.env.VITE_STUDIO_LIVE_INK_ROLLOUT_PERCENT,
    import.meta.env.VITE_STUDIO_LIVE_INK_KILL_SWITCH,
  ),
);

export const STUDIO_VISIBLE_LIVE_INK_PREFERENCE = STUDIO_VISIBLE_LIVE_INK_ROLLOUT.preference;
export const STUDIO_VISIBLE_LIVE_INK_SELECTION_ENABLED =
  STUDIO_VISIBLE_LIVE_INK_ROLLOUT.status === "selected";

export const STUDIO_POINTER_PREDICTION_ENABLED = supportsStudioPointerPrediction(
  resolveStudioPointerPredictionPreference(import.meta.env.VITE_STUDIO_POINTER_PREDICTION),
  studioPointerPredictionEnvironment()
);
export const STUDIO_RAW_PEN_INK_PREVIEW_ENABLED = typeof globalThis.PointerEvent === "function"
  && typeof globalThis.requestAnimationFrame === "function";
export const STUDIO_TRANSIENT_PEN_INK_SURFACE_ENABLED =
  STUDIO_POINTER_PREDICTION_ENABLED || STUDIO_RAW_PEN_INK_PREVIEW_ENABLED;

export interface StudioLayerLiftUiState {
  readonly open: boolean;
  readonly activeKey: string;
  readonly sourceId: string | null;
  readonly sourceName: string;
  readonly sourceSrc: string;
  readonly phase: StudioLayerLiftDialogPhase;
  readonly progressLabel: string | null;
  readonly error: string | null;
  readonly session: StudioLayerLiftWorkflowSession | null;
  readonly preview: StudioLayerLiftReviewPreview | null;
}

export const STUDIO_LAYER_LIFT_DEFAULT_REVIEW_OPTIONS: StudioLayerLiftReviewOptions = Object.freeze({
  threshold: 0.5,
  feather: 0.08,
});

// 커밋 루틴에서 말풍선 주 꼬리 + 보조 합창 꼬리(extraTails) 앵커를 컷·뷰포트 안전 영역 및 우측 미러링 규약에 맞춰 정합한다.
export function applyBubbleAnchors(nextElements: El[], canvasWidth: number): El[] {
  const boundsById = new Map<string, AnchorTargetBounds>();
  const typeById = new Map<string, El["type"]>();
  const frames: FrameEl[] = [];
  for (const e of nextElements) {
    boundsById.set(e.id, elBounds(e));
    typeById.set(e.id, e.type);
    if (e.type === "frame" && !e.hidden && e.width > 0 && e.height > 0) {
      frames.push(e);
    }
  }

  let changed = false;
  const out = nextElements.map((e) => {
    const hasExtraAnchors =
      e.type === "bubble" &&
      ((e.extraTailAnchorIds?.length ?? 0) > 0 || (e.extraTailAnchorPoints?.length ?? 0) > 0);
    if (e.type !== "bubble" || (!e.tailAnchorId && !e.tailAnchorPoint && !hasExtraAnchors)) return e;
    if (hasCustomBubbleShape(e.customShapePoints)) {
      // 직접 만든 윤곽은 대상을 따라가지 않는다. 기본 모양으로 되돌리면 다시 따라가도록 적어만 두고, 대상이 지워지면 잊는다.
      if (!e.tailAnchorId || boundsById.has(e.tailAnchorId)) return e;
      changed = true;
      return { ...e, tailAnchorId: undefined } as El;
    }

    const lookupMouthBounds = (id: string): AnchorTargetBounds | null => {
      if (id === e.id) return null;
      const b = boundsById.get(id);
      if (!b) return null;
      // 세로형 캐릭터 이미지에 부착된 경우 배/허리가 아닌 상단 32% 입·얼굴 영역을 겨냥한다.
      if (typeById.get(id) === "image" && b.h >= 80 && b.h >= b.w * 0.75) {
        return { x: b.x, y: b.y, w: b.w, h: b.h * 0.64 };
      }
      return b;
    };

    const cx = e.x + e.width * 0.5;
    const cy = e.y + e.height * 0.5;
    const containingFrame = frames.find(
      (f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height,
    );
    const margin = 12;
    const clampToSafe = (pt: { x: number; y: number }) =>
      containingFrame && containingFrame.width > margin * 2 && containingFrame.height > margin * 2
        ? {
            x: Math.min(Math.max(pt.x, containingFrame.x + margin), containingFrame.x + containingFrame.width - margin),
            y: Math.min(Math.max(pt.y, containingFrame.y + margin), containingFrame.y + containingFrame.height - margin),
          }
        : {
            x: Math.min(Math.max(pt.x, margin), canvasWidth - margin),
            y: Math.max(pt.y, margin),
          };
    const clampLen = (dir: "bottom" | "top" | "left" | "right", len: number) => {
      if ((e.rotation ?? 0) !== 0 || !containingFrame) return len;
      if (dir === "bottom") return Math.min(len, Math.max(8, Math.floor(containingFrame.y + containingFrame.height - margin - (e.y + e.height))));
      if (dir === "top") return Math.min(len, Math.max(8, Math.floor(e.y - (containingFrame.y + margin))));
      if (dir === "left") return Math.min(len, Math.max(8, Math.floor(e.x - (containingFrame.x + margin))));
      return Math.min(len, Math.max(8, Math.floor(containingFrame.x + containingFrame.width - margin - (e.x + e.width))));
    };

    const computeOutwardAnchor = (
      pt: { x: number; y: number },
      mirrorRight: boolean,
    ): { tailDirection: "bottom" | "top" | "left" | "right"; tailXRatio: number; tailHeight: number } | null => {
      if ((e.rotation ?? 0) === 0 && e.width > 0 && e.height > 0) {
        const lx = pt.x - e.x;
        const ly = pt.y - e.y;
        const outBot = ly - e.height;
        const outTop = -ly;
        const outLeft = -lx;
        const outRight = lx - e.width;
        const maxOut = Math.max(outBot, outTop, outLeft, outRight);
        if (maxOut > 0) {
          let dir: "bottom" | "top" | "left" | "right";
          let ratio: number;
          if (maxOut === outBot) {
            dir = "bottom";
            ratio = Math.min(0.85, Math.max(0.15, lx / e.width));
          } else if (maxOut === outTop) {
            dir = "top";
            ratio = Math.min(0.85, Math.max(0.15, lx / e.width));
          } else if (maxOut === outLeft) {
            dir = "left";
            ratio = Math.min(0.85, Math.max(0.15, ly / e.height));
          } else {
            dir = "right";
            ratio = Math.min(0.85, Math.max(0.15, ly / e.height));
          }
          if (mirrorRight && (e.tail ?? "left") === "right" && (dir === "bottom" || dir === "top")) {
            ratio = 1 - ratio;
          }
          return {
            tailDirection: dir,
            tailXRatio: Math.round(ratio * 100) / 100,
            tailHeight: Math.min(150, Math.max(8, Math.round(maxOut * 0.55))),
          };
        }
      }
      return computeBubbleAnchorTail(e, pt, { mirrorRightTail: mirrorRight });
    };

    let nextPrimaryDir = e.tailDirection;
    let nextPrimaryRatio = e.tailXRatio;
    let nextPrimaryHeight = e.tailHeight;
    let nextAnchorId = e.tailAnchorId;
    let primaryMutated = false;

    if (e.tailAnchorId || e.tailAnchorPoint) {
      const point = resolveAnchorTargetPoint(e, lookupMouthBounds);
      if (!point) {
        if (e.tailAnchorId) {
          nextAnchorId = undefined;
          primaryMutated = true;
        }
      } else {
        const clampedPoint = clampToSafe(point);
        const patch = computeOutwardAnchor(clampedPoint, true);
        if (patch) {
          const safeTailHeight = clampLen(patch.tailDirection, patch.tailHeight);
          if (
            e.tailDirection !== patch.tailDirection
            || e.tailXRatio !== patch.tailXRatio
            || e.tailHeight !== safeTailHeight
          ) {
            nextPrimaryDir = patch.tailDirection;
            nextPrimaryRatio = patch.tailXRatio;
            nextPrimaryHeight = safeTailHeight;
            primaryMutated = true;
          }
        }
      }
    }

    let nextExtraTails = e.extraTails;
    let extraMutated = false;
    if (hasExtraAnchors) {
      const rawExtraPts: { x: number; y: number }[] = [];
      for (const id of (e.extraTailAnchorIds ?? []).slice(0, 2)) {
        const resolved = resolveAnchorTargetPoint({ tailAnchorId: id }, lookupMouthBounds);
        if (resolved) rawExtraPts.push(resolved);
      }
      if (rawExtraPts.length === 0) {
        for (const pt of (e.extraTailAnchorPoints ?? []).slice(0, 2)) {
          rawExtraPts.push(pt);
        }
      }
      const computedExtras: BubbleTailSpec[] = [];
      const primaryUnmirrored =
        (e.tail ?? "left") === "right" && (nextPrimaryDir === "bottom" || nextPrimaryDir === "top")
          ? 1 - (nextPrimaryRatio ?? 0.35)
          : (nextPrimaryRatio ?? 0.35);
      for (const pt of rawExtraPts.slice(0, 2)) {
        const clampedPt = clampToSafe(pt);
        const res = computeOutwardAnchor(clampedPt, false);
        if (!res) continue;
        let ratio = res.tailXRatio;
        if (res.tailDirection === (nextPrimaryDir ?? "bottom") && Math.abs(ratio - primaryUnmirrored) < 0.2) {
          ratio = Math.round(Math.min(0.82, Math.max(0.18, primaryUnmirrored <= 0.5 ? primaryUnmirrored + 0.24 : primaryUnmirrored - 0.24)) * 100) / 100;
        }
        const safeLen = clampLen(res.tailDirection, res.tailHeight);
        const base = Math.round(Math.min(22, Math.max(12, Math.min(e.width, e.height) * 0.16)));
        const side = ratio < 0.44 ? "left" : ratio > 0.56 ? "right" : "center";
        computedExtras.push(anchorTailResultToBubbleTailSpec({ ...res, tailXRatio: ratio, tailHeight: safeLen }, { base, side }));
      }
      const prevExtras = e.extraTails ?? [];
      const sameExtras =
        prevExtras.length === computedExtras.length &&
        prevExtras.every(
          (prev, idx) =>
            prev.direction === computedExtras[idx]?.direction &&
            prev.ratio === computedExtras[idx]?.ratio &&
            prev.length === computedExtras[idx]?.length,
        );
      if (!sameExtras && computedExtras.length > 0) {
        nextExtraTails = computedExtras;
        extraMutated = true;
      }
    }

    if (!primaryMutated && !extraMutated) return e;
    changed = true;
    return {
      ...e,
      tailAnchorId: nextAnchorId,
      tailDirection: nextPrimaryDir,
      tailXRatio: nextPrimaryRatio,
      tailHeight: nextPrimaryHeight,
      ...(extraMutated ? { extraTails: nextExtraTails } : {}),
    } as El;
  });
  return changed ? out : nextElements;
}

export function createStudioPageHistoryCommandJournalClient() {
  return createStudioPagesHistoryCommandJournalClient({
    onError: (cause) => {
      // Another tab owning the OPFS journal is expected on a jam follower. The structured
      // memory-only status still updates; do not dump that as a crash.
      if (studioAutosaveDocumentBusy(cause)) return;
      // This callback exists in production too. The client publishes the same failure through its
      // structured status observer, while the console receipt preserves the original cause.
      console.error("Studio command journal durability degraded.", cause);
    },
  });
}

export const QUICK_SAMPLE_CANVAS_H = 1120;
const QUICK_SAMPLE_MARGIN = 24;

export function createQuickSampleFrames(canvasWidth: number): FrameEl[] {
  const height = Math.round((QUICK_SAMPLE_CANVAS_H - QUICK_SAMPLE_MARGIN * 3) / 2);
  return [0, 1].map((_) => ({
    id: uid(),
    type: "frame" as const,
    x: QUICK_SAMPLE_MARGIN,
    y: QUICK_SAMPLE_MARGIN + _ * (height + QUICK_SAMPLE_MARGIN),
    width: canvasWidth - QUICK_SAMPLE_MARGIN * 2,
    height,
  }));
}

export function studioTimelineClockMs(): number {
  return globalThis.performance.now();
}

export function clampZoom(z: number) {
  const safe = Number.isFinite(z) ? z : 1;
  return Math.min(5, Math.max(0.2, safe));
}

export function isStudioViewToolsHudEventTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-studio-view-tools-hud]") !== null;
}

export function publishPackageSettingsFromPack(value: unknown): StudioPublishPackageSettings {
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return normalizeStudioPublishPackageSettings(record.packageSettings ?? {
    destination: record.profile,
    aiUsage: record.aiUsage,
    aiDisclosure: record.disclosure,
  });
}

export function publishPackageCreditsFromPack(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const credits = (value as Record<string, unknown>).packageCredits;
  return typeof credits === "string" ? credits.slice(0, 20_000) : "";
}

export async function sha256Blob(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("이 브라우저에서는 게시 패키지 무결성 해시를 만들 수 없어요.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function studioBrushQuickSlotsDeviceProfile(): string {
  const browserNavigator = globalThis.navigator;
  const userAgent = browserNavigator?.userAgent ?? "";
  const browserFamily = /(?:Edg|EdgiOS)\//u.test(userAgent)
    ? "edge"
    : /(?:Firefox|FxiOS)\//u.test(userAgent)
      ? "firefox"
      : /(?:Chrome|CriOS|Chromium)\//u.test(userAgent)
        ? "chromium"
        : /Safari\//u.test(userAgent)
          ? "safari"
          : "browser";
  const navigatorWithUserAgentData = browserNavigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  const rawPlatform = navigatorWithUserAgentData?.userAgentData?.platform
    ?? browserNavigator?.platform
    ?? "unknown";
  const platform = Array.from(
    rawPlatform.trim().toLowerCase().replace(/[^\p{L}\p{N}._-]+/gu, "-"),
  ).slice(0, 80).join("") || "unknown";
  const maxTouchPoints = Number.isSafeInteger(browserNavigator?.maxTouchPoints)
    ? Math.min(64, Math.max(0, browserNavigator.maxTouchPoints))
    : 0;
  const hardwareConcurrency = Number.isSafeInteger(browserNavigator?.hardwareConcurrency)
    ? Math.min(256, Math.max(0, browserNavigator.hardwareConcurrency))
    : 0;
  return `browser-v1:${browserFamily}:${platform}:touch-${maxTouchPoints}:cores-${hardwareConcurrency}`;
}

export const STUDIO_LINKED_3D_CLOUD_SAVE_RECOVERY_STATE_KEY = "studioLinked3dCloudSaveRecovery" as const;
const STUDIO_LINKED_3D_CLOUD_SAVE_RECOVERY_NOTICE =
  "이전에 클라우드 저장이 끝난 작품을 열었어요. 지금 이 기기의 초안은 덮어쓰지 않고 그대로 남겼어요.";

export function studioLinked3dCloudSaveRecoveryNotice(state: unknown, workId: string | null): string | null {
  if (!workId || typeof state !== "object" || state === null || Array.isArray(state)) return null;
  const receipt = (state as Record<string, unknown>)[STUDIO_LINKED_3D_CLOUD_SAVE_RECOVERY_STATE_KEY];
  if (typeof receipt !== "object" || receipt === null || Array.isArray(receipt)) return null;
  const record = receipt as Record<string, unknown>;
  return record.version === 1 && record.workId === workId
    ? STUDIO_LINKED_3D_CLOUD_SAVE_RECOVERY_NOTICE
    : null;
}

export function withStudioLinked3dCloudSaveRecoveryState(
  state: unknown,
  workId: string,
): Record<string, unknown> {
  const base = typeof state === "object" && state !== null && !Array.isArray(state)
    ? state as Record<string, unknown>
    : {};
  return {
    ...base,
    [STUDIO_LINKED_3D_CLOUD_SAVE_RECOVERY_STATE_KEY]: { version: 1, workId },
  };
}

export function closedStudioLayerLiftUiState(): StudioLayerLiftUiState {
  return {
    open: false,
    activeKey: "studio-layer-lift:closed",
    sourceId: null,
    sourceName: "선택 이미지",
    sourceSrc: "",
    phase: "analyzing",
    progressLabel: null,
    error: null,
    session: null,
    preview: null,
  };
}

export function isStudioAiReferenceCompatibleAsset(asset: Pick<StudioAsset, "dataUrl">): boolean {
  return /^data:image\/(?:png|jpeg|webp);base64,/iu.test(asset.dataUrl);
}

export const STUDIO_GPU_PIN_REQUEST_TIMEOUT_MS = 300;
/**
 * Budget for the request that carries a FINISHED stroke's terminal receipt.
 *
 * 300 ms is a live-latency budget and the right answer for a pointer frame. After pointer-up the
 * stroke is complete and nothing animates, so the same 300 ms only measured how busy the main
 * thread happened to be — a deferred commit render routinely overran it and the product then
 * deleted the finished stroke ("현재 획을 취소했습니다"). A lost receipt is still caught, just not
 * confused with a busy frame.
 */
export const STUDIO_GPU_TERMINAL_RECEIPT_TIMEOUT_MS = 2_000;
