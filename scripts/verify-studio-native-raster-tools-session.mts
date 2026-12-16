import { mkdtempSync, appendFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Page, type Locator } from "playwright";

import { type StudioRailToolId } from "../apps/web/src/domains/creator/studio-app-settings";

import { createCompanionPreviewApiDiagnostics } from "./lib/studio-companion-preview-diagnostics";
import { waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import { isStaticPreviewReadinessUnavailable, isStaticPreviewReadinessResponse } from "./lib/studio-preview-readiness";
import { openStudioMainMenu } from "./lib/studio-shell-interactions";
import { studioPinnedToolButton } from "./lib/studio-verifier-entry-points";
import { type StudioNativeRasterScenarioId, type StudioNativeRasterScenarioEvidence, STUDIO_NATIVE_RASTER_REQUIRED_SCENARIOS } from "./studio-native-raster-tools-policy";

export type Point = { x: number; y: number };
type Tier = "quick" | "deep";
export type RetouchScenarioId = "smudge" | "wet-mix" | "dodge-burn" | "liquify";
export type RasterPreparationCancellationAction = "escape" | "tool-switch";

export interface CanvasPointHitResult extends Point {
  blockedAt: Point | null;
  blocker: string | null;
  reachesCanvas: boolean;
}

const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";
export const AUTOSAVE_KEY = `${AUTOSAVE_PREFIX}:v12:guest:new`;
const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
const CANVAS_HEIGHT_ENV = "TOONSPECTRUM_NATIVE_RASTER_CANVAS_HEIGHT";
const CANVAS_HEIGHT_RANGE = { min: 360, max: 6_000 } as const;
const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  "/api/health/ready",
  "/api/auth/session",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/",
] as const;

export const RETOUCH_TOOL_IDS = {
  smudge: "blend",
  "wet-mix": "wet-mix",
  "dodge-burn": "dodge-burn",
  liquify: "liquify",
} as const satisfies Record<RetouchScenarioId, StudioRailToolId>;

export const RETOUCH_ACTIVE_PANEL_LABELS: Record<RetouchScenarioId, RegExp> = {
  smudge: /^색 밀어 섞기 끄기$/u,
  "wet-mix": /^물감 섞어 칠하기 끄기$/u,
  "dodge-burn": /^밝기·채도 붓 끄기$/u,
  liquify: /^밀어서 왜곡하기 끄기$/u,
};

export const NATIVE_OUTLINE_DOCUMENT_POINTS: readonly Point[] = [
  { x: 170, y: 280 },
  { x: 550, y: 280 },
  { x: 550, y: 720 },
  { x: 170, y: 720 },
  { x: 170, y: 280 },
];

export const NATIVE_INTERNAL_LINE_DOCUMENT_POINTS: readonly Point[] = [
  { x: 205, y: 500 },
  { x: 270, y: 486 },
  { x: 340, y: 514 },
  { x: 410, y: 486 },
  { x: 515, y: 500 },
];

export const FIXTURE_CLIP_DOCUMENT_POINTS: readonly Point[] = [
  { x: 130, y: 245 },
  { x: 590, y: 635 },
];

export const RECT_SELECTION_DOCUMENT_POINTS: readonly [Point, Point] = [
  { x: 150, y: 260 },
  { x: 405, y: 565 },
];
export const PIXEL_TRANSFORM_SELECTION_CHROME_RADIUS_PX = 4;

/**
 * Complete document-space region used by the native fixture and its first tool gestures.
 *
 * Studio intentionally layers the status HUD and active draw options over the canvas. A
 * width-fitted document can therefore be a valid editing surface while a fixed document point is
 * outside the viewport or underneath chrome. The verifier must normalize through shipped zoom UI
 * instead of treating that responsive presentation detail as a product pointer-routing failure.
 */
export const NATIVE_RASTER_INTERACTION_DOCUMENT_POINTS: readonly Point[] = [
  { x: 130, y: 245 },
  { x: 590, y: 245 },
  { x: 590, y: 720 },
  { x: 130, y: 720 },
  { x: 205, y: 500 },
  { x: 515, y: 500 },
];
export const NATIVE_RASTER_INTERACTION_MARGIN_PX = 16;
export const NATIVE_RASTER_VIEW_NORMALIZATION_MAX_ZOOM_OUT_STEPS = 4;
export const NATIVE_FIXTURE_POINTER_STEP_DELAY_MS = 2;

