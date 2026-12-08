import { visibleStudioControl } from "./studio-shell-interactions";
import { readStudioSoakLayerCount as readStudioAvailableLayerCount, waitForStudioSoakLayerCount as waitForStudioLayerCount } from "./studio-soak-layer-count";
import { studioHistoryControlSelector, type StudioHistoryControlKind } from "./studio-verify-history-controls.mjs";

import type { Page } from "playwright";

/**
 * 지금 보이는 기록 명령 하나를 실제로 누른다. PC의 `.studio-drawing-clarity-history` 영역을 먼저 쓰고,
 * 폰에서는 하단 독에 늘 보이는 되돌리기·다시(`data-studio-primary-action`)를 쓴다. 폰 상단에 펼칠 편집 행은 없다.
 */
export async function clickStudioSoakHistoryAction(page: Page, action: StudioHistoryControlKind): Promise<boolean> {
  const selector = studioHistoryControlSelector(action);
  const current = page.locator(selector).and(page.locator(".studio-drawing-clarity-history button")).filter({ visible: true });
  const candidates = await current.count() > 0 ? current : page.locator(selector).filter({ visible: true });
  if (await candidates.count() === 0) return false;
  const button = await visibleStudioControl(candidates, "소크 " + action + " 기록 명령", 1_000);
  if (await button.isDisabled()) return false;
  await button.click({ timeout: 5_000 });
  return true;
}

const HISTORY_CHURN_REDO_PROBES = 3;

export async function readStudioHistoryDepth(page: Page, timeoutMs = 1_000): Promise<{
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

/** 에디터 셸이 노출하는 히스토리 유지 진단(퇴출 누계·계량 유지 바이트·마지막 엔트리 바이트·append 총수·복구 보관 획 수). */
export async function readStudioHistoryDiagnostics(page: Page): Promise<{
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
export async function readStudioVisibleCommitError(page: Page): Promise<string | null> {
  const alert = page.locator('div[role="alert"]:has([data-studio-status-error-dismiss])').first();
  const text = await alert.innerText({ timeout: 500 }).catch(() => null);
  if (text === null) return null;
  const normalized = text.replace(/\s+/gu, " ").trim();
  return normalized.length > 0 ? normalized.slice(0, 300) : null;
}

export async function exerciseBoundedHistoryChurn(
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
    if (!(await clickStudioSoakHistoryAction(page, "undo"))) {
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
    if (!(await clickStudioSoakHistoryAction(page, "redo"))) {
      throw new Error(`Redo became unavailable after ${completedRedo} of ${redoCount} probes.`);
    }
    completedRedo += 1;
    actions += 1;
    await page.waitForTimeout(80);
  }
  for (let index = 0; index < completedRedo; index += 1) {
    if (!(await clickStudioSoakHistoryAction(page, "undo"))) {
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
