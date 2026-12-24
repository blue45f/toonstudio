/**
 * Exact raster-source receipt for the visible Konva layer.
 *
 * The optional window probe remains the browser-verification surface. Product capture additionally
 * installs short-lived, in-memory fences for canonical image nodes, and StudioKonvaImageNode
 * closes those fences only after the exact source and filter program complete a real layer draw.
 */

export const STUDIO_RASTER_IMAGE_PRESENTATION_PROBE_VERSION = 1 as const;

export interface StudioRasterImagePresentationIdentity {
  readonly elementId: string;
  readonly src: string;
  /** Product filter/source request identity; absent for legacy source-only verifier fences. */
  readonly requestKey?: string;
}

export interface StudioRasterImagePresentationExpectation
  extends StudioRasterImagePresentationIdentity {
  readonly epoch: number;
}

export interface StudioRasterImagePresentationReceipt
  extends StudioRasterImagePresentationIdentity {
  readonly expectationEpoch: number;
  readonly presentedAt: number;
  readonly presentedWallClockMs: number;
  readonly receiptEpoch: number;
  readonly renderCounters: Readonly<Record<string, number>>;
}

export interface StudioRasterImagePresentationProbe {
  readonly version: typeof STUDIO_RASTER_IMAGE_PRESENTATION_PROBE_VERSION;
  expectationEpoch: number;
  expected: StudioRasterImagePresentationExpectation | null;
  receiptEpoch: number;
  receipt: StudioRasterImagePresentationReceipt | null;
}

interface StudioRasterImagePresentationWaiter {
  readonly remaining: Set<string>;
  readonly signal?: AbortSignal;
  readonly onAbort: () => void;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

const studioRasterImagePresentationWaiters = new Set<StudioRasterImagePresentationWaiter>();
const studioMountedRasterImagePresentations = new Map<
  string,
  { readonly identity: StudioRasterImagePresentationIdentity; count: number }
>();

function presentationIdentityKey(identity: StudioRasterImagePresentationIdentity): string {
  return JSON.stringify([identity.elementId, identity.src, identity.requestKey ?? null]);
}

function releasePresentationWaiter(waiter: StudioRasterImagePresentationWaiter): void {
  studioRasterImagePresentationWaiters.delete(waiter);
  waiter.signal?.removeEventListener("abort", waiter.onAbort);
}

/** Registers only a canonical, render-eligible image-node mount; hidden/preview copies opt out. */
export function registerStudioMountedRasterImagePresentation(
  identity: StudioRasterImagePresentationIdentity,
): () => void {
  const key = presentationIdentityKey(identity);
  const current = studioMountedRasterImagePresentations.get(key);
  if (current) current.count += 1;
  else studioMountedRasterImagePresentations.set(key, { identity: { ...identity }, count: 1 });
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const mounted = studioMountedRasterImagePresentations.get(key);
    if (!mounted || mounted.count <= 1) studioMountedRasterImagePresentations.delete(key);
    else mounted.count -= 1;
  };
}

const detachedPages = new Set<ReadonlySet<string>>();

/**
 * 편집 화면과 따로 그리는 페이지의 요소들을 알린다. 돌려준 함수를 부를 때까지 다른 무대를 찍는 쪽은 이 그림들을 기다리지 않는다.
 * 그 무대를 다시 그려도 여기 그림은 그려지지 않아, 기다리면 저장과 내보내기가 시간 초과로 끝난다.
 */
export function detachStudioRasterImagePresentations(elementIds: ReadonlySet<string>): () => void {
  detachedPages.add(elementIds);
  return () => { detachedPages.delete(elementIds); };
}

/**
 * Snapshot taken after the target page commit; therefore hidden and non-canonical copies vanish.
 * 찍는 페이지의 요소를 `ownElementIds`로 주면, 따로 그리는 페이지에도 있는 요소를 빠뜨리지 않는다.
 */
export function snapshotStudioMountedRasterImagePresentations(
  ownElementIds?: ReadonlySet<string>,
): readonly StudioRasterImagePresentationIdentity[] {
  const pages = [...detachedPages];
  return Object.freeze(
    [...studioMountedRasterImagePresentations.values()]
      .filter(({ identity: { elementId } }) => ownElementIds?.has(elementId) || !pages.some((ids) => ids.has(elementId)))
      .map(({ identity }) => Object.freeze({ ...identity }))
      .toSorted((left, right) => presentationIdentityKey(left).localeCompare(presentationIdentityKey(right))),
  );
}

