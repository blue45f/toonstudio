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

export const PREFETCH_DEDUP_CHANNEL_NAME = "toonstudio-prefetch-dedup" as const;

const PREFETCH_COOLDOWN_MS = 3_000;
const MAX_INTENT_TIMESTAMP_ENTRIES = 512;
const MAX_INTENT_KEY_LENGTH = 240;
const DEFAULT_DWELL_ROUTE_MS = 65;
const MAX_DWELL_ROUTE_MS = 1_000;

interface PrefetchDedupMessage {
  readonly type: "warmed";
  readonly key: string;
  readonly at: number;
}

type DedupBroadcastChannel = BroadcastChannel & {
  unref?: () => void;
};

const intentTimestamps = new Map<string, number>();
let dedupChannel: DedupBroadcastChannel | null = null;
let dedupChannelDisabled = false;

function recordIntentTimestamp(intentKey: string, atMs: number): void {
  const existing = intentTimestamps.get(intentKey);
  if (existing !== undefined && existing >= atMs) {
    return;
  }
  intentTimestamps.delete(intentKey);
  intentTimestamps.set(intentKey, atMs);
  while (intentTimestamps.size > MAX_INTENT_TIMESTAMP_ENTRIES) {
    const firstKey = intentTimestamps.keys().next().value;
    if (firstKey === undefined) break;
    intentTimestamps.delete(firstKey);
  }
}

function isValidPrefetchDedupMessage(data: unknown): data is PrefetchDedupMessage {
  if (typeof data !== "object" || data === null) return false;
  const candidate = data as Record<string, unknown>;
  return (
    candidate["type"] === "warmed"
    && typeof candidate["key"] === "string"
    && candidate["key"].length > 0
    && candidate["key"].length <= MAX_INTENT_KEY_LENGTH
    && typeof candidate["at"] === "number"
    && Number.isFinite(candidate["at"])
    && candidate["at"] >= 0
  );
}

function handleDedupMessage(event: MessageEvent<unknown>): void {
  if (!isValidPrefetchDedupMessage(event.data)) return;
  const now = Date.now();
  if (event.data.at > now + PREFETCH_COOLDOWN_MS) return;
  recordIntentTimestamp(event.data.key, Math.min(event.data.at, now));
}

function ensureDedupChannel(): DedupBroadcastChannel | null {
  if (dedupChannel) return dedupChannel;
  if (dedupChannelDisabled || typeof BroadcastChannel !== "function") return null;
  try {
    const channel = new BroadcastChannel(PREFETCH_DEDUP_CHANNEL_NAME) as DedupBroadcastChannel;
    if (typeof channel.addEventListener === "function") {
      channel.addEventListener("message", handleDedupMessage);
    } else {
      channel.onmessage = handleDedupMessage;
    }
    channel.unref?.();
    dedupChannel = channel;
    return channel;
  } catch {
    dedupChannelDisabled = true;
    return null;
  }
}

function broadcastWarmedIntent(intentKey: string, nowMs: number): void {
  if (intentKey.length === 0 || intentKey.length > MAX_INTENT_KEY_LENGTH) return;
  const channel = ensureDedupChannel();
  if (!channel) return;
  try {
    channel.postMessage({ type: "warmed", key: intentKey, at: nowMs } satisfies PrefetchDedupMessage);
  } catch {
    // 채널 전송 불가 환경에서는 로컬 프리페치만 유지한다.
  }
}

function canRunPrefetch(intentKey: string, nowMs = Date.now()): boolean {
  if (!getSharedResourceCache().shouldAllowBackgroundWarmup()) return false;
  ensureDedupChannel();
  const prev = intentTimestamps.get(intentKey);
  if (prev !== undefined && nowMs >= prev && nowMs - prev < PREFETCH_COOLDOWN_MS) return false;
  if (prev !== undefined && nowMs < prev) {
    intentTimestamps.delete(intentKey);
  }
  recordIntentTimestamp(intentKey, nowMs);
  broadcastWarmedIntent(intentKey, nowMs);
  return true;
}

export function resetPredictivePrefetchForTest(): void {
  intentTimestamps.clear();
  if (dedupChannel) {
    try {
      dedupChannel.removeEventListener?.("message", handleDedupMessage);
      dedupChannel.onmessage = null;
      dedupChannel.close();
    } catch {
      // 이미 닫힌 채널 정리 오류는 무시한다.
    }
    dedupChannel = null;
  }
  dedupChannelDisabled = false;
}

export function getPrefetchIntentCacheSizeForTest(): number {
  return intentTimestamps.size;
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

export interface DwellRoutePrefetchOptions {
  readonly dwellMs?: number;
  readonly scopeId?: string;
}

function clampDwellRouteMs(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_DWELL_ROUTE_MS;
  return Math.min(MAX_DWELL_ROUTE_MS, Math.max(0, Math.trunc(value)));
}

/**
 * 포인터가 링크·카드 위에 일정 시간(`dwellMs`, 기본 65ms, `[0, 1000]` 클램프) 머무를 때만
 * `prefetchRouteIntent`를 호출하고, 멱등 `cancel()` 콜백을 반환해 빠른 커서 스침의 낭비를 차단한다.
 */
export function scheduleDwellRoutePrefetch(
  href: string,
  options: DwellRoutePrefetchOptions = {},
): () => void {
  const trimmed = href.trim();
  if (!trimmed) return () => undefined;
  const delayMs = clampDwellRouteMs(options.dwellMs);
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timer = null;
    if (!cancelled) prefetchRouteIntent(trimmed, options.scopeId);
  }, delayMs);

  return () => {
    cancelled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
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
