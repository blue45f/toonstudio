import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, type Page, type Locator } from "playwright";

import { studioAutosaveKey } from "../apps/web/src/domains/creator/studio-autosave";

import { waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import { showStudioProjectWindowTools } from "./lib/studio-shell-interactions";
import { readDurableStudioAutosaveDocument } from "./lib/studio-verify-durable-autosave.mjs";

export const SCRATCH =
  process.env.TOONSPECTRUM_GROUP_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(tmpdir(), "toonstudio-studio-groups");
export const LOG_PATH = join(SCRATCH, "studio-group-verify.log");
export const RESULT_PATH = join(SCRATCH, "studio-group-evidence.json");
const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";
/** The guest `/studio/canvas` draft this verifier authors — the document key Studio persists under. */
export const AUTOSAVE_KEY = studioAutosaveKey({});
const CLEAN_SESSION_KEY = "toonstudio-group-verifier-cleaned";
/** Deliberately distinct from Transformer chrome/shadows so backing-canvas pixels are attributable. */
export const LIVE_DRAW_STROKE = "#0b9b6d";
export const FIXTURE_TEXT_FILL = "#16100c";
/**
 * Every locator below names a Korean control ("텍스트 추가", "이어서 그리기", "3개 선택", …).
 * Studio localizes its chrome from the browser locale (`apps/web/src/shared/lib/i18n.ts` seeds the store with
 * `detectBrowserLocale()`), and Playwright's default context is `en-US`, so the audited
 * pages must be opened the way the Korean UI these assertions describe is actually served.
 */
export const STUDIO_UI_LOCALE = "ko-KR";
const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  // Studio asks for the signed-in session on mount. Like the two below, it is an API route the
  // local static preview does not serve — `verify:studio-brushes` excuses the same path.
  "/api/auth/session",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/",
] as const;
/** `Konva.dblClickWindow` — the shipped renderer's own double-click coalescing window. */
export const KONVA_DOUBLE_CLICK_WINDOW_MS = 400;
export const POSITION_TOLERANCE = 0.15;
export const RESIZE_TOLERANCE = 0.35;

interface BrowserErrorCollector {
  messages: string[];
  failedResponses: string[];
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface PersistedElement {
  id: string;
  type: string;
  groupId: string | null;
  locked: boolean;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  fontSize: number | null;
  strokeWidth: number | null;
  points: number[];
}

interface PersistedGroup {
  id: string;
  name: string | null;
  locked: boolean;
}

export interface PersistedSnapshot {
  key: string;
  raw: string;
  savedAt: string;
  currentPageId: string | null;
  pageId: string | null;
  elements: PersistedElement[];
  groups: PersistedGroup[];
}

export interface ColorBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  center: ScreenPoint;
  pixelCount: number;
}

export interface GroupResizeHandleState {
  transformerPresent: boolean;
  transformerVisible: boolean;
  attachedNodeCount: number;
  cornerName: string | null;
  point: ScreenPoint | null;
}

