/// <reference types="node" />
/**
 * Five-hour interactive Studio soak.
 *
 * This intentionally keeps one editor page alive. Short browser gates prove individual actions;
 * this gate proves that an artist can keep drawing after the 10-minute point where field reports
 * say GPU/state errors start accumulating. It exercises real drawing, brush switching and history
 * while sampling raster liveness, JS heap after GC, long tasks, runtime exceptions and WebGPU
 * device-loss/uncaptured errors.
 *
 * Environment:
 *   TOONSPECTRUM_SOAK_MINUTES=300
 *   TOONSPECTRUM_SOAK_PROFILE=desktop|kakaotalk-android-360|instagram-ios-390|naver-android-412
 *   TOONSPECTRUM_SOAK_WEBGPU=1
 *   TOONSPECTRUM_SOAK_INPUT=auto|mouse|pen|touch
 *   TOONSPECTRUM_SOAK_WORKLOAD=bounded-churn|accumulate
 *   TOONSPECTRUM_SOAK_MEASURE_POINTER_LATENCY=1  # 같은 원고의 기존 입력만 RAF까지 관측
 *   TOONSPECTRUM_SOAK_CHECK_LATENCY_REGRESSION=1  # 초반·종료의 동일 조건 4획 비교
 *   TOONSPECTRUM_SOAK_VERIFY_PERSISTENCE=1  # 연속 세션 종료 후 마지막 획의 저장·복구 대조
 *   TOONSPECTRUM_SOAK_OUT=<directory>
 *   TOONSPECTRUM_SOAK_SAMPLE_HEAP_PER_STROKE=1  # 진단 실행 전용: 획마다 GC 힙을 샘플에 남긴다
 *   TOONSPECTRUM_VERIFY_ORIGIN=http://127.0.0.1:4173  # optional existing preview
 */
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { decodePng } from "image-js";
import { chromium, type Browser, type CDPSession, type Locator, type Page } from "playwright";

import { STUDIO_ERASER_BRUSH_CATALOG_ITEMS, STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS, type StudioBrushCatalogItem } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";

import { createStudioSoakCheckpoint } from "./lib/studio-five-hour-soak-checkpoint.mjs";
import { isExpectedLocalPreviewRuntimeNoise } from "./lib/studio-five-hour-soak-runtime-noise.mjs";
import { collectStudioInAppRuntimeErrors, installStudioInAppFirstRunState, installStudioInAppGuestBoundary, STUDIO_INAPP_PROFILES, type StudioInAppRuntimeError } from "./lib/studio-inapp-sweep-harness.mjs";
import { evaluateStudioSoakHeapGrowth, STUDIO_SOAK_HEAP_MAX_SLOPE_BYTES_PER_HOUR } from "./lib/studio-memory-growth-policy.mjs";
import { openMobileBrushSettings } from "./lib/studio-mobile-brush-settings";
import {
  dispatchStudioPointerStroke,
  parseStudioPointerInputMode,
  resolveStudioPointerInputMode,
} from "./lib/studio-pointer-input-driver.mjs";
import { collectStudioSoakBrowserLaunchEvidence, createStudioSoakBrowserLaunchEvidence, resolveStudioSoakBrowserLaunchArgs } from "./lib/studio-soak-browser-launch";
import { closeStudioSoakBrushSurfaces, selectStudioSoakDesktopBrush } from "./lib/studio-soak-brush-selection";
import { createStudioSoakCpuDiagnostic } from "./lib/studio-soak-cpu-diagnostic";
import { ensureStudioSoakDesktopPen } from "./lib/studio-soak-desktop-pen";
import { evaluateStudioSoakCompletion, parseStudioSoakWorkload, readStudioSoakBuildEvidence, shouldChurnStudioSoakHistory, studioSoakDocumentAdvanced, type StudioSoakBuildEvidence } from "./lib/studio-soak-evidence";
import { createStudioFirstContactTraceTransport } from "./lib/studio-soak-first-contact-trace";
import { clickStudioSoakHistoryAction } from "./lib/studio-soak-history-ui";
import { evaluateStudioSoakLatencyRegression, STUDIO_SOAK_LATENCY_REGRESSION_POLICY, type StudioSoakLatencyRegressionStroke } from "./lib/studio-soak-latency-regression";
import { readStudioSoakLayerCount, waitForStudioSoakLayerCount, withStudioSoakLayerNavigator } from "./lib/studio-soak-layer-count";
import { captureStudioSoakPersistenceCheckpoint, readStudioSoakLiveDocument, StudioSoakPersistenceMismatchError, verifyStudioSoakPersistenceRecovery } from "./lib/studio-soak-persistence";
import { armStudioSoakPointerLatency, drainStudioSoakPointerLatency, shouldRunStudioSoakCycle, studioSoakPointerLatencyIssues, type StudioSoakPointerLatency } from "./lib/studio-soak-pointer-latency";
import { assertStudioSoakPointerRoute, prepareStudioSoakPointerRoute } from "./lib/studio-soak-pointer-route";
import { drainGpuAndPerf, gcHeap, installGpuAndPerfCollector, markStudioSoakStroke, type GpuEvent, type HeapSample, type LongTaskSample } from "./lib/studio-soak-telemetry";
import { findFreePort, spawnVitePreview, stopChildProcess, waitForServer } from "./lib/studio-verify-preview-harness.mjs";

import type { StudioSoakPixelSample as PixelSample, StudioSoakStrokeEvidence } from "./lib/studio-soak-stroke-evidence";
import type { StudioSoakScreenshotEvidence } from "./lib/studio-soak-visual-evidence";


const MINUTES = Math.max(1, Number(process.env.TOONSPECTRUM_SOAK_MINUTES ?? "300") || 300);
const PROFILE_ID = process.env.TOONSPECTRUM_SOAK_PROFILE?.trim() || "desktop";
const WEBGPU = process.env.TOONSPECTRUM_SOAK_WEBGPU === "1";
const INPUT_MODE_REQUEST = parseStudioPointerInputMode(process.env.TOONSPECTRUM_SOAK_INPUT);
const OUT = process.env.TOONSPECTRUM_SOAK_OUT?.trim()
  || `artifacts/studio-five-hour-soak/${PROFILE_ID}${WEBGPU ? "-webgpu" : ""}`;
const CYCLE_TARGET_MS = Math.max(3_000, Number(process.env.TOONSPECTRUM_SOAK_CYCLE_MS ?? "30000") || 30_000);
const FORCED_BRUSH_ID = process.env.TOONSPECTRUM_SOAK_BRUSH_ID?.trim() || null;
const BRUSH_CYCLES = Math.max(1, Math.floor(Number(process.env.TOONSPECTRUM_SOAK_BRUSH_CYCLES ?? "5") || 5));
const STOP_ON_FAILURE = process.env.TOONSPECTRUM_SOAK_STOP_ON_FAILURE === "1";
/** 진단 실행 전용: 획마다 GC 후 힙을 재서 "획 수 대비 유지량" 곡선을 얻는다. 기본 소크는 끈다. */
const SAMPLE_HEAP_PER_STROKE = process.env.TOONSPECTRUM_SOAK_SAMPLE_HEAP_PER_STROKE === "1";
const MEASURE_POINTER_LATENCY = process.env.TOONSPECTRUM_SOAK_MEASURE_POINTER_LATENCY === "1";
const VERIFY_PERSISTENCE = process.env.TOONSPECTRUM_SOAK_VERIFY_PERSISTENCE === "1";
const CHECK_LATENCY_REGRESSION = process.env.TOONSPECTRUM_SOAK_CHECK_LATENCY_REGRESSION === "1";
const LATENCY_WARMUP_MS = Math.min(10 * 60_000, MINUTES * 60_000 / 4);
/** 명시한 3분 이하 진단에서만 CPU·native trace를 수집하며 acceptance로 사용하지 않는다. */
const CPU_DIAGNOSTIC = process.env.TOONSTUDIO_SOAK_DIAGNOSTIC_CPU === "1";
const BUILD_DIRECTORY = resolve(process.env.TOONSPECTRUM_SOAK_DIST_DIR?.trim() || "dist");
const INK_MIN_CHANGED_PIXELS = 120;
const HISTORY_CHURN_INTERVAL = 10;
const HISTORY_CHURN_REDO_PROBES = 3;
const CHECKPOINT_MS = 10 * 60_000;
const WORKLOAD = parseStudioSoakWorkload(process.env.TOONSPECTRUM_SOAK_WORKLOAD);

