import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Page, type Locator } from "playwright";

import { type StudioBrushCatalogItem, STUDIO_LISTED_ERASER_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";
import { isStudioV6BrushCatalogId } from "../apps/web/src/domains/creator/brush/studio-brush-id";
import { type StudioBrushCatalogSelection, materializeStudioBrushCatalogSelection } from "../apps/web/src/domains/creator/brush/studio-brush-selection";
import { STUDIO_APP_SETTINGS_STORAGE_KEY } from "../apps/web/src/domains/creator/studio-app-settings";
import { STUDIO_BETA_NOTICE_REVISION, STUDIO_BETA_NOTICE_STORAGE_KEY } from "../apps/web/src/domains/creator/workspace/beta-notice-storage";

import { openStudioBrushCatalogThroughUi } from "./lib/studio-brush-catalog-interactions";
import { hideStudioBrushEvidenceChrome } from "./lib/studio-brush-evidence-chrome";
import { initializeStudioVerifierPageOnce } from "./lib/studio-brush-verifier-session";
import { prepareStudioDrawingUi, waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import { verifyStudioServiceStatusAccess } from "./lib/studio-drawing-readiness-service-status";
import { isStaticPreviewReadinessUnavailable, isStaticPreviewReadinessResponse } from "./lib/studio-preview-readiness";
import { measureStudioSmartShapeCanvasSpace } from "./lib/studio-smart-shape-visible-grid";
import { studioShapeLiveReadinessEvidence } from "./lib/studio-verify-shape-readiness.mjs";
import { OPTIONAL_STATIC_PREVIEW_API_PATHS, type BrowserErrorCollector, log, SCRATCH, STABILITY_ROUNDS, BRUSH_MATRIX_CATALOG_COUNT, AUTOSAVE_PREFIX, CLEAN_SESSION_KEY, MOBILE_HINT_KEY, QUICKSTART_KEY, DEBUG_BRUSH_VERIFIER, invariant, verifierBrushOperation } from "./verify-studio-brushes-catalog.mts";
import { persistedDrawElements } from "./verify-studio-brushes-persistence.mts";

/** Every absolute URL a console line or failed-response line mentions. */
function messageUrls(message: string): URL[] {
  const urls: URL[] = [];
  for (const token of message.split(/\s+/u)) {
    try {
      urls.push(new URL(token));
    } catch {
      // Not a URL token — console text is mostly prose.
    }
  }
  return urls;
}

function expectedStaticPreviewError(message: string, studioUrl: string): boolean {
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

  // Scoped to this local preview's own origin and matched on exact pathname. A substring test ran
  // before the guard above and so excused these paths on ANY origin in every stage — including
  // runs against a real deployment, where a genuine 500 must always fail the audit.
  if (
    messageUrls(message).some((url) =>
      url.origin === previewUrl.origin
      && (OPTIONAL_STATIC_PREVIEW_API_PATHS as readonly string[]).includes(url.pathname)
    )
  ) return true;

  const socketUrl =
    `ws://127.0.0.1:${previewUrl.port}/socket.io/?EIO=4&transport=websocket`;
  const expectedMessages = [
    `WebSocket connection to '${socketUrl}' failed: Connection closed before receiving a handshake response`,
    `WebSocket connection to '${socketUrl}' failed: Error during WebSocket handshake: Unexpected response code: 400`,
  ];
  if (expectedMessages.includes(message)) return true;

  const sourcePrefix = expectedMessages
    .map((expectedMessage) => `${expectedMessage} @ `)
    .find((source) => message.startsWith(source));
  if (!sourcePrefix) return false;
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

/**
 * Third-party webfont/CDN stylesheet hosts whose fetch failures are environment noise, not app
 * defects: an offline or proxied audit machine cannot reach them, the app's font stacks all carry
 * real fallbacks, and no brush-geometry or layout gate in this file measures glyph rendering.
 * Scoped to resource-load console errors on exactly these hosts so a same-origin asset failure —
 * the thing this collector exists to catch — still fails the audit.
 */
const EXTERNAL_FONT_CDN_HOSTS: ReadonlySet<string> = new Set([
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdn.jsdelivr.net",
]);

function expectedExternalFontCdnError(message: string): boolean {
  return message.includes("Failed to load resource")
    && messageUrls(message).some((url) => EXTERNAL_FONT_CDN_HOSTS.has(url.hostname));
}

export function collectBrowserErrors(
  page: Page,
  label: string,
  studioUrl: string,
): BrowserErrorCollector {
  const collector: BrowserErrorCollector = {
    messages: [], failedResponses: [], optionalReadinessFailures: [],
  };
  // 검증기가 직접 실행한 정적 preview만 API 부재로 분류한다. 외부 서버는 그대로 검사한다.
  const ownsStaticPreview = !process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  page.on("console", (entry) => {
    if (entry.type() !== "error") return;
    const location = entry.location().url;
    const message = location ? `${entry.text()} @ ${location}` : entry.text();
    if (ownsStaticPreview && isStaticPreviewReadinessUnavailable(message, studioUrl)) {
      collector.optionalReadinessFailures.push(`${label}: ${message}`);
      log(`STATIC PREVIEW API UNAVAILABLE (not a live API pass): ${message}`);
      return;
    }
    if (
      !expectedStaticPreviewError(message, studioUrl)
      && !expectedExternalFontCdnError(message)
    ) {
      collector.messages.push(`${label}: ${message}`);
    }
  });
  page.on("pageerror", (error) => collector.messages.push(
    `${label}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
  ));
  page.on("response", (response) => {
    if (response.status() < 500) return;
    const message = `${response.status()} ${response.url()}`;
    if (ownsStaticPreview && isStaticPreviewReadinessResponse(response.status(), response.url(), studioUrl)) {
      collector.optionalReadinessFailures.push(`${label}: ${message}`);
      log(`STATIC PREVIEW API UNAVAILABLE (not a live API pass): ${message}`);
    } else if (!expectedStaticPreviewError(message, studioUrl)) {
      collector.failedResponses.push(`${label}: ${message}`);
    }
  });
  return collector;
}

export async function captureBrushStageFailure(
  page: Page,
  stage: string,
  error: unknown,
  browserErrors: BrowserErrorCollector,
): Promise<void> {
  await page.screenshot({ path: join(SCRATCH, `studio-brush-${stage}-failure.png`) })
    .catch(() => undefined);
  writeFileSync(join(SCRATCH, `studio-brush-${stage}-failure.json`), JSON.stringify({
    ok: false,
    stage,
    error: error instanceof Error ? error.stack ?? error.message : String(error),
    browserErrors,
    durableDrawElements: await persistedDrawElements(page).catch(() => []),
    liveReadiness: await studioShapeLiveReadinessEvidence(page).catch(() => null),
    floatingReadiness: await page.locator(".konvajs-content").first().evaluate(measureStudioSmartShapeCanvasSpace).catch(() => null),
    keyboardFocus: await page.evaluate(() => ({ tag: document.activeElement?.tagName, label: document.activeElement?.getAttribute("aria-label"), boundary: Boolean(document.activeElement?.closest("[data-studio-shortcut-boundary='true'], [aria-modal='true']")) })).catch(() => null),
    rendererDiagnostics: await page.evaluate(() => (globalThis as typeof globalThis & { __studioShapeGpuDiagnostics?: unknown }).__studioShapeGpuDiagnostics).catch(() => null),
    rendererReasons: await page.locator("[data-studio-canonical-vnext-dry-media-reason]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-studio-canonical-vnext-dry-media-reason"))).catch(() => []),
    requestedRounds: STABILITY_ROUNDS,
    uniquePresetCount: BRUSH_MATRIX_CATALOG_COUNT,
  }, null, 2));
}

export function reportBrowserErrors(collector: BrowserErrorCollector): void {
  for (const message of collector.messages.slice(0, 10)) log(`browser error: ${message}`);
  for (const message of collector.failedResponses.slice(0, 10)) log(`failed response: ${message}`);
}

async function installCleanStudioState(page: Page): Promise<void> {
  return initializeStudioVerifierPageOnce(page, () => registerCleanStudioState(page));
}

async function registerCleanStudioState(page: Page): Promise<void> {
  // tsx가 keep-names로 트랜스파일한 함수를 page.evaluate 로 직렬화하면 esbuild 의 `__name`
  // 헬퍼 호출이 함수 본문에 남는다. 브라우저 컨텍스트에는 그 헬퍼가 없으므로 여기서
  // 항등 함수로 채운다(문자열 스크립트라 트랜스파일 대상이 아니다). 앱 코드는 번들이
  // 자체 헬퍼를 인라인하므로 영향이 없다.
  await page.addInitScript({
    content:
      "globalThis.__name ??= (fn) => fn;"
      // 실링 진단 확장(union/표면/캔버스 검열)은 감사 세션에서만 계산되도록 오버레이가
      // 이 플래그를 게이트로 삼는다 — 제품 사용자는 절대 비용을 내지 않는다.
      + " globalThis.__studioDynamicSealDebugEnabled = true;",
  });
  await page.addInitScript(
    ({
      autosavePrefix,
      betaNoticeRevision,
      betaNoticeStorageKey,
      cleanSessionKey,
      mobileHintKey,
      quickstartKey,
      studioAppSettingsKey,
      debugPerfectInk,
    }) => {
      try {
        window.localStorage.setItem(quickstartKey, "1");
        window.localStorage.setItem(mobileHintKey, "1");
        window.localStorage.setItem(betaNoticeStorageKey, betaNoticeRevision);
        // Quality screenshots must contain ink only. Persist this verifier-only preference before
        // Studio reads settings so the live pointer-down frame cannot include a Konva cursor whose
        // size/softness varies by brush and then disappears from released/settled frames.
        let persistedSettings: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(
            window.localStorage.getItem(studioAppSettingsKey) ?? "{}",
          ) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            persistedSettings = parsed as Record<string, unknown>;
          }
        } catch {
          // A malformed verifier profile is replaced by the canonical partial preference below.
        }
        const persistedGeneral = (
          persistedSettings.general
          && typeof persistedSettings.general === "object"
          && !Array.isArray(persistedSettings.general)
        )
          ? persistedSettings.general as Record<string, unknown>
          : {};
        window.localStorage.setItem(
          studioAppSettingsKey,
          JSON.stringify({
            ...persistedSettings,
            general: {
              ...persistedGeneral,
              brushCursorStyle: "none",
            },
          }),
        );
        if (debugPerfectInk) {
          (window as { __debugPerfectInk?: boolean }).__debugPerfectInk = true;
        }
        // Init scripts run before every navigation. Clear stale data only once per tab so the
        // durability scenario can navigate away and return without deleting its emergency save.
        if (window.sessionStorage.getItem(cleanSessionKey) !== "1") {
          for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
            const key = window.localStorage.key(index);
            if (key?.startsWith(autosavePrefix)) window.localStorage.removeItem(key);
          }
          window.sessionStorage.setItem(cleanSessionKey, "1");
        }
      } catch {
        // Studio itself handles unavailable storage; the visible assertions below remain strict.
      }
    },
    {
      autosavePrefix: AUTOSAVE_PREFIX,
      betaNoticeRevision: STUDIO_BETA_NOTICE_REVISION,
      betaNoticeStorageKey: STUDIO_BETA_NOTICE_STORAGE_KEY,
      cleanSessionKey: CLEAN_SESSION_KEY,
      mobileHintKey: MOBILE_HINT_KEY,
      quickstartKey: QUICKSTART_KEY,
      studioAppSettingsKey: STUDIO_APP_SETTINGS_STORAGE_KEY,
      debugPerfectInk: DEBUG_BRUSH_VERIFIER,
    },
  );
}

/** 초기 진입과 문서 초기화는 이번 문서의 안내를 실제로 닫았는지 확인한다. */
export async function dismissTransientChrome(page: Page, clearAutosave = true): Promise<void> {
  if (clearAutosave) {
    await prepareStudioDrawingUi(page, (timeoutMs) => clearRecoveryNoticeIfPresent(page, timeoutMs));
  } else await waitForStudioDrawingReady(page);
}

async function clearRecoveryNoticeIfPresent(page: Page, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const remaining = () => {
    const timeout = deadline - Date.now();
    invariant(timeout > 0, "복구 안내 정리 시간 초과: 같은 verify:studio-brushes 명령으로 재검증하세요.");
    return timeout;
  };
  const recovery = page.locator("[data-studio-recovery-notice]").first();
  if (!(await recovery.isVisible())) return false;

  // The automatic-resume variant deliberately has no action buttons. Older survey cleanup read
  // `aria-expanded` from a non-existent "다른 방법" button and let Playwright's default timeout
  // abort the remaining catalogue after the first product failure. Give auto-resume a bounded
  // opportunity to settle, then interact only with controls that actually exist.
  if (await recovery.getAttribute("data-studio-auto-resume", { timeout: remaining() }) === "true") {
    await page.waitForFunction(() => {
      const notice = document.querySelector('[data-studio-recovery-notice]');
      return !notice || notice.getAttribute("data-studio-auto-resume") !== "true";
    }, undefined, { timeout: Math.min(8_000, remaining()) });
  }
  if (!(await recovery.isVisible())) return false;

  const more = recovery.getByRole("button", { name: "다른 방법", exact: true });
  if (await more.count() === 0 || !(await more.isVisible())) return false;
  if (await more.getAttribute("aria-expanded", { timeout: remaining() }) !== "true") {
    await more.click({ timeout: remaining() });
  }
  const remove = recovery.getByRole("button", { name: "이전 그림 삭제…", exact: true });
  if (await remove.count() === 0 || !(await remove.isVisible())) return false;
  await remove.click({ timeout: remaining() });
  const confirmation = page.locator('[data-studio-destructive-confirm="studio.autosave.clear"]');
  await confirmation.getByRole("button", { name: "이전 그림 영구 삭제", exact: true }).click({ timeout: remaining() });
  await confirmation.waitFor({ state: "hidden", timeout: remaining() });
  await recovery.waitFor({ state: "hidden", timeout: remaining() });
  // 저장된 복구 사본만 삭제한다. 현재 activePage.id와 내용은 유지되므로 문서 초기화가 아니다.
  // true는 새 문서의 안내를 다시 닫아야 하는 경우에만 반환하는 readiness 계약이다.
  return false;
}

export async function clearStudioVerifierOriginStorage(page: Page, studioUrl: string): Promise<void> {
  const origin = new URL(studioUrl).origin;
  // Navigating away first releases the editor's OPFS/SQLite workers and document lease. Clearing
  // localStorage alone is insufficient: the durable journal would resurrect the failed case on
  // the next page and turn survey recovery into a second unrelated failure.
  await page.goto("about:blank", { waitUntil: "load", timeout: 10_000 }).catch(() => undefined);
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Storage.clearDataForOrigin", {
      origin,
      storageTypes: "all",
    });
  } finally {
    await session.detach().catch(() => undefined);
  }
}

export async function prepareStudioPage(page: Page, studioUrl: string): Promise<void> {
    // A cold Vite/browser session may compile the Studio shell, brush catalogue and inspector chunks
    // serially. Keep interactions bounded, but do not classify that one-time compilation as a
    // drawing failure or force screenshots to inherit the old 7 s action timeout. The probe's 502
    // retries below consume part of this budget on a loaded runner, so keep it at the same order
    // as the other browser gates (verify-studio-bg3d-camera-projection uses 60 s).
    page.setDefaultTimeout(60_000);
  await installCleanStudioState(page);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 45_000 });
  // Static Vite preview has no API server. Let the service-capability probe settle to its
  // explicit degraded state before interacting with transient Studio chrome; otherwise the
  // probe's 502 retries can consume the drawing-readiness deadline and make the browser gate
  // fail before the editor is usable.
    await page.waitForFunction(() => ["available", "degraded"].includes(
      document.documentElement.dataset.serviceCapabilityState ?? ""
    ), undefined, { timeout: 60_000 });
  // Hide transient evidence chrome before any gesture. Moving the pointer or waiting after
  // pointerup would skip the exact live-to-retained boundary this verifier must measure.
  // HUD·커서 고리·필기감 이펙트 겹은 잉크가 아니므로 획 에너지와 경계·중심 측정에서 뺀다.
  await hideStudioBrushEvidenceChrome(page);
  await dismissTransientChrome(page);
  // 접힌 warming 안내도 실제 저장·복구 창에서 확인하고 닫은 뒤 그리기 좌표를 정한다.
  // 온라인 연결 진단과 기기 저장 완료 시각은 독립된 관측으로 남긴다.
  if (await page.locator("html").getAttribute("data-service-capability-state") === "degraded") {
    const connectionAccess = await verifyStudioServiceStatusAccess(page);
    log(`service status UI: ${JSON.stringify(connectionAccess)}`);
  }
  const shellState = await page.evaluate(() => ({
    bodyTextLength: document.body.innerText.trim().length,
    hasErrorOverlay: Boolean(
      document.querySelector("vite-error-overlay, .vite-error-overlay, #webpack-dev-server-client-overlay")
    ),
  }));
  invariant(shellState.bodyTextLength > 0, "Studio rendered a blank document");
  invariant(!shellState.hasErrorOverlay, "Vite error overlay is visible");
}

async function switchDesktopDrawTool(page: Page, mode: "pen" | "eraser"): Promise<void> {
  // 시작 안내 닫힘 직후 메뉴바("파일")에 초점이 남아 단축키 경계가 B/E를 삼킬 수 있으므로
  // 보이는 왼쪽 도구 레일 버튼을 우선 클릭하고, 레일이 숨겨진 경우에만 단축키로 전환한다.
  const railButton = page.locator(`button[data-studio-rail-tool-id="${mode}"]:visible`).first();
  if (await railButton.count() > 0) await railButton.click();
  else await page.keyboard.press(mode === "eraser" ? "e" : "b");
}

async function waitForDesktopDrawMode(page: Page, mode: "pen" | "eraser"): Promise<void> {
  await page.waitForFunction(
    (expectedMode) => document.querySelector('[data-studio-draw-options="true"]')
      ?.getAttribute("data-studio-active-draw-mode") === expectedMode,
    mode,
  );
}

export async function activateDesktopEraser(page: Page): Promise<void> {
  await switchDesktopDrawTool(page, "eraser");
  const toolbar = page.locator('[data-studio-draw-options="true"]');
  await toolbar.waitFor({ state: "visible", timeout: 8_000 });
  await waitForDesktopDrawMode(page, "eraser");
  await toolbar.locator('[data-studio-brush-active-pill="true"]').waitFor({
    state: "visible",
  });
}

async function ensureDesktopBrushCatalogTrigger(page: Page): Promise<Locator> {
  const toolbar = page.locator('[data-studio-draw-options="true"]');
  await toolbar.waitFor({ state: "visible", timeout: 8_000 });
  let pill = toolbar.locator('[data-studio-brush-active-pill="true"]');
  if (await pill.count() === 0) {
    await switchDesktopDrawTool(page, "pen");
    await waitForDesktopDrawMode(page, "pen");
    pill = toolbar.locator('[data-studio-brush-active-pill="true"]');
    await pill.waitFor({ state: "visible" });
  }
  return pill;
}

export async function openDesktopCatalog(page: Page): Promise<Locator> {
  const trigger = await ensureDesktopBrushCatalogTrigger(page);
  const catalog = await openStudioBrushCatalogThroughUi(page, trigger);
  invariant(await page.locator('[data-studio-brush-catalog-session="true"]').count() === 1, "desktop opened more than one built-in catalogue session");
  invariant(
    await page.locator('[role="dialog"][data-studio-brush-floating]').count() === 1,
    "desktop must expose exactly one floating built-in catalogue dialog",
  );
  invariant(
    await catalog.getAttribute("role") === "region"
      && await page.locator('[data-studio-brush-floating]')
        .locator('[data-studio-brush-catalog-session="true"]').count() === 1,
    "desktop catalogue region must belong to the unique floating dialog",
  );
  return catalog;
}

/** Closing expanded discovery returns to the dock; the dialog itself must detach. */
export async function closeDesktopCatalog(page: Page, catalog: Locator): Promise<void> {
  const dialog = page.locator('[role="dialog"][data-studio-brush-floating]');
  await dialog.getByRole("button", { name: / 닫기$/u }).click();
  await catalog.waitFor({ state: "detached" });
  await dialog.waitFor({ state: "detached" });
}

interface CatalogSelectionEntry {
  readonly id: string;
  readonly label: string;
  readonly source: string;
}

/**
 * 카탈로그 격자는 @tanstack/react-virtual 로 가상화된다(StudioBrushLibrarySheet · studio-brush-virtual.tsx).
 * 보이는 행과 overscan 만 DOM 에 있고 progressive sentinel 은 더 이상 없으므로, 실제 스크롤포트를
 * 위에서 아래로 훑으며 마운트된 선택 버튼을 처음 본 순서(= 카탈로그 순서)대로 합친다. 개수·순서·출처
 * 검증은 그대로 엄격하게 유지된다.
 */
export async function collectVirtualizedBrushSelections(
  catalog: Locator,
  onWindow?: () => Promise<void>,
): Promise<CatalogSelectionEntry[]> {
  const scrollport = catalog.locator('[data-studio-brush-catalog-scrollport="true"]');
  const selections = catalog.locator('button[aria-label$=" 선택"]');
  const seen = new Map<string, CatalogSelectionEntry>();
  const deadline = Date.now() + 60_000;
  await scrollport.evaluate((element) => {
    element.scrollTop = 0;
  });
  await catalog.page().waitForTimeout(120);
  for (;;) {
    invariant(Date.now() < deadline, "brush catalogue virtual sweep exceeded its deadline");
    const mounted = await selections.evaluateAll((buttons) => buttons.map((button) => ({
      id: button.getAttribute("data-studio-brush-select") ?? "",
      label: button.getAttribute("aria-label") ?? "",
      source: button.closest("[data-studio-brush-source]")
        ?.getAttribute("data-studio-brush-source") ?? "",
    })));
    for (const entry of mounted) if (!seen.has(entry.id)) seen.set(entry.id, entry);
    await onWindow?.();
    const atEnd = await scrollport.evaluate((element) => {
      const before = element.scrollTop;
      element.scrollTop = before + Math.max(120, Math.floor(element.clientHeight * 0.6));
      return element.scrollTop === before;
    });
    if (atEnd) break;
    await catalog.page().waitForTimeout(60);
  }
  // 증거 스크린샷과 이후 조작이 맨 위에서 시작하도록 되돌린다.
  await scrollport.evaluate((element) => {
    element.scrollTop = 0;
  });
  return [...seen.values()];
}

export interface CatalogTouchTarget {
  readonly owner: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

/** 지금 마운트된 카탈로그 컨트롤의 가시 크기. 항목마다 같은 이름의 즐겨찾기 버튼이 있어 소유 항목 id 를 함께 적는다. */
export async function readCatalogTouchTargets(catalog: Locator): Promise<CatalogTouchTarget[]> {
  return await catalog.locator("button, input").evaluateAll((elements) => elements
    .map((element) => {
      const node = element as HTMLElement;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      const visible = rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden"
        && !node.closest("[hidden], [inert], [aria-hidden='true']");
      if (!visible) return null;
      return {
        owner: node.closest("[data-studio-brush-source]")
          ?.querySelector("[data-studio-brush-select]")
          ?.getAttribute("data-studio-brush-select") ?? "",
        label: node.getAttribute("aria-label") || node.textContent?.trim() || node.tagName,
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
      };
    })
    .filter((target): target is { owner: string; label: string; width: number; height: number } => target !== null));
}

/** 이름 검색 결과도 마운트 창보다 길 수 있다(예: "목탄"의 정확한 항목은 28건 중 22번째). */
async function revealVirtualizedBrushOption(catalog: Locator, option: Locator): Promise<void> {
  const scrollport = catalog.locator('[data-studio-brush-catalog-scrollport="true"]');
  await scrollport.evaluate((element) => {
    element.scrollTop = 0;
  });
  for (let step = 0; step < 200 && await option.count() === 0; step += 1) {
    const atEnd = await scrollport.evaluate((element) => {
      const before = element.scrollTop;
      element.scrollTop = before + Math.max(120, Math.floor(element.clientHeight * 0.6));
      return element.scrollTop === before;
    });
    if (atEnd) break;
    await catalog.page().waitForTimeout(60);
  }
}

export async function assertUiBrushCatalogMatchesProductCatalog(
  catalog: Locator,
  expectedCatalogItems: readonly StudioBrushCatalogItem[],
  operationLabel: "paint" | "erase",
): Promise<void> {
  await catalog.getByRole("tab", { name: "전체", exact: true }).click();
  await catalog.getByRole("searchbox").fill("");
  const expectedSelections = expectedCatalogItems.map((item) => ({
    label: `${item.name} 선택`,
    source: isStudioV6BrushCatalogId(item.id) ? "v6" : item.source,
  }));
  const actualSelections = (await collectVirtualizedBrushSelections(catalog))
    .map(({ label, source }) => ({ label, source }));
  const actualLabels = actualSelections.map((selection) => selection.label);

  if (actualSelections.length !== expectedCatalogItems.length) {
    const actualSet = new Set(actualLabels);
    const missing = expectedSelections
      .filter((selection) => !actualSet.has(selection.label))
      .map((selection) => selection.label);
    const expectedSet = new Set(expectedSelections.map((s) => s.label));
    const unexpected = actualLabels.filter((label) => !expectedSet.has(label));
    console.log(`[verify-studio-brushes] MISSING(${missing.length}): ${missing.join(" | ")}`);
    console.log(`[verify-studio-brushes] UNEXPECTED(${unexpected.length}): ${unexpected.join(" | ")}`);
  }
  invariant(
    actualSelections.length === expectedCatalogItems.length,
    `desktop ${operationLabel} catalogue exposes ${actualSelections.length}/${expectedCatalogItems.length} product choices`,
  );
  invariant(
    new Set(actualLabels).size === actualLabels.length,
    "desktop catalogue exposes duplicate or ambiguous selection labels",
  );
  invariant(
    JSON.stringify(actualSelections) === JSON.stringify(expectedSelections),
    `desktop ${operationLabel} catalogue selection order/source does not exactly match its product partition`,
  );
}

export async function assertUiEraserQuickPickerMatchesProductCatalog(
  catalog: Locator,
): Promise<void> {
  await catalog.getByRole("tab", { name: "전체", exact: true }).click();
  await catalog.getByRole("searchbox").fill("");
  const actualIds = await catalog
    .locator("[data-studio-eraser-quick-option]")
    .evaluateAll((buttons) => buttons.map((button) =>
      button.getAttribute("data-studio-eraser-quick-option") ?? ""));
  const expectedIds = STUDIO_LISTED_ERASER_BRUSH_CATALOG_ITEMS.map((item) => item.id);
  invariant(
    JSON.stringify(actualIds) === JSON.stringify(expectedIds),
    `desktop erase quick picker exposes ${actualIds.join(",") || "no choices"}; expected ${expectedIds.join(",")}`,
  );
}

export async function selectDesktopBrush(
  page: Page,
  preset: Pick<StudioBrushCatalogItem, "id" | "name">,
  selection?: StudioBrushCatalogSelection,
): Promise<void> {
  const expectedSelection =
    selection ?? await materializeStudioBrushCatalogSelection(preset.id);
  invariant(expectedSelection, `${preset.id}: catalogue selection did not materialize`);
  const operation = verifierBrushOperation(expectedSelection);
  const expectedDrawMode = operation === "erase" ? "eraser" : "pen";
  if (operation === "erase") {
    await activateDesktopEraser(page);
  } else {
    await switchDesktopDrawTool(page, "pen");
    await waitForDesktopDrawMode(page, "pen");
  }
  const catalog = await openDesktopCatalog(page);
  await catalog.getByRole("tab", { name: "전체", exact: true }).click();
  await catalog.getByRole("searchbox").fill(preset.name);
  const option = catalog.getByRole("button", { name: `${preset.name} 선택`, exact: true }).and(catalog.locator(`[data-studio-brush-select=${JSON.stringify(preset.id)}]`));
  await revealVirtualizedBrushOption(catalog, option);
  await option.waitFor({ state: "visible" });
  await option.scrollIntoViewIfNeeded();
  await option.click();
  await page.waitForFunction((id) => {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-studio-brush-select="${id}"]`,
    );
    return Boolean(button && !button.disabled && button.getAttribute("aria-busy") !== "true");
  }, preset.id);
  await page.waitForFunction(
    ({ drawMode }) => document
      .querySelector('[data-studio-draw-options="true"]')
      ?.getAttribute("data-studio-active-draw-mode") === drawMode,
    { drawMode: expectedDrawMode },
    { timeout: 15000 },
  );
  await page.waitForFunction(
    ({ expectedName }) => document
      .querySelector('[data-studio-brush-active-pill="true"]')
      ?.getAttribute("aria-label")
      ?.includes(expectedName) === true,
    { expectedName: preset.name },
  );
  // Wait for the asynchronous profile selection BEFORE closing its host; closing early cancels it.
  await closeDesktopCatalog(page, catalog);
  if (operation === "erase") {
    invariant(
      await page.locator(
        '[data-studio-brush-active-pill="true"][data-studio-active-tool-summary="eraser"]',
      ).count() === 1,
      `${preset.id}: named eraser selection did not expose its active brush identity`,
    );
  }
}
