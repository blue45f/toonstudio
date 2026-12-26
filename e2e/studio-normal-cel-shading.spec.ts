import { expect, test } from "@playwright/test";

import {
  activateDrawingControl, drawingHistory, drawingNativePng, importDrawingImage,
} from "./helpers/studio-ai-drawing-layer-ui";
import { historyDepth } from "./helpers/studio-auto-color-workflow";
import { openDrawingEditor } from "./helpers/studio-canvas-entry";
import {
  attachNormalPng, closeNormalRefinementSurface, installNormalRefinementEnvironment, normalRefinementBackup,
  NORMAL_RESTORED, openRefinementLighting,
} from "./helpers/studio-depth-normal-refinement";
import {
  applyCelLighting, auditCelControls, CEL_IMAGE_SIZE, compareCelPixels, createCelImages, openCelAdjustments,
  prepareCelLighting, readCelOutput, reopenCelProject, setCelEnabled, waitCelPreview,
} from "./helpers/studio-normal-cel-shading";
import { expectNoShadingHorizontalOverflow } from "./helpers/studio-shading-accessibility";

/** 실제 RGB 노멀·로컬 조명·PNG·정본 JSON을 사용한다. AI나 테스트 전용 상태 주입을 쓰지 않는다. */
for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width < 768;
  test.describe(width + "px 선택형 셀 명암", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

    test("기본 PNG 보존·원자 프리셋·실행 취소와 저장 복원을 실제 출력으로 검증한다", async ({ page }, info) => {
      // 터치에서는 원고 백업마다 작업 패널을 열고 닫으며, 저장 원고를 다시 열어 같은 픽셀까지 확인한다.
      test.setTimeout(mobile ? 420_000 : 360_000);
      // Native PNG credentials embed the export time. Compare complete bytes
      // under the same clock without freezing timers or dropping provenance.
      await page.clock.setFixedTime(new Date("2026-12-09T12:00:00.000Z"));
      const environment = await installNormalRefinementEnvironment(page);
      environment.release();
      try {
        await openDrawingEditor(page);
        const fixture = await createCelImages(page);
        await importDrawingImage(page, fixture.source, "cel-source.png", 1);
        const baseline = await normalRefinementBackup(page, info, "cel-original.json");
        expect(baseline.elements).toHaveLength(1);
        const target = baseline.elements[0];
        if (!target || target.type !== "image" || typeof target.id !== "string" || typeof target.src !== "string") {
          throw new Error("가져온 실제 이미지 원본이 없습니다.");
        }
        const id = target.id, originalSrc = target.src, depth = await historyDepth(page);
        expect(target.normalLighting).toBeUndefined();
        const evidence: Array<Record<string, unknown>> = [];
        let legacyNative: string | null = null, legacyPreview: string | null = null;

        // 두 번 모두 원본 문서에서 시작한다. 첫 출력에는 cel 자체가 없고 두 번째는 명시적으로 꺼져 있다.
        for (const variant of ["legacy-default", "cel-disabled"] as const) {
          const prepared = await prepareCelLighting(page, id, fixture.normal);
          await expect(prepared.panel.getByRole("checkbox", { name: "셀 명암 사용", exact: true })).not.toBeChecked();
          if (legacyPreview === null) legacyPreview = prepared.preview;
          else expect(prepared.preview).toBe(legacyPreview);
          if (variant === "cel-disabled") {
            await setCelEnabled(prepared.panel, true);
            await waitCelPreview(prepared.panel, { differentFrom: prepared.preview });
            await setCelEnabled(prepared.panel, false);
            expect(await waitCelPreview(prepared.panel, { equalTo: prepared.preview })).toBe(legacyPreview);
          }
          expect(await historyDepth(page)).toBe(depth);
          await applyCelLighting(page, prepared.panel, depth);
          const committed = await normalRefinementBackup(page, info, variant + ".json");
          expect(committed.elements).toHaveLength(baseline.elements.length + 3);
          const output = readCelOutput(committed, id, originalSrc);
          expect(output.normalSrc).toBe(fixture.normal);
          if (variant === "legacy-default") expect(output.cel).toBeNull();
          else expect(output.cel?.enabled).toBe(false);
          const native = await drawingNativePng(page, info, id, variant + ".png");
          const exported = await compareCelPixels(page, originalSrc, output.bakedSrc, native);
          expect(exported).toMatchObject({ ...CEL_IMAGE_SIZE, changedInside: 0, changedOutside: 0, alphaErrors: 0 });
          expect(exported.opaque).toBeGreaterThan(0); expect(exported.transparent).toBeGreaterThan(0);
          if (legacyNative === null) legacyNative = native;
          else expect(native, "셀 스타일을 껐을 때 내려받은 PNG 바이트도 기존 출력과 같아야 합니다.").toBe(legacyNative);
          evidence.push({ variant, ...exported, settings: output.settings });
          await drawingHistory(page, "undo");
          await expect.poll(() => historyDepth(page)).toBe(depth);
          expect((await normalRefinementBackup(page, info, variant + "-undo.json")).elements).toEqual(baseline.elements);
        }
        if (legacyNative === null) throw new Error("기본 PNG 검증 결과가 없습니다.");

        const prepared = await prepareCelLighting(page, id, fixture.normal);
        await setCelEnabled(prepared.panel, true);
        const enabledPreview = await waitCelPreview(prepared.panel, { differentFrom: prepared.preview });
        const controls = await openCelAdjustments(prepared.panel);
        const gamma = controls.getByRole("slider", { name: "명암 곡선", exact: true });
        // 브라우저의 실제 range 키보드 동작을 사용한다. 입력 값을 DOM에서 강제로 설정하지 않는다.
        await gamma.press("End"); await expect(gamma).toHaveValue("4");
        const beforePreset = await waitCelPreview(prepared.panel, { differentFrom: enabledPreview });
        await activateDrawingControl(controls.getByRole("button", { name: "셀 명암 · 왼쪽 아래", exact: true }));
        await expect(prepared.panel.getByRole("combobox", { name: "광원 종류", exact: true })).toHaveValue("point");
        await expect(prepared.panel.getByLabel("주변광 세기", { exact: true })).toHaveValue("0.3");
        await expect(gamma).toHaveValue("1");
        const celPreview = await waitCelPreview(prepared.panel, { differentFrom: beforePreset });
        expect(await historyDepth(page)).toBe(depth);

        // 조명 설정 실행 취소 한 번으로 프리셋의 광원·주변광·톤 전체가 돌아와야 한다.
        await activateDrawingControl(prepared.panel.getByRole("button", { name: "조명 설정 실행 취소", exact: true }));
        await expect(prepared.panel.getByRole("combobox", { name: "광원 종류", exact: true })).toHaveValue("directional");
        await expect(prepared.panel.getByLabel("주변광 세기", { exact: true })).toHaveValue("0.35");
        await expect(gamma).toHaveValue("4");
        expect(await waitCelPreview(prepared.panel, { equalTo: beforePreset })).toBe(beforePreset);
        await activateDrawingControl(prepared.panel.getByRole("button", { name: "조명 설정 다시 실행", exact: true }));
        await expect(prepared.panel.getByRole("combobox", { name: "광원 종류", exact: true })).toHaveValue("point");
        await expect(gamma).toHaveValue("1");
        expect(await waitCelPreview(prepared.panel, { equalTo: celPreview })).toBe(celPreview);
        expect(await historyDepth(page)).toBe(depth);
        await auditCelControls(page, prepared.panel, info);
        await attachNormalPng(info, "cel-preset-preview", celPreview);

        await applyCelLighting(page, prepared.panel, depth);
        const saved = await normalRefinementBackup(page, info, "cel-saved-project.json");
        expect(saved.elements).toHaveLength(baseline.elements.length + 3);
        const output = readCelOutput(saved, id, originalSrc);
        expect(output.settings).toMatchObject({ ambient: 0.3, convention: "opengl", lights: [{ kind: "point" }] });
        expect(output.cel).toMatchObject({ enabled: true, gamma: 1, mix: 1 });
        expect(output.normalSrc).toBe(fixture.normal);
        const native = await drawingNativePng(page, info, id, "cel-preset.png");
        const facts = await compareCelPixels(page, originalSrc, legacyNative, native);
        expect(facts).toMatchObject({ ...CEL_IMAGE_SIZE, changedOutside: 0, alphaErrors: 0 });
        expect(facts.changedInside).toBeGreaterThan(0); expect(facts.resultSha).not.toBe(facts.baselineSha);
        expect(await compareCelPixels(page, originalSrc, output.bakedSrc, native))
          .toMatchObject({ ...CEL_IMAGE_SIZE, changedInside: 0, changedOutside: 0, alphaErrors: 0 });
        evidence.push({ variant: "cel-preset", ...facts, settings: output.settings });

        await drawingHistory(page, "undo");
        await expect.poll(() => historyDepth(page)).toBe(depth);
        expect((await normalRefinementBackup(page, info, "cel-document-undo.json")).elements).toEqual(baseline.elements);
        await drawingHistory(page, "redo");
        await expect.poll(() => historyDepth(page)).toBe(depth + 1);
        expect((await normalRefinementBackup(page, info, "cel-document-redo.json")).elements).toEqual(saved.elements);
        expect(await drawingNativePng(page, info, id, "cel-redone.png")).toBe(native);

        // 메모리의 미리보기만 확인하지 않고, 내려받은 JSON을 원본 상태로 되돌린 문서에 다시 연다.
        await drawingHistory(page, "undo");
        await expect.poll(() => historyDepth(page)).toBe(depth);
        await reopenCelProject(page, info, "cel-saved-project.json", saved.page);
        const reopened = await normalRefinementBackup(page, info, "cel-reopened-project.json");
        expect(reopened.elements).toEqual(saved.elements);
        expect(readCelOutput(reopened, id, originalSrc).settings).toEqual(output.settings);
        expect(await drawingNativePng(page, info, id, "cel-reopened.png")).toBe(native);
        // 바로 앞 원본 PNG 내보내기에서 선택한 같은 이미지의 조명 설정을 연다.
        const restoredPanel = await openRefinementLighting(page);
        await expect(restoredPanel.getByText(NORMAL_RESTORED, { exact: true })).toBeVisible();
        await expect(restoredPanel.getByRole("checkbox", { name: "셀 명암 사용", exact: true })).toBeChecked();
        await expect(restoredPanel.getByRole("combobox", { name: "광원 종류", exact: true })).toHaveValue("point");
        expect(await waitCelPreview(restoredPanel, { equalTo: celPreview })).toBe(celPreview);
        await expectNoShadingHorizontalOverflow(page);
        await closeNormalRefinementSurface(page);
        await info.attach("cel-lighting-png-history-save", { body: JSON.stringify({ viewport: { width, height },
          isMobile: mobile, hasTouch: mobile, sourceId: id, originalHistoryDepth: depth, evidence }), contentType: "application/json" });
      } finally {
        environment.release(); await environment.audit(info);
      }
    });
  });
}
