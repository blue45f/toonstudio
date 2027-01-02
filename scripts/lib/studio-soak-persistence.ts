import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { studioPagesHistoryDocumentKey } from "../../apps/web/src/domains/creator/studio-cuttoon-editor/runtime/history/studio-pages-history-recovery-identity";
import { inspectPngIntegrity, type PixelDiffEvidence } from "../studio-lifecycle-verifier-policy";

import { captureStableLifecycleArtwork, comparePngPixels, type PixelCrop } from "./studio-lifecycle-capture.mjs";
import { openStudioMainMenu } from "./studio-shell-interactions";
import { prepareStudioSoakPointerRoute } from "./studio-soak-pointer-route";
import { readDurableStudioAutosaveDocument, readDurableStudioAutosaveError, type StudioDurableAutosaveDocument } from "./studio-verify-durable-autosave.mjs";
import { completeStudioRecovery, observeStudioRecovery, studioRecoveryReceiptIsComplete, type StudioRecoveryReceipt } from "./studio-verify-recovery";

import type { Page } from "playwright";

export const STUDIO_SOAK_PERSISTENCE_SCOPE = "same-context-reload/local-OPFS-SQLite" as const;
// 현재 소크는 제품의 /studio/canvas 게스트 새 원고 경로만 사용한다. 실제 보유 lock과 반드시 대조한다.
const GUEST_NEW_AUTOSAVE_KEY = "toonstudio-studio-autosave:v12:guest:new";
const DOCUMENT_LOCK_PREFIX = "toonstudio-studio-autosave-document:";
const SAVE_TIMEOUT_MS = 20_000;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 객체 키 순서만 정규화한다. 배열 순서·숨긴 레이어·중첩 savedAt은 문서 내용으로 보존한다. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (record(value)) return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("소크 문서에 JSON으로 표현할 수 없는 값이 있습니다.");
  return encoded;
}

function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export interface StudioSoakArtworkContent {
  readonly width: number;
  readonly height: number;
  readonly totalPixels: number;
  readonly variedPixels: number;
  readonly maxChannelDelta: number;
}

/** 실제 PNG의 최빈 배경색에서 충분히 다른 픽셀이 있어야 빈 화면끼리의 일치가 합격하지 않는다. */
export function studioSoakArtworkContentFromHistogram(width: number, height: number, histogram: readonly (readonly [number, number])[]): StudioSoakArtworkContent {
  const totalPixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || !Number.isSafeInteger(totalPixels) || histogram.length === 0
    || histogram.some(([color, count]) => !Number.isSafeInteger(color) || color < 0 || color > 0xffffffff
      || !Number.isSafeInteger(count) || count <= 0)
    || new Set(histogram.map(([color]) => color)).size !== histogram.length
    || histogram.reduce((sum, [, count]) => sum + count, 0) !== totalPixels) {
    throw new Error("소크 원고 PNG의 실제 디코딩 픽셀 증거가 유효하지 않습니다.");
  }
  const dominant = [...histogram].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
  let variedPixels = 0, maxChannelDelta = 0;
  for (const [color, count] of histogram) {
    const delta = Math.max(...[24, 16, 8, 0].map(shift => Math.abs(((color >>> shift) & 255) - ((dominant >>> shift) & 255))));
    maxChannelDelta = Math.max(maxChannelDelta, delta);
    if (delta > 8) variedPixels += count;
  }
  return { width, height, totalPixels, variedPixels, maxChannelDelta };
}

export function studioSoakArtworkHasInk(content: StudioSoakArtworkContent): boolean {
  return Number.isSafeInteger(content.width) && content.width > 0 && Number.isSafeInteger(content.height) && content.height > 0
    && Number.isSafeInteger(content.totalPixels) && content.totalPixels === content.width * content.height
    && Number.isSafeInteger(content.variedPixels) && content.variedPixels >= 8 && content.variedPixels <= content.totalPixels
    && Number.isFinite(content.maxChannelDelta) && content.maxChannelDelta > 8 && content.maxChannelDelta <= 255;
}

