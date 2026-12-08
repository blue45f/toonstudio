/**
 * 예측적 레이아웃 & 의도 기반 선제 프리페처 (`predictive-prefetch`).
 *
 * - 커서 hover · focus · 시선 머무름(dwell >= 80ms) 시 다음 화면/패널 청크와 커버·3D 스테이지·내보내기 모듈을
 *   사전에 준비해 전환 체감 지연을 줄인다.
 * - `APP_ROUTE_CHUNK_LOADERS` 정책 및 `studio-bg3d-magic-production-proof` 배제 원칙을 존중하고,
 *   `IntelligentResourceCache`와 연동해 중복 요청·저속 네트워크·메모리 압박을 회피한다.
 */

import { isRenderableCoverUrl, proxiedCoverSrc } from "@/shared/lib/cover-proxy";
import { preloadRouteChunkForHref } from "@/shared/lib/route-chunk-preload";
import { getSharedResourceCache } from "@/shared/runtime/intelligent-resource-cache";

export type Studio3dPrefetchToolId = "bg3d" | "mannequin3d" | "vrm3d" | "hybrid-dcc";

const PREFETCH_COOLDOWN_MS = 3_000;
const intentTimestamps = new Map<string, number>();

function canRunPrefetch(intentKey: string, nowMs = Date.now()): boolean {
  const cache = getSharedResourceCache();
  if (!cache.shouldAllowBackgroundWarmup()) {
    return false;
  }
  const prev = intentTimestamps.get(intentKey);
  if (prev !== undefined && nowMs - prev < PREFETCH_COOLDOWN_MS) {
    return false;
  }
  intentTimestamps.set(intentKey, nowMs);
  return true;
}

export function resetPredictivePrefetchForTest(): void {
  intentTimestamps.clear();
}

export function prefetchRouteIntent(href: string, scopeId = "navigation"): boolean {
  const trimmed = href.trim();
  if (!trimmed || !canRunPrefetch(`route:${trimmed}`)) {
    return false;
  }
  const cache = getSharedResourceCache();
  cache.set(
    `route-intent:${trimmed}`,
    { href: trimmed, warmedAt: Date.now() },
    { kind: "route-meta", byteSize: 128, scopeId, ttlMs: 120_000 },
  );
  return preloadRouteChunkForHref(trimmed);
}

/** `/discover` / `/explore` 카드 hover·focus 시 상세 라우트 청크와 커버 이미지를 선제 워밍한다. */
export function prefetchCatalogTitleIntent(input: {
  readonly slug: string;
  readonly coverImage?: string | null;
  readonly coverUrl?: string | null;
  readonly width?: number;
}): boolean {
  const href = `/title/${input.slug}`;
  if (!canRunPrefetch(`title:${input.slug}`)) {
    return false;
  }

  const chunkWarmed = preloadRouteChunkForHref(href);
  const cache = getSharedResourceCache();
  const rawCover = input.coverImage ?? input.coverUrl;

  if (isRenderableCoverUrl(rawCover)) {
    const resolvedSrc = proxiedCoverSrc(rawCover, input.width ?? 640);
    void cache.acquireOrLoad(
      `cover-prefetch:${resolvedSrc}`,
      () =>
        new Promise<{ readonly src: string; readonly width: number; readonly height: number }>(
          (resolve) => {
            if (typeof Image === "undefined") {
              resolve({ src: resolvedSrc, width: 640, height: 853 });
              return;
            }
            const img = new Image();
            img.decoding = "async";
            img.onload = () => {
              resolve({
                src: resolvedSrc,
                width: img.naturalWidth || 640,
                height: img.naturalHeight || 853,
              });
            };
            img.onerror = () => {
              resolve({ src: resolvedSrc, width: 640, height: 853 });
            };
            img.src = resolvedSrc;
          },
        ),
      {
        kind: "image-bitmap",
        byteSize: 64 * 1024,
        scopeId: "route:/discover",
        ttlMs: 180_000,
      },
    );
  }

  return chunkWarmed || isRenderableCoverUrl(rawCover);
}

export interface StudioPrefetchLoaders {
  readonly preloadBackground3d?: () => void;
  readonly preloadExportPanel?: () => void;
  readonly loadArtboardPresets?: () => Promise<unknown>;
  readonly loadParametricBubblePresets?: () => Promise<unknown>;
}

let registeredLoaders: StudioPrefetchLoaders = {};

