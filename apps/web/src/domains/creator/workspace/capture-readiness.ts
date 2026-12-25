import { parseStudioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import type { StudioWorkAssetHydratorRuntime } from "../project/work-asset-hydrator";
import { STUDIO_WORK_ASSET_PLACEHOLDER_NODE } from "../project/work-asset-render-projection";
import { parseStudioBg3dSixPassArtifactSourceUri } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import { BrushStudioV6LegacyPigmentMigrationRequiredError, hasVisibleLegacyMixboxStrokes } from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import { beginStudioCaptureDiagnostics, type StudioCaptureDiagnosticFields } from "../render/studio-capture-diagnostics";
/**
 * Deterministic capture readiness gate for the React-Konva studio.
 *
 * Switching `currentPageId` and sleeping for an arbitrary number of milliseconds can capture the
 * previous page on a busy phone. This module waits for an explicit React commit marker, preloads
 * the target page's raster dependencies, waits for fonts, and gives Konva several paint frames
 * before allowing an export. It deliberately does not inspect or return source URLs in errors:
 * data URLs and signed asset URLs can contain private project material.
 */

import { studioWetPaperBakesPending, waitForStudioWetPaperBakesIdle } from "../brush/wet-paper/studio-wet-paper-host";
import {
  snapshotStudioMountedRasterImagePresentations,
  waitForStudioRasterImagePresentations,
  type StudioRasterImagePresentationIdentity,
} from "../render/studio-raster-image-presentation";
import { studioExportedPage, assertStudioDraftExportScope, type StudioDraftExportPage, type StudioDraftExportScope } from "../export/studio-draft-export";
import { waitForStudioLateArt } from "../render/studio-late-art";
import { holdStudioScreenPictures } from "../render/studio-screen-picture-pool";

import { waitForStudioCaptureImages, type StudioCaptureMissingImages } from "./capture-missing-images";

import type { StudioLinked3dPassCasAuthority } from "./linked-3d-pass-transaction";
import type { StudioFontUser } from "./studio-font-uses";

export const STUDIO_CAPTURE_READY_DEFAULT_TIMEOUT_MS = 8_000;
export const STUDIO_CAPTURE_READY_MAX_ASSETS = 512;
export const STUDIO_CAPTURE_READY_ASSET_CONCURRENCY = 6;

export type StudioCaptureReadinessCode =
  | "aborted"
  | "asset-limit"
  | "asset-load"
  | "pending-ink"
  | "render-timeout"
  | "stale-page";

export class StudioCaptureReadinessError extends Error {
  readonly code: StudioCaptureReadinessCode;

  constructor(code: StudioCaptureReadinessCode, message: string) {
    super(message);
    this.name = "StudioCaptureReadinessError";
    this.code = code;
  }
}

export interface StudioCaptureStageLike {
  batchDraw(): unknown;
  draw?(): unknown;
  findOne?(selector: string): unknown;
}

export interface StudioCaptureResolvedRasterSource {
  readonly src: string;
  readonly revoke: () => void;
}

export type StudioCaptureLinked3dPassRasterSourceResolver = (
  locator: string,
  authority?: StudioLinked3dPassCasAuthority,
  signal?: AbortSignal,
) => Promise<StudioCaptureResolvedRasterSource | null>;

interface StudioCaptureDocumentPage {
  readonly id: string;
  readonly elements: readonly unknown[];
  readonly groups?: readonly unknown[];
  readonly hideMaster?: boolean;
}

/** The live overlay is not a document raster. The existing flush owns GPU receipts/publication. */
export interface StudioDocumentInkReadiness {
  readonly drawingRef: { readonly current: unknown };
  readonly drawingPointerTransportRef: { readonly current: { getSession(): unknown } | null };
  readonly pendingStrokeCommitsRef: { readonly current: unknown };
  /** Host wraps the canonical flush in ReactDOM.flushSync, just like manual save. */
  readonly flushPendingStrokes: () => unknown;
}

interface CapturePageProjection<TPage> {
  readonly original: TPage;
  readonly projected: TPage;
  readonly isCurrent: () => boolean;
  readonly isRendered: () => boolean;
}
export interface StudioCaptureDocumentReadiness<TPage extends StudioCaptureDocumentPage> extends StudioDocumentInkReadiness {
  readonly pagesHistoryRef: { readonly current: readonly (readonly TPage[])[] };
  readonly pagesHiRef: { readonly current: number };
  readonly captureCommitRef: {
    readonly current: { readonly pageId: string; readonly historyIndex: number; readonly page: TPage };
  };
  readonly master: unknown;
  readonly layerCompProjection?: CapturePageProjection<TPage>;
  /** Metadata consumers receive the same immutable page whose Stage passed the capture fence. */
  readonly onReady?: (page: TPage) => void;
}

export interface StudioCaptureReadinessOptions<
  TStage extends StudioCaptureStageLike = StudioCaptureStageLike,
  TPage extends StudioCaptureDocumentPage = StudioCaptureDocumentPage,
> {
  pageId: string;
  readonly draftScope?: StudioDraftExportScope;
  getRenderedPageId: () => string | null;
  getStage: () => TStage | null;
  assetSources?: readonly string[];
  sourcePage?: TPage;
  workAssetHydrator?: Pick<StudioWorkAssetHydratorRuntime, "get">;
  getMaster?: () => unknown;
  getDocumentGeneration?: () => number;
  expectedDocumentGeneration?: number;
  /** Present for current-document exports; historical timelapse snapshots keep their own inputs. */
  document?: StudioCaptureDocumentReadiness<TPage>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /**
   * 주면 그림이 빠져도 나머지로 준비를 마치고, 빠진 그림을 여기에 적는다. 없으면 하나만 빠져도 떠내기를 막는다.
   * 어느 단계도 시간을 다 쓰지 않게, 그림은 남은 시간의 절반까지만 기다린다.
   */
  missingImages?: StudioCaptureMissingImages | undefined;
  /**
   * 화면 밖의 무대에 보기만 할 그림을 그리면 참. 큰 그림의 원본을 바로 푸는 대신, 화면용으로 줄인 그림이 준비되기를 기다린다.
   * 편집 캔버스를 쓰지 않으므로, 다른 내보내기가 캔버스를 차지한 동안에도 준비하고 그 내보내기가 빼는 밑그림도 빼지 않는다.
   */
  isPreview?: boolean;
  /** The browser default waits for requestAnimationFrame, which never fires while the tab is hidden. */
  nextFrame?: () => Promise<void>;
  /** Test seam; the browser default loads the fonts of this page and waits for document.fonts.ready. */
  waitForFonts?: () => Promise<void>;
  /** Test seam; the browser default decodes an HTMLImageElement without exposing its URL. */
  preloadImage?: (source: string, signal?: AbortSignal) => Promise<void>;
  /** Optional authority injection for deterministic OPFS/CAS capture tests and isolated hosts. */
  linked3dPassAuthority?: StudioLinked3dPassCasAuthority;
  /** Test/host seam; production lazily imports the canonical linked-3D CAS resolver. */
  resolveLinked3dPassRasterSource?: StudioCaptureLinked3dPassRasterSourceResolver;
  /** Exact linked-pass element/source pairs that must complete a concrete Konva layer draw. */
  rasterPresentationIdentities?: readonly StudioRasterImagePresentationIdentity[];
  /** Test seam for the product presentation fence. */
  waitForRasterPresentations?: typeof waitForStudioRasterImagePresentations;
  /**
   * 시험 이음새: 대기 중인 젖은 종이 굽기를 예산(ms) 안에서 기다리고, 실제로 기다렸으면 true. 기본값은 굽기 호스트의
   * 대기 완료 약속을 기다린다.
   */
  waitForWetPaperBakes?: (signal: AbortSignal, budgetMs: number) => Promise<boolean>;
}

/** 준비를 어떻게 기다릴지. 떠내는 쪽마다 다르다. */
export type StudioCaptureWaitOptions = Pick<StudioCaptureReadinessOptions, "timeoutMs" | "nextFrame" | "missingImages" | "draftScope"> & { readonly layerCompProjection?: CapturePageProjection<import("../project/page-state").PageState> };

/** Shared by raster capture and JSON's generation/cache selection; returns a later recheck. */
export function flushStudioDocumentInkForExport(document: StudioDocumentInkReadiness): () => void {
  const gestureActive = () => Boolean(
    document.drawingRef.current || document.drawingPointerTransportRef.current?.getSession(),
  );
  const pendingInk = () => new StudioCaptureReadinessError(
    "pending-ink", "마지막 획을 원고에 확정하지 못해 내보내기를 시작하지 않았어요. 획 입력·동기화가 끝난 뒤 다시 시도해 주세요.",
  );
  if (gestureActive()) throw pendingInk();
  if (document.pendingStrokeCommitsRef.current) document.flushPendingStrokes();
  // A flush may retain ink while waiting for an exact terminal GPU receipt or publication access.
  // Its boolean return alone is not proof of a committed document (an active gesture returns true).
  const assertSettled = () => {
    if (gestureActive() || document.pendingStrokeCommitsRef.current) throw pendingInk();
  };
  assertSettled();
  return assertSettled;
}

/** 내보낼 것만 본다. 밑그림을 빼는 동안에는 빠질 밑그림이 고장 나 있어도 기다리거나 막지 않는다. */
const exported = (document: unknown): unknown =>
  (isRecord(document) && Array.isArray(document.elements) ? studioExportedPage(document as unknown as StudioDraftExportPage) : document);
const elementsOf = (document: unknown): readonly unknown[] => (isRecord(document) && Array.isArray(document.elements) ? document.elements : []);

function prepareDocumentCapture<TPage extends StudioCaptureDocumentPage>(
  pageId: string,
  document: StudioCaptureDocumentReadiness<TPage>,
  master: unknown,
  observeCommit?: (fields: StudioCaptureDiagnosticFields) => void,
) {
  const assertInkSettled = flushStudioDocumentInkForExport(document);
  const history = document.pagesHistoryRef.current;
  const historyIndex = document.pagesHiRef.current;
  const original = history[historyIndex]?.find((candidate) => candidate.id === pageId);
  const projection = document.layerCompProjection;
  if (!original || (projection && (projection.original !== original || !projection.isCurrent()))) {
    throw new StudioCaptureReadinessError("stale-page", "캡처할 페이지가 현재 원고에 없어요.");
  }
  const page = projection?.projected ?? original;
  return {
    page,
    sources: collectStudioCaptureAssetSources(exported(page), exported(master)),
    assertCurrent() {
      assertInkSettled();
      if (document.pagesHistoryRef.current !== history || document.pagesHiRef.current !== historyIndex || (projection && !projection.isCurrent())) {
        throw new StudioCaptureReadinessError("stale-page", "캡처 준비 중 원고가 바뀌어 내보내기를 중단했어요.");
      }
    },
    isRendered() {
      const rendered = document.captureCommitRef.current;
      const commitPageMatches = rendered.pageId === page.id;
      const historyIndexMatches = commitPageMatches ? rendered.historyIndex === historyIndex : undefined;
      const pageObjectMatches = historyIndexMatches ? rendered.page === original && (!projection || projection.isRendered()) : undefined;
      observeCommit?.({ commitChecked: true, commitPageMatches, historyIndexMatches, pageObjectMatches });
      return commitPageMatches && historyIndexMatches === true && pageObjectMatches === true;
    },
    diagnosticSnapshot(): StudioCaptureDiagnosticFields {
      const rendered = document.captureCommitRef.current;
      const exporting = "exporting" in rendered ? rendered.exporting : undefined;
      const masterEditMode = "masterEditMode" in rendered ? rendered.masterEditMode : undefined;
      return {
        commitPageMatches: rendered.pageId === page.id,
        historyIndexMatches: rendered.historyIndex === historyIndex,
        pageObjectMatches: rendered.page === original && (!projection || projection.isRendered()),
        exporting: typeof exporting === "boolean" ? exporting : undefined,
        masterEditMode: typeof masterEditMode === "boolean" ? masterEditMode : undefined,
      };
    },
    ready() { document.onReady?.(page); },
  };
}

const STUDIO_LINKED_3D_PASS_LOCATOR_NAMESPACE = "studio-opfs-cas:";
const STUDIO_LINKED_3D_PASS_LOCATOR_PATTERN =
  /^studio-opfs-cas:sha256:[a-f0-9]{64}$/u;

function captureAborted(): StudioCaptureReadinessError {
  return new StudioCaptureReadinessError("aborted", "페이지 캡처 준비가 취소됐어요.");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw captureAborted();
}

function defaultNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(() => resolve());
      return;
    }
    globalThis.setTimeout(resolve, 0);
  });
}