async function inspectArtworkContent(page: Page, artwork: Buffer): Promise<StudioSoakArtworkContent> {
  const decoded = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("소크 원고의 빈 PNG 여부를 디코딩할 수 없습니다.");
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const histogram = new Map<number, number>();
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const color = ((pixels[offset]! << 24) | (pixels[offset + 1]! << 16) | (pixels[offset + 2]! << 8) | pixels[offset + 3]!) >>> 0;
        histogram.set(color, (histogram.get(color) ?? 0) + 1);
      }
      return { width: bitmap.width, height: bitmap.height, histogram: [...histogram] };
    } finally { bitmap.close(); }
  }, artwork.toString("base64"));
  return studioSoakArtworkContentFromHistogram(decoded.width, decoded.height, decoded.histogram);
}

export function studioSoakDocumentSemanticSha256(payload: Record<string, unknown>): string {
  return digest(canonicalJson(Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "savedAt"))));
}

export interface StudioSoakLiveDocument {
  readonly raw: string;
  readonly payload: Record<string, unknown>;
  readonly semanticSha256: string;
  readonly currentPageId: string;
  readonly firstPageId: string;
  readonly elementIds: readonly string[];
  readonly elementCount: number;
}

/** 제품 JSON 백업의 실제 payload 전체를 읽는다. 빈 원고도 지연 비교용 기준으로 허용한다. */
export function parseStudioSoakLiveDocument(raw: string): StudioSoakLiveDocument {
  const parsed: unknown = JSON.parse(raw);
  const payload = record(parsed) && record(parsed.payload) ? parsed.payload.data : parsed;
  if (!record(payload) || !Array.isArray(payload.pagesList) || payload.pagesList.length === 0
    || typeof payload.currentPageId !== "string" || payload.currentPageId.length === 0) {
    throw new Error("소크 JSON 백업에 현재 페이지와 전체 원고가 없습니다. 실제 백업 메뉴를 확인하세요.");
  }
  const pages = payload.pagesList;
  const firstPage = pages[0];
  if (!record(firstPage) || typeof firstPage.id !== "string" || !firstPage.id.trim()
    || pages.some(page => !record(page) || typeof page.id !== "string" || !Array.isArray(page.elements))
    || new Set(pages.map(page => (page as Record<string, unknown>).id)).size !== pages.length) {
    throw new Error("소크 JSON 백업의 페이지 식별자·요소 목록이 유효하지 않습니다.");
  }
  const current = pages.find(page => record(page) && page.id === payload.currentPageId) as Record<string, unknown> | undefined;
  if (!current || !Array.isArray(current.elements)) throw new Error("소크 JSON 백업에서 현재 페이지를 찾을 수 없습니다.");
  const elementIds = current.elements.map(element => record(element) && typeof element.id === "string" ? element.id : "");
  if (elementIds.some(id => id.length === 0) || new Set(elementIds).size !== elementIds.length) {
    throw new Error("소크 JSON 백업의 요소 식별자가 누락되거나 중복됐습니다.");
  }
  return { raw, payload, semanticSha256: studioSoakDocumentSemanticSha256(payload),
    currentPageId: payload.currentPageId, firstPageId: firstPage.id, elementIds, elementCount: elementIds.length };
}

/** 앱 상태 주입 없이 사용자가 받는 JSON 다운로드를 읽는다. 원고의 숨긴 레이어도 그대로 포함한다. */
export async function readStudioSoakLiveDocument(page: Page, options: { readonly outputPath?: string } = {}): Promise<StudioSoakLiveDocument> {
  if (options.outputPath && !isAbsolute(options.outputPath)) throw new Error("소크 JSON 증거 경로는 절대 경로여야 합니다.");
  const menu = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: SAVE_TIMEOUT_MS }),
    menu.locator('[data-studio-menu-item-id="export-json"]').click({ timeout: SAVE_TIMEOUT_MS }),
  ]);
  const failure = await download.failure();
  if (failure) throw new Error(`소크 JSON 백업 다운로드가 실패했습니다: ${failure}`);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("소크 JSON 백업 스트림을 읽지 못했습니다.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  const raw = Buffer.concat(chunks).toString("utf8");
  if (options.outputPath) await writeFile(options.outputPath, raw);
  await page.keyboard.press("Escape");
  return parseStudioSoakLiveDocument(raw);
}