interface SoakFailure {
  readonly atMs: number;
  readonly cycle: number;
  readonly kind: string;
  readonly detail: string;
}

function log(message: string): void {
  console.log(`[studio-five-hour-soak] ${message}`);
}

function nowMs(startedAt: number): number {
  return Date.now() - startedAt;
}

function isEraser(item: StudioBrushCatalogItem): boolean {
  return STUDIO_ERASER_BRUSH_CATALOG_ITEMS.some((entry) => entry.id === item.id);
}

const PAINT_BRUSHES = STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.filter((item) => !isEraser(item));

function changedPixels(before: Buffer, after: Buffer): number {
  const left = decodePng(new Uint8Array(before.buffer, before.byteOffset, before.byteLength)).getRawImage();
  const right = decodePng(new Uint8Array(after.buffer, after.byteOffset, after.byteLength)).getRawImage();
  if (left.data.length !== right.data.length || left.channels !== right.channels) return -1;
  let changed = 0;
  for (let index = 0; index < left.data.length; index += left.channels) {
    if (
      Math.abs(left.data[index]! - right.data[index]!) > 10
      || Math.abs(left.data[index + 1]! - right.data[index + 1]!) > 10
      || Math.abs(left.data[index + 2]! - right.data[index + 2]!) > 10
    ) changed += 1;
  }
  return changed;
}

async function closeBrushSurfaces(page: Page): Promise<boolean> {
  return closeStudioSoakBrushSurfaces(page);
}

async function openMobileBrushLibrary(page: Page, timeoutMs = 10_000): Promise<Locator | null> {
  const deadline = Date.now() + timeoutMs;
  const remaining = () => {
    const value = deadline - Date.now();
    if (value <= 0) throw new Error(`모바일 소크 브러시 열기의 ${timeoutMs}ms 예산을 초과했습니다.`);
    return value;
  };
  if (!(await closeBrushSurfaces(page))) return null;
  const dock = page.locator('[data-studio-mobile-editing-dock="true"]');
  await openMobileBrushSettings(page, dock, remaining());
  const sheet = page.locator("#studio-mobile-draw-settings");
  const opener = sheet.locator('[data-studio-open-brush-library="true"]');
  await opener.waitFor({ state: "visible", timeout: remaining() });
  await opener.click({ timeout: remaining() });
  const library = page.locator('[data-studio-brush-library="true"]').first();
  await library.waitFor({ state: "visible", timeout: remaining() });
  return library;
}

async function selectBrush(page: Page, item: StudioBrushCatalogItem): Promise<boolean> {
  const mobileDock = page.locator('[data-studio-mobile-editing-dock="true"]');
  const mobileDockVisible = await mobileDock.isVisible({ timeout: 250 }).catch(() => false);
  if (mobileDockVisible) {
    const library = await openMobileBrushLibrary(page);
    if (!library) return false;
    await library.getByRole("searchbox").fill(item.name);
    const option = library.getByRole("button", { name: `${item.name} 선택`, exact: true });
    if (!(await option.waitFor({ state: "visible", timeout: 5_000 })
      .then(() => true)
      .catch(() => false))) {
      await closeBrushSurfaces(page);
      return false;
    }
    await option.scrollIntoViewIfNeeded();
    await option.click({ timeout: 5_000 });
    const deadline = Date.now() + 5_000;
    const remaining = () => {
      const value = deadline - Date.now();
      if (value <= 0) throw new Error("모바일 소크 브러시 활성 확인의 5000ms 예산을 초과했습니다.");
      return value;
    };
    // 모바일은 선택을 적용한 뒤 목록을 닫는다. 다시 열어 동일 ID의 실제 활성 상태를 읽는다.
    await library.waitFor({ state: "hidden", timeout: remaining() });
    const verification = await openMobileBrushLibrary(page, remaining());
    if (!verification) return false;
    await verification.getByRole("searchbox").fill(item.name, { timeout: remaining() });
    const selected = verification.locator(`button[data-studio-brush-select=${JSON.stringify(item.id)}]`);
    while (Date.now() < deadline) {
      const active = await selected.getAttribute("aria-pressed", { timeout: remaining() }) === "true";
      const pending = await verification.getAttribute("data-studio-brush-selection-pending", { timeout: remaining() }) === "true";
      if (active && !pending && Date.now() < deadline) return closeBrushSurfaces(page);
      await page.waitForTimeout(Math.min(50, remaining()));
    }
    return false;
  }

  if (!(await closeBrushSurfaces(page))) return false;
  if (!(await ensurePenReady(page))) return false;
  return selectStudioSoakDesktopBrush(page, item);
}

async function ensurePenReady(page: Page, timeoutMs = 4_000): Promise<boolean> {
  const mobileDock = page.locator('[data-studio-mobile-editing-dock="true"]');
  if (await mobileDock.isVisible({ timeout: 250 }).catch(() => false)) {
    const deadline = Date.now() + timeoutMs;
    const remaining = () => {
      const value = deadline - Date.now();
      if (value <= 0) throw new Error("모바일 소크의 펜 준비 예산을 초과했습니다.");
      return value;
    };
    const pen = mobileDock.getByRole("button", { name: /^(?:펜|Pen)$/u });
    if (!(await pen.isVisible().catch(() => false))) return false;
    if (await pen.getAttribute("aria-pressed", { timeout: remaining() }) !== "true") await pen.click({ timeout: remaining() });
    await page.waitForTimeout(Math.min(80, remaining()));
    return await pen.getAttribute("aria-pressed", { timeout: remaining() }) === "true" && Date.now() < deadline;
  }

  return ensureStudioSoakDesktopPen(page, timeoutMs);
}

async function acknowledgeStudioBetaNoticeIfPresent(page: Page): Promise<boolean> {
  const notice = page.locator('[data-studio-beta-notice="true"]');
  const visible = await notice
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!visible) return false;

  const action = notice.locator(
    '[data-studio-beta-notice-acknowledge="true"]',
  );
  await action.click({ timeout: 10_000 });
  await notice.waitFor({ state: "hidden", timeout: 10_000 });
  return true;
}

async function waitForPenReady(page: Page, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + Math.max(1_000, timeoutMs);
  do {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    if (await ensurePenReady(page, remaining) && Date.now() < deadline) return true;
    await page.waitForTimeout(Math.max(0, Math.min(250, deadline - Date.now())));
  } while (Date.now() < deadline);
  return false;
}

async function readStudioAvailableLayerCount(page: Page, timeoutMs = 8_000): Promise<number | null> {
  return readStudioSoakLayerCount(page, timeoutMs);
}

