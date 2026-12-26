import { expect, test } from "@playwright/test";

import {
  activateDrawingControl, drawingHistory, importDrawingImage, selectDrawingImage,
} from "./helpers/studio-ai-drawing-layer-ui";
import { historyDepth } from "./helpers/studio-auto-color-workflow";
import { openDrawingEditor } from "./helpers/studio-canvas-entry";
import {
  assertCancelledNormalRefinement, attachNormalPng, auditNormalRefinementControls,
  compareNormalPng, createNormalRefinementSource, installNormalRefinementEnvironment, normalRefinementBackup,
  normalRefinementOutput, NORMAL_RECEIVED, NORMAL_REFINEMENT_SIZE, NORMAL_RESTORED, openNormalRefinement,
  openRefinementLighting, setNormalRefinement, transferNormalRefinement,
} from "./helpers/studio-depth-normal-refinement";

/** 기존 실루엣→실제 RGB 전송·조명 워커·정본 저장 경로를 데스크톱/실제 터치 뷰포트에서 검증한다. */
for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width < 768;
  test.describe(width + "px 노멀 정면·디테일 보정", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

    test("PNG 옵션 차이·기본 바이트 복원·늦은 취소·한 번의 실행 취소와 다시 실행", async ({ page }, info) => {
      // 터치에서는 네 조합을 각각 합성·저장·복원할 때마다 원고 메뉴와 시트를 다시 연다.
      test.setTimeout(mobile ? 420_000 : 300_000);
      const environment = await installNormalRefinementEnvironment(page);
      try {
        await openDrawingEditor(page);
        const input = await createNormalRefinementSource(page);
        await importDrawingImage(page, input, "normal-refinement-source.png", 1);
        const baseline = await normalRefinementBackup(page, info, "normal-original-document.json");
        expect(baseline.elements).toHaveLength(1);
        const target = baseline.elements[0];
        if (!target || target.type !== "image" || typeof target.id !== "string" || typeof target.src !== "string") {
          throw new Error("실제 가져온 원본 이미지가 없습니다.");
        }
        const targetId = target.id, originalSrc = target.src, depth = await historyDepth(page);
        expect(target.normalLighting).toBeUndefined(); expect(target.normalLightingAttachment).toBeUndefined();
        await attachNormalPng(info, "normal-original-input", originalSrc);

        const initialPanel = await openNormalRefinement(page);
        for (const name of ["노멀 정면 보정", "노멀 디테일 강조"]) {
          await expect(initialPanel.getByRole("checkbox", { name, exact: true })).not.toBeChecked();
        }
        await setNormalRefinement(initialPanel, true, true);
        await auditNormalRefinementControls(page, initialPanel, info);

        // 최초 실제 모듈 요청이 멈춘 상태에서 UI로 취소한 뒤, 같은 JS 응답을 그대로 도착시킨다.
        environment.holdNextModule();
        await activateDrawingControl(initialPanel.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용", exact: true }));
        await environment.waitHeld();
        await expect(initialPanel.getByRole("button", { name: "RGB 노멀맵을 만드는 중…", exact: true })).toBeDisabled();
        await expect(initialPanel.getByRole("checkbox", { name: "노멀 정면 보정", exact: true })).toBeDisabled();
        await activateDrawingControl(initialPanel.getByRole("button", { name: "노멀맵 만들기 취소", exact: true }));
        await expect(initialPanel.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용", exact: true })).toBeEnabled();
        const lateModuleFinished = page.waitForEvent("requestfinished", {
          predicate: request => environment.heldUrls.includes(request.url()), timeout: 30_000,
        });
        environment.release();
        await lateModuleFinished; await environment.waitSettled();
        await assertCancelledNormalRefinement(page, depth);
        const cancelled = await normalRefinementBackup(page, info, "normal-cancelled-document.json");
        expect(cancelled.elements).toEqual(baseline.elements);
        expect(cancelled.page.id).toBe(baseline.page.id);

        let originalNormal: string | null = null, originalBaked: string | null = null, calibratedNormal: string | null = null;
        const evidence: Array<Record<string, unknown>> = [];
        // 매번 같은 원고로 되돌린다. 이전 합성의 광원·PNG·참조를 다음 결과의 입력으로 쓰지 않는다.
        const variants = [
          { name: "default-off", calibration: false, detail: false },
          { name: "calibration-only", calibration: true, detail: false },
          { name: "detail-only", calibration: false, detail: true },
          { name: "restored-off", calibration: false, detail: false },
        ] as const;
        for (const variant of variants) {
          // 가져온 단일 레이어는 취소 후에도 선택돼 있다. 합성을 되돌렸을 때만 다시 선택한다.
          if (variant.name !== "default-off") await selectDrawingImage(page, targetId);
          const panel = await openNormalRefinement(page);
          if (variant.name === "restored-off") {
            // 같은 마운트에서 두 옵션을 실제로 켰다가 꺼야 잔여 상태의 혼입을 검출할 수 있다.
            await setNormalRefinement(panel, true, true);
          }
          await setNormalRefinement(panel, variant.calibration, variant.detail);
          expect(await historyDepth(page)).toBe(depth);
          const transferred = await transferNormalRefinement(page, panel);
          await expect(transferred.panel.getByText(NORMAL_RECEIVED, { exact: true })).toBeVisible();
          expect(await historyDepth(page)).toBe(depth);
          await attachNormalPng(info, variant.name + "-lighting-preview", transferred.preview);
          if (variant.name === "detail-only") {
            await transferred.panel.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true }).scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath("normal-refinement-lighting-preview.png") });
          }

          await activateDrawingControl(transferred.panel.getByRole("button", { name: "원본 보존 합성", exact: true }));
          await expect.poll(() => historyDepth(page), { timeout: 30_000 }).toBe(depth + 1);
          await expect(page.getByText(NORMAL_RESTORED, { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
          const committed = await normalRefinementBackup(page, info, variant.name + "-committed.json");
          expect(committed.page.id).toBe(baseline.page.id);
          // 원본 보존 합성은 원고 한 장에 원본 백업·원본 참조·노멀 참조를 한 번에 추가한다.
          expect(committed.elements).toHaveLength(baseline.elements.length + 3);
          const output = normalRefinementOutput(committed, targetId, originalSrc);
          await attachNormalPng(info, variant.name + "-normal", output.normalSrc);
          await attachNormalPng(info, variant.name + "-baked", output.bakedSrc);
          if (originalNormal === null) { originalNormal = output.normalSrc; originalBaked = output.bakedSrc; }
          const facts = await compareNormalPng(page, originalSrc, originalNormal, output.normalSrc);
          expect({ width: facts.width, height: facts.height }).toEqual(NORMAL_REFINEMENT_SIZE);
          expect(facts.inside).toBeGreaterThan(0); expect(facts.alphaErrors).toBe(0); expect(facts.changedOutside).toBe(0);
          if (variant.calibration || variant.detail) {
            expect(facts.changedInside, "UI 옵션이 실제 원본 범위의 RGB 노멀 바이트를 바꿔야 합니다.").toBeGreaterThan(0);
            expect(facts.resultSha).not.toBe(facts.baselineSha);
          }
          if (variant.calibration) {
            // 작은 양자화 오차보다 큰 평균 기울기를 가진 입력인지 결과 PNG 자체로 먼저 확인한다.
            expect(facts.baselineTilt, "정면 보정을 판별할 기울기가 있는 입력이어야 합니다.").toBeGreaterThan(0.01);
            expect(facts.resultTilt).toBeLessThan(facts.baselineTilt);
            calibratedNormal = output.normalSrc;
          }
          if (variant.detail) {
            expect(calibratedNormal).not.toBeNull(); expect(output.normalSrc).not.toBe(calibratedNormal);
          }
          if (variant.name === "restored-off") {
            expect(output.normalSrc).toBe(originalNormal); expect(output.bakedSrc).toBe(originalBaked);
            expect(facts.changedInside).toBe(0); expect(facts.resultSha).toBe(facts.baselineSha);
          }
          evidence.push({ variant, ...facts, document: output.document, historyDepth: await historyDepth(page) });

          await drawingHistory(page, "undo");
          await expect.poll(() => historyDepth(page)).toBe(depth);
          const undone = await normalRefinementBackup(page, info, variant.name + "-undone.json");
          expect(undone.elements).toEqual(baseline.elements);
          if (variant.name === "restored-off") {
            await drawingHistory(page, "redo");
            await expect.poll(() => historyDepth(page)).toBe(depth + 1);
            const redone = await normalRefinementBackup(page, info, "normal-redone-document.json");
            expect(redone.elements).toEqual(committed.elements);
            const restored = normalRefinementOutput(redone, targetId, originalSrc);
            expect(restored.normalSrc).toBe(output.normalSrc); expect(restored.bakedSrc).toBe(output.bakedSrc);
            await selectDrawingImage(page, targetId);
            const lighting = await openRefinementLighting(page);
            await expect(lighting.getByText(NORMAL_RESTORED, { exact: true })).toBeVisible();
            await expect(lighting.getByRole("button", { name: "노멀맵 해제 · 평면 사용", exact: true })).toBeVisible();
          }
        }
        await info.attach("normal-refinement-png-history", {
          body: JSON.stringify({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
            originalHistoryDepth: depth, sourceId: targetId, evidence }), contentType: "application/json",
        });
      } finally {
        environment.release();
        await environment.audit(info);
      }
    });
  });
}