export interface StudioSoakPersistenceIdentity {
  readonly sessionId: string;
  readonly pageEpoch: number;
  readonly key: string;
}

function isGuestNewCanvasUrl(url: string): boolean {
  const location = new URL(url);
  return location.pathname === "/studio/canvas"
    && !["workId", "work", "remixId", "remix", "draftId", "draft"].some(key => location.searchParams.has(key));
}

/** 실제 게스트 저장 lock 외에는 내보낸 원고 첫 페이지의 history lock만 허용한다. */
export function resolveStudioSoakAutosaveKey(url: string, heldLockNames: readonly string[], firstPageId?: string): string {
  const held = heldLockNames.filter(name => name.startsWith(DOCUMENT_LOCK_PREFIX));
  const expected = DOCUMENT_LOCK_PREFIX + digest(GUEST_NEW_AUTOSAVE_KEY).slice(0, 48);
  const history = firstPageId?.trim() ? DOCUMENT_LOCK_PREFIX + digest(studioPagesHistoryDocumentKey(firstPageId)).slice(0, 48) : null;
  const guestCount = held.filter(name => name === expected).length;
  const historyCount = held.filter(name => name === history).length;
  const unknownCount = held.length - guestCount - historyCount;
  if (!isGuestNewCanvasUrl(url) || guestCount !== 1 || historyCount > 1 || unknownCount !== 0) {
    throw new Error(`소크 원고 키와 현재 게스트 새 원고의 실제 저장 lock이 일치하지 않습니다. (guest=${guestCount}, history=${historyCount}, unknown=${unknownCount})`);
  }
  return GUEST_NEW_AUTOSAVE_KEY;
}

async function observeIdentity(page: Page) {
  if (page.context().pages().length !== 1) throw new Error("같은 컨텍스트의 단일 소크 페이지에서만 저장 복구를 검증할 수 있습니다.");
  const observed = await page.evaluate(async () => {
    const telemetry = (window as unknown as { __studioFiveHourTelemetry?: { sessionId?: unknown; pageEpoch?: unknown } }).__studioFiveHourTelemetry;
    const locks = await navigator.locks.query();
    return { sessionId: telemetry?.sessionId, pageEpoch: telemetry?.pageEpoch, timeOrigin: performance.timeOrigin,
      url: location.href, held: (locks.held ?? []).map(lock => lock.name ?? "") };
  });
  if (typeof observed.sessionId !== "string" || observed.sessionId.length === 0
    || typeof observed.pageEpoch !== "number" || !Number.isFinite(observed.pageEpoch)
    || observed.pageEpoch !== observed.timeOrigin) throw new Error("저장 복구에 필요한 원래 소크 세션·페이지 시각 증거가 없습니다.");
  if (!isGuestNewCanvasUrl(observed.url)) throw new Error("소크 저장 복구는 기존 게스트 새 원고 경로에서만 확인합니다.");
  return { sessionId: observed.sessionId, pageEpoch: observed.pageEpoch, url: observed.url, held: observed.held };
}

function resolveObservedIdentity(observed: Awaited<ReturnType<typeof observeIdentity>>, firstPageId: string): StudioSoakPersistenceIdentity {
  return { sessionId: observed.sessionId, pageEpoch: observed.pageEpoch, key: resolveStudioSoakAutosaveKey(observed.url, observed.held, firstPageId) };
}

async function readIdentity(page: Page, firstPageId: string): Promise<StudioSoakPersistenceIdentity> {
  return resolveObservedIdentity(await observeIdentity(page), firstPageId);
}

export interface StudioSoakTerminalStroke {
  readonly cycle: number;
  readonly acceptedByDocument: boolean;
  readonly changedPixels: number;
  /** 입력 시작의 epoch 시각. 스크린샷 완료 시각으로 저장 완료를 잘못 판정하지 않는다. */
  readonly strokeStartedAtEpochMs: number;
  readonly layerCountBefore: number | null;
  readonly layerCountAfter: number | null;
}