interface BrowserErrorCollector {
  messages: string[];
  failedResponses: string[];
  staticPreviewReadinessUnavailable: string[];
}

interface PersistedElementSummary {
  id: string;
  type: string;
  hidden: boolean;
  name: string | null;
  pointCount: number;
  firstPoint: Point | null;
  lastPoint: Point | null;
  srcSignature: string | null;
  srcSha256: `sha256:${string}` | null;
  width: number | null;
  height: number | null;
  pixelWidth: number | null;
  pixelHeight: number | null;
  smartFilterCount: number;
  filterMaskPresent: boolean;
  filterFieldSignature: string;
}

export interface DocumentSnapshot {
  key: string;
  savedAt: string;
  pageId: string;
  elements: PersistedElementSummary[];
  drawCount: number;
  imageCount: number;
  hiddenDrawCount: number;
  visibleDrawCount: number;
}

export interface FixtureEvidence {
  snapshot: DocumentSnapshot;
  pointer: {
    trustedCanvasPointerDowns: number;
    trustedCanvasPointerMoves: number;
    trustedCanvasPointerUps: number;
  };
  screenshot: Buffer;
}

export interface PreparedRasterControlEvidence {
  fixture: FixtureEvidence;
  screenshot: Buffer;
  presentation: RasterImagePresentationEvidence;
}

export interface ScenarioArtifacts {
  directory: string;
  coldRasterControl: string;
  controlFixture: string;
  fixture: string;
  operationBaseline: string;
  after: string;
  undone: string;
  diagnostic: string;
}

export interface ScenarioDefinition {
  id: StudioNativeRasterScenarioId;
  expectedEditableRaster: boolean;
  firstGestureExpected: boolean;
  editableRasterRetainedAfterUndo: boolean;
}

export interface ScenarioRunResult {
  evidence: StudioNativeRasterScenarioEvidence;
  artifacts: ScenarioArtifacts;
  durationMs: number;
  beforeSnapshot: DocumentSnapshot | null;
  afterSnapshot: DocumentSnapshot | null;
  undoneSnapshot: DocumentSnapshot | null;
}

export interface RawRasterPerformanceProbe {
  supportedLongTasks: boolean;
  armedAt: number;
  activationAt: number | null;
  pointerDownAt: number | null;
  pointerUpAt: number | null;
  signatureObservedAt: number | null;
  busySettledAt: number | null;
  operationSettledAt: number | null;
  frameTimestamps: number[];
  longTasks: Array<{ startTime: number; duration: number }>;
  observedTrustedPointerMoves: number;
  profilerAvailable: boolean;
  profilerSamples: Array<{ id: string; ms: number; at: number }>;
  countersAtPointerDown: Record<string, number>;
  countersAtPointerUp: Record<string, number>;
  countersAtOperationSettled: Record<string, number>;
}

export interface RasterImagePresentationEvidence {
  expectationEpoch: number;
  receiptEpoch: number;
  elementId: string;
  presentedAt: number;
  presentedWallClockMs: number;
  renderCounters: Record<string, number>;
}

export interface MatrixReport {
  ok: boolean;
  tier: Tier;
  origin: string;
  externalPreview: boolean;
  concurrency: number;
  configuredCanvasHeight: number | null;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  scenarios: ScenarioRunResult[];
  violations: string[];
  performanceWarnings: string[];
  artifacts: { directory: string; report: string; log: string };
  limitations: string[];
}

export interface RasterPreparationCancellationEvidence {
  action: RasterPreparationCancellationAction;
  status: "passed" | "failed";
  delayedSvgWorkerRequests: number;
  abortCalls: number;
  allAbortCalls: number;
  retouchReplayPosts: number;
  workerPostTypes: string[];
  imageCount: number;
  hiddenDrawCount: number;
  visibleDrawCount: number;
  drawCount: number;
  staleCompletionNoOp: boolean;
  browserErrors: string[];
  failedResponses: string[];
  screenshot: string;
  failure?: string;
}

