import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { type Page, type Locator } from "playwright";

import { studioCc0MypaintPresetUsesIntentionalDiscreteCarrier } from "../apps/web/src/domains/creator/assets/cc0-mypaint-preset-import";
import { studioBrushPresetUsesIntentionalDiscreteCarrier } from "../apps/web/src/domains/creator/brush/studio-brush-carrier-quality";
import { studioBrushCatalogIdIsIntentionallyDiscontinuous } from "../apps/web/src/domains/creator/brush/studio-brush-continuity-audit";
import { serializeStudioBrushDynamicsSettingsCanonical } from "../apps/web/src/domains/creator/brush/studio-brush-dynamics";
import { studioBrushPackDescriptorById } from "../apps/web/src/domains/creator/brush/studio-brush-pack-index";
import { materializeStudioBrushCatalogSelection } from "../apps/web/src/domains/creator/brush/studio-brush-selection";
import { classifyStudioDryMediaCatalogIdV1 } from "../apps/web/src/domains/creator/brush/studio-dry-media-anisotropic-grain";
import { studioWetInkBrushDepositsPigment } from "../apps/web/src/domains/creator/brush/studio-wet-ink-brush-runtime";

import { eraserLiftMatchesPreset } from "./lib/studio-brush-eraser-evidence";
import { hasMeaningfulPixelChange, prepareStudioBrushHistoryEvidence, matchesStudioBrushHistoryBaseline } from "./lib/studio-brush-history-evidence";
import { waitForStudioDrawingReady } from "./lib/studio-drawing-readiness";
import { DESKTOP_STABILITY_CASES, type BrushStrokeEvidence, invariant, verifierBrushOperation, DEBUG_BRUSH_VERIFIER, log, SCRATCH, type PixelDiff, expectedPersistedDynamicsForDefaultSelection } from "./verify-studio-brushes-catalog.mts";
import { persistedDrawElements, waitForPersistedSingleCatalogStroke, waitForPersistedSelectedOperation, waitForPersistedDrawElements } from "./verify-studio-brushes-persistence.mts";
import { strokePoint, canvasSafeRect, sanitizeEvidenceClip, strokeEvidenceClip, prepareVisibleEraserBaseline, captureStableEvidence, compareScreenshotPixels, type VerifierStrokeRoute, measureEraserLiftRatio, enabledHistoryButton, reanchorEvidenceClip, compareScreenshotPixelsWithinReferenceDelta, verifyRetainedStrokeHatching } from "./verify-studio-brushes-pixels.mts";
import { selectDesktopBrush } from "./verify-studio-brushes-session.mts";