function documentPages(payload: Record<string, unknown>): string {
  // autosave의 lifecycle 영수증은 프로젝트 필드가 아니다. 페이지·master는 숨긴 필드까지 전부 대조한다.
  return canonicalJson({ pagesList: payload.pagesList, master: payload.master ?? null });
}

export function studioSoakDurableDocumentIssues(input: {
  readonly durable: StudioDurableAutosaveDocument | null;
  readonly live: StudioSoakLiveDocument;
  readonly key: string;
  readonly stroke: StudioSoakTerminalStroke;
  readonly nowEpochMs: number;
}): string[] {
  const issues: string[] = [];
  const { durable, live, stroke } = input;
  if (!Number.isSafeInteger(stroke.cycle) || stroke.cycle < 0 || !stroke.acceptedByDocument
    || !Number.isFinite(stroke.changedPixels) || stroke.changedPixels < 1
    || !Number.isFinite(stroke.strokeStartedAtEpochMs) || stroke.strokeStartedAtEpochMs <= 0
    || !Number.isFinite(input.nowEpochMs) || stroke.strokeStartedAtEpochMs > input.nowEpochMs) issues.push("terminal-stroke-evidence");
  if (stroke.layerCountBefore === null || stroke.layerCountAfter === null
    || !Number.isSafeInteger(stroke.layerCountBefore) || !Number.isSafeInteger(stroke.layerCountAfter)
    || stroke.layerCountBefore < 0 || stroke.layerCountAfter <= stroke.layerCountBefore
    || live.elementCount !== stroke.layerCountAfter || live.elementCount === 0) issues.push("terminal-stroke-count");
  if (!durable) return [...issues, "durable-document-missing"];
  if (durable.key !== input.key) issues.push("durable-key-mismatch");
  const savedAt = Date.parse(durable.savedAt);
  if (!Number.isFinite(savedAt) || savedAt < stroke.strokeStartedAtEpochMs || savedAt > input.nowEpochMs) issues.push("durable-save-stale");
  try {
    const payload: unknown = JSON.parse(durable.raw);
    if (!record(payload) || !Array.isArray(payload.pagesList) || durable.currentPageId !== live.currentPageId
      || payload.currentPageId !== live.currentPageId || documentPages(payload) !== documentPages(live.payload)) issues.push("durable-document-mismatch");
    const current = live.payload.pagesList as Record<string, unknown>[];
    const elements = current.find(page => page.id === live.currentPageId)?.elements as unknown[] | undefined;
    const terminal = elements?.slice(stroke.layerCountBefore ?? live.elementCount) ?? [];
    const ink = terminal.some(element => record(element) && (
      element.type === "draw" && Array.isArray(element.points) && element.points.length >= 4
        && element.points.every(point => typeof point === "number" && Number.isFinite(point))
      || element.type === "image" && typeof element.src === "string" && element.src.length > 0
    ));
    if (!ink) issues.push("terminal-stroke-empty");
  } catch {
    issues.push("durable-document-invalid");
  }
  return [...new Set(issues)];
}

async function waitForDurable(page: Page, key: string, live: StudioSoakLiveDocument, stroke: StudioSoakTerminalStroke) {
  const deadline = Date.now() + SAVE_TIMEOUT_MS;
  let issues: string[] = ["durable-document-missing"];
  while (Date.now() < deadline) {
    const durable = await readDurableStudioAutosaveDocument(page, key);
    issues = studioSoakDurableDocumentIssues({ durable, live, key, stroke, nowEpochMs: Date.now() });
    if (durable && issues.length === 0 && Date.now() < deadline) return durable;
    await page.waitForTimeout(Math.max(1, Math.min(120, deadline - Date.now())));
  }
  const readError = await readDurableStudioAutosaveError(page);
  throw new Error(`소크의 최신 실제 획이 영속 저장되지 않았습니다: ${issues.join(", ")}${readError ? `; ${readError}` : ""}. 동일 소크 명령으로 저장 경로를 확인하세요.`);
}