export const SCENARIOS: readonly ScenarioDefinition[] = STUDIO_NATIVE_RASTER_REQUIRED_SCENARIOS.map(
  (id): ScenarioDefinition => ({
    id,
    expectedEditableRaster: id !== "paint-bucket",
    firstGestureExpected:
      id === "paint-bucket"
      || id.startsWith("selection-")
      || id === "smudge"
      || id === "wet-mix"
      || id === "dodge-burn"
      || id === "liquify"
      || id === "filter-inside"
      || id === "filter-outside"
      || id === "pixel-transform",
    editableRasterRetainedAfterUndo:
      id !== "paint-bucket" && id !== "filter-whole",
  }),
);

const args = new Set(process.argv.slice(2));
export const tier: Tier = args.has("--deep") ? "deep" : "quick";
const focusedScenarioArgument = process.argv
  .slice(2)
  .find((argument) => argument.startsWith("--scenario="));
export const focusedScenario = focusedScenarioArgument?.slice("--scenario=".length) ?? null;
const cancellationRaceArgument = process.argv
  .slice(2)
  .find((argument) => argument.startsWith("--cancellation-race="));
const cancellationRaceValue =
  cancellationRaceArgument?.slice("--cancellation-race=".length) ?? null;
export const cancellationRaceActions: readonly RasterPreparationCancellationAction[] | null =
  cancellationRaceValue === null
    ? null
    : cancellationRaceValue === "all"
      ? ["escape", "tool-switch"]
      : cancellationRaceValue === "escape" || cancellationRaceValue === "tool-switch"
        ? [cancellationRaceValue]
        : [];
const scratchRoot = process.env.TOONSPECTRUM_NATIVE_RASTER_VERIFY_DIR?.trim();
export const SCRATCH = scratchRoot
  ? scratchRoot
  : mkdtempSync(join(tmpdir(), `toonstudio-studio-native-raster-${tier}-`));
export const LOG_PATH = join(SCRATCH, "studio-native-raster-tools.log");
export const REPORT_PATH = join(SCRATCH, "studio-native-raster-tools-report.json");

