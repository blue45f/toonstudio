import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { type Browser } from "playwright";

import { installStudioCanvasScaleDiagnostics } from "./lib/studio-brush-verifier-session";
import { activateDesktopPen } from "./lib/studio-desktop-brush-activation";
import { studioLongBrushQualityPolicyIsRecordOnly } from "./studio-brush-long-matrix-quality";
import { type LongBrushResult, DEBUG_BRUSH_VERIFIER, log, SCRATCH, LONG_BRUSH_MATRIX_MODE, LONG_BRUSH_CATALOG_COUNT, type LongBrushStrokeEvidence, type LongBrushQualityEvidence, LONG_BRUSH_CATALOG_ITEMS, LONG_MATRIX_SURVEY_MODE, surveyFailures, invariant } from "./verify-studio-brushes-catalog.mts";
import { verifyLongPreset } from "./verify-studio-brushes-long-preset.mts";
import { writeLongBrushQualityReport, longBrushArtifactPath } from "./verify-studio-brushes-persistence.mts";
import { collectBrowserErrors, prepareStudioPage, clearStudioVerifierOriginStorage, reportBrowserErrors, captureBrushStageFailure } from "./verify-studio-brushes-session.mts";

export async function runLongBrushMatrix(browser: Browser, studioUrl: string): Promise<LongBrushResult> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  // 아래 진단 스크립트는 이름 있는 함수 표현식을 담고 있어 tsx(keep-names) 직렬화가
  // esbuild `__name` 헬퍼 호출을 남긴다 — 페이지 수준 폴리필(installCleanStudioState)보다
  // 컨텍스트 init 스크립트가 먼저 돌므로 여기서도 먼저 채운다.
  await context.addInitScript({
    content:
      "globalThis.__name ??= (fn) => fn;"
      + " globalThis.__studioDynamicSealDebugEnabled = true;",
  });
  // 현재·직전 커밋 배율과 전체 표본 수만 남겨 긴 검증의 진단 메모리를 제한한다.
  await context.addInitScript(installStudioCanvasScaleDiagnostics);
  const page = await context.newPage();
  if (DEBUG_BRUSH_VERIFIER) {
    page.on("console", (entry) => {
      log(`console(${entry.type()}):${entry.text()}`);
    });
  }
  const errors = collectBrowserErrors(page, "long-brushes", studioUrl);
  const qualityRunDirectory = join(
    resolve(SCRATCH),
    `long-brush-matrix-${LONG_BRUSH_MATRIX_MODE}-${Date.now()}`,
  );
  const qualityReportPath = join(qualityRunDirectory, "long-brush-quality-report.json");
  mkdirSync(qualityRunDirectory, { recursive: true });
  const screenshot = join(
    SCRATCH,
    `studio-brush-desktop-long-${LONG_BRUSH_CATALOG_COUNT}.png`,
  );

  try {
    await prepareStudioPage(page, studioUrl);
    await activateDesktopPen(page);
    const evidence: LongBrushStrokeEvidence[] = [];
    const qualityEvidence: LongBrushQualityEvidence[] = [];
    for (const [index, preset] of LONG_BRUSH_CATALOG_ITEMS.entries()) {
      /**
       * 서베이 모드에서는 어떤 불변식이 깨져도 이 프리셋만 기록하고 다음으로 간다. 잔여 획이
       * 다음 레인을 오염시키지 않도록 페이지는 반드시 새로 세운다. 서베이가 아니면 예전처럼
       * 첫 실패에서 즉시 멈춘다 — 게이트의 엄격함은 그대로다.
       */
      const outcome = await verifyLongPreset(
        page, studioUrl, preset, index, qualityRunDirectory, qualityReportPath, evidence, qualityEvidence,
      ).catch(async (error: unknown): Promise<"skipped"> => {
        if (!LONG_MATRIX_SURVEY_MODE) throw error;
        const message = error instanceof Error ? error.message : String(error);
        surveyFailures.push(message.startsWith(`${preset.id}:`) ? message : `${preset.id}: ${message}`);
        log(`long SURVEY -> ${message}`);
        await clearStudioVerifierOriginStorage(page, studioUrl);
        await prepareStudioPage(page, studioUrl);
        await activateDesktopPen(page);
        return "skipped";
      });
      if (outcome === "skipped") continue;
    }

    await page.screenshot({ path: screenshot, animations: "disabled" });
    writeLongBrushQualityReport({
      reportPath: qualityReportPath,
      runDirectory: qualityRunDirectory,
      evidence: qualityEvidence,
      completed: true,
    });
    const qualityFailureCount = qualityEvidence.filter((entry) => !entry.quality.ok).length;
    log(
      `long-brush quality report: ${qualityReportPath} · `
        + `${qualityFailureCount}/${qualityEvidence.length} continuous-policy failures`,
    );
    if (LONG_MATRIX_SURVEY_MODE) {
      log(`long SURVEY COMPLETE: ${surveyFailures.length} failing preset(s)`);
      for (const failure of surveyFailures) log(`long SURVEY -> ${failure}`);
    }
    reportBrowserErrors(errors);
    invariant(errors.messages.length === 0, "long-brush browser emitted console/page errors");
    invariant(errors.failedResponses.length === 0, "long-brush browser received unexpected 5xx responses");
    invariant(
      surveyFailures.length === 0,
      `long survey recorded ${surveyFailures.length} failing preset(s)`,
    );
    const continuousSegmentCounts = evidence
      .filter((entry) => !studioLongBrushQualityPolicyIsRecordOnly(entry.qualityPolicy))
      .map((entry) => entry.visibleSegments);
    const discreteSegmentCounts = evidence
      .filter((entry) => entry.qualityPolicy === "record-only-discrete")
      .map((entry) => entry.visibleSegments);
    return {
      ok: evidence.length === LONG_BRUSH_CATALOG_COUNT && evidence.every((entry) =>
        entry.visualChanged
        && (
          entry.visibleSegments === entry.totalSegments
          || studioLongBrushQualityPolicyIsRecordOnly(entry.qualityPolicy)
        )
        && (
          entry.operation === "erase"
            ? entry.persistedMode === "eraser"
              && entry.persistedBrushId === entry.expectedRuntimeBrushId
              && entry.persistedCatalogId === entry.id
            : entry.persistedMode === "pen"
              && entry.persistedBrushId === entry.expectedRuntimeBrushId
        )
        && entry.persistedPathDistance >= 300
        && entry.undoRestoredPixels
        && entry.qualityOk
        && (
          entry.operation === "erase"
          || entry.source === "core"
          || (
            entry.persistedCatalogId === entry.id
            && entry.persistedDynamicsMatched === true
          )
        )
      ),
      presetCount: evidence.length,
      evidence,
      screenshot,
      qualityRunDirectory: longBrushArtifactPath(SCRATCH, qualityRunDirectory),
      qualityReport: longBrushArtifactPath(SCRATCH, qualityReportPath),
      qualityPolicyCounts: {
        "strict-continuous": qualityEvidence.filter((entry) =>
          entry.quality.policy.kind === "strict-continuous"
        ).length,
        "soft-wet-continuous": qualityEvidence.filter((entry) =>
          entry.quality.policy.kind === "soft-wet-continuous"
        ).length,
        "record-only-discrete": qualityEvidence.filter((entry) =>
          entry.quality.policy.kind === "record-only-discrete"
        ).length,
        "record-only-transparent": qualityEvidence.filter((entry) =>
          entry.quality.policy.kind === "record-only-transparent"
        ).length,
      },
      totalSegmentsPerTool: 6,
      // The lane sizes travel with the minimums on purpose. `Math.min(...[], 6)` is 6, so an empty
      // lane would report perfect coverage and its assertion would pass while measuring nothing.
      continuousPolicyTools: continuousSegmentCounts.length,
      discretePolicyTools: discreteSegmentCounts.length,
      continuousMinimumVisibleSegments: Math.min(...continuousSegmentCounts, 6),
      discreteMinimumVisibleSegments: Math.min(...discreteSegmentCounts, 6),
      toolsBelowFullCoverage: evidence.filter((entry) => entry.visibleSegments < 6).length,
      errorCount: errors.messages.length + errors.failedResponses.length,
    };
  } catch (error) {
    await captureBrushStageFailure(page, "long", error, errors);
    throw error;
  } finally {
    await context.close();
  }
}