async function readStudioHistoryDepth(page: Page, timeoutMs = 1_000): Promise<{
  entryCount: number | null;
  undoDepth: number | null;
}> {
  const editor = page.locator('[data-studio-history-entry-count]').first();
  const [entryRaw, undoRaw] = await Promise.all([
    editor.getAttribute("data-studio-history-entry-count", { timeout: timeoutMs }).catch(() => null),
    editor.getAttribute("data-studio-history-undo-depth", { timeout: timeoutMs }).catch(() => null),
  ]);
  const entryCount = entryRaw === null ? null : Number(entryRaw);
  const undoDepth = undoRaw === null ? null : Number(undoRaw);
  return {
    entryCount: Number.isFinite(entryCount) && entryCount! >= 0 ? entryCount : null,
    undoDepth: Number.isFinite(undoDepth) && undoDepth! >= 0 ? undoDepth : null,
  };
}

async function waitForStudioLayerCount(
  page: Page,
  predicate: (count: number) => boolean,
  timeoutMs = 5_000,
): Promise<number | null> {
  return waitForStudioSoakLayerCount(page, predicate, timeoutMs);
}

/** 에디터 셸이 노출하는 히스토리 유지 진단(퇴출 누계·계량 유지 바이트·마지막 엔트리 바이트·append 총수·복구 보관 획 수). */
async function readStudioHistoryDiagnostics(page: Page): Promise<{
  evictedSteps: number | null;
  retainedBytes: number | null;
  lastEntryBytes: number | null;
  totalAppends: number | null;
  rejectedStrokeCount: number | null;
}> {
  const editor = page.locator("[data-studio-editor]").first();
  const read = async (attribute: string): Promise<number | null> => {
    const raw = await editor.getAttribute(attribute).catch(() => null);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const [evictedSteps, retainedBytes, lastEntryBytes, totalAppends, rejectedStrokeCount] = await Promise.all([
    read("data-studio-history-budget-evicted-steps"),
    read("data-studio-history-last-measured-retained-bytes"),
    read("data-studio-history-last-measured-entry-bytes"),
    read("data-studio-history-total-appends"),
    read("data-studio-rejected-stroke-count"),
  ]);
  return { evictedSteps, retainedBytes, lastEntryBytes, totalAppends, rejectedStrokeCount };
}

/** 커밋 게이트가 띄운 오류 배너 원문. 상태 레일이 접힌 밀도에서는 없을 수 있어 best-effort로 읽는다. */
async function readStudioVisibleCommitError(page: Page): Promise<string | null> {
  const alert = page.locator('div[role="alert"]:has([data-studio-status-error-dismiss])').first();
  const text = await alert.innerText({ timeout: 500 }).catch(() => null);
  if (text === null) return null;
  const normalized = text.replace(/\s+/gu, " ").trim();
  return normalized.length > 0 ? normalized.slice(0, 300) : null;
}

/** count DOM의 마운트 수명에 의존하지 않고 실제 레이어 UI에서 baseline을 읽는다. */
async function ensureStudioLayerNavigatorCount(page: Page, timeoutMs = 8_000): Promise<number | null> {
  return readStudioSoakLayerCount(page, timeoutMs);
}

async function waitForStudioDocumentAdvance(
  page: Page,
  input: {
    layerCountBefore: number | null;
    historyUndoDepthBefore: number | null;
    historyTotalAppendsBefore: number | null;
    rejectedStrokeCountBefore: number | null;
  },
  timeoutMs = 4_500,
): Promise<{
  layerCountAfter: number | null;
  historyEntryCount: number | null;
  historyUndoDepth: number | null;
  accepted: boolean;
}> {
  return withStudioSoakLayerNavigator(page, timeoutMs, async (readLayerCount, deadline) => {
    let layerCountAfter = await readLayerCount();
    let history = await readStudioHistoryDepth(page, Math.max(1, deadline - Date.now()));
    do {
      const diagnostics = await readStudioHistoryDiagnostics(page);
      const accepted = studioSoakDocumentAdvanced({
        ...input, layerCountAfter, historyUndoDepthAfter: history.undoDepth,
        historyTotalAppendsAfter: diagnostics.totalAppends,
        rejectedStrokeCountAfter: diagnostics.rejectedStrokeCount,
      });
      if (accepted && Date.now() < deadline) {
        return { layerCountAfter, historyEntryCount: history.entryCount, historyUndoDepth: history.undoDepth, accepted: true };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await page.waitForTimeout(Math.min(75, remaining));
      if (Date.now() >= deadline) break;
      layerCountAfter = await readLayerCount();
      history = await readStudioHistoryDepth(page, Math.max(1, deadline - Date.now()));
    } while (Date.now() < deadline);
    // 기한 안의 마지막 실측은 실패 진단에만 남긴다. 과거 count로 성공을 대신하지 않는다.
    return { layerCountAfter, historyEntryCount: history.entryCount, historyUndoDepth: history.undoDepth, accepted: false };
  });
}

async function clickStudioHistoryAction(
  page: Page,
  action: "undo" | "redo",
): Promise<boolean> {
  return clickStudioSoakHistoryAction(page, action);
}

async function exerciseBoundedHistoryChurn(
  page: Page,
  strokeCount: number,
  baselineLayerCount: number | null,
): Promise<number> {
  const undoCount = Math.max(0, Math.floor(strokeCount));
  if (undoCount === 0) return 0;
  if (baselineLayerCount === null) {
    throw new Error("Layer navigator count is unavailable; cannot prove bounded history churn.");
  }

  // Some material brushes keep exact pixels on a retained surface before their canonical layer
  // settles, so "N strokes == N layer rows" is not a valid invariant. Exercise one Undo per accepted
  // stroke, then require the canonical document to return to the pre-block baseline.
  const peak = await readStudioAvailableLayerCount(page);
  if (peak === null || peak < baselineLayerCount) {
    throw new Error(`Layer count moved below bounded baseline before history churn: ${peak ?? "n/a"}.`);
  }

  let actions = 0;
  for (let index = 0; index < undoCount; index += 1) {
    if (!(await clickStudioHistoryAction(page, "undo"))) {
      throw new Error(`Undo became unavailable after ${actions} of ${undoCount} bounded actions.`);
    }
    actions += 1;
    await page.waitForTimeout(80);
  }

  const settledAfterUndo = await waitForStudioLayerCount(
    page,
    (count) => count === baselineLayerCount,
  );
  if (settledAfterUndo !== baselineLayerCount) {
    throw new Error(
      `Bounded undo ended at ${settledAfterUndo ?? "n/a"} layers instead of ${baselineLayerCount}.`,
    );
  }

  const redoCount = Math.min(HISTORY_CHURN_REDO_PROBES, undoCount);
  let completedRedo = 0;
  for (let index = 0; index < redoCount; index += 1) {
    if (!(await clickStudioHistoryAction(page, "redo"))) {
      throw new Error(`Redo became unavailable after ${completedRedo} of ${redoCount} probes.`);
    }
    completedRedo += 1;
    actions += 1;
    await page.waitForTimeout(80);
  }
  for (let index = 0; index < completedRedo; index += 1) {
    if (!(await clickStudioHistoryAction(page, "undo"))) {
      throw new Error("Undo became unavailable while returning redo probe to baseline.");
    }
    actions += 1;
    await page.waitForTimeout(80);
  }

  const settled = await waitForStudioLayerCount(page, (count) => count === baselineLayerCount);
  if (settled !== baselineLayerCount) {
    throw new Error(`Bounded history churn ended at ${settled ?? "n/a"} layers instead of ${baselineLayerCount}.`);
  }
  return actions;
}

async function drawEvidenceStroke(
  page: Page,
  cdp: CDPSession | null,
  cycle: number,
  inputMode: "mouse" | "pen" | "touch",
  routeCycle?: number,
): Promise<StudioSoakStrokeEvidence & { routeKey: string }> {
  if (!(await closeBrushSurfaces(page))) {
    throw new Error("brush surfaces stayed open before drawing evidence");
  }
  const layerCountBefore = await readStudioAvailableLayerCount(page);
  const historyBefore = await readStudioHistoryDepth(page);
  const diagnosticsBefore = await readStudioHistoryDiagnostics(page);
  await page.waitForTimeout(80);
  const { box, points } = routeCycle === undefined
    ? await prepareStudioSoakPointerRoute(page, cycle)
    : await prepareStudioSoakPointerRoute(page, routeCycle);
  const before = await page.screenshot({ clip: box, animations: "disabled" });
  await assertStudioSoakPointerRoute(page, points);
  let pointerLatency: StudioSoakPointerLatency | null = null;
  const pointer = await (async () => {
    try {
      if (MEASURE_POINTER_LATENCY) await armStudioSoakPointerLatency(page, {
        sessionId: report.sessionId, cycle, inputMode, expectedMoves: points.length - 1,
      });
      if (CPU_DIAGNOSTIC) {
        if (!cpuDiagnostic) throw new Error("첫 접촉 진단 수집기가 없습니다.");
        await cpuDiagnostic.armStroke(cycle, inputMode);
      }
      await markStudioSoakStroke(page, true);
      const result = await dispatchStudioPointerStroke({
        page, cdp, mode: inputMode, points, stepDelayMs: inputMode === "mouse" ? 0 : 2,
      });
      await page.waitForTimeout(500);
      return result;
    } finally {
      try { await markStudioSoakStroke(page, false); } catch (error) { collectionFailed("stroke-mark-stop", error, cycle); }
      finally {
        if (MEASURE_POINTER_LATENCY) try {
          pointerLatency = await drainStudioSoakPointerLatency(page);
          const issues = studioSoakPointerLatencyIssues(pointerLatency);
          if (issues.length) collectionFailed("pointer-latency", issues.join(", "), cycle);
        } catch (error) { collectionFailed("pointer-latency", error, cycle); }
        if (CPU_DIAGNOSTIC) try { await cpuDiagnostic?.completeStroke(cycle); }
        catch (error) { collectionFailed("diagnostic-cpu", error, cycle); }
      }
    }
  })();
  const advance = await waitForStudioDocumentAdvance(page, { layerCountBefore,
    historyUndoDepthBefore: historyBefore.undoDepth,
    historyTotalAppendsBefore: diagnosticsBefore.totalAppends,
    rejectedStrokeCountBefore: diagnosticsBefore.rejectedStrokeCount,
  });
  const rejectedStrokeCount = await page.locator("[data-studio-rejected-stroke-notice]").count();
  const diagnosticsAfter = await readStudioHistoryDiagnostics(page);
  const commitErrorText = await readStudioVisibleCommitError(page);
  const heapAfter = SAMPLE_HEAP_PER_STROKE ? await gcHeap(cdp, startedAt).catch((error: unknown) => {
    collectionFailed("per-stroke-heap", error, cycle); return null;
  }) : null;
  const after = await page.screenshot({ clip: box, animations: "disabled" });
  return {
    routeKey: createHash("sha256").update(JSON.stringify({ box, points })).digest("hex"),
    changed: changedPixels(before, after),
    shot: after,
    pointer,
    layerCountBefore, layerCountAfter: advance.layerCountAfter,
    historyEntryCountBefore: historyBefore.entryCount,
    historyUndoDepthBefore: historyBefore.undoDepth,
    historyEntryCount: advance.historyEntryCount,
    historyUndoDepth: advance.historyUndoDepth,
    acceptedByDocument: advance.accepted,
    rejectedStrokeCount,
    historyEvictedStepsBefore: diagnosticsBefore.evictedSteps,
    historyEvictedStepsAfter: diagnosticsAfter.evictedSteps,
    historyRetainedBytesBefore: diagnosticsBefore.retainedBytes,
    historyRetainedBytesAfter: diagnosticsAfter.retainedBytes,
    historyLastEntryBytesAfter: diagnosticsAfter.lastEntryBytes,
    historyTotalAppendsBefore: diagnosticsBefore.totalAppends,
    historyTotalAppendsAfter: diagnosticsAfter.totalAppends,
    rejectedStrokeCountBefore: diagnosticsBefore.rejectedStrokeCount,
    rejectedStrokeCountAfter: diagnosticsAfter.rejectedStrokeCount,
    commitErrorText,
    heapUsedBytesAfter: heapAfter?.usedBytes ?? null,
    pointerLatency,
  };
}

async function spawnPreview(): Promise<{ origin: string; child: ReturnType<typeof spawnVitePreview> | null }> {
  const external = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  if (external) return { origin: external.replace(/\/$/u, ""), child: null };
  const port = await findFreePort({ unavailableMessage: "could not allocate five-hour soak preview port" });
  const child = spawnVitePreview({ port, runner: "pnpm-exec", outDir: BUILD_DIRECTORY });
  const origin = `http://127.0.0.1:${port}`;
  await waitForServer(origin, { timeoutMs: 30_000, notReadyMessage: "five-hour soak preview did not become ready" });
  return { origin, child };
}

mkdirSync(OUT, { recursive: true });
const startedAt = Date.now();
let sessionStartedAt: number | null = null;
let sessionEndedAt: number | null = null;
let finalized = false;
const profile = PROFILE_ID === "desktop"
  ? null
  : STUDIO_INAPP_PROFILES.find((candidate) => candidate.id === PROFILE_ID) ?? null;
if (PROFILE_ID !== "desktop" && !profile) throw new Error(`unknown in-app profile: ${PROFILE_ID}`);
const inputMode = resolveStudioPointerInputMode(INPUT_MODE_REQUEST, { mobile: profile !== null });

const report = {
  schemaVersion: 3,
  sessionId: randomUUID(),
  startedAt: new Date(startedAt).toISOString(),
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  sourceDirty: execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { encoding: "utf8" }).trim().length > 0,
  build: null as StudioSoakBuildEvidence | null,
  buildLabel: process.env.TOONSPECTRUM_SOAK_BUILD_LABEL?.trim() || null,
  previewIndexSha256: existsSync(join(BUILD_DIRECTORY, "index.html"))
    ? createHash("sha256").update(readFileSync(join(BUILD_DIRECTORY, "index.html"))).digest("hex")
    : null,
  renderEnvironment: "chromium-swiftshader",
  ...createStudioSoakBrowserLaunchEvidence(resolveStudioSoakBrowserLaunchArgs(WEBGPU)),
  cpuDiagnostic: { requested: CPU_DIAGNOSTIC, captured: false, diagnosticOnly: CPU_DIAGNOSTIC,
    samplingIntervalUs: 1_000, maximumSessionMinutes: 3, metadataFile: null as string | null,
    traceCaptured: false, traceMetadataFile: null as string | null },
  requestedMinutes: MINUTES,
  workload: WORKLOAD,
  brushCycles: BRUSH_CYCLES,
  stopOnFailure: STOP_ON_FAILURE,
  sampleHeapPerStroke: SAMPLE_HEAP_PER_STROKE,
  measurePointerLatency: MEASURE_POINTER_LATENCY,
  verifyPersistence: VERIFY_PERSISTENCE,
  checkLatencyRegression: CHECK_LATENCY_REGRESSION,
  latencyWarmupMs: LATENCY_WARMUP_MS,
  latencyProbes: { baseline: [] as StudioSoakLatencyRegressionStroke[], terminal: [] as StudioSoakLatencyRegressionStroke[] },
  persistence: null as Awaited<ReturnType<typeof verifyStudioSoakPersistenceRecovery>> | null,
  actionDurationMs: 0,
  scheduledRestMs: 0,
  profile: PROFILE_ID,
  webgpuRequested: WEBGPU,
  pointerInputRequested: INPUT_MODE_REQUEST,
  pointerInputResolved: inputMode,
  pointerInputEvidence: inputMode === "pen"
    ? "synthetic-cdp-pen-pressure-tilt-twist"
    : inputMode === "touch" ? "synthetic-cdp-touch-contact" : "playwright-mouse",
  physicalDeviceCertified: false,
  origin: "",
  cycles: 0,
  strokes: 0,
  attemptedStrokes: 0,
  brushSwitches: 0,
  historyActions: 0,
  visuallyCoveredStrokes: 0,
  pixelSamples: [] as PixelSample[],
  heapSamples: [] as HeapSample[],
  gpuEvents: [] as GpuEvent[],
  longTasks: [] as LongTaskSample[],
  runtimeErrors: [] as StudioInAppRuntimeError[],
  environmentNoise: [] as StudioInAppRuntimeError[],
  failures: [] as SoakFailure[],
  collectionFailures: [] as SoakFailure[],
  telemetryChecks: 0,
  pageEpochs: [] as number[],
  checkpoints: [] as Array<ReturnType<typeof createStudioSoakCheckpoint> & {
    phase: "initial" | "periodic" | "final";
    scheduledAtMs: number;
    sessionAtMs: number;
  }>,
  screenshotEvidence: [] as StudioSoakScreenshotEvidence[],
};

const assessLatencyRegression = () => evaluateStudioSoakLatencyRegression({
  requested: CHECK_LATENCY_REGRESSION, sessionId: report.sessionId,
  pageEpoch: report.pageEpochs[0] ?? Number.NaN, sessionStartedAt: sessionStartedAt ?? Number.NaN,
  requestedDurationMs: MINUTES * 60_000, warmupMs: LATENCY_WARMUP_MS, workload: WORKLOAD,
  baseline: report.latencyProbes.baseline, terminal: report.latencyProbes.terminal,
});
const assessCompletion = () => evaluateStudioSoakCompletion({
  ...report, requestedDurationMs: MINUTES * 60_000, checkpointIntervalMs: CHECKPOINT_MS,
  sessionDurationMs: sessionStartedAt === null ? 0 : (sessionEndedAt ?? Date.now()) - sessionStartedAt,
  telemetryErrors: report.collectionFailures.length, failures: report.failures.length, strokes: report.pixelSamples,
  sessionStartedAt, latencyRegression: assessLatencyRegression(),
});
const writeReport = (): void => {
  const coveredBrushIds = new Set(report.pixelSamples.filter((sample) => sample.acceptedByDocument).map((sample) => sample.brushId).filter(Boolean));
  const temporaryPath = join(OUT, "report.json.tmp");
  const completion = assessCompletion();
  writeFileSync(temporaryPath, JSON.stringify({
    ...report,
    status: finalized ? completion.status : "running",
    ok: finalized && completion.ok,
    acceptance: completion,
    latencyRegression: assessLatencyRegression(),
    elapsedMinutes: Number((nowMs(startedAt) / 60_000).toFixed(2)),
    sessionStartedAt: sessionStartedAt === null ? null : new Date(sessionStartedAt).toISOString(),
    sessionEndedAt: sessionEndedAt === null ? null : new Date(sessionEndedAt).toISOString(),
    sessionDurationMs: sessionStartedAt === null ? 0 : (sessionEndedAt ?? Date.now()) - sessionStartedAt,
    paintBrushCoverage: {
      total: PAINT_BRUSHES.length,
      exercised: [...coveredBrushIds],
      pending: PAINT_BRUSHES.filter((brush) => !coveredBrushIds.has(brush.id)).map((brush) => brush.id),
      erasersIncluded: false,
    },
  }, null, 2));
  renameSync(temporaryPath, join(OUT, "report.json"));
};

let browser: Browser | null = null;
let preview: Awaited<ReturnType<typeof spawnPreview>> | null = null;
let cdp: CDPSession | null = null;
let page: Page | null = null;
let cpuDiagnostic: ReturnType<typeof createStudioSoakCpuDiagnostic> | null = null;
let baselineHeap: HeapSample | null = null;
let heapGrowthFailureRecorded = false;
let heapSlopeFailureRecorded = false;
let consecutiveNoInk = 0;
let consecutivePenBlocked = 0;
let strokesSinceHistoryChurn = 0;
let boundedLayerBaseline: number | null = null;
let nextCheckpoint = CHECKPOINT_MS;
let activeBrush: StudioBrushCatalogItem | null = null;
let persistenceCheckpoint: Awaited<ReturnType<typeof captureStudioSoakPersistenceCheckpoint>> | null = null;
let runtimeCollector: Awaited<ReturnType<typeof collectStudioInAppRuntimeErrors>> | null = null;

function collectionFailed(kind: string, error: unknown, cycle = report.cycles): void {
  report.collectionFailures.push({ atMs: nowMs(startedAt), cycle, kind,
    detail: String(error instanceof Error ? error.message : error).slice(0, 800) });
}

function recordRuntimeErrors(): void {
  if (!runtimeCollector || !preview) { collectionFailed("runtime-errors", "실행 오류 수집기가 없습니다."); return; }
  try {
    for (const error of runtimeCollector.drain()) {
      if (isExpectedLocalPreviewRuntimeNoise(error, { origin: preview.origin, spawnedPreview: preview.child !== null })) {
        report.environmentNoise.push(error); continue;
      }
      report.runtimeErrors.push(error);
      report.failures.push({ atMs: nowMs(startedAt), cycle: report.cycles,
        kind: `runtime-${error.channel}`, detail: `${error.step}: ${error.text}` });
    }
  } catch (error) { collectionFailed("runtime-errors", error); }
}

async function finishCpuDiagnostic(): Promise<void> {
  if (!CPU_DIAGNOSTIC) return;
  try {
    const evidence = await cpuDiagnostic?.finish();
    if (!evidence) throw new Error("CPU·첫 접촉 trace 수집기가 준비되지 않았습니다.");
    Object.assign(report.cpuDiagnostic, evidence);
    for (const issue of evidence.issues) collectionFailed("diagnostic-cpu", issue);
  } catch (error) { collectionFailed("diagnostic-cpu", error); }
  report.failures.push({ atMs: nowMs(startedAt), cycle: report.cycles, kind: "diagnostic-only",
    detail: "CPU profile과 첫 접촉 trace를 활성화한 진단 실행입니다. acceptance 통과로 사용할 수 없습니다." });
}

async function recordScreenshot(phase: "periodic" | "final", scheduledAtMs: number): Promise<void> {
  if (!page || sessionStartedAt === null) { collectionFailed("screenshot-" + phase, "소크 화면 세션이 없습니다."); return; }
  const file = phase === "final" ? "final.png" : `checkpoint-${scheduledAtMs / 60_000}m.png`;
  try {
    const bytes = await page.screenshot({ path: join(OUT, file) });
    if (bytes.byteLength === 0) throw new Error("빈 소크 PNG입니다.");
    report.screenshotEvidence.push({ phase, scheduledAtMs, sessionAtMs: nowMs(sessionStartedAt), file,
      sha256: createHash("sha256").update(bytes).digest("hex") });
  } catch (error) { collectionFailed("screenshot-" + phase, error); }
}

async function recordTelemetry(): Promise<void> {
  if (!page) { collectionFailed("telemetry-page", "소크 페이지가 없습니다."); return; }
  try {
    const telemetry = await drainGpuAndPerf(page, startedAt, report.sessionId, WEBGPU);
    report.telemetryChecks += 1;
    if (!report.pageEpochs.includes(telemetry.pageEpoch)) report.pageEpochs.push(telemetry.pageEpoch);
    report.gpuEvents.push(...telemetry.gpu);
    report.longTasks.push(...telemetry.longTasks);
    for (const event of telemetry.gpu) {
      if (event.kind === "lost" && event.reason === "destroyed") continue;
      report.failures.push({ atMs: event.atMs, cycle: report.cycles, kind: "gpu-" + event.kind,
        detail: event.reason + ": " + event.message });
    }
  } catch (error) { collectionFailed("gpu-and-performance", error); }
}

async function recordHeapCheckpoint(phase: "initial" | "periodic" | "final", scheduledAtMs: number): Promise<HeapSample | null> {
  let heap: HeapSample | null = null;
  try {
    heap = await gcHeap(cdp, startedAt);
    report.heapSamples.push(heap);
    if (!baselineHeap && phase !== "initial") baselineHeap = phase === "periodic" ? heap : report.heapSamples[0] ?? heap;
    if (baselineHeap) {
      const assessment = evaluateStudioSoakHeapGrowth(report.heapSamples, baselineHeap);
      if (assessment?.absoluteExceeded && !heapGrowthFailureRecorded) {
        heapGrowthFailureRecorded = true;
        report.failures.push({ atMs: heap.atMs, cycle: report.cycles, kind: "heap-growth",
          detail: "GC 힙 증가 " + Math.round(assessment.growthBytes / 1048576) + " MiB; 기존 허용량 " + Math.round(assessment.allowanceBytes / 1048576) + " MiB" });
      }
      if (assessment?.slopeExceeded && !heapSlopeFailureRecorded) {
        heapSlopeFailureRecorded = true;
        report.failures.push({ atMs: heap.atMs, cycle: report.cycles, kind: "heap-growth-slope",
          detail: "GC 힙 증가율 " + Math.round(assessment.slopeBytesPerHour / 1048576) + " MiB/h; 기존 한도 " + Math.round(STUDIO_SOAK_HEAP_MAX_SLOPE_BYTES_PER_HOUR / 1048576) + " MiB/h" });
      }
    }
  } catch (error) { collectionFailed("heap-" + phase, error); }
  report.checkpoints.push({
    ...createStudioSoakCheckpoint({ atMs: nowMs(startedAt), cycle: report.cycles, heap,
      heapSamples: report.heapSamples, failures: report.failures.length }),
    phase, scheduledAtMs, sessionAtMs: sessionStartedAt === null ? 0 : nowMs(sessionStartedAt),
  });
  return heap;
}

async function recordEvidenceStroke(page: Page, cycle: number, routeCycle?: number) {
  report.attemptedStrokes += 1;
  const evidence = await drawEvidenceStroke(page, cdp, cycle, inputMode, routeCycle);
  report.strokes += 1;
  report.pixelSamples.push({
    cycle,
    atMs: nowMs(startedAt),
    changedPixels: evidence.changed,
    brushId: activeBrush?.id ?? null,
    brushName: activeBrush?.name ?? null,
    inputMode: evidence.pointer.mode,
    pointerPoints: evidence.pointer.points,
    pressureMin: evidence.pointer.pressureMin,
    pressureMax: evidence.pointer.pressureMax,
    tiltXMin: evidence.pointer.tiltXMin,
    tiltXMax: evidence.pointer.tiltXMax,
    tiltYMin: evidence.pointer.tiltYMin,
    tiltYMax: evidence.pointer.tiltYMax,
    twistMin: evidence.pointer.twistMin,
    twistMax: evidence.pointer.twistMax,
    layerCountBefore: evidence.layerCountBefore,
    layerCountAfter: evidence.layerCountAfter,
    historyEntryCountBefore: evidence.historyEntryCountBefore,
    historyUndoDepthBefore: evidence.historyUndoDepthBefore,
    historyEntryCount: evidence.historyEntryCount,
    historyUndoDepth: evidence.historyUndoDepth,
    acceptedByDocument: evidence.acceptedByDocument,
    rejectedStrokeCount: evidence.rejectedStrokeCount,
    historyEvictedStepsBefore: evidence.historyEvictedStepsBefore,
    historyEvictedStepsAfter: evidence.historyEvictedStepsAfter,
    historyRetainedBytesBefore: evidence.historyRetainedBytesBefore,
    historyRetainedBytesAfter: evidence.historyRetainedBytesAfter,
    historyLastEntryBytesAfter: evidence.historyLastEntryBytesAfter,
    historyTotalAppendsBefore: evidence.historyTotalAppendsBefore,
    historyTotalAppendsAfter: evidence.historyTotalAppendsAfter,
    rejectedStrokeCountBefore: evidence.rejectedStrokeCountBefore,
    rejectedStrokeCountAfter: evidence.rejectedStrokeCountAfter,
    commitErrorText: evidence.commitErrorText,
    heapUsedBytesAfter: evidence.heapUsedBytesAfter,
    pointerLatency: evidence.pointerLatency,
  });
  if (evidence.acceptedByDocument) strokesSinceHistoryChurn += 1;
  else report.failures.push({
    atMs: nowMs(startedAt),
    cycle,
    kind: "stroke-not-committed",
    detail: `Pointer input did not advance layer/history authority (history ${evidence.historyUndoDepthBefore ?? "n/a"}→${evidence.historyUndoDepth ?? "n/a"}, layers ${evidence.layerCountBefore ?? "n/a"}→${evidence.layerCountAfter ?? "n/a"}, rejected=${evidence.rejectedStrokeCount}).`,
  });
  const acceptedByLayer = evidence.layerCountBefore !== null
    && evidence.layerCountAfter !== null
    && evidence.layerCountAfter > evidence.layerCountBefore;
  const visuallyChanged = evidence.changed >= INK_MIN_CHANGED_PIXELS;
  consecutiveNoInk = visuallyChanged || acceptedByLayer ? 0 : consecutiveNoInk + 1;
  if (!visuallyChanged && acceptedByLayer) {
    report.visuallyCoveredStrokes += 1;
  } else if (!visuallyChanged) {
    report.failures.push({
      atMs: nowMs(startedAt), cycle, kind: "no-ink",
      detail: `stroke changed ${evidence.changed} px and layer count did not advance (${consecutiveNoInk} consecutive; min ${INK_MIN_CHANGED_PIXELS})`,
    });
    if (evidence.shot.byteLength > 0) {
      writeFileSync(join(OUT, `no-ink-cycle-${cycle}.png`), evidence.shot);
    }
  }
  return evidence;
}

/** Undo는 실제 UI로 수행하며 미커밋 획 수를 임의로 빼지 않는다. */
async function restoreBoundedDocument(page: Page): Promise<void> {
  if (!shouldChurnStudioSoakHistory(WORKLOAD, strokesSinceHistoryChurn, 1)) return;
  await ensureStudioLayerNavigatorCount(page);
  report.historyActions += await exerciseBoundedHistoryChurn(page, strokesSinceHistoryChurn, boundedLayerBaseline);
  strokesSinceHistoryChurn = 0;
}

async function selectProofBrush(page: Page): Promise<StudioBrushCatalogItem> {
  const brush = PAINT_BRUSHES.find((candidate) => candidate.id === "pen");
  if (!brush || !await ensurePenReady(page) || !await selectBrush(page, brush)) {
    throw new Error("장시간 비교·저장 검사에 사용할 기본 펜을 실제 UI에서 선택하지 못했습니다.");
  }
  activeBrush = brush;
  report.brushSwitches += 1;
  return brush;
}

async function collectLatencyProbe(page: Page, phase: "baseline" | "terminal"): Promise<void> {
  await restoreBoundedDocument(page);
  const brush = await selectProofBrush(page);
  for (let index = 0; index < STUDIO_SOAK_LATENCY_REGRESSION_POLICY.minimumStrokes; index += 1) {
    const document = await readStudioSoakLiveDocument(page);
    const history = await readStudioHistoryDepth(page);
    if (history.undoDepth === null) throw new Error("비교 검사 전 Undo 깊이를 읽지 못했습니다.");
    const documentStateKey = createHash("sha256").update(JSON.stringify({
      document: document.semanticSha256, undoDepth: history.undoDepth,
    })).digest("hex");
    report.cycles += 1;
    runtimeCollector?.setStep(`latency-${phase}-${index + 1}`);
    const actionStarted = Date.now();
    try {
      const evidence = await recordEvidenceStroke(page, report.cycles, 1);
      if (!evidence.pointerLatency) throw new Error("비교 획의 포인터 계측이 없습니다.");
      report.latencyProbes[phase].push({ brushId: brush.id, routeKey: evidence.routeKey,
        documentStateKey, acceptedByDocument: evidence.acceptedByDocument, pointerLatency: evidence.pointerLatency });
      await restoreBoundedDocument(page);
    } finally {
      await recordTelemetry();
      recordRuntimeErrors();
      report.actionDurationMs += Date.now() - actionStarted;
    }
  }
}

try {
  if (CHECK_LATENCY_REGRESSION && (!MEASURE_POINTER_LATENCY || WORKLOAD !== "bounded-churn")) {
    throw new Error("후반 지연 판정에는 bounded-churn과 포인터 지연 계측이 모두 필요합니다.");
  }
  if (CPU_DIAGNOSTIC && (VERIFY_PERSISTENCE || CHECK_LATENCY_REGRESSION)) {
    throw new Error("CPU 진단은 저장·복구 및 후반 지연 acceptance 검사와 함께 실행할 수 없습니다.");
  }
  if (CPU_DIAGNOSTIC && MINUTES > 3) throw new Error("CPU 진단은 최대 3분이며 장시간 acceptance 실행과 분리합니다.");
  preview = await spawnPreview();
  report.origin = preview.origin;
  report.build = await readStudioSoakBuildEvidence({ origin: preview.origin, directory: BUILD_DIRECTORY,
    spawnedPreview: preview.child !== null, sourceCommit: report.sourceCommit });
  report.previewIndexSha256 = report.build.indexSha256;
  if (!report.build.verified) throw new Error(report.build.error ?? "빌드 증거를 확인할 수 없습니다.");
  browser = await chromium.launch({ args: report.browserLaunchArgs });
  await collectStudioSoakBrowserLaunchEvidence(browser, report);
  const context = await browser.newContext({
    locale: "ko-KR",
    viewport: profile ? { width: profile.width, height: profile.height } : { width: 1440, height: 1100 },
    deviceScaleFactor: profile ? 2 : 1,
    isMobile: profile !== null,
    hasTouch: profile !== null,
    ...(profile ? { userAgent: profile.userAgent } : {}),
  });
  page = await context.newPage();
  await installStudioInAppGuestBoundary(page);
  await installStudioInAppFirstRunState(page);
  await installGpuAndPerfCollector(page, report.sessionId);
  const errors = await collectStudioInAppRuntimeErrors(page);
  runtimeCollector = errors;
  cdp = await context.newCDPSession(page).catch(() => null);
  if (inputMode !== "mouse" && !cdp) {
    throw new Error(`${inputMode} soak input requires Chromium CDP; refusing a mouse downgrade.`);
  }
  await page.goto(`${preview.origin}/studio/canvas`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await acknowledgeStudioBetaNoticeIfPresent(page);
  await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 90_000 });
  await page.waitForTimeout(3_000);
  const canvasWelcome = page.locator('[data-studio-cinematic-canvas-welcome="true"]');
  if (await canvasWelcome.isVisible()) {
    await canvasWelcome.getByRole("button", { name: "시작 안내 닫기", exact: true }).click();
    await canvasWelcome.waitFor({ state: "hidden" });
  }
  if (!(await waitForPenReady(page))) {
    throw new Error("Studio pen tool did not become ready during the bounded preflight window.");
  }
  boundedLayerBaseline = await ensureStudioLayerNavigatorCount(page);
  if (boundedLayerBaseline === null) {
    throw new Error("Studio layer navigator count is unavailable during bounded soak preflight.");
  }

  if (CPU_DIAGNOSTIC) {
    if (!cdp) throw new Error("CPU 진단에 필요한 CDP 세션이 없습니다.");
    const diagnosticPage = page;
    cpuDiagnostic = createStudioSoakCpuDiagnostic({ enabled: true, page, cdp, directory: OUT,
      source: { sourceCommit: report.sourceCommit, sourceDirty: report.sourceDirty, buildGitSha: report.build.gitSha,
        sessionId: report.sessionId, profile: report.profile, browserVersion: report.browserVersion, browserLaunchArgs: report.browserLaunchArgs,
        playwrightVersion: report.playwrightVersion, browserActualLaunchArgs: report.browserActualLaunchArgs, browserProtocolVersion: report.browserProtocolVersion },
      createTraceTransport: async () => createStudioFirstContactTraceTransport(await diagnosticPage.context().newCDPSession(diagnosticPage)) });
    await cpuDiagnostic.start();
  }

  log(`${PROFILE_ID} · ${MINUTES} min · input=${inputMode} · webgpu=${WEBGPU ? "on" : "off"} · ${preview.origin}`);

  // 준비·빌드·서버 대기 시간은 실제 편집 세션의 최소 시간에 포함하지 않는다.
  sessionStartedAt = Date.now();
  const deadline = sessionStartedAt + MINUTES * 60_000;
  let terminalLatencyCycleAttempted = false;
  let baselineProbeAttempted = false;
  await recordTelemetry();
  await recordHeapCheckpoint("initial", 0);
  writeReport();
  while (shouldRunStudioSoakCycle(Date.now(), deadline, MEASURE_POINTER_LATENCY, terminalLatencyCycleAttempted)) {
    if (CHECK_LATENCY_REGRESSION && !baselineProbeAttempted
      && nowMs(sessionStartedAt) >= LATENCY_WARMUP_MS && Date.now() < deadline) {
      baselineProbeAttempted = true;
      try { await collectLatencyProbe(page, "baseline"); }
      catch (error) { collectionFailed("latency-baseline", error); }
    }
    const cycleStarted = Date.now();
    if (cycleStarted >= deadline) terminalLatencyCycleAttempted = true;
    report.cycles += 1;
    const cycle = report.cycles;
    errors.setStep(`cycle-${cycle}`);

    try {
      const penReady = await ensurePenReady(page);
      consecutivePenBlocked = penReady ? 0 : consecutivePenBlocked + 1;
      if (!penReady) {
        report.failures.push({
          atMs: nowMs(startedAt), cycle, kind: "pen-blocked",
          detail: `Pen could not become active (${consecutivePenBlocked} consecutive cycles)`,
        });
      }

      if (penReady && (cycle - 1) % BRUSH_CYCLES === 0) {
        activeBrush = FORCED_BRUSH_ID
          ? PAINT_BRUSHES.find((brush) => brush.id === FORCED_BRUSH_ID) ?? null
          : PAINT_BRUSHES[Math.floor((cycle - 1) / BRUSH_CYCLES) % PAINT_BRUSHES.length] ?? null;
        if (FORCED_BRUSH_ID && !activeBrush) {
          throw new Error(`Unknown forced soak brush: ${FORCED_BRUSH_ID}`);
        }
        if (activeBrush && await selectBrush(page, activeBrush)) report.brushSwitches += 1;
        else if (activeBrush) {
          const failedBrush = activeBrush;
          activeBrush = null;
          throw new Error(`브러시 선택 실패: ${failedBrush.id} (${failedBrush.name}). 실제 선택되지 않은 브러시를 검증한 것으로 기록하지 않습니다.`);
        }
      }

      if (penReady) {
        await recordEvidenceStroke(page, cycle);
      }

      if (shouldChurnStudioSoakHistory(WORKLOAD, strokesSinceHistoryChurn, HISTORY_CHURN_INTERVAL)) {
        // 실행 중 기본 탭이 바뀌어 내비게이터가 내려갔으면 churn 판정 전에 다시 마운트한다.
        await ensureStudioLayerNavigatorCount(page);
        report.historyActions += await exerciseBoundedHistoryChurn(
          page,
          strokesSinceHistoryChurn,
          boundedLayerBaseline,
        );
        strokesSinceHistoryChurn = 0;
      }
    } catch (error) {
      report.failures.push({
        atMs: nowMs(startedAt), cycle, kind: "harness-or-product-action",
        detail: String(error instanceof Error ? error.stack ?? error.message : error).slice(0, 800),
      });
      await page.screenshot({ path: join(OUT, `action-error-cycle-${cycle}.png`) }).catch(() => undefined);
    }

    recordRuntimeErrors();

    await recordTelemetry();

    const checkpointAtMs = nowMs(sessionStartedAt);
    if (checkpointAtMs >= nextCheckpoint && checkpointAtMs < MINUTES * 60_000) {
      const scheduledAtMs = Math.floor(checkpointAtMs / CHECKPOINT_MS) * CHECKPOINT_MS;
      const heap = await recordHeapCheckpoint("periodic", scheduledAtMs);
      await recordScreenshot("periodic", scheduledAtMs);
      writeReport();
      nextCheckpoint = scheduledAtMs + CHECKPOINT_MS;
      log(`checkpoint ${Math.round(nowMs(startedAt) / 60000)}m · cycle ${cycle} · failures ${report.failures.length} · heap ${heap ? Math.round(heap.usedBytes / 1048576) + " MiB" : "n/a"}`);
    }

    if (consecutivePenBlocked >= 3 || consecutiveNoInk >= 3) {
      log(`critical liveness regression persists at cycle ${cycle}; continuing soak to collect accumulation evidence`);
    }

    report.actionDurationMs += Date.now() - cycleStarted;
    writeReport();
    if (STOP_ON_FAILURE && (report.failures.length > 0 || report.collectionFailures.length > 0 || assessCompletion().failed.length > 0)) {
      log("실패를 기록했습니다. 원인 수정과 재검증을 위해 장시간 실행을 중단합니다.");
      break;
    }
    const rest = Math.min(deadline - Date.now(), CYCLE_TARGET_MS - (Date.now() - cycleStarted));
    if (rest > 0) {
      const restStartedAt = Date.now();
      await page.waitForTimeout(rest);
      report.scheduledRestMs += Date.now() - restStartedAt;
    }
  }
} catch (error) {
  collectionFailed("execution", error);
} finally {
  if (page && sessionStartedAt !== null && nowMs(sessionStartedAt) >= MINUTES * 60_000) {
    if (CHECK_LATENCY_REGRESSION) {
      try { await collectLatencyProbe(page, "terminal"); }
      catch (error) { collectionFailed("latency-terminal", error); }
    }
    if (VERIFY_PERSISTENCE) {
      const actionStarted = Date.now();
      try {
        // 종료 정리 뒤 새로 커밋한 마지막 획을 남겨 빈 원고끼리의 복구 비교를 막는다.
        await restoreBoundedDocument(page);
        await selectProofBrush(page);
        report.cycles += 1;
        runtimeCollector?.setStep("persistence-terminal-stroke");
        const strokeStartedAtEpochMs = Date.now();
        const evidence = await recordEvidenceStroke(page, report.cycles, 1);
        persistenceCheckpoint = await captureStudioSoakPersistenceCheckpoint(page, {
          sessionId: report.sessionId, pageEpoch: report.pageEpochs[0] ?? Number.NaN,
          latestStroke: { cycle: report.cycles, acceptedByDocument: evidence.acceptedByDocument,
            changedPixels: evidence.changed, strokeStartedAtEpochMs,
            layerCountBefore: evidence.layerCountBefore, layerCountAfter: evidence.layerCountAfter },
          outputDirectory: resolve(OUT, "persistence"),
        });
      } catch (error) { collectionFailed("persistence-checkpoint", error); }
      finally {
        await recordTelemetry();
        report.actionDurationMs += Date.now() - actionStarted;
      }
    }
  }
  if (page) {
    if (!VERIFY_PERSISTENCE && shouldChurnStudioSoakHistory(WORKLOAD, strokesSinceHistoryChurn, 1)) {
      try {
        await ensureStudioLayerNavigatorCount(page);
        report.historyActions += await exerciseBoundedHistoryChurn(
          page,
          strokesSinceHistoryChurn,
          boundedLayerBaseline,
        );
        strokesSinceHistoryChurn = 0;
      } catch (error) {
        report.failures.push({
          atMs: nowMs(startedAt),
          cycle: report.cycles,
          kind: "final-history-churn",
          detail: String(error instanceof Error ? error.message : error).slice(0, 800),
        });
      }
    }
    await recordTelemetry();
    await recordHeapCheckpoint("final", MINUTES * 60_000);
    await recordScreenshot("final", MINUTES * 60_000);
  }
  await finishCpuDiagnostic();
  if (CPU_DIAGNOSTIC && page) await recordTelemetry();
  recordRuntimeErrors();
  // 연속 작화의 시각·heap·telemetry를 먼저 확정한 뒤 별도 페이지 epoch에서 복구한다.
  sessionEndedAt = sessionStartedAt === null ? null : Date.now();
  writeReport();
  if (page && persistenceCheckpoint) {
    try {
      report.persistence = await verifyStudioSoakPersistenceRecovery(page, persistenceCheckpoint, {
        sessionId: report.sessionId, outputDirectory: resolve(OUT, "persistence"),
      });
    } catch (error) {
      if (error instanceof StudioSoakPersistenceMismatchError) {
        report.failures.push({ atMs: nowMs(startedAt), cycle: report.cycles,
          kind: "persistence-data-loss", detail: error.issues.join(", ") });
      } else collectionFailed("persistence-recovery", error);
    }
    recordRuntimeErrors();
  }
  finalized = true;
  writeReport();
  await browser?.close().catch(() => undefined);
  if (preview?.child) await stopChildProcess(preview.child).catch(() => undefined);
}