export async function verifyDesktopPreset(
  page: Page, stage: Locator, viewport: { width: number; height: number },
  preset: (typeof DESKTOP_STABILITY_CASES)[number], index: number, evidence: BrushStrokeEvidence[],
): Promise<void> {
  const expectedSelection = await materializeStudioBrushCatalogSelection(preset.id);
  invariant(expectedSelection, `${preset.id}: product catalogue selection did not materialize`);
  invariant(
    preset.source === "core" || expectedSelection.brushDynamics,
    `${preset.id}: pro catalogue selection has no runtime dynamics`,
  );
  const operation = verifierBrushOperation(expectedSelection);
  const transparentPaint = operation === "paint"
    && !studioWetInkBrushDepositsPigment(expectedSelection.runtimeBrushId);
  await selectDesktopBrush(page, preset, expectedSelection);
  // 빈 문서로 되돌아오면 접힌 시작 안내도 다시 나타난다. 그림자·포커스 복귀 도구 설명은 잉크 기준이 아니다.
  await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
  await page.mouse.move(4, 4);
  // 도구 전환·진단 복구 뒤에는 안내 배너와 작업 영역의 현재 좌표로 다시 측정한다.
  const stageBox = await stage.boundingBox();
  invariant(stageBox, `${preset.id}: could not measure the current desktop canvas`);
  const presetDescriptor = studioBrushPackDescriptorById(preset.id);
  const desktopDryMediaClassification = classifyStudioDryMediaCatalogIdV1(preset.id);
  // The continuity audit's own excuse list is consulted FIRST, because it is the product's
  // statement that a preset is allowed to deposit sparsely. The three classifiers below cannot
  // see it: splatter--burst-cloud is excused there for exactly this reason and matches none of
  // them, so it was handed the 9px flick meant for continuous media and reported as depositing
  // no visible pixels. A preset excused from the continuity bar must get a gesture long enough
  // to contain its own stations.
  const usesDiscreteCarrier =
    studioBrushCatalogIdIsIntentionallyDiscontinuous(preset.id)
    || (desktopDryMediaClassification
      ? desktopDryMediaClassification.kind === "intentional-discrete"
      : presetDescriptor
        ? studioBrushPresetUsesIntentionalDiscreteCarrier(presetDescriptor)
        : studioCc0MypaintPresetUsesIntentionalDiscreteCarrier(preset.id));
  const point = strokePoint(
    stageBox,
    viewport,
    preset,
    expectedSelection,
    usesDiscreteCarrier,
  );
  if (DEBUG_BRUSH_VERIFIER) {
    log(`viewport=${JSON.stringify(viewport)} stageBox=${JSON.stringify(stageBox)} presetIndex=${index}`);
  }
  const paperSafeRect = canvasSafeRect(stageBox, viewport);
  const isInsidePaperSafeRect = ({ x, y }: { x: number; y: number }) =>
    x >= paperSafeRect.left
    && x <= paperSafeRect.right
    && y >= paperSafeRect.top
    && y <= paperSafeRect.bottom;
  const safeCanvasPoint = async ({ x, y }: { x: number; y: number }) =>
    isInsidePaperSafeRect({ x, y })
    && await page.evaluate(({ x: pointerX, y: pointerY }) =>
      Boolean(document.elementFromPoint(pointerX, pointerY)?.closest(".konvajs-content")),
    { x, y });
  let evidencePoint = point;
  const safeCandidates: Array<{ x: number; y: number }> = [
    { x: point.x, y: point.y },
  ];
  if (!await safeCanvasPoint(point)) {
    // Konva content can legitimately extend underneath the fixed bottom dock. An
    // elementFromPoint() hit therefore does not prove that the point is visually exposed.
    // Keep fallback evidence points inside the same paper-safe rectangle used by the pixel
    // comparison so fixed editor chrome cannot become the "canvas" under test.
    const safeRect = canvasSafeRect(stageBox, viewport);
    const safeLeft = Math.max(0, Math.min(safeRect.left, viewport.width - 36));
    const safeRight = Math.max(0, Math.min(safeRect.right, viewport.width - 16));
    const safeTop = Math.max(0, Math.min(safeRect.top, viewport.height - 36));
    const safeBottom = Math.max(0, Math.min(safeRect.bottom, viewport.height - 16));
    if (safeRight > safeLeft + 8 && safeBottom > safeTop + 8) {
      for (let row = 0; row < 4; row += 1) {
        for (let column = 0; column < 4; column += 1) {
          safeCandidates.push({
            x: Math.round(safeLeft + ((column + 0.5) * (safeRight - safeLeft)) / 4),
            y: Math.round(safeTop + ((row + 0.5) * (safeBottom - safeTop)) / 4),
          });
        }
      }
    }
    for (const candidate of safeCandidates) {
      if (await safeCanvasPoint(candidate)) {
        evidencePoint = { ...candidate, dx: point.dx, dy: point.dy };
        break;
      }
    }
  }
  if (!await safeCanvasPoint(evidencePoint)) {
    if (DEBUG_BRUSH_VERIFIER) {
      const targetDiagnostics = await page.evaluate(
        (candidates) => candidates.slice(0, 8).map(({ x, y }) => {
          const target = document.elementFromPoint(x, y);
          return {
            x,
            y,
            tag: target?.tagName ?? null,
            id: target?.id ?? null,
            className: typeof target?.className === "string" ? target.className : null,
            testId: target?.closest("[data-testid]")?.getAttribute("data-testid") ?? null,
            canvasShell: target?.closest("[data-studio-canvas-shell]")
              ?.getAttribute("data-studio-canvas-shell") ?? null,
            konva: target?.closest(".konvajs-content") !== null,
          };
        }),
        safeCandidates,
      );
      log(`preset=${preset.id} point targets=${JSON.stringify(targetDiagnostics)}`);
      const stageDiagnostics = await stage.evaluate((element) => {
        const ancestors: Array<{
          tag: string;
          className: string | null;
          pointerEvents: string;
          visibility: string;
          display: string;
          rect: { x: number; y: number; width: number; height: number };
          overflow: string;
        }> = [];
        let current: Element | null = element;
        while (current && ancestors.length < 8) {
          const style = getComputedStyle(current);
          ancestors.push({
            tag: current.tagName,
            className: typeof current.className === "string" ? current.className : null,
            pointerEvents: style.pointerEvents,
            visibility: style.visibility,
            display: style.display,
            rect: current.getBoundingClientRect().toJSON(),
            overflow: style.overflow,
          });
          current = current.parentElement;
        }
        return ancestors;
      });
      log(`preset=${preset.id} stage ancestors=${JSON.stringify(stageDiagnostics)}`);
    }
    evidencePoint = {
      x: Math.round(Math.max(8, Math.min(viewport.width - 8, stageBox.x + stageBox.width / 2))),
      y: Math.round(Math.max(8, Math.min(viewport.height - 8, stageBox.y + stageBox.height / 2))),
      dx: point.dx,
      dy: point.dy,
    };
  }
  const usedClip = sanitizeEvidenceClip(
    strokeEvidenceClip(evidencePoint, viewport, canvasSafeRect(stageBox, viewport)),
    viewport,
  );
  const eraseBaseline = operation === "erase"
    ? await prepareVisibleEraserBaseline(page, {
        start: {
          x: evidencePoint.x - 18,
          y: evidencePoint.y - 1,
        },
        end: {
          x: evidencePoint.x + evidencePoint.dx + 18,
          y: evidencePoint.y + evidencePoint.dy + 1,
        },
      }, usedClip)
    : null;
  let before: Buffer;
  if (eraseBaseline) {
    await selectDesktopBrush(page, preset, expectedSelection);
    // 카탈로그 다이얼로그 닫힘 직후 포커스 복귀로 열린 도구 설명이 지우개 기준 스냅샷에 섞이지 않게 한다.
    await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
    await page.mouse.move(4, 4);
    // Selecting a destructive preset may synchronously flush the retained paint backdrop.
    // Capture the comparison baseline after that boundary instead of reusing the earlier
    // frame, which can still contain the same paint once in committed ink and once in the
    // retiring live overlay. Undo should be compared with the surface the eraser actually saw.
    before = await captureStableEvidence(page, usedClip);
    const preparedBaselineDiff = await compareScreenshotPixels(
      page,
      eraseBaseline.empty,
      before,
    );
    invariant(
      hasMeaningfulPixelChange(preparedBaselineDiff),
      `${preset.id}: selecting the eraser removed its prepared paint baseline`,
    );
  } else {
    before = await captureStableEvidence(page, usedClip);
  }
  const historySurface = operation === "paint" && !transparentPaint
    ? await prepareStudioBrushHistoryEvidence(page, usedClip)
    : null;
  const emptyBefore = eraseBaseline?.empty ?? null;
  const shortOperationRoute: VerifierStrokeRoute = operation === "erase"
    ? {
        start: {
          x: evidencePoint.x - 12,
          y: evidencePoint.y - 1,
        },
        end: {
          x: evidencePoint.x + evidencePoint.dx + 12,
          y: evidencePoint.y + evidencePoint.dy + 1,
        },
      }
    : {
        start: { x: evidencePoint.x, y: evidencePoint.y },
        end: {
          x: evidencePoint.x + evidencePoint.dx,
          y: evidencePoint.y + evidencePoint.dy,
        },
      };
  if (DEBUG_BRUSH_VERIFIER) {
    log(`preset=${preset.id} point=${JSON.stringify(point)} evidencePoint=${JSON.stringify(evidencePoint)} clip=${JSON.stringify(usedClip)}`);
  }

  // No dwell between the trusted down, one short move and release: this is the regression path
  // for strokes that previously vanished when a user released earlier than the deferred commit.
  await page.mouse.move(shortOperationRoute.start.x, shortOperationRoute.start.y);
  await page.mouse.down();
  await page.mouse.move(
    shortOperationRoute.end.x,
    shortOperationRoute.end.y,
    operation === "erase" ? { steps: 4 } : undefined,
  );
  let eraseLiveOperationActive: boolean | null = null;
  if (operation === "erase") {
    await page.waitForTimeout(80);
    const live = await page.screenshot({ animations: "disabled", clip: usedClip });
    const liveDiff = await compareScreenshotPixels(page, before, live);
    eraseLiveOperationActive = await page.evaluate(() =>
      document.querySelector('[data-studio-draw-options="true"]')
        ?.getAttribute("data-studio-active-draw-mode") === "eraser"
    );
    invariant(
      eraseLiveOperationActive,
      `${preset.id}: pointer-down gesture lost eraser operation authority`,
    );
    if (!hasMeaningfulPixelChange(liveDiff)) {
      writeFileSync(
        join(SCRATCH, `studio-brush-diagnostic-${preset.id}-erase-baseline.png`),
        before,
      );
      writeFileSync(
        join(SCRATCH, `studio-brush-diagnostic-${preset.id}-erase-live.png`),
        live,
      );
    }
    invariant(
      hasMeaningfulPixelChange(liveDiff),
      `${preset.id}: eraser gesture had no live retained-layer preview; `
        + `pointer-down diff ${JSON.stringify(liveDiff)}`,
    );
    const liveEraseLift = emptyBefore
      ? await measureEraserLiftRatio(page, emptyBefore, before, live)
      : null;
    if (liveEraseLift) {
      invariant(
        liveEraseLift.affectedPixels >= 4,
        `${preset.id}: live eraser had no measurable baseline overlap`,
      );
      if (process.env.TOONSPECTRUM_DUMP_ERASE_DIAG === "1") {
        writeFileSync(join(SCRATCH, `erase-diag-${preset.id}-empty.png`), emptyBefore!);
        writeFileSync(join(SCRATCH, `erase-diag-${preset.id}-baseline.png`), before);
        writeFileSync(join(SCRATCH, `erase-diag-${preset.id}-live.png`), live);
      }
      invariant(
        eraserLiftMatchesPreset(expectedSelection, liveEraseLift),
        `${preset.id}: live eraser residual differs from opacity ${expectedSelection.defaultOpacity}: ${JSON.stringify(liveEraseLift)}`,
      );
    }
  }
  if (process.env.TOONSPECTRUM_LONG_BRUSH_CANVAS_DUMP === "1") {
    const dump = await page.evaluate(() =>
      Array.from(document.querySelectorAll("canvas"), (canvas, index) => ({
        index,
        w: canvas.width,
        h: canvas.height,
        cls: (canvas.className ?? "").toString().slice(0, 48),
        url: canvas.toDataURL("image/png"),
      })),
    );
    const dumpDir = join(SCRATCH, `canvas-dump-${preset.id}-short-live`);
    mkdirSync(dumpDir, { recursive: true });
    for (const entry of dump) {
      const base64 = entry.url.split(",")[1] ?? "";
      if (!base64) continue;
      writeFileSync(
        join(dumpDir, `${String(entry.index).padStart(2, "0")}-${entry.w}x${entry.h}.png`),
        Buffer.from(base64, "base64"),
      );
    }
  }
  await page.mouse.up();
  const releasedStageBox = await stage.boundingBox();
  invariant(releasedStageBox && (["x", "y", "width", "height"] as const).every((key) =>
    Math.abs(releasedStageBox[key] - stageBox[key]) < 0.5
  ), `${preset.id}: the canvas coordinate frame changed during the gesture; `
    + `before=${JSON.stringify(stageBox)} after=${JSON.stringify(releasedStageBox)}`);
  const immediate = await page.screenshot({ animations: "disabled", clip: usedClip });
  await page.mouse.move(4, 4);
  const immediateDiff = await compareScreenshotPixels(page, before, immediate);
  if (DEBUG_BRUSH_VERIFIER && preset.id === "perfect-ink") {
    log(`DEBUG ${preset.id}: immediateDiff ${JSON.stringify(immediateDiff)} at point ${JSON.stringify(point)}`);
    const branchState = await page.evaluate(() =>
      (globalThis as {
        __perfectInkDebugState?: Record<string, unknown> | null;
      }).__perfectInkDebugState ?? null,
    );
    log(`DEBUG ${preset.id}: branchState ${JSON.stringify(branchState)}`);
    await page.evaluate(() => {
      const globalState = globalThis as { __perfectInkDebugState?: Record<string, unknown> | null };
      globalState.__perfectInkDebugState = null;
    });
  }
  if (!hasMeaningfulPixelChange(immediateDiff)) {
    // Capture what the surface actually showed; an invisible release is either a renderer
    // regression or a selection mishap, and the two are indistinguishable from the message.
    writeFileSync(join(SCRATCH, `release-diag-${preset.id}-before.png`), before);
    writeFileSync(join(SCRATCH, `release-diag-${preset.id}-immediate.png`), immediate);
    log(`release diagnostic for ${preset.id}: ${JSON.stringify(immediateDiff)}`);
    // 라이브 오버레이가 fail-closed 로 지워진 릴리스는 화면만으로 원인을 알 수 없다 —
    // 오버레이가 남긴 마지막 폴백 사유 브레드크럼을 함께 기록한다.
    const overlayDebug = await page.evaluate(() =>
      (globalThis as {
        __studioDynamicOverlayDebug?: { lastFailure: string; at: number } | null;
      }).__studioDynamicOverlayDebug ?? null,
    );
    log(`release diagnostic overlay state for ${preset.id}: ${JSON.stringify(overlayDebug)}`);
    const sealDebug = await page.evaluate(() =>
      (globalThis as {
        __studioDynamicSealDebug?: Record<string, unknown> | null;
      }).__studioDynamicSealDebug ?? null,
    );
    log(`release diagnostic seal state for ${preset.id}: ${JSON.stringify(sealDebug)}`);
    const releaseDebug = await page.evaluate(() =>
      (globalThis as {
        __studioDynamicReleaseDebug?: Record<string, unknown> | null;
      }).__studioDynamicReleaseDebug ?? null,
    );
    log(`release diagnostic settled-clear state for ${preset.id}: ${JSON.stringify(releaseDebug)}`);
    const commitRenderDebug = await page.evaluate(() =>
      (globalThis as {
        __studioCommitRenderDebug?: Record<string, unknown> | null;
      }).__studioCommitRenderDebug ?? null,
    );
    log(`release diagnostic commit render state for ${preset.id}: ${JSON.stringify(commitRenderDebug)}`);
    const commitRouteDebug = await page.evaluate(() =>
      (globalThis as {
        __studioCommitRouteDebug?: Record<string, unknown> | null;
      }).__studioCommitRouteDebug ?? null,
    );
    log(`release diagnostic commit route state for ${preset.id}: ${JSON.stringify(commitRouteDebug)}`);
    // 실제 요소의 입력 채널(압력·속도·모델 키)이 오프라인 플랜 프로브와 다른지가
    // "계획은 풍부, 커밋 픽셀은 희미" 모순의 남은 변수다.
    try {
      const persisted = await persistedDrawElements(page);
      const lastDraw = persisted.at(-1) as Record<string, unknown> | undefined;
      if (lastDraw) {
        const {
          brushDynamics,
          brushEnginePrograms: _brushEnginePrograms,
          ...channels
        } = lastDraw;
        log(
          `release diagnostic persisted element for ${preset.id}: `
            + `${JSON.stringify({ ...channels, hasDynamics: Boolean(brushDynamics) })}`,
        );
      } else {
        log(`release diagnostic persisted element for ${preset.id}: none`);
      }
    } catch (cause) {
      log(`release diagnostic persisted element for ${preset.id}: read failed ${String(cause)}`);
    }
    // 어느 표면이 획을 들고 있(었)는지 확정하기 위해 캔버스별 메타데이터와 잉크 픽셀 수를
    // 함께 기록한다(index 만으로는 커서 캔버스와 오버레이가 구분되지 않았던 실측 교훈).
    const canvasInkCensus = await page.evaluate(() =>
      Array.from(document.querySelectorAll("canvas"), (canvas, index) => {
        let ink = -1;
        try {
          const context = canvas.getContext("2d");
          if (context && canvas.width > 4 && canvas.height > 4) {
            const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
            ink = 0;
            for (let offset = 0; offset < data.length; offset += 16) {
              if (data[offset + 3]! > 16 && data[offset]! < 200) ink += 1;
            }
          }
        } catch {
          ink = -2;
        }
        const rect = canvas.getBoundingClientRect();
        const computed = getComputedStyle(canvas);
        return {
          index,
          w: canvas.width,
          h: canvas.height,
          attrs: Array.from(canvas.attributes)
            .filter((attribute) => attribute.name.startsWith("data-"))
            .map((attribute) => `${attribute.name}=${attribute.value.slice(0, 24)}`)
            .join(" "),
          ink,
          // 화면 합성 판별: 비트맵에 잉크가 있어도 rect 0×0·display:none·opacity 0 이면
          // 스크린샷에는 절대 나타나지 않는다.
          rect: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          },
          css: `${computed.display}/${computed.visibility}/op${computed.opacity}`,
        };
      }),
    );
    log(`release diagnostic canvas census for ${preset.id}: ${JSON.stringify(canvasInkCensus)}`);
    if (process.env.TOONSPECTRUM_LONG_BRUSH_CANVAS_DUMP === "1") {
      const dump = await page.evaluate(() =>
        Array.from(document.querySelectorAll("canvas"), (canvas, index) => ({
          index,
          w: canvas.width,
          h: canvas.height,
          cls: (canvas.className ?? "").toString().slice(0, 48),
          url: canvas.toDataURL("image/png"),
        })),
      );
      const dumpDir = join(SCRATCH, `canvas-dump-${preset.id}-short-invisible`);
      mkdirSync(dumpDir, { recursive: true });
      for (const entry of dump) {
        const base64 = entry.url.split(",")[1] ?? "";
        if (!base64) continue;
        writeFileSync(
          join(dumpDir, `${String(entry.index).padStart(2, "0")}-${entry.w}x${entry.h}.png`),
          Buffer.from(base64, "base64"),
        );
      }
    }
    // 릴리스-경합(늦게 나타남)과 불가시 커밋(끝내 안 나타남)을 가르는 최종 판별:
    // 실패 프레임에서 600ms 더 기다린 뒤 같은 클립을 다시 비교한다.
    await page.waitForTimeout(600);
    const late = await page.screenshot({ animations: "disabled", clip: usedClip });
    const lateDiff = await compareScreenshotPixels(page, before, late);
    log(`release diagnostic late(+600ms) diff for ${preset.id}: ${JSON.stringify(lateDiff)}`);
    writeFileSync(join(SCRATCH, `release-diag-${preset.id}-late.png`), late);
  }
  invariant(
    transparentPaint || hasMeaningfulPixelChange(immediateDiff),
    operation === "erase"
      ? `${preset.id}: released eraser did not visibly remove baseline paint`
      : `${preset.id}: fast short stroke produced no visible pixels`,
  );
  // A deferred commit is allowed, but the release preview must settle into durable pixels
  // before its 200 ms idle window elapses instead of silently disappearing.
  await page.waitForTimeout(260);
  const after = await page.screenshot({ animations: "disabled", clip: usedClip });
  const settledDiff = await compareScreenshotPixels(page, before, after);
  const visualChanged = hasMeaningfulPixelChange(settledDiff);
  const paintedSurface = historySurface ? await historySurface.capture("painted") : null;
  // 도구 그림자가 한 프레임에서만 원고를 덮을 수 있다. 이때는 같은 좌표의 잉크 레이어를 모두 합성해 복구를 확인한다.
  const confirmedDocumentRestore = async (phase: string, screenDiff: PixelDiff) => {
    if (!historySurface || !paintedSurface) return false;
    const painted = await compareScreenshotPixels(page, historySurface.before, paintedSurface);
    const restored = await historySurface.capture(phase);
    const exact = matchesStudioBrushHistoryBaseline(historySurface.before, restored, painted);
    if (exact) log(`${preset.id}: ${phase} restored the exact document pixels despite ${screenDiff.changedPixels} changed screen pixels`);
    return exact;
  };
  // 결정성 판별용: 성공 경로에서도 정착(커밋) 시점의 캔버스 비트맵을 남긴다 — 신선한
  // 세션의 커밋 강도와 딥런 실패 프레임의 커밋 강도를 비트맵 수준에서 비교하기 위함.
  if (process.env.TOONSPECTRUM_BRUSH_VERIFY_SETTLED_DUMP === "1") {
    log(`settled diff for ${preset.id}: ${JSON.stringify(settledDiff)}`);
    const dump = await page.evaluate(() =>
      Array.from(document.querySelectorAll("canvas"), (canvas, index) => ({
        index,
        w: canvas.width,
        h: canvas.height,
        url: canvas.width > 4 ? canvas.toDataURL("image/png") : "",
      })),
    );
    const dumpDir = join(SCRATCH, `canvas-dump-${preset.id}-settled`);
    mkdirSync(dumpDir, { recursive: true });
    writeFileSync(join(dumpDir, "settled-after.png"), after);
    writeFileSync(join(dumpDir, "settled-before.png"), before);
    for (const entry of dump) {
      const base64 = entry.url.split(",")[1] ?? "";
      if (!base64) continue;
      writeFileSync(
        join(dumpDir, `${String(entry.index).padStart(2, "0")}-${entry.w}x${entry.h}.png`),
        Buffer.from(base64, "base64"),
      );
    }
  }
  invariant(
    transparentPaint || visualChanged,
    operation === "erase"
      ? `${preset.id}: erased baseline reappeared before commit`
      : `${preset.id}: released stroke disappeared before becoming durable`,
  );
  const eraseLift = operation === "erase" && emptyBefore
    ? await measureEraserLiftRatio(page, emptyBefore, before, after)
    : null;
  if (operation === "erase" && emptyBefore && DEBUG_BRUSH_VERIFIER) {
    writeFileSync(join(SCRATCH, `settled-diag-${preset.id}-after.png`), after);
    writeFileSync(join(SCRATCH, `settled-diag-${preset.id}-before.png`), before);
    writeFileSync(join(SCRATCH, `settled-diag-${preset.id}-empty.png`), emptyBefore);
  }
  if (eraseLift) {
    log(`[ERASE LIFT ${preset.id}] affectedPixels=${eraseLift.affectedPixels} ratio=${eraseLift.residualEnergyRatio}`);
    invariant(
      eraseLift.affectedPixels >= 4,
      `${preset.id}: eraser had no measurable baseline overlap`,
    );
    invariant(
      eraserLiftMatchesPreset(expectedSelection, eraseLift),
      `${preset.id}: committed eraser residual differs from opacity ${expectedSelection.defaultOpacity}: ${JSON.stringify(eraseLift)}`,
    );
  }
  // Extended catalogue ids intentionally materialize onto three stable renderer ids. A pill
  // can therefore show the requested pro-brush name while a stale dynamics snapshot still
  // paints visible pixels through the same renderer. Verify the durable identity + exact
  // normalized dynamics before history removes the isolated stroke. Core identities receive
  // the same persistence audit in the long-route matrix below.
  if (DEBUG_BRUSH_VERIFIER) {
    const state = await page.evaluate(() => {
      const root = document.querySelector('[data-studio-history-entry-count]');
      return {
        historyEntries: root?.getAttribute("data-studio-history-entry-count"),
        undoDepth: root?.getAttribute("data-studio-history-undo-depth"),
        errorText: document.querySelector('[role="alert"]')?.textContent?.trim() ?? "",
        activeMode: document.querySelector('[data-studio-draw-options="true"]')
          ?.getAttribute("data-studio-active-draw-mode"),
      };
    });
    log(`[STROKE STATE ${preset.id}] ${JSON.stringify(state)}`);
  }
  const persistedProStroke = preset.source === "pro" && operation === "paint"
    ? await waitForPersistedSingleCatalogStroke(page, expectedSelection)
    : null;
  const persistedTransparentStroke = transparentPaint
    ? await waitForPersistedSelectedOperation(page, expectedSelection, "paint", 1, false, 15_000)
    : null;
  const persistedErase = operation === "erase"
    ? await waitForPersistedSelectedOperation(
        page,
        expectedSelection,
        "erase",
        2,
        false,
      )
    : null;
  const persistedOperationMatched = operation === "erase"
    ? persistedErase?.stroke.mode === "eraser"
      && persistedErase.stroke.brush === expectedSelection.runtimeBrushId
      && persistedErase.stroke.brushCatalogId === expectedSelection.catalogId
      && persistedErase.stroke.brushCatalogName === expectedSelection.catalogName
      && persistedErase.draws[0]?.mode === "pen"
    : true;
  invariant(
    persistedOperationMatched,
    `${preset.id}: committed eraser operation did not persist after its paint baseline`,
  );
  const expectedPersistedDynamics = persistedProStroke
    ? expectedPersistedDynamicsForDefaultSelection(expectedSelection)
    : null;
  const persistedDynamicsMatched = persistedProStroke
    ? serializeStudioBrushDynamicsSettingsCanonical(persistedProStroke.brushDynamics)
      === serializeStudioBrushDynamicsSettingsCanonical(expectedPersistedDynamics)
    : null;
  invariant(
    persistedDynamicsMatched !== false,
    `${preset.id}: persisted dynamics do not match the selected catalogue profile`,
  );

  const undo = await enabledHistoryButton(page, "실행취소");
  invariant(await undo.isEnabled(), `${preset.id}: Undo control did not become enabled`);
  // Exercise the product's trusted keyboard route. Some responsive layouts render more than
  // one history control and the first DOM copy can sit underneath the document menubar.
  await page.keyboard.press("Meta+z");
  // Wait for the undo to actually SETTLE rather than for a fixed 60ms. The old constant made
  // this assertion trip on whichever brush happened to still be compositing when the clock ran
  // out — soft-glow and liner both did, on unrelated commits, at 7-10 residual pixels of Δ22
  // against a Δ20 threshold, while the diagnostic capture was visually blank paper. Polling for
  // two identical consecutive frames measures the same thing the bound below asks about, and
  // does NOT widen that bound: real residual ink still fails.
  // The fixed dock can move the stage's viewport origin during a history transition. Keep
  // the evidence region anchored to the same local canvas coordinates rather than reusing the
  // old absolute page coordinates, otherwise UI chrome movement is counted as residual ink.
  const undoClip = await reanchorEvidenceClip(page.locator(".konvajs-content").first(), stageBox, usedClip, viewport);
  await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
  let undone = await page.screenshot({ animations: "disabled", clip: undoClip });
  for (let settleAttempt = 0; settleAttempt < 12; settleAttempt += 1) {
    await page.waitForTimeout(60);
    const nextClip = await reanchorEvidenceClip(page.locator(".konvajs-content").first(), stageBox, usedClip, viewport);
    const next = await page.screenshot({ animations: "disabled", clip: nextClip });
    const settled = next.equals(undone);
    undone = next;
    // A retained-stroke history jump can look stable for the first two animation frames while
    // the canonical document surface is still inside its 200 ms deferred commit window. Do
    // not compare Canvas2D preview coverage with a pre-canonical frame; require at least 300 ms
    // and then one identical frame after that boundary.
    if (settled && settleAttempt >= 4) break;
  }
  // Konva may re-rasterize the untouched paper by a few channel values after a history jump.
  // Ignore imperceptible antialias noise while still rejecting any residual ink above Δ20.
  const undoDiff = await compareScreenshotPixelsWithinReferenceDelta(page, before, undone, after, 20);
  // Eraser Undo may cross the Canvas2D live surface → CanvasKit/WebGL document surface
  // boundary. Both consume the same causal dab plan, but round-cap edge coverage can differ by
  // a handful of antialias pixels after the destructive surface is rebuilt. Keep the ordinary
  // exact bound for paint; for erasers accept only a tiny, low-delta endpoint fringe. A real
  // un-restored erase changes hundreds of pixels at Δ100+ in this same evidence window.
  const crossSurfaceAntialiasOnly = operation === "erase"
    && undoDiff.changedPixels <= 16
    && undoDiff.maxChannelDelta <= 32;
  const undoRestoredPixels = transparentPaint
    || undoDiff.changedPixels <= 3
    || crossSurfaceAntialiasOnly
    || await confirmedDocumentRestore("undo", undoDiff);
  if (!undoRestoredPixels) {
    writeFileSync(join(SCRATCH, `studio-brush-diagnostic-${preset.id}-before.png`), before);
    writeFileSync(join(SCRATCH, `studio-brush-diagnostic-${preset.id}-stroke.png`), after);
    writeFileSync(join(SCRATCH, `studio-brush-diagnostic-${preset.id}-undo.png`), undone);
    log(`${preset.id}: settled diff ${JSON.stringify(settledDiff)}, undo diff ${JSON.stringify(undoDiff)}`);
  }
  invariant(undoRestoredPixels, `${preset.id}: Undo left perceptible stroke pixels behind`);

  const redo = await enabledHistoryButton(page, "다시실행");
  invariant(await redo.isEnabled(), `${preset.id}: Redo control did not become enabled`);
  await page.keyboard.press("Meta+Shift+z");
  await page.waitForTimeout(60);
  const redoClip = await reanchorEvidenceClip(page.locator(".konvajs-content").first(), stageBox, usedClip, viewport);
  const redone = await page.screenshot({ animations: "disabled", clip: redoClip });
  const redoDiff = await compareScreenshotPixels(page, before, redone);
  const redoRestoredStroke = transparentPaint || hasMeaningfulPixelChange(redoDiff);
  invariant(redoRestoredStroke, `${preset.id}: Redo did not restore visible stroke pixels`);

  evidence.push({
    id: preset.id,
    source: preset.source,
    operation,
    selected: true,
    visualChanged,
    transparentPaint,
    eraseLiveOperationActive,
    eraseResidualRatio: eraseLift?.residualEnergyRatio ?? null,
    eraseLift,
    undoEnabled: true,
    undoRestoredPixels,
    redoRestoredStroke,
    persistedOperationMatched,
    persistedCatalogId:
      persistedProStroke?.brushCatalogId
        ?? persistedTransparentStroke?.stroke.brushCatalogId
        ?? persistedErase?.stroke.brushCatalogId ?? null,
    persistedRuntimeBrushId:
      persistedProStroke?.brush
        ?? persistedTransparentStroke?.stroke.brush
        ?? persistedErase?.stroke.brush ?? null,
    persistedDynamicsMatched,
  });
  // Keep every catalogue entry isolated. Broad texture/pro brushes must not cover the next
  // brush's evidence lane and turn a real no-op into an apparent pixel change.
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(40);
  const cleanupClip = await reanchorEvidenceClip(page.locator(".konvajs-content").first(), stageBox, usedClip, viewport);
  await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
  const cleaned = await page.screenshot({ animations: "disabled", clip: cleanupClip });
  const cleanupDiff = await compareScreenshotPixelsWithinReferenceDelta(page, before, cleaned, after, 20);
  const cleanupCrossSurfaceAntialiasOnly = operation === "erase"
    && cleanupDiff.changedPixels <= 16
    && cleanupDiff.maxChannelDelta <= 32;
  invariant(
    cleanupDiff.changedPixels <= 3 || cleanupCrossSurfaceAntialiasOnly || await confirmedDocumentRestore("cleanup", cleanupDiff),
    `${preset.id}: post-redo cleanup left perceptible stroke pixels behind`,
  );
  // The next catalogue item may require the durable pro-brush identity to be persisted. A
  // visual Undo can finish before the debounced SQLite/OPFS autosave removes the previous draw,
  // which made the following pro brush report zero durable elements even though its stroke was
  // visibly accepted. Make the isolation boundary explicit for every operation, not only erasers.
  await waitForPersistedDrawElements(
    page,
    (draws) => operation === "erase"
      ? draws.length === 1 && draws[0]?.mode === "pen"
        && draws[0]?.id === persistedErase?.draws[0]?.id
        && isDeepStrictEqual(draws[0], persistedErase?.draws[0])
      : draws.length === 0,
    `${preset.id}: post-redo cleanup did not restore the exact operation baseline`,
  );
  if (operation === "erase") {
    invariant(emptyBefore, `${preset.id}: eraser cleanup lost its empty baseline`);
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(80);
    const fullyCleanedClip = await reanchorEvidenceClip(page.locator(".konvajs-content").first(), stageBox, usedClip, viewport);
    await waitForStudioDrawingReady(page, { dismissCollapsedWelcome: true, dismissToolHints: true });
    const fullyCleaned = await page.screenshot({ animations: "disabled", clip: fullyCleanedClip });
    const fullCleanupDiff = await compareScreenshotPixels(
      page,
      emptyBefore,
      fullyCleaned,
      20,
    );
    invariant(
      fullCleanupDiff.changedPixels <= 3,
      `${preset.id}: paint+erase cleanup left ${fullCleanupDiff.changedPixels} visible pixels`,
    );
    await waitForPersistedDrawElements(page, (draws) => draws.length === 0,
      `${preset.id}: paint+erase Undo cleanup left persisted operations`);
    await page.keyboard.press("Meta+Shift+z");
    await waitForPersistedDrawElements(page,
      (draws) => draws.length === 1 && draws[0]?.mode === "pen",
      `${preset.id}: first Redo must restore the baseline before its eraser`);
    await page.keyboard.press("Meta+Shift+z");
    await waitForPersistedDrawElements(page,
      (draws) => draws.length === 2 && draws.at(-1)?.mode === "eraser",
      `${preset.id}: second Redo must restore the eraser after its baseline`);
    await page.keyboard.press("Meta+z");
    await page.keyboard.press("Meta+z");
    await waitForPersistedDrawElements(page, (draws) => draws.length === 0,
      `${preset.id}: repeated history traversal left persisted operations`);
  }
  if (preset.id === "pencil") await verifyRetainedStrokeHatching(page, evidencePoint);
  log(
    `desktop ${index + 1}/${DESKTOP_STABILITY_CASES.length} `
      + `${preset.id}: select/${operation}/undo/redo OK`,
  );
}