function captureNow(): number {
  return globalThis.performance?.now?.() ?? Date.now();
}

/** 커밋 획의 젖은 종이 굽기가 끝나기를 예산 안에서 기다린다. 예산이 다 되면 그때 모습(베이스 워시)으로 캡처한다. */
async function defaultWaitForWetPaperBakes(signal: AbortSignal, budgetMs: number): Promise<boolean> {
  if (budgetMs <= 0 || !studioWetPaperBakesPending()) return false;
  const budget = new AbortController();
  const stop = () => budget.abort();
  const timer = globalThis.setTimeout(stop, budgetMs);
  signal.addEventListener("abort", stop, { once: true });
  try {
    await waitForStudioWetPaperBakesIdle(budget.signal);
  } catch {
    // 예산이 다 됐거나 중단됐다. 중단은 호출자의 assertCurrent 가 알린다.
  } finally {
    globalThis.clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  return true;
}

/** 이 페이지에 쓰인 글꼴을 부르고 기다린다. 받지 못하는 글꼴 때문에 내보내기가 실패하지 않게 정한 시간까지만 기다린다. */
async function defaultWaitForFonts(elements: readonly unknown[], limitMs: number): Promise<void> {
  const fonts = typeof document === "undefined" ? undefined : document.fonts;
  if (!fonts) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    import("./studio-document-fonts").then(({ loadStudioElementFonts }) =>
      loadStudioElementFonts(elements.filter(isRecord) as unknown as readonly StudioFontUser[])).then(() => fonts.ready),
    new Promise((resolve) => { timer = setTimeout(resolve, limitMs); }),
  ]);
  clearTimeout(timer);
}