const completion = assessCompletion();
const meaningfulFailures = report.failures.filter((failure) => {
  if (failure.kind === "no-ink") {
    const sample = report.pixelSamples.find((row) => row.cycle === failure.cycle);
    return (sample?.changedPixels ?? -1) < INK_MIN_CHANGED_PIXELS;
  }
  return true;
});
const worstLongTask = Math.max(0, ...report.longTasks.map((entry) => entry.durationMs));
const initialHeap = report.heapSamples[0]?.usedBytes ?? null;
const finalHeap = report.heapSamples.at(-1)?.usedBytes ?? null;
log(`${report.cycles} cycles · ${report.strokes} strokes · ${report.brushSwitches} brush switches · ${report.historyActions} history actions · ${report.visuallyCoveredStrokes} visually-covered strokes`);
log(`${report.runtimeErrors.length} runtime errors · ${report.environmentNoise.length} local-preview environment noises · ${report.gpuEvents.length} GPU events · ${report.longTasks.length} long tasks (worst ${Math.round(worstLongTask)} ms)`);
if (initialHeap !== null && finalHeap !== null) {
  log(`GC heap ${Math.round(initialHeap / 1048576)} MiB → ${Math.round(finalHeap / 1048576)} MiB`);
}
log(`${meaningfulFailures.length} recorded failures · report ${join(OUT, "report.json")}`);
log("판정 " + completion.status + " · 미완료 " + completion.incomplete.join(", ") + " · 실패 " + completion.failed.join(", "));
if (!completion.ok) process.exitCode = 1;