export interface StudioSoakPersistenceCheckpoint {
  readonly scope: typeof STUDIO_SOAK_PERSISTENCE_SCOPE;
  readonly sessionId: string;
  readonly pageEpochBefore: number;
  readonly key: string;
  readonly savedAtBefore: string;
  readonly checkpointAtEpochMs: number;
  readonly semanticSha256Before: string;
  readonly durableSha256Before: string;
  readonly terminalStrokeIds: readonly string[];
  readonly stroke: StudioSoakTerminalStroke;
  readonly artworkCrop: PixelCrop;
  readonly artworkSha256Before: string;
  readonly artworkContentBefore: StudioSoakArtworkContent;
  readonly files: { readonly liveBefore: string; readonly durableBefore: string; readonly artworkBefore: string };
}

async function prepareCapture(page: Page) {
  await page.mouse.move(1, (page.viewportSize()?.height ?? 1000) - 1);
  await page.keyboard.press("Escape");
  const welcome = page.locator('[data-studio-cinematic-canvas-welcome="true"]');
  if (await welcome.isVisible()) await welcome.getByRole("button", { name: "시작 안내 닫기", exact: true }).click();
  await page.locator('[data-studio-tool-hint="true"]:visible').waitFor({ state: "hidden", timeout: 8_000 });
}

/** 장시간 사용한 원본 페이지에서 캡처한다. 이후 undo·문서 변경 없이 복구 API를 호출해야 한다. */
export async function captureStudioSoakPersistenceCheckpoint(page: Page, input: {
  readonly sessionId: string;
  readonly pageEpoch: number;
  readonly latestStroke: StudioSoakTerminalStroke;
  readonly outputDirectory: string;
}): Promise<StudioSoakPersistenceCheckpoint> {
  if (!isAbsolute(input.outputDirectory)) throw new Error("소크 저장 증거 디렉터리는 절대 경로여야 합니다.");
  await mkdir(input.outputDirectory, { recursive: true });
  const observed = await observeIdentity(page);
  if (observed.sessionId !== input.sessionId || observed.pageEpoch !== input.pageEpoch) throw new Error("체크포인트가 원래 소크 세션·페이지에서 수집되지 않았습니다.");
  const files = { liveBefore: join(input.outputDirectory, "persistence-live-before.json"),
    durableBefore: join(input.outputDirectory, "persistence-durable-before.json"),
    artworkBefore: join(input.outputDirectory, "persistence-artwork-before.png") };
  const live = await readStudioSoakLiveDocument(page, { outputPath: files.liveBefore });
  const identity = resolveObservedIdentity(observed, live.firstPageId);
  const durable = await waitForDurable(page, identity.key, live, input.latestStroke);
  await writeFile(files.durableBefore, durable.raw);
  await prepareCapture(page);
  const stage = page.locator(".konvajs-content").first();
  const stageBox = await stage.boundingBox();
  if (!stageBox || stageBox.width < 1 || stageBox.height < 1) throw new Error("소크 원고 캡처의 실제 Stage가 없습니다.");
  const { box } = await prepareStudioSoakPointerRoute(page, input.latestStroke.cycle);
  const artworkCrop = { leftRatio: (box.x - stageBox.x) / stageBox.width,
    topRatio: (box.y - stageBox.y) / stageBox.height,
    rightRatio: (box.x + box.width - stageBox.x) / stageBox.width,
    bottomRatio: (box.y + box.height - stageBox.y) / stageBox.height };
  const artwork = await captureStableLifecycleArtwork(page, stage, artworkCrop, true);
  inspectPngIntegrity(artwork);
  await writeFile(files.artworkBefore, artwork);
  const artworkContentBefore = await inspectArtworkContent(page, artwork);
  if (!studioSoakArtworkHasInk(artworkContentBefore)) throw new Error("소크 원본 PNG에 실제 획의 충분한 픽셀 대비가 없습니다. 캡처 영역과 마지막 획을 확인하세요.");
  const after = await readIdentity(page, live.firstPageId);
  if (canonicalJson(identity) !== canonicalJson(after)) throw new Error("소크 저장 체크포인트를 수집하는 동안 세션·페이지·문서 키가 바뀌었습니다.");
  return { scope: STUDIO_SOAK_PERSISTENCE_SCOPE, sessionId: identity.sessionId, pageEpochBefore: identity.pageEpoch,
    key: identity.key, savedAtBefore: durable.savedAt, checkpointAtEpochMs: Date.now(),
    semanticSha256Before: live.semanticSha256, durableSha256Before: studioSoakDocumentSemanticSha256(JSON.parse(durable.raw) as Record<string, unknown>),
    terminalStrokeIds: live.elementIds.slice(input.latestStroke.layerCountBefore ?? live.elementCount),
    stroke: input.latestStroke, artworkCrop, artworkSha256Before: digest(artwork), artworkContentBefore, files };
}