function defaultPreloadImage(source: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    if (typeof globalThis.Image !== "function") {
      resolve();
      return;
    }
    const image = new globalThis.Image();
    let settled = false;
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => {
      try {
        image.src = "";
      } catch {
        // Some embedded browsers make HTMLImageElement.src read-only. Rejection is still enough.
      }
      finish(captureAborted());
    };
    image.onload = () => finish();
    image.onerror = () => finish(new Error("asset-load"));
    signal?.addEventListener("abort", onAbort, { once: true });
    image.src = source;
    if (image.complete && image.naturalWidth > 0) finish();
  });
}

function uniqueAssetSources(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const source = value.trim();
    if (!source || seen.has(source)) continue;
    seen.add(source);
    result.push(source);
  }
  return result;
}

async function defaultResolveLinked3dPassRasterSource(
  locator: string,
  authority?: StudioLinked3dPassCasAuthority,
  signal?: AbortSignal,
): Promise<StudioCaptureResolvedRasterSource | null> {
  const { acquireStudioRasterSourceLease } = await import("../render/studio-raster-source-lease"
  );
  const lease = await acquireStudioRasterSourceLease(locator, {
    authority,
    consumer: "studio-capture-readiness",
    signal,
  });
  if (lease.kind !== "linked-3d-cas") {
    lease.release();
    return null;
  }
  return Object.freeze({ src: lease.src, revoke: lease.release });
}

