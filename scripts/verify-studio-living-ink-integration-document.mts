import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Page } from "playwright";

import { studioAutosaveKey } from "../apps/web/src/domains/creator/studio-autosave";

import { openStudioBrushCatalogThroughUi, waitForStudioSelectedBrushThroughUi } from "./lib/studio-brush-catalog-interactions";
import { ensureStudioFullTools, waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import { openStudioLayerNavigator } from "./lib/studio-shell-interactions";
import { readDurableStudioAutosaveDocument } from "./lib/studio-verify-durable-autosave.mjs";
import { type BrowserMonitorSnapshot, type StoredDocumentSnapshot, invariant, MOBILE_DRAW_SETTINGS_ID, BRUSH, SCRATCH, type PointerContactEvidence, log, type StudioLivingInkFailClosedEvidence, record } from "./verify-studio-living-ink-integration-receipts.mts";

export async function readMonitor(page: Page): Promise<BrowserMonitorSnapshot> {
  return page.evaluate(() => {
    const monitor = (globalThis as typeof globalThis & {
      __studioLivingInkIntegrationMonitor?: BrowserMonitorSnapshot;
    }).__studioLivingInkIntegrationMonitor;
    if (!monitor) throw new Error("Living Ink integration monitor is unavailable");
    return structuredClone(monitor);
  });
}

export async function readStoredDocument(
  page: Page,
  expectedKey?: string | null,
): Promise<StoredDocumentSnapshot> {
  const newest = await readDurableStudioAutosaveDocument(page, expectedKey ?? studioAutosaveKey({}));
  if (!newest) return { key: null, raw: null, savedAt: null, elements: [] };
  const pageRecord = newest.pagesList.find(
    (candidate) => candidate.id === newest.currentPageId,
  ) ?? newest.pagesList[0];
  const elements = (pageRecord?.elements ?? []).flatMap((element) => {
    if (!element || typeof element !== "object" || Array.isArray(element)) return [];
    const value = element as Record<string, unknown>;
    const points = Array.isArray(value.points)
      ? value.points.filter((point): point is number => (
          typeof point === "number" && Number.isFinite(point)
        ))
      : [];
    return [{
      id: typeof value.id === "string" ? value.id : "",
      type: typeof value.type === "string" ? value.type : "",
      hidden: value.hidden === true,
      pointCount: Math.floor(points.length / 2),
      src: typeof value.src === "string" ? value.src : null,
      livingInkReceipt: value.livingInkReceipt ?? null,
    }];
  });
  return { key: newest.key, raw: newest.raw, savedAt: newest.savedAt, elements };
}

export async function waitForStoredDocument(
  page: Page,
  predicate: (snapshot: StoredDocumentSnapshot) => boolean,
  message: string,
  timeoutMilliseconds = 18_000,
  expectedKey?: string | null,
): Promise<StoredDocumentSnapshot> {
  const deadline = Date.now() + timeoutMilliseconds;
  let snapshot = await readStoredDocument(page, expectedKey);
  while (!predicate(snapshot) && Date.now() < deadline) {
    await page.waitForTimeout(150);
    snapshot = await readStoredDocument(page, expectedKey);
  }
  invariant(predicate(snapshot), message);
  return snapshot;
}

export async function prepareStudio(page: Page, studioUrl: string): Promise<void> {
  page.setDefaultTimeout(12_000);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator(".konvajs-content").first().waitFor({ state: "visible", timeout: 15_000 });
  await waitForStudioDrawingReady(page);
}

export async function activatePenAndWatercolor(
  page: Page,
  expectedState: "ready" | "failed" | "retired" = "ready",
): Promise<void> {
  // Focus Canvas mounts but hides draw options and the mobile dock. Enter the visible full
  // tools before deciding which picker to use; recovery may have remounted the editor.
  await ensureStudioFullTools(page, 8_000);
  await page.keyboard.press("b");
  const mobileDock = page.locator('[data-studio-mobile-editing-dock="true"]');
  const mobileDockVisible = await mobileDock.isVisible({ timeout: 250 }).catch(() => false);
  const pickerSurface = mobileDockVisible
    ? await (async () => {
        const pen = mobileDock.getByRole("button", { name: /^(?:펜|Pen)$/u });
        if (await pen.getAttribute("aria-pressed") !== "true") await pen.click();
        const drawSheet = page.locator(`#${MOBILE_DRAW_SETTINGS_ID}`);
        if (await drawSheet.getAttribute("data-studio-mobile-sheet") !== "draw") {
          await pen.click();
        }
        await page.waitForFunction((id) => (
          document.getElementById(id)?.getAttribute("data-studio-mobile-sheet") === "draw"
        ), MOBILE_DRAW_SETTINGS_ID, { timeout: 8_000 });
        return drawSheet;
      })()
    : await (async () => {
        const toolbar = page.locator('[data-studio-draw-options="true"]');
        await toolbar.waitFor({ state: "visible", timeout: 8_000 });
        await page.waitForFunction(() =>
          document.querySelector('[data-studio-draw-options="true"]')
            ?.getAttribute("data-studio-active-draw-mode") === "pen"
        );
        return toolbar;
      })();
  const catalogTrigger = pickerSurface.locator(
    mobileDockVisible
      ? '[data-studio-open-brush-library="true"]'
      : '[data-studio-brush-active-pill="true"]',
  );
  await catalogTrigger.waitFor({ state: "visible" });
  await openStudioBrushCatalogThroughUi(page, catalogTrigger);
  const catalogue = mobileDockVisible
    ? page.locator('[data-studio-brush-catalog-session="true"]')
    : page.locator('[role="dialog"][data-studio-brush-floating]')
      .locator('[data-studio-brush-catalog-session="true"]');
  await catalogue.waitFor({ state: "visible" });
  await catalogue.getByRole("searchbox", { name: "전체 브러시 검색" }).fill(BRUSH.id);
  await catalogue.getByRole("button", { name: `${BRUSH.name} 선택`, exact: true }).click();
  if (!mobileDockVisible) {
    await page.locator('[role="dialog"][data-studio-brush-floating]')
      .getByRole("button", { name: / 닫기$/u }).click();
  }
  await catalogue.waitFor({ state: "detached" });
  await waitForStudioSelectedBrushThroughUi(pickerSurface, BRUSH, mobileDockVisible);
  const controls = page.locator('[data-studio-living-ink-controls="true"]');
  if (expectedState === "retired") {
    invariant(await controls.count() === 0, "retired physical controls must remain unavailable");
    return;
  }
  await controls.waitFor({ state: "visible", timeout: 12_000 });
  const physicalMode = controls.getByRole("button", {
    name: "수채 번짐 물리 모드",
    exact: true,
  });
  if (await physicalMode.getAttribute("aria-pressed") !== "true") {
    await physicalMode.click();
  }
  try {
    await page.waitForFunction((state) => (
      document.querySelector('[data-studio-living-ink-controls="true"]')
        ?.getAttribute("data-studio-living-ink-state") === state
    ), expectedState, { timeout: 18_000 });
  } catch (cause) {
    const monitor = await readMonitor(page);
    const stored = await readStoredDocument(page);
    writeFileSync(
      join(SCRATCH, "positive-06-reopen-failed-monitor.json"),
      `${JSON.stringify(monitor, null, 2)}\n`,
    );
    writeFileSync(
      join(SCRATCH, "positive-06-reopen-failed-autosave.json"),
      stored.raw ?? `${JSON.stringify(stored, null, 2)}\n`,
    );
    await page.screenshot({
      path: join(SCRATCH, "positive-06-reopen-failed.png"),
      animations: "disabled",
    });
    throw new Error(
      `Living Ink controls did not become ${expectedState}: ${JSON.stringify({
        state: await controls.getAttribute("data-studio-living-ink-state"),
        text: (await controls.textContent())?.trim() ?? "",
        requests: monitor.requests.length,
        frames: monitor.frames.length,
        workerErrors: monitor.workerErrors,
        controlStates: monitor.controlStates,
      })}`,
      { cause },
    );
  }
}

export async function openLayerNavigator(page: Page): Promise<void> {
  await openStudioLayerNavigator(page, 12_000);
}

export async function waitForLayerCount(page: Page, expected: number): Promise<number> {
  await page.waitForFunction((count) => (
    document.querySelectorAll('[data-studio-layer-row="true"]').length === count
  ), expected, { timeout: 15_000 });
  return page.locator('[data-studio-layer-row="true"]').count();
}

interface ScreenPoint { readonly x: number; readonly y: number }

export async function authoritativePointerRoute(page: Page): Promise<readonly ScreenPoint[]> {
  const stage = page.locator(".konvajs-content").first();
  const box = await stage.boundingBox();
  const viewport = page.viewportSize();
  invariant(box && viewport, "Studio canvas bounds are unavailable");
  const left = Math.max(box.x + 95, viewport.width * 0.32);
  const right = Math.min(box.x + box.width - 95, viewport.width * 0.72);
  const centerY = Math.max(box.y + 175, viewport.height * 0.44);
  invariant(right - left >= 360, "Studio canvas is too narrow for the Living Ink route");
  const points = Array.from({ length: 81 }, (_, index) => {
    const progress = index / 80;
    return {
      x: left + (right - left) * progress,
      y: centerY
        + Math.sin(progress * Math.PI * 3.25) * 48
        + Math.sin(progress * Math.PI * 11) * 6,
    };
  });
  const misses = await page.evaluate((route) => route.flatMap((point) => (
    document.elementFromPoint(point.x, point.y)?.closest(".konvajs-content") ? [] : [point]
  )), points);
  invariant(misses.length === 0, `Living Ink route is covered by editor chrome: ${JSON.stringify(misses)}`);
  return points;
}

export async function drawAuthoritativeRoute(
  page: Page,
  points: readonly ScreenPoint[],
  liveScreenshot: string,
): Promise<void> {
  const before = await readMonitor(page);
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  let released = false;
  try {
    for (const point of points.slice(1)) {
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(3);
    }
    try {
      await page.waitForFunction((watermark) => {
        const monitor = (globalThis as typeof globalThis & {
          __studioLivingInkIntegrationMonitor?: BrowserMonitorSnapshot;
        }).__studioLivingInkIntegrationMonitor;
        return Boolean(
          monitor
          && monitor.presentations.length > watermark.presentations
          && monitor.overlayDraws > watermark.overlayDraws
        );
      }, {
        presentations: before.presentations.length,
        overlayDraws: before.overlayDraws,
      }, { timeout: 18_000 });
    } catch (error) {
      const monitor = await readMonitor(page);
      await page.mouse.up().catch(() => undefined);
      released = true;
      await page.waitForTimeout(750);
      const stored = await readStoredDocument(page);
      writeFileSync(
        join(SCRATCH, "positive-00-live-timeout-monitor.json"),
        `${JSON.stringify(monitor, null, 2)}\n`,
      );
      writeFileSync(
        join(SCRATCH, "positive-00-live-timeout-autosave.json"),
        stored.raw ?? `${JSON.stringify(stored, null, 2)}\n`,
      );
      await page.screenshot({
        path: join(SCRATCH, "positive-00-live-timeout.png"),
        animations: "disabled",
      });
      throw new Error(
        `Living Ink produced no visible live presentation: ${JSON.stringify({
          livingInkInitializes: monitor.livingInkInitializes,
          livingInkReady: monitor.livingInkReady,
          requestCount: monitor.requests.length,
          frameCount: monitor.frames.length,
          presentationCount: monitor.presentations.length,
          overlayDraws: monitor.overlayDraws,
          workerErrors: monitor.workerErrors,
          competingSpecialistMessages: monitor.competingSpecialistMessages,
          pointerContacts: monitor.pointerContacts.map(pointerSampleCount),
        })}`,
        { cause: error },
      );
    }
    await page.screenshot({ path: liveScreenshot, animations: "disabled" });
    await page.mouse.up();
    released = true;
  } finally {
    if (!released) await page.mouse.up().catch(() => undefined);
  }
  await page.mouse.move(4, 4);
}

export function pointerSampleCount(contact: PointerContactEvidence | undefined): number {
  return contact ? 1 + contact.moves.length : 0;
}

export async function restoreAutosave(page: Page): Promise<number> {
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 15_000 });
  const banner = page.locator("[data-studio-recovery-notice]");
  await banner.waitFor({ state: "visible", timeout: 12_000 });
  // Reload creates a fresh in-page monitor. Record its sequence immediately before the user-owned
  // restore action so initial blank-document loading/ready states cannot satisfy replay evidence.
  const restoreSequenceWatermark = (await readMonitor(page)).sequence;
  await page.getByRole("button", { name: "이어서 그리기", exact: true }).click();
  await banner.waitFor({ state: "detached", timeout: 12_000 });
  return restoreSequenceWatermark;
}