/**
 * Arms an exact presentation fence before requesting a Konva draw. No historical receipt is
 * accepted: every requested identity must be acknowledged by a draw caused after this call.
 */
export function waitForStudioRasterImagePresentations(
  identities: readonly StudioRasterImagePresentationIdentity[],
  requestDraw: () => void,
  signal?: AbortSignal,
): Promise<void> {
  const remaining = new Set(identities.map(presentationIdentityKey));
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("aborted"));
  if (remaining.size === 0) {
    requestDraw();
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      releasePresentationWaiter(waiter);
      reject(signal?.reason ?? new Error("aborted"));
    };
    const waiter: StudioRasterImagePresentationWaiter = {
      remaining,
      signal,
      onAbort,
      resolve,
      reject,
    };
    studioRasterImagePresentationWaiters.add(waiter);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      requestDraw();
    } catch (error) {
      releasePresentationWaiter(waiter);
      reject(error);
    }
  });
}

/** Called only from the concrete Konva image node after drawScene completed for this identity. */
export function acknowledgeStudioRasterImagePresentationDraw(
  identity: StudioRasterImagePresentationIdentity,
): void {
  // 레이어를 그릴 때마다 불린다. 열쇠에는 수 MB 짜리 그림 문자열이 들어가므로 기다리는 쪽이 있을 때만 만든다.
  if (studioRasterImagePresentationWaiters.size === 0) return;
  const key = presentationIdentityKey(identity);
  const sourceOnlyKey = presentationIdentityKey({ elementId: identity.elementId, src: identity.src });
  for (const waiter of [...studioRasterImagePresentationWaiters]) {
    const acknowledgedRequest = waiter.remaining.delete(key);
    // Older explicit source-only capture callers remain supported. A source-only draw can never
    // satisfy a request-aware fence: only the concrete matching filter program deletes that key.
    const acknowledgedSource = waiter.remaining.delete(sourceOnlyKey);
    if ((!acknowledgedRequest && !acknowledgedSource) || waiter.remaining.size > 0) continue;
    releasePresentationWaiter(waiter);
    waiter.resolve();
  }
}

declare global {
  interface Window {
    __studioRasterImagePresentationProbe?: StudioRasterImagePresentationProbe;
    __studioHotPathRenderCounters?: Record<string, number>;
  }
}

function activeProbe(): StudioRasterImagePresentationProbe | null {
  if (typeof window === "undefined") return null;
  const probe = window.__studioRasterImagePresentationProbe;
  return probe?.version === STUDIO_RASTER_IMAGE_PRESENTATION_PROBE_VERSION ? probe : null;
}

export function expectStudioRasterImagePresentation(
  identity: StudioRasterImagePresentationIdentity,
): StudioRasterImagePresentationExpectation | null {
  const probe = activeProbe();
  if (!probe) return null;
  const expected = {
    elementId: identity.elementId,
    epoch: probe.expectationEpoch + 1,
    src: identity.src,
  } satisfies StudioRasterImagePresentationExpectation;
  probe.expectationEpoch = expected.epoch;
  probe.expected = expected;
  return expected;
}

export function expectedStudioRasterImagePresentation(
  identity: StudioRasterImagePresentationIdentity,
): StudioRasterImagePresentationExpectation | null {
  const expected = activeProbe()?.expected;
  return expected
    && expected.elementId === identity.elementId
    && expected.src === identity.src
    ? expected
    : null;
}

export function acknowledgeStudioRasterImagePresentation(
  expected: StudioRasterImagePresentationExpectation,
): StudioRasterImagePresentationReceipt | null {
  const probe = activeProbe();
  if (
    !probe
    || probe.expected?.epoch !== expected.epoch
    || probe.expected.elementId !== expected.elementId
    || probe.expected.src !== expected.src
  ) {
    return null;
  }
  if (probe.receipt?.expectationEpoch === expected.epoch) return probe.receipt;
  const receipt = {
    elementId: expected.elementId,
    expectationEpoch: expected.epoch,
    presentedAt: performance.now(),
    presentedWallClockMs: Date.now(),
    receiptEpoch: probe.receiptEpoch + 1,
    renderCounters: { ...(window.__studioHotPathRenderCounters ?? {}) },
    src: expected.src,
  } satisfies StudioRasterImagePresentationReceipt;
  probe.receiptEpoch = receipt.receiptEpoch;
  probe.receipt = receipt;
  return receipt;
}