function revokeOnce(revoke: () => void): () => void {
  let revoked = false;
  return () => {
    if (revoked) return;
    revoked = true;
    try {
      revoke();
    } catch {
      // A host cleanup failure cannot make an otherwise-settled readiness result non-deterministic.
    }
  };
}

function resolvedRasterLease(
  value: StudioCaptureResolvedRasterSource | null,
): value is StudioCaptureResolvedRasterSource {
  return value !== null
    && typeof value.src === "string"
    && value.src.startsWith("blob:")
    && typeof value.revoke === "function";
}

async function preloadAssetSource(
  source: string,
  preloadImage: NonNullable<StudioCaptureReadinessOptions["preloadImage"]>,
  resolveLinked3dPassRasterSource: StudioCaptureLinked3dPassRasterSourceResolver,
  linked3dPassAuthority: StudioLinked3dPassCasAuthority | undefined,
  signal?: AbortSignal,
): Promise<void> {
  if (source.startsWith("procedural-svg:")) {
    const { acquireStudioRasterSourceLease } = await import("../render/studio-raster-source-lease");
    const lease = await acquireStudioRasterSourceLease(source, { consumer: "studio-capture-readiness", signal });
    try {
      throwIfAborted(signal);
      if (lease.kind !== "procedural-svg") throw new Error("invalid-procedural-svg-lease");
      await preloadImage(lease.src, signal);
    } finally { lease.release(); }
    return;
  }
  if (!source.startsWith(STUDIO_LINKED_3D_PASS_LOCATOR_NAMESPACE) && !source.startsWith("bg3d-lt-artifact:")) {
    await preloadImage(source, signal);
    return;
  }
  if (!STUDIO_LINKED_3D_PASS_LOCATOR_PATTERN.test(source) && !parseStudioBg3dSixPassArtifactSourceUri(source)) {
    throw new Error("invalid-linked-3d-pass-locator");
  }

  throwIfAborted(signal);
  const resolved = await resolveLinked3dPassRasterSource(
    source,
    linked3dPassAuthority,
    signal,
  );
  const release = resolved && typeof resolved.revoke === "function"
    ? revokeOnce(resolved.revoke)
    : () => undefined;
  const releaseOnAbort = () => release();
  signal?.addEventListener("abort", releaseOnAbort, { once: true });
  try {
    throwIfAborted(signal);
    if (!resolvedRasterLease(resolved)) {
      throw new Error("invalid-linked-3d-pass-raster-lease");
    }
    await preloadImage(resolved.src, signal);
  } finally {
    signal?.removeEventListener("abort", releaseOnAbort);
    release();
  }
}