export interface StudioSoakPersistenceRecoveryEvidence extends StudioSoakPersistenceCheckpoint {
  readonly requested: true;
  readonly status: "pass" | "fail";
  readonly ok: boolean;
  readonly pageEpochAfter: number;
  readonly savedAtAfter: string;
  readonly recoveredAtEpochMs: number;
  readonly semanticSha256After: string;
  readonly durableSha256After: string;
  readonly artworkSha256After: string;
  readonly artworkContentAfter: StudioSoakArtworkContent;
  readonly pixels: PixelDiffEvidence;
  readonly channelTolerance: 0;
  readonly recovery: StudioRecoveryReceipt;
  readonly issues: readonly string[];
  readonly failed: readonly string[];
  readonly incomplete: readonly string[];
  readonly recoveredFiles: { readonly liveAfter: string; readonly durableAfter: string; readonly artworkAfter: string };
}

/** 실제 복구 원고의 유실은 증거 수집 불가와 구별하여 호출자가 제품 실패로 기록한다. */
export class StudioSoakPersistenceMismatchError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`소크에서 실제 복구한 원고가 원본과 다릅니다: ${issues.join(", ")}. 저장한 원본·복구 JSON 증거를 확인하세요.`);
    this.name = "StudioSoakPersistenceMismatchError";
    this.issues = [...issues];
  }
}

export function assertStudioSoakRecoveredDocument(checkpoint: StudioSoakPersistenceCheckpoint, live: StudioSoakLiveDocument): void {
  const issues: string[] = [];
  if (live.semanticSha256 !== checkpoint.semanticSha256Before) issues.push("recovered-document-mismatch");
  if (live.elementCount === 0 || checkpoint.terminalStrokeIds.length === 0
    || checkpoint.terminalStrokeIds.some(id => !live.elementIds.includes(id))) issues.push("recovered-terminal-stroke-missing");
  if (issues.length > 0) throw new StudioSoakPersistenceMismatchError(issues);
}

export function studioSoakPersistenceRecoveryIssues(input: {
  readonly checkpoint: StudioSoakPersistenceCheckpoint;
  readonly identity: StudioSoakPersistenceIdentity;
  readonly sessionId: string;
  readonly live: StudioSoakLiveDocument;
  readonly pixels: PixelDiffEvidence;
  readonly artworkContentAfter: StudioSoakArtworkContent;
  readonly recovery: StudioRecoveryReceipt;
}): string[] {
  const { checkpoint, identity, live, pixels } = input;
  const issues: string[] = [];
  if (checkpoint.scope !== STUDIO_SOAK_PERSISTENCE_SCOPE || !input.sessionId
    || checkpoint.sessionId !== input.sessionId || identity.sessionId !== input.sessionId) issues.push("recovery-session-mismatch");
  if (!Number.isFinite(checkpoint.pageEpochBefore) || !Number.isFinite(identity.pageEpoch)
    || identity.pageEpoch <= checkpoint.pageEpochBefore) issues.push("reload-epoch-missing");
  if (identity.key !== checkpoint.key) issues.push("recovery-key-mismatch");
  if (live.semanticSha256 !== checkpoint.semanticSha256Before) issues.push("recovered-document-mismatch");
  if (live.elementCount === 0 || checkpoint.terminalStrokeIds.length === 0
    || checkpoint.terminalStrokeIds.some(id => !live.elementIds.includes(id))) issues.push("recovered-terminal-stroke-missing");
  if (!studioRecoveryReceiptIsComplete({ ...input.recovery })) issues.push("recovery-ui-receipt-missing");
  if (!studioSoakArtworkHasInk(checkpoint.artworkContentBefore) || !studioSoakArtworkHasInk(input.artworkContentAfter)) issues.push("recovered-artwork-empty");
  if (!Number.isSafeInteger(pixels.totalPixels) || pixels.totalPixels <= 0
    || pixels.changedPixels !== 0 || pixels.maxChannelDelta !== 0) issues.push("recovered-artwork-mismatch");
  return issues;
}