/** 도메인 레이어가 shared 프리페처에 지연 로더를 주입해 shared -> domains 역전을 차단한다. */
export function registerStudioPrefetchLoaders(loaders: StudioPrefetchLoaders): void {
  registeredLoaders = { ...registeredLoaders, ...loaders };
}

/**
 * 스튜디오 좌측 3D 도구(`bg3d`, `mannequin3d`, `vrm3d`, `hybrid-dcc`) hover·focus 시
 * 해당 패널 청크 및 기본 스테이지/포즈 메타데이터를 백그라운드에서 선제 적재한다.
 * (`studio-bg3d-magic-production-proof`는 정책상 절대 프리로드하지 않는다.)
 */
export function prefetchStudio3dToolIntent(
  toolId: Studio3dPrefetchToolId,
  preloadBg3d?: () => void,
): boolean {
  if (!canRunPrefetch(`studio-3d:${toolId}`)) {
    return false;
  }
  const cache = getSharedResourceCache();

  if (toolId === "bg3d") {
    (preloadBg3d ?? registeredLoaders.preloadBackground3d)?.();
    cache.set(
      "pose-meta:bg3d-default-stage",
      {
        unitScaleMeters: 1,
        floorY: 0,
        cameraFovDeg: 38,
        lighting: "atelier-key-rim",
      },
      { kind: "pose-meta", byteSize: 512, scopeId: "studio-3d", ttlMs: 300_000 },
    );
    return true;
  }

  if (toolId === "mannequin3d" || toolId === "vrm3d") {
    cache.set(
      `pose-meta:${toolId}-starter`,
      {
        jointCount: 19,
        fingerCount: 10,
        defaultCamera: "eye",
        fovDeg: 45,
      },
      { kind: "pose-meta", byteSize: 512, scopeId: "studio-3d", ttlMs: 300_000 },
    );
    return true;
  }

  cache.set(
    "mesh-glb:hybrid-dcc-profile",
    { profile: "desktop-hero", manifoldRequired: true, floorY: 0 },
    { kind: "mesh-glb", byteSize: 512, scopeId: "studio-3d", ttlMs: 300_000 },
  );
  return true;
}

/** 내보내기 버튼 hover/focus 시 내보내기 패널 청크와 포맷 프리셋을 선제 준비한다. */
export function prefetchStudioExportIntent(preloadCallback?: () => void): boolean {
  if (!canRunPrefetch("studio:export")) {
    return false;
  }
  const cache = getSharedResourceCache();
  cache.set(
    "editor-preset:export-formats",
    ["png", "webp", "svg", "jpg"] as const,
    { kind: "editor-preset", byteSize: 256, scopeId: "studio-export", ttlMs: 300_000 },
  );
  (preloadCallback ?? registeredLoaders.preloadExportPanel)?.();
  return true;
}

/** 스튜디오 유휴 시간대에 에디터 프리셋 메타데이터를 백그라운드 워밍업한다. */
export function warmupEditorPresetsInIdle(
  scopeId = "studio-editor",
  loaders: StudioPrefetchLoaders = registeredLoaders,
): void {
  const cache = getSharedResourceCache();
  const tasks: Array<{
    key: string;
    kind: "editor-preset";
    byteSize: number;
    scopeId: string;
    run: () => Promise<unknown>;
  }> = [];
  if (loaders.loadArtboardPresets) {
    tasks.push({
      key: "editor-preset:artboards",
      kind: "editor-preset",
      byteSize: 2048,
      scopeId,
      run: loaders.loadArtboardPresets,
    });
  }
  if (loaders.loadParametricBubblePresets) {
    tasks.push({
      key: "editor-preset:parametric-bubbles",
      kind: "editor-preset",
      byteSize: 2048,
      scopeId,
      run: loaders.loadParametricBubblePresets,
    });
  }
  if (tasks.length > 0) {
    cache.enqueueBackgroundWarmup(tasks);
  }
}

/**
 * 빠른 마우스 스치기(pass-through)로 인한 낭비를 막는 시선 머무름(dwell) 기반 트리거 핸들러.
 */
export function createDwellPrefetchHandlers(
  onTrigger: () => void,
  delayMs = 85,
): {
  readonly onMouseEnter: () => void;
  readonly onMouseLeave: () => void;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const arm = () => {
    cancel();
    timer = setTimeout(() => {
      timer = null;
      onTrigger();
    }, Math.max(0, delayMs));
  };
  return {
    onMouseEnter: arm,
    onMouseLeave: cancel,
    onFocus: onTrigger,
    onBlur: cancel,
  };
}