async function preloadAssets(
  sources: readonly string[],
  preloadImage: NonNullable<StudioCaptureReadinessOptions["preloadImage"]>,
  resolveLinked3dPassRasterSource: StudioCaptureLinked3dPassRasterSourceResolver,
  linked3dPassAuthority: StudioLinked3dPassCasAuthority | undefined,
  signal?: AbortSignal
): Promise<void> {
  if (sources.length > STUDIO_CAPTURE_READY_MAX_ASSETS) {
    throw new StudioCaptureReadinessError(
      "asset-limit",
      `한 페이지에서 캡처할 이미지가 ${STUDIO_CAPTURE_READY_MAX_ASSETS}개를 초과했어요.`
    );
  }
  let cursor = 0;
  const worker = async () => {
    while (cursor < sources.length) {
      throwIfAborted(signal);
      const index = cursor;
      cursor += 1;
      try {
        await preloadAssetSource(
          sources[index]!,
          preloadImage,
          resolveLinked3dPassRasterSource,
          linked3dPassAuthority,
          signal,
        );
      } catch (error) {
        if (signal?.aborted || (error instanceof StudioCaptureReadinessError && error.code === "aborted")) {
          throw captureAborted();
        }
        throw new StudioCaptureReadinessError(
          "asset-load",
          `페이지 이미지 ${index + 1}번을 준비하지 못해 빈 레이어 캡처를 막았어요.`
        );
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(STUDIO_CAPTURE_READY_ASSET_CONCURRENCY, sources.length) },
      () => worker()
    )
  );
}

async function withTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) return Promise.reject(captureAborted());
  return new Promise<T>((resolve, reject) => {
    const operationController = new AbortController();
    let settled = false;
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
    const abortOperation = (reason: unknown) => {
      if (!operationController.signal.aborted) operationController.abort(reason);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null) globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => {
      const error = captureAborted();
      abortOperation(error);
      finish(() => reject(error));
    };
    timer = globalThis.setTimeout(
      () => {
        const error = new StudioCaptureReadinessError(
          "render-timeout",
          "페이지 렌더링 준비 시간이 초과되어 잘못된 페이지 캡처를 막았어요."
        );
        abortOperation(error);
        finish(() => reject(error));
      },
      timeoutMs
    );
    signal?.addEventListener("abort", onAbort, { once: true });
    Promise.resolve().then(() => {
      throwIfAborted(operationController.signal);
      return work(operationController.signal);
    }).then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => {
        abortOperation(error);
        finish(() => reject(error));
      }
    );
  });
}

/**
 * Wait until the requested page is committed and stable enough for `stage.toCanvas()`.
 * Callers must update `getRenderedPageId` from a React layout/effect after the Stage commit.
 */
export async function waitForStudioCaptureReady<
  TStage extends StudioCaptureStageLike,
  TPage extends StudioCaptureDocumentPage,