/** 원래 소크 연속성·종료 telemetry를 먼저 동결한 뒤 실행하는 별도 reload 검증이다. */
export async function verifyStudioSoakPersistenceRecovery(page: Page, checkpoint: StudioSoakPersistenceCheckpoint, input: {
  readonly sessionId: string;
  readonly outputDirectory: string;
}): Promise<StudioSoakPersistenceRecoveryEvidence> {
  if (!isAbsolute(input.outputDirectory)) throw new Error("소크 복구 증거 디렉터리는 절대 경로여야 합니다.");
  await mkdir(input.outputDirectory, { recursive: true });
  const observed = await observeIdentity(page);
  if (observed.sessionId !== input.sessionId || observed.sessionId !== checkpoint.sessionId
    || observed.pageEpoch !== checkpoint.pageEpochBefore) throw new Error("reload 직전 원본 소크 세션·페이지·문서 키가 바뀌었습니다.");
  const liveBeforeReload = await readStudioSoakLiveDocument(page);
  const before = resolveObservedIdentity(observed, liveBeforeReload.firstPageId);
  if (before.key !== checkpoint.key) throw new Error("reload 직전 원본 소크 문서 키가 바뀌었습니다.");
  if (liveBeforeReload.semanticSha256 !== checkpoint.semanticSha256Before) throw new Error("체크포인트 뒤 원고가 바뀌었습니다. 최종 undo 전에 보존한 문서로 복구를 검증하세요.");
  const artworkBefore = await readFile(checkpoint.files.artworkBefore);
  if (digest(artworkBefore) !== checkpoint.artworkSha256Before) throw new Error("소크 원본 PNG 증거가 바뀌었습니다.");
  await observeStudioRecovery(page.context());
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 20_000 });
  const recovery = await completeStudioRecovery(page, 20_000);
  const recoveredFiles = { liveAfter: join(input.outputDirectory, "persistence-live-after.json"),
    durableAfter: join(input.outputDirectory, "persistence-durable-after.json"),
    artworkAfter: join(input.outputDirectory, "persistence-artwork-after.png") };
  const live = await readStudioSoakLiveDocument(page, { outputPath: recoveredFiles.liveAfter });
  // 실제 유실을 관측한 뒤 저장 polling timeout으로 바꿔 보고하지 않는다. 복구 JSON은 이미 보존했다.
  assertStudioSoakRecoveredDocument(checkpoint, live);
  const durable = await waitForDurable(page, checkpoint.key, live, checkpoint.stroke);
  await writeFile(recoveredFiles.durableAfter, durable.raw);
  await prepareCapture(page);
  const artwork = await captureStableLifecycleArtwork(page, page.locator(".konvajs-content").first(), checkpoint.artworkCrop, true);
  inspectPngIntegrity(artwork);
  await writeFile(recoveredFiles.artworkAfter, artwork);
  const artworkContentAfter = await inspectArtworkContent(page, artwork);
  const pixels = await comparePngPixels(page, artworkBefore, artwork, 0);
  const identity = await readIdentity(page, live.firstPageId);
  const issues = studioSoakPersistenceRecoveryIssues({ checkpoint, identity, sessionId: input.sessionId, live, pixels, artworkContentAfter, recovery });
  return { ...checkpoint, requested: true, status: issues.length === 0 ? "pass" : "fail", ok: issues.length === 0,
    pageEpochAfter: identity.pageEpoch, savedAtAfter: durable.savedAt, recoveredAtEpochMs: Date.now(),
    semanticSha256After: live.semanticSha256, durableSha256After: studioSoakDocumentSemanticSha256(JSON.parse(durable.raw) as Record<string, unknown>),
    artworkSha256After: digest(artwork), artworkContentAfter, pixels, channelTolerance: 0, recovery, issues, failed: issues, incomplete: [], recoveredFiles };
}