export async function reloadStudioAfterDurableWriterRelease(
  page: Page,
  studioUrl: string,
): Promise<void> {
  log("unmounting Studio before fresh-document recovery proof");
  // A hard reload can terminate the document before React's async OPFS cleanup finishes, leaving
  // the old 30-second fencing record behind even though its browser context no longer edits. Move
  // through a shipped SPA route first so Studio unmounts while the document is still alive, and
  // prove both durable writers released their exact lease files before starting a fresh document.
  await page.evaluate(() => {
    // Stay inside the isolated Studio route family. Leaving for a public route intentionally
    // reloads the document to drop COOP/COEP, which would kill async writer cleanup mid-release.
    globalThis.history.pushState(
      {},
      "",
      "/studio/tools-companion?studio-living-ink-verifier-release=1",
    );
    globalThis.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.locator('[data-studio-editor="true"]').waitFor({
    state: "detached",
    timeout: 12_000,
  });
  const inspectDurableWriters = () => page.evaluate(async () => {
    type DirectoryWithEntries = FileSystemDirectoryHandle & {
      entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    if (typeof navigator.storage?.getDirectory !== "function") {
      return { writerPaths: ["OPFS-unavailable"], recoveryLockCount: 0 };
    }
    type QueryableLockManager = LockManager & {
      query?: () => Promise<{
        held: Array<{ name?: string }>;
        pending: Array<{ name?: string }>;
      }>;
    };
    const lockManager = navigator.locks as QueryableLockManager | undefined;
    const lockSnapshot = await lockManager?.query?.();
    const recoveryLockCount = [
      ...(lockSnapshot?.held ?? []),
      ...(lockSnapshot?.pending ?? []),
    ].filter(
      ({ name }) => name?.startsWith("toonstudio-opfs-recovery:") === true,
    ).length;
    const opfsRoot = await navigator.storage.getDirectory();
    const writerPaths: string[] = [];
    const pending: Array<{ directory: FileSystemDirectoryHandle; prefix: string }> = [{
      directory: opfsRoot,
      prefix: "",
    }];
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current) break;
      for await (const [name, handle] of (current.directory as DirectoryWithEntries).entries()) {
        const path = current.prefix ? `${current.prefix}/${name}` : name;
        if (handle.kind === "file" && name === "writer-lease.bin") {
          writerPaths.push(path);
        }
        if (handle.kind === "directory") {
          pending.push({ directory: handle as FileSystemDirectoryHandle, prefix: path });
        }
      }
    }
    return { writerPaths: writerPaths.sort(), recoveryLockCount };
  });
  let leaseFreeSince: number | null = null;
  let latestWriterState = await inspectDurableWriters();
  const releaseDeadline = Date.now() + 12_000;
  while (Date.now() < releaseDeadline) {
    latestWriterState = await inspectDurableWriters();
    if (
      latestWriterState.writerPaths.length === 0
      && latestWriterState.recoveryLockCount === 0
    ) {
      leaseFreeSince ??= Date.now();
      if (Date.now() - leaseFreeSince >= 1_500) break;
    } else {
      leaseFreeSince = null;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  invariant(
    leaseFreeSince !== null
      && Date.now() - leaseFreeSince >= 1_500
      && latestWriterState.writerPaths.length === 0
      && latestWriterState.recoveryLockCount === 0,
    `Studio durable writers did not release stably: ${JSON.stringify(latestWriterState)}`,
  );
  log("Studio durable writers stayed released for 1.5s; opening a fresh document");
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
}

export function mutateAutosave(
  raw: string,
  corruption: StudioLivingInkFailClosedEvidence["corruption"],
): string {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const pages = Array.isArray(parsed.pagesList) ? parsed.pagesList : [];
  let changed = false;
  for (const page of pages) {
    if (!record(page) || !Array.isArray(page.elements)) continue;
    for (const element of page.elements) {
      if (!record(element) || !record(element.livingInkReceipt)) continue;
      const receipt = element.livingInkReceipt;
      if (receipt.kind !== "studio-living-ink/document-receipt") continue;
      if (corruption === "canonical-png-hash") {
        const current = receipt.canonicalPngSha256;
        receipt.canonicalPngSha256 = current === `sha256:${"d".repeat(64)}`
          ? `sha256:${"c".repeat(64)}`
          : `sha256:${"d".repeat(64)}`;
        changed = true;
      }
      if (corruption === "final-receipt-hash" && record(receipt.finalExecutionReceipt)) {
        const current = receipt.finalExecutionReceipt.displaySha256;
        receipt.finalExecutionReceipt.displaySha256 = current === `sha256:${"f".repeat(64)}`
          ? `sha256:${"e".repeat(64)}`
          : `sha256:${"f".repeat(64)}`;
        changed = true;
      }
      if (corruption === "journal-sequence" && Array.isArray(receipt.journal) && receipt.journal[0]) {
        const first = receipt.journal[0];
        if (record(first)) {
          first.sequence = 999;
          changed = true;
        }
      }
    }
  }
  invariant(changed, `could not inject ${corruption} corruption into Studio autosave`);
  return JSON.stringify(parsed);
}