export function log(message: string): void {
  const line = `[verify-studio-native-raster-tools] ${message}`;
  console.log(line);
  appendFileSync(LOG_PATH, `${line}\n`);
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function configuredCanvasHeightFromEnvironment(): number | null {
  const raw = process.env[CANVAS_HEIGHT_ENV]?.trim();
  if (!raw) return null;
  const height = Number(raw);
  invariant(
    Number.isSafeInteger(height),
    `${CANVAS_HEIGHT_ENV} must be an integer between ${CANVAS_HEIGHT_RANGE.min} and `
      + `${CANVAS_HEIGHT_RANGE.max}; received ${JSON.stringify(raw)}`,
  );
  invariant(
    height >= CANVAS_HEIGHT_RANGE.min && height <= CANVAS_HEIGHT_RANGE.max,
    `${CANVAS_HEIGHT_ENV} must be between ${CANVAS_HEIGHT_RANGE.min} and `
      + `${CANVAS_HEIGHT_RANGE.max}; received ${height}`,
  );
  return height;
}

function sanitizeFileName(id: string): string {
  return id.replaceAll(/[^a-zA-Z0-9_-]/gu, "_");
}

export function createArtifacts(id: string): ScenarioArtifacts {
  const directory = join(SCRATCH, sanitizeFileName(id));
  mkdirSync(directory, { recursive: true });
  return {
    directory,
    coldRasterControl: join(directory, "00-cold-raster-only-control.png"),
    controlFixture: join(directory, "01-control-native-fixture.png"),
    fixture: join(directory, "01-native-fixture.png"),
    operationBaseline: join(directory, "01-operation-baseline.png"),
    after: join(directory, "02-operation-after.png"),
    undone: join(directory, "03-one-step-undo.png"),
    diagnostic: join(directory, "99-diagnostic-page.png"),
  };
}

function expectedStaticPreviewError(message: string, studioUrl: string): boolean {
  let preview: URL;
  try {
    preview = new URL(studioUrl);
  } catch {
    return false;
  }
  if (
    OPTIONAL_STATIC_PREVIEW_API_PATHS.some((path) =>
      message.includes(`${preview.origin}${path}`) || message.includes(path)
    )
  ) return true;
  if (
    preview.protocol !== "http:"
    || preview.hostname !== "127.0.0.1"
    || preview.port.length === 0
  ) return false;
  const socketBase = `ws://127.0.0.1:${preview.port}/socket.io/?EIO=4&transport=websocket`;
  const expectedPrefixes = [
    `WebSocket connection to '${socketBase}' failed: Connection closed before receiving a handshake response`,
    `WebSocket connection to '${socketBase}' failed: Error during WebSocket handshake: Unexpected response code: 400`,
  ];
  return expectedPrefixes.some((prefix) => {
    if (message === prefix) return true;
    if (!message.startsWith(`${prefix} @ `)) return false;
    try {
      const source = new URL(message.slice(prefix.length + 3));
      return source.origin === preview.origin
        && /^\/assets\/[A-Za-z0-9._-]+\.js$/u.test(source.pathname);
    } catch {
      return false;
    }
  });
}

export function collectBrowserErrors(
  page: Page,
  scenarioId: string,
  studioUrl: string,
): BrowserErrorCollector {
  const collector: BrowserErrorCollector = { messages: [], failedResponses: [], staticPreviewReadinessUnavailable: [] };
  const ownedStaticPreview = !process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  const unavailableRequests = createCompanionPreviewApiDiagnostics(studioUrl);
  const recordUnavailable = (message: string) => {
    collector.staticPreviewReadinessUnavailable.push(`${scenarioId}: ${message}`);
    appendFileSync(join(SCRATCH, "studio-native-raster-static-preview-api.jsonl"), `${JSON.stringify({ scenarioId, message })}\n`);
  };
  page.on("console", (entry) => {
    if (entry.type() !== "error") return;
    const location = entry.location().url;
    const message = location ? `${entry.text()} @ ${location}` : entry.text();
    if (ownedStaticPreview && isStaticPreviewReadinessUnavailable(message, studioUrl)) recordUnavailable(message);
    else if (!expectedStaticPreviewError(message, studioUrl)) {
      collector.messages.push(`${scenarioId}: ${message}`);
    }
  });
  page.on("pageerror", (error) => collector.messages.push(`${scenarioId}: ${String(error)}`));
  page.on("response", (response) => {
    if (response.status() < 500) return;
    const message = `${response.status()} ${response.url()}`;
    if (ownedStaticPreview && isStaticPreviewReadinessResponse(response.status(), response.url(), studioUrl)) {
      unavailableRequests.observeResponse(response.request(), response.status(), response.url());
      recordUnavailable(message);
    } else if (!expectedStaticPreviewError(message, studioUrl)) {
      collector.failedResponses.push(`${scenarioId}: ${message}`);
    }
  });
  page.on("requestfailed", (request) => {
    const message = `${request.failure()?.errorText ?? "request failed"} ${request.url()}`;
    if (ownedStaticPreview && unavailableRequests.observedUnavailableAbort(request)) recordUnavailable(message);
    else collector.messages.push(`${scenarioId}: ${message}`);
  });
  return collector;
}

async function installCleanStudioState(page: Page): Promise<void> {
  // tsx keeps local function names by emitting a small `__name(target, label)` helper. Playwright
  // serializes only the page callback body, so make that identity helper available in the isolated
  // browser world before any evaluated callback that contains named observers/listeners runs.
  await page.addInitScript({
    content: "globalThis.__name ??= (target) => target;",
  });
  await page.addInitScript(({ mobileHintKey, quickstartKey }) => {
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.localStorage.setItem(quickstartKey, "1");
      window.localStorage.setItem(mobileHintKey, "1");
      window.localStorage.setItem(
        "toonstudio-studio-ui-density:v1",
        JSON.stringify({ mode: "full" }),
      );
    } catch {
      // Visible fixture and persistence assertions below remain strict.
    }
    // The production build intentionally does not retain React Profiler samples. Studio's armed
    // render counters are its zero-cost production analogue and must exist before app scripts run.
    (window as typeof window & {
      __studioHotPathRenderCounters?: Record<string, number>;
    }).__studioHotPathRenderCounters = {};
  }, { mobileHintKey: MOBILE_HINT_KEY, quickstartKey: QUICKSTART_KEY });
}