export interface KonvaElementTransformState {
  className: string;
  name: string;
  draggable: boolean;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

export interface StudioHistoryDiagnostics {
  entryCount: number;
  undoDepth: number;
}

export interface SingleDrawLiveTransformState {
  presentation: "exact-draft" | "retained-affine" | "none";
  proxyBounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
  proxyRotation: number | null;
  draftChildCount: number;
  /** Pixels read from the already-painted native SceneCanvas, never from `node.toCanvas()`. */
  backingPixelCount: number;
  draftBounds: { x: number; y: number; width: number; height: number } | null;
  wrapper: {
    visible: boolean;
    active: boolean;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
    offsetX: number;
    offsetY: number;
    layerName: string;
  } | null;
  proxyLayerName: string | null;
  transformerLayerName: string | null;
  parkedChromeCount: number;
}

interface DesktopEvidence {
  fixtureIds: string[];
  fixtureTypes: string[];
  singleDrawLivePresentation: "exact-draft" | "retained-affine";
  singleDrawTerminalLivePresentation: "exact-draft" | "retained-affine";
  singleDrawLiveBackingPixelsObserved: boolean;
  singleDrawLiveBackingPixelsReplaced: boolean;
  singleDrawLiveBackingPixelsMatchedProxy: boolean;
  singleDrawLivePresentationMoved: boolean;
  singleDrawLiveAutosaveUnchanged: boolean;
  singleDrawLiveHistoryUnchanged: boolean;
  singleDrawTransformHistoryEntryDelta: number;
  singleDrawTransformUndoDepthDelta: number;
  singleDrawPlannerGeometryMatched: boolean;
  singleDrawRendererCleanupComplete: boolean;
  singleDrawUndoRestoredInitial: boolean;
  groupId: string;
  groupName: string | null;
  firstDragDelta: ScreenPoint;
  unlockedDragDelta: ScreenPoint;
  uniformResizeScale: number;
  uniformResizeOffset: ScreenPoint;
  uniformResizeTransformedAllMembers: boolean;
  resizeUndoRestoredAllMembers: boolean;
  lockedGroupResizeHandleHidden: boolean;
  drawPreviewTransformNeutral: boolean;
  escapeCancelledDragPreviewRestored: boolean;
  escapeCancelledDragPersistedUnchanged: boolean;
  escapeCancelledDragUndoStackUnchanged: boolean;
  lockedDragUnchanged: boolean;
  undoRestoredAllMembers: boolean;
  canvasClickSelectedWholeGroup: boolean;
  shiftClickRemovedWholeGroup: boolean;
  shiftClickRestoredWholeGroup: boolean;
  layerNavigatorRowSelectedWholeGroup: boolean;
  layerNavigatorGroupLockAccessible: boolean;
  doubleClickEnteredGroup: boolean;
  escapeRestoredWholeGroup: boolean;
  marqueeSelectedWholeGroup: boolean;
  rightClickSelectedWholeGroup: boolean;
  screenshots: string[];
  errorCount: number;
}

export interface MobileEvidence {
  viewport: { width: number; height: number };
  tapSelectedWholeGroup: boolean;
  groupResizeHandleVisible: boolean;
  doubleTapEnteredGroup: boolean;
  escapeRestoredWholeGroup: boolean;
  escapeRestoredResizeHandle: boolean;
  screenshot: string;
  errorCount: number;
}

export interface DesktopAuditResult {
  evidence: DesktopEvidence;
  storageState: Awaited<ReturnType<BrowserContext["storageState"]>>;
  /**
   * The grouped document as the durable authority holds it, plus the shipped session chunk
   * that produced it. `storageState` carries only cookies and localStorage, and Studio now
   * persists to BrowserContext-scoped OPFS, so the mobile context is handed the document
   * itself and re-persists it through the same shipped writer.
   */
  durableAutosaveRaw: string;
  durableAutosaveModuleUrl: string | null;
}

export function log(message: string): void {
  const line = `[verify-groups] ${message}`;
  console.log(line);
  appendFileSync(LOG_PATH, `${line}\n`);
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function expectedStaticPreviewError(message: string, studioUrl: string): boolean {
  if (OPTIONAL_STATIC_PREVIEW_API_PATHS.some((path) => message.includes(path))) return true;

  let previewUrl: URL;
  try {
    previewUrl = new URL(studioUrl);
  } catch {
    return false;
  }
  if (
    previewUrl.protocol !== "http:"
    || previewUrl.hostname !== "127.0.0.1"
    || previewUrl.port.length === 0
  ) {
    return false;
  }

  const socketUrl =
    `ws://127.0.0.1:${previewUrl.port}/socket.io/?EIO=4&transport=websocket`;
  const expectedMessage =
    `WebSocket connection to '${socketUrl}' failed: `
    + "Connection closed before receiving a handshake response";
  if (message === expectedMessage) return true;

  const sourcePrefix = `${expectedMessage} @ `;
  if (!message.startsWith(sourcePrefix)) return false;
  try {
    const sourceUrl = new URL(message.slice(sourcePrefix.length));
    return sourceUrl.origin === previewUrl.origin
      && /^\/assets\/[A-Za-z0-9._-]+\.js$/u.test(sourceUrl.pathname)
      && sourceUrl.search === ""
      && sourceUrl.hash === "";
  } catch {
    return false;
  }
}

export function collectBrowserErrors(
  page: Page,
  label: string,
  studioUrl: string,
): BrowserErrorCollector {
  const collector: BrowserErrorCollector = { messages: [], failedResponses: [] };
  page.on("console", (entry) => {
    if (entry.type() !== "error") return;
    const location = entry.location().url;
    const message = location ? `${entry.text()} @ ${location}` : entry.text();
    if (!expectedStaticPreviewError(message, studioUrl)) {
      collector.messages.push(`${label}: ${message}`);
    }
  });
  page.on("pageerror", (error) => collector.messages.push(`${label}: ${String(error)}`));
  page.on("response", (response) => {
    if (response.status() < 500) return;
    const message = `${response.status()} ${response.url()}`;
    if (!expectedStaticPreviewError(message, studioUrl)) {
      collector.failedResponses.push(`${label}: ${message}`);
    }
  });
  return collector;
}

export function reportBrowserErrors(collector: BrowserErrorCollector): void {
  for (const message of collector.messages.slice(0, 10)) log(`browser error: ${message}`);
  for (const message of collector.failedResponses.slice(0, 10)) {
    log(`failed response: ${message}`);
  }
}

async function installCleanStudioState(page: Page): Promise<void> {
  await page.addInitScript(
    ({ autosavePrefix, cleanSessionKey, mobileHintKey, quickstartKey }) => {
      try {
        window.localStorage.setItem(quickstartKey, "1");
        window.localStorage.setItem(mobileHintKey, "1");
        if (window.sessionStorage.getItem(cleanSessionKey) !== "1") {
          for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
            const key = window.localStorage.key(index);
            if (key?.startsWith(autosavePrefix)) window.localStorage.removeItem(key);
          }
          window.sessionStorage.setItem(cleanSessionKey, "1");
        }
      } catch {
        // Studio itself handles unavailable storage; visible assertions remain strict.
      }
    },
    {
      autosavePrefix: AUTOSAVE_PREFIX,
      cleanSessionKey: CLEAN_SESSION_KEY,
      mobileHintKey: MOBILE_HINT_KEY,
      quickstartKey: QUICKSTART_KEY,
    },
  );
}

async function installSeededMobileState(page: Page): Promise<void> {
  await page.addInitScript(
    ({ mobileHintKey, quickstartKey }) => {
      try {
        window.localStorage.setItem(quickstartKey, "1");
        window.localStorage.setItem(mobileHintKey, "1");
      } catch {
        // The restored fixture assertion below remains authoritative.
      }
    },
    { mobileHintKey: MOBILE_HINT_KEY, quickstartKey: QUICKSTART_KEY },
  );
}

async function dismissTransientChrome(page: Page, clearAutosave = true): Promise<void> {
  const quickstart = page.locator('[data-studio-creative-starter="true"]');
  if (await quickstart.isVisible({ timeout: 250 }).catch(() => false)) {
    await quickstart.locator('[data-studio-quickstart-dismiss="true"]').click();
  }
  if (
    clearAutosave
    && await page.locator("[data-studio-recovery-notice]").isVisible({ timeout: 250 }).catch(() => false)
  ) {
    const recovery = page.locator("[data-studio-recovery-notice]");
    const more = recovery.getByRole("button", { name: "다른 방법", exact: true });
    if (await more.getAttribute("aria-expanded") !== "true") await more.click();
    await recovery.getByRole("button", { name: "이전 그림 삭제…", exact: true }).click();
    const confirmation = page.locator('[data-studio-destructive-confirm="studio.autosave.clear"]');
    await confirmation.getByRole("button", { name: "이전 그림 영구 삭제", exact: true }).click();
    await recovery.waitFor({ state: "hidden" });
  }
}

export async function prepareStudioPage(page: Page, studioUrl: string): Promise<void> {
  page.setDefaultTimeout(8_000);
  await installCleanStudioState(page);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({
    state: "visible",
    timeout: 15_000,
  });
  await waitForStudioDrawingReady(page, { requireWelcome: true });
  await dismissTransientChrome(page);
  await showStudioProjectWindowTools(page);
  const shellState = await page.evaluate(() => ({
    bodyTextLength: document.body.innerText.trim().length,
    hasErrorOverlay: Boolean(
      document.querySelector(
        "vite-error-overlay, .vite-error-overlay, #webpack-dev-server-client-overlay",
      ),
    ),
  }));
  invariant(shellState.bodyTextLength > 0, "Studio rendered a blank document");
  invariant(!shellState.hasErrorOverlay, "Vite error overlay is visible");
}

export async function prepareSeededMobilePage(page: Page, studioUrl: string): Promise<void> {
  page.setDefaultTimeout(8_000);
  await installSeededMobileState(page);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({
    state: "visible",
    timeout: 15_000,
  });
  const restore = page.getByRole("button", { name: "이어서 그리기", exact: true });
  // Static preview can spend a few seconds waiting for unavailable API proxies before
  // the autosave banner settles, and the durable-recovery probe itself runs in an idle
  // callback. Do not start the mobile canvas audit against the temporary blank document
  // just because the Konva shell became visible first — `isVisible()` never waits, so poll
  // for the control the seeded document guarantees and take it.
  await restore.waitFor({ state: "visible", timeout: 15_000 });
  await page.screenshot({ path: join(SCRATCH, "studio-group-mobile-before-restore.png") });
  await restore.click();
  await restore.waitFor({ state: "hidden" });
  await page.locator(".konvajs-content").first().waitFor({ state: "visible" });
  await page.waitForTimeout(180);
}

export async function visible(locator: Locator): Promise<Locator> {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index);
    if (await candidate.isVisible().catch(() => false)) return candidate;
  }
  throw new Error(`no visible locator matched ${String(locator)}`);
}