>(
  options: StudioCaptureReadinessOptions<TStage, TPage>
): Promise<TStage> {
  const pageId = options.pageId.trim();
  if (!pageId) {
    throw new StudioCaptureReadinessError("stale-page", "캡처할 페이지 ID가 비어 있어요.");
  }
  const timeoutMs = Math.max(250, Math.min(30_000, options.timeoutMs ?? STUDIO_CAPTURE_READY_DEFAULT_TIMEOUT_MS));
  const nextFrame = options.nextFrame ?? defaultNextFrame;
  const preload = options.preloadImage ?? defaultPreloadImage;
  const projectedUrls = new Map<string, string>();
  const readWorkImage = (src: string) => {
    const reference = parseStudioWorkAssetSourceUri(src);
    const state = reference && options.workAssetHydrator?.get(reference);
    return state?.status === "ready" && state.source.type === "image" && state.resourceUrl.startsWith("blob:")
      && state.reference.assetId === reference?.assetId && state.reference.elementType === "image"
      ? state.resourceUrl : state?.status === "loading" ? undefined : null;
  };
  const preloadImage = async (src: string, signal?: AbortSignal) => {
    if (!parseStudioWorkAssetSourceUri(src)) return preload(src, signal);
    let url = readWorkImage(src);
    while (url === undefined) {
      throwIfAborted(signal);
      await nextFrame();
      url = readWorkImage(src);
    }
    if (!url) throw new Error("work-image-unavailable");
    projectedUrls.set(src, url);
    return preload(url, signal);
  };
  const resolveLinked3dPassRasterSource =
    options.resolveLinked3dPassRasterSource
    ?? defaultResolveLinked3dPassRasterSource;
  const waitForRasterPresentations = options.waitForRasterPresentations
    ?? waitForStudioRasterImagePresentations;
  const waitForWetPaperBakes = options.waitForWetPaperBakes ?? defaultWaitForWetPaperBakes;
  const startedAt = captureNow();
  const halfOfRemaining = () => Math.floor((timeoutMs - (captureNow() - startedAt)) / 2);
  const { missingImages } = options;
  const diagnostics = beginStudioCaptureDiagnostics("readiness");
  let diagnosticSnapshot: (() => StudioCaptureDiagnosticFields) | undefined;
  const observed: { -readonly [K in keyof StudioCaptureDiagnosticFields]?: StudioCaptureDiagnosticFields[K] } = {
    timeoutMs, frameCount: 0, commitChecked: false,
  };
  diagnostics.mark("started", observed);
  const releaseScreenPictures = options.isPreview ? () => undefined : holdStudioScreenPictures();
  const assertCanvasIsOurs = () => { if (!options.isPreview) assertStudioDraftExportScope(options.draftScope); };
  const drawn = options.isPreview ? (document: unknown) => document : exported;
  const observeCommit = (fields: StudioCaptureDiagnosticFields) => {
    const changed = Object.entries(fields).some(([key, value]) => Reflect.get(observed, key) !== value);
    Object.assign(observed, fields);
    if (changed) diagnostics.mark("commit-observed", observed);
  };
  // 기존 getter의 단락 평가를 보존하고 진단을 위해 다시 호출하지 않는다.
  const renderedPageId = () => {
    const rendered = options.getRenderedPageId();
    const matches = rendered === pageId;
    if (observed.renderedPageMatches !== matches) {
      observed.renderedPageMatches = matches;
      diagnostics.mark("commit-observed", observed);
    }
    return rendered;
  };
  const captureStage = () => {
    const stage = options.getStage();
    if (observed.stagePresent !== Boolean(stage)) {
      observed.stagePresent = Boolean(stage);
      diagnostics.mark("commit-observed", observed);
    }
    return stage;
  };

  try {
    return await withTimeout(async (operationSignal) => {
      throwIfAborted(operationSignal);
      assertCanvasIsOurs();
      if (options.expectedDocumentGeneration !== undefined && options.getDocumentGeneration?.() !== options.expectedDocumentGeneration) {
        throw new StudioCaptureReadinessError("stale-page", "캡처를 시작하기 전에 원고가 바뀌어 내보내기를 중단했어요.");
      }
      const master = options.getMaster?.() ?? options.document?.master;
      const document = options.document ? prepareDocumentCapture(pageId, options.document, master, observeCommit) : undefined;
      diagnosticSnapshot = document?.diagnosticSnapshot;
      // 내보내기가 직접 확정한 마지막 획은 새 스냅샷에 포함하고, 그 뒤의 변경부터 차단한다.
      const generation = options.getDocumentGeneration?.();
      const sources = document?.sources ?? uniqueAssetSources(options.assetSources ?? []);
      observed.assetCount = sources.length;
      const drawnDocuments = (): readonly unknown[] => {
        const page = document?.page ?? options.sourcePage;
        return page ? [drawn(page), ...(page.hideMaster ? [] : [drawn(master)])] : [];
      };
      const drawnElements = () => drawnDocuments().flatMap(elementsOf);
      const assertCurrent = () => {
        throwIfAborted(operationSignal);
        assertCanvasIsOurs();
        document?.assertCurrent();
        for (const [src, url] of projectedUrls) {
          if (readWorkImage(src) !== url) throw new StudioCaptureReadinessError("asset-load", "작품 이미지 접근 상태가 바뀌었어요. 원고를 다시 열어 주세요.");
        }
        if ((options.getMaster && options.getMaster() !== master)
          || (options.getDocumentGeneration && options.getDocumentGeneration() !== generation)) {
          throw new StudioCaptureReadinessError("stale-page", "캡처 준비 중 마스터 또는 원고가 바뀌어 내보내기를 중단했어요.");
        }
        if (hasVisibleLegacyMixboxStrokes(drawnElements(), (document?.page ?? options.sourcePage)?.groups ?? [])) {
          throw new BrushStudioV6LegacyPigmentMigrationRequiredError();
        }
      };
      assertCurrent();
      diagnostics.mark("commit-stage-wait", observed);
      while (renderedPageId() !== pageId || !captureStage() || document?.isRendered() === false) {
        await nextFrame();
        observed.frameCount = (observed.frameCount ?? 0) + 1;
        assertCurrent();
      }

      observed.fontsReady = false;
      observed.assetsReady = false;
      diagnostics.mark("fonts-assets-wait", observed);
      await Promise.all([
        (options.waitForFonts?.() ?? defaultWaitForFonts(drawnElements(), timeoutMs / 2)).then(() => {
          observed.fontsReady = true;
          if (!operationSignal.aborted) diagnostics.mark("fonts-ready", observed);
        }),
        (missingImages
          ? waitForStudioCaptureImages(uniqueAssetSources([...sources, ...panelBackgroundsOf(drawnDocuments())]).map((source) => ({
              key: source,
              wait: (signal) => preloadAssetSource(source, preloadImage, resolveLinked3dPassRasterSource, options.linked3dPassAuthority, signal),
            })), missingImages, halfOfRemaining(), operationSignal)
          : preloadAssets(
              sources,
              preloadImage,
              resolveLinked3dPassRasterSource,
              options.linked3dPassAuthority,
              operationSignal,
            )).then(() => {
          observed.assetsReady = true;
          if (!operationSignal.aborted) diagnostics.mark("assets-ready", observed);
        }),
      ]);

      // Preloading warms the browser cache; React-Konva image components still need paint frames to
      // receive their own onload state and draw the cached bitmap into the Stage.
      diagnostics.mark("paint-wait", observed);
      await nextFrame();
      observed.frameCount = (observed.frameCount ?? 0) + 1;
      await nextFrame();
      observed.frameCount = (observed.frameCount ?? 0) + 1;
      assertCurrent();
      if (renderedPageId() !== pageId || document?.isRendered() === false) {
        throw new StudioCaptureReadinessError(
          "stale-page",
          "캡처 준비 중 선택 페이지가 바뀌어 내보내기를 중단했어요."
        );
      }
      const stage = captureStage();
      if (!stage) {
        throw new StudioCaptureReadinessError("stale-page", "캡처할 캔버스를 찾지 못했어요.");
      }
      // 컷 배경과 무늬는 노드가 스스로 받는다. 끝내 오지 않으면 화면에 보이는 대로 배경 없이 캡처한다.
      const lateArtWaited = await waitForStudioLateArt(new Set(drawnElements().filter(isRecord).map(({ id }) => String(id))), halfOfRemaining(), operationSignal);
      // 커밋된 젖은 종이 획이 굽힌 래스터로 다시 그려지도록 남은 시간의 절반 안에서 기다린다. 기다렸으면 다시 렌더된
      // 노드가 그려지게 두 프레임을 더 준다. 굽기가 늦으면 베이스 워시로 캡처한다(캡처 실패 사유가 아니다).
      diagnostics.mark("wet-paper-wait", observed);
      const wetPaperWaited = await waitForWetPaperBakes(operationSignal, halfOfRemaining());
      observed.wetPaperWaited = wetPaperWaited;
      diagnostics.mark("wet-paper-ready", observed);
      if (wetPaperWaited || lateArtWaited) {
        await nextFrame();
        observed.frameCount = (observed.frameCount ?? 0) + 1;
        await nextFrame();
        observed.frameCount = (observed.frameCount ?? 0) + 1;
        assertCurrent();
      }
      const rasterPresentationIdentities = options.rasterPresentationIdentities
        ?? snapshotStudioMountedRasterImagePresentations();
      observed.rasterCount = rasterPresentationIdentities.length;
      diagnostics.mark("raster-wait", observed);
      if (missingImages) {
        // 부르지 못한 그림은 이미 적었다. 나머지는 요소마다 적는다. 보정 레이어들은 주소를 함께 쓴다.
        const waited = rasterPresentationIdentities.filter(({ src }) => missingImages.get(src) !== true);
        // `batchDraw`는 다음 화면을 기다리므로, 탭을 가려 두면 다 온 그림도 그리지 않는다.
        const draw = () => { if (stage.draw) stage.draw(); else stage.batchDraw(); };
        const drawn = waitForStudioCaptureImages(waited.map((identity) => ({
          key: identity.elementId, wait: (signal) => waitForRasterPresentations([identity], () => undefined, signal),
        })), missingImages, halfOfRemaining(), operationSignal, draw);
        draw();
        await drawn;
      } else {
        await waitForRasterPresentations(
          rasterPresentationIdentities,
          () => stage.batchDraw(),
          operationSignal,
        );
      }
      diagnostics.mark("raster-ready", observed);
      await nextFrame();
      observed.frameCount = (observed.frameCount ?? 0) + 1;
      assertCurrent();
      if (renderedPageId() !== pageId || captureStage() !== stage || document?.isRendered() === false) {
        throw new StudioCaptureReadinessError(
          "stale-page",
          "캡처 직전에 페이지가 바뀌어 잘못된 출력 생성을 막았어요."
        );
      }
      if (stage.findOne?.(`.${STUDIO_WORK_ASSET_PLACEHOLDER_NODE}`)) {
        throw new StudioCaptureReadinessError("asset-load", "표시할 공동 작업 소재 원본이 준비되지 않았어요. 소재를 확인한 뒤 다시 내보내 주세요.");
      }
      document?.ready();
      diagnostics.mark("ready", observed);
      return stage;
    }, timeoutMs, options.signal);
  } catch (error) {
    // 실패할 때만 plain ref의 모드 플래그를 읽는다. Host getter는 추가 호출하지 않는다.
    if (diagnostics.enabled) {
      try {
        Object.assign(observed, diagnosticSnapshot?.());
      } catch {
        // 관측 실패는 원래 캡처 오류를 바꾸지 않는다.
        observed.snapshotUnavailable = true;
      }
    }
    diagnostics.mark("failed", observed);
    throw error;
  } finally {
    releaseScreenPictures();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function visibleElementsOf(documents: readonly unknown[]): Record<string, unknown>[] {
  return documents.flatMap((document) => {
    if (!isRecord(document)) return [];
    const hiddenGroups = new Set(Array.isArray(document.groups)
      ? document.groups.filter(isRecord).filter((group) => group.hidden === true).map((group) => group.id) : []);
    return elementsOf(document).filter(isRecord)
      .filter(({ hidden, groupId }) => hidden !== true && !(typeof groupId === "string" && hiddenGroups.has(groupId)));
  });
}

/** Collects only render-time raster dependencies; it never serializes or returns unrelated data. */
export function collectStudioCaptureAssetSources(
  ...documents: readonly unknown[]
): string[] {
  const sources: string[] = [];
  for (const value of visibleElementsOf(documents)) {
    for (const key of ["src", "maskSrc"] as const) {
      const source = value[key];
      if (typeof source !== "string" || !source.trim()) continue;
      const ref = parseStudioWorkAssetSourceUri(source);
      if (ref && (key !== "src" || value.type !== "image" || ref.elementType !== "image" || value.id !== ref.assetId)) {
        throw new StudioCaptureReadinessError("asset-load", "작품 이미지와 원고 레이어가 일치하지 않아요.");
      }
      sources.push(source);
    }
  }
  return uniqueAssetSources(sources);
}

/** 컷에 깐 배경 그림의 주소. 컷 노드가 따로 받는다. */
const panelBackgroundsOf = (documents: readonly unknown[]): string[] =>
  visibleElementsOf(documents).flatMap(({ type, bg }) => (type === "frame" && typeof bg === "string" ? [bg] : []));