async function setCanvasHeightThroughShippedUi(page: Page, height: number): Promise<void> {
  const menu = await openStudioMainMenu(page, "view");
  await menu.getByRole("menuitem", {
    name: "캔버스 크기 · 문서 설정…",
    exact: true,
  }).click();

  const openResizerCandidates = page.getByRole("button", {
    name: /배경 편집기 · 리사이저 열기|Open background editor · resize tool/iu,
  });
  await openResizerCandidates.first().waitFor({ state: "visible", timeout: 12_000 });
  const openResizer = await visibleLocator(openResizerCandidates);
  await openResizer.click();
  const backgroundPanel = page.locator('[data-studio-background-panel="true"]');
  await backgroundPanel.waitFor({ state: "visible", timeout: 12_000 });
  const editorTabs = backgroundPanel.locator('[role="tablist"]').first();
  await editorTabs.getByRole("tab").nth(1).click();
  const resizer = page.locator('[data-studio-canvas-resizer="true"]');
  await resizer.waitFor({ state: "visible", timeout: 12_000 });
  const heightInput = resizer.locator("#studio-canvas-h-input");
  await heightInput.waitFor({ state: "visible", timeout: 8_000 });
  await heightInput.fill(String(height));
  await heightInput.blur();
  await page.waitForFunction(
    ({ expectedHeight }) =>
      document.querySelector<HTMLInputElement>("#studio-canvas-h-input")?.value
        === String(expectedHeight),
    { expectedHeight: height },
    { timeout: 8_000 },
  );
}

export async function prepareStudio(
  page: Page,
  studioUrl: string,
  configuredCanvasHeight: number | null,
): Promise<void> {
  page.setDefaultTimeout(tier === "deep" ? 14_000 : 10_000);
  await installCleanStudioState(page);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({
    state: "visible",
    timeout: 18_000,
  });
  await waitForStudioDrawingReady(page, { requireWelcome: true });
  await page.keyboard.press("Escape").catch(() => undefined);
  const shell = await page.evaluate(() => ({
    textLength: document.body.innerText.trim().length,
    errorOverlay: Boolean(
      document.querySelector(
        "vite-error-overlay, .vite-error-overlay, #webpack-dev-server-client-overlay",
      ),
    ),
  }));
  invariant(shell.textLength > 0, "Studio rendered a blank shell");
  invariant(!shell.errorOverlay, "Vite error overlay is visible");
  if (configuredCanvasHeight !== null) {
    await setCanvasHeightThroughShippedUi(page, configuredCanvasHeight);
  }
}

export async function visibleLocator(locator: Locator): Promise<Locator> {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index);
    if (await candidate.isVisible().catch(() => false)) return candidate;
  }
  throw new Error("no visible locator candidate");
}

export async function toolButton(page: Page, id: StudioRailToolId): Promise<Locator> {
  return studioPinnedToolButton(page, id);
}

export async function waitForToolButton(page: Page, id: StudioRailToolId): Promise<Locator> {
  return toolButton(page, id);
}

export async function waitForPressed(button: Locator, expected = true, timeoutMs = 16_000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if ((await button.getAttribute("aria-pressed")) === String(expected)) return;
    await button.page().waitForTimeout(80);
  }
  throw new Error(`tool did not become aria-pressed=${String(expected)}`);
}

export async function waitForEnabled(locator: Locator, timeoutMs = 16_000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await locator.isVisible().catch(() => false) && await locator.isEnabled().catch(() => false)) {
      return;
    }
    await locator.page().waitForTimeout(80);
  }
  throw new Error("control did not become enabled");
}

export async function documentPointsToScreen(page: Page, points: readonly Point[]): Promise<Point[]> {
  await page.waitForFunction(() => {
    const runtime = (window as typeof window & {
      Konva?: { stages?: Array<{ container: () => HTMLElement }> };
    }).Konva;
    return runtime?.stages?.some((stage) => {
      const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true && Boolean(bounds && bounds.width > 0 && bounds.height > 0);
    }) === true;
  });
  const transformed = await page.evaluate((documentPoints) => {
    interface BrowserKonvaTransform { point: (point: Point) => Point }
    interface BrowserKonvaStage {
      container: () => HTMLElement;
      getAbsoluteTransform: () => BrowserKonvaTransform;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true && Boolean(bounds && bounds.width > 0 && bounds.height > 0);
    });
    if (!stage) return [];
    const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
    if (!content) return [];
    const bounds = content.getBoundingClientRect();
    const transform = stage.getAbsoluteTransform();
    return documentPoints.map((point) => {
      const local = transform.point(point);
      return { x: bounds.left + local.x, y: bounds.top + local.y };
    });
  }, points);
  invariant(transformed.length === points.length, "could not map Studio document points to screen");
  return transformed;
}