export async function assertCanvasPoint(page: Page, point: ScreenPoint, label: string): Promise<void> {
  const reachesCanvas = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest(".konvajs-content") !== null,
    point,
  );
  invariant(reachesCanvas, `${label} is covered by editor chrome at ${point.x},${point.y}`);
}

export async function drawMousePath(page: Page, points: readonly ScreenPoint[]): Promise<void> {
  invariant(points.length >= 2, "drawMousePath needs at least two points");
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const point of points.slice(1)) {
    await page.mouse.move(point.x, point.y, { steps: 2 });
  }
  await page.mouse.up();
}

/**
 * The persisted document comes from Studio's durable authority — the browser-owned OPFS
 * recovery journal — read through the shipped autosave session module. The old
 * `toonstudio-studio-autosave*` localStorage JSON slot is not a fallback: the product
 * tombstones it on every durable save (`verify:studio-lifecycle` asserts zero surviving
 * browser compatibility records), so enumerating localStorage only ever finds nothing.
 */
export async function readLatestSnapshot(page: Page): Promise<PersistedSnapshot | null> {
  const durable = await readDurableStudioAutosaveDocument(page, AUTOSAVE_KEY);
  if (!durable) return null;

  const pageRecord =
    durable.pagesList.find((candidate) => candidate.id === durable.currentPageId)
    ?? durable.pagesList[0];
  if (!pageRecord) return null;

  const elements = (pageRecord.elements ?? []).flatMap((element) => {
    if (!element || typeof element !== "object" || Array.isArray(element)) return [];
    const record = element as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.type !== "string") return [];
    return [{
      id: record.id,
      type: record.type,
      groupId: typeof record.groupId === "string" ? record.groupId : null,
      locked: record.locked === true,
      x:
        typeof record.x === "number" && Number.isFinite(record.x)
          ? record.x
          : null,
      y:
        typeof record.y === "number" && Number.isFinite(record.y)
          ? record.y
          : null,
      width:
        typeof record.width === "number" && Number.isFinite(record.width)
          ? record.width
          : null,
      height:
        typeof record.height === "number" && Number.isFinite(record.height)
          ? record.height
          : null,
      fontSize:
        typeof record.fontSize === "number" && Number.isFinite(record.fontSize)
          ? record.fontSize
          : null,
      strokeWidth:
        typeof record.strokeWidth === "number" && Number.isFinite(record.strokeWidth)
          ? record.strokeWidth
          : null,
      points: Array.isArray(record.points)
        ? record.points.filter(
            (value): value is number =>
              typeof value === "number" && Number.isFinite(value),
          )
        : [],
    }];
  });
  const groups = (pageRecord.groups ?? []).flatMap((group) => {
    if (!group || typeof group !== "object" || Array.isArray(group)) return [];
    const record = group as Record<string, unknown>;
    if (typeof record.id !== "string") return [];
    return [{
      id: record.id,
      name: typeof record.name === "string" ? record.name : null,
      locked: record.locked === true,
    }];
  });

  return {
    key: durable.key,
    raw: durable.raw,
    savedAt: durable.savedAt,
    currentPageId: durable.currentPageId,
    pageId: typeof pageRecord.id === "string" ? pageRecord.id : null,
    elements,
    groups,
  };
}
