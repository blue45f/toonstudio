import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";

import {
  checkStageAssistantLayout, createStudioStageJourney, PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

const sets = [
  { id: "palace-pets", name: "분수대의 작은 손님들", labels: ["고양이", "코기", "젤라토"] },
  { id: "modern-cafe-creator", name: "창가 카페에서 작업하기", labels: ["카페", "노트북", "아이스"], model: "coffeehouse" },
  { id: "rooftop-afterschool-breeze", name: "옥상 방과후 고백", labels: ["벤치", "랜턴", "자판기"], model: "rooftop" },
] as const;

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 장소와 소품 묶음", () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });

    for (const set of sets) test(set.name + " 묶음을 한 번에 배치하고 복원한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/stage-set-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        const inspector = dialog.getByTestId("studio-unified-stage-inspector");
        const shelf = inspector.getByTestId("unified-stage-catalog");
        if (!await shelf.isVisible()) await activate(inspector.getByTestId("unified-inspector-stage-build"));
        const search = shelf.getByRole("searchbox", { name: "배경과 소품 검색" });
        await search.fill(set.name);
        await expect(shelf).toHaveAttribute("data-profile", /^(desktop|mobile)$/u);
        const profile = await shelf.getAttribute("data-profile");
        if (mobile) expect(profile).toBe("mobile");
        const card = shelf.getByTestId("unified-genre-bundle-" + set.id);
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeInViewport();
        await expect(card.locator("img").first()).toHaveJSProperty("naturalWidth", 480, { timeout: PREPARE });
        await page.screenshot({ path: info.outputPath("set-choice.png") });
        const dimensions = await card.evaluate(button => {
          const rect = button.getBoundingClientRect();
          return { width: rect.width, height: rect.height, overflow: document.documentElement.scrollWidth - innerWidth,
            clipped: button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1 };
        });
        expect(dimensions.width).toBeGreaterThanOrEqual(44);
        expect(dimensions.height).toBeGreaterThanOrEqual(44);
        expect(dimensions.overflow).toBeLessThanOrEqual(0);
        expect(dimensions.clipped).toBe(false);
        const files = new Set<string>();
        page.on("response", response => {
          const { pathname } = new URL(response.url());
          if (response.ok() && pathname.endsWith(".glb")) files.add(pathname);
        });
        await activate(card);
        const notice = inspector.getByTestId("unified-stage-inspector-notice");
        await expect(notice).toContainText("추가한 모델 4개", { timeout: PREPARE });
        await expect(card).toContainText("모두 배치됨");
        if ("model" in set) {
          expect([...files].filter(url => url.includes("/" + set.model + "-"))).toEqual([
            "/assets/3d/webtoon-scenes/" + set.model + "-" + profile + ".glb",
          ]);
        }
        await activate(card);
        await expect(notice).toContainText("이 묶음의 소재가 모두 있어요.");
        const include = shelf.getByText("묶음에 이미 있는 소재도 추가", { exact: true });
        await activate(include);
        await expect(card).not.toContainText("모두 배치됨");
        await activate(include);
        await expect(card).toContainText("모두 배치됨");
        await activate(dialog.getByRole("button", { name: mobile ? "간편" : "장면 도우미", exact: true }));
        await waitForStageAssistant(dialog, activate);
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        const options = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" }).locator("option:enabled");
        await expect(options).toHaveCount(4);
        const entries = await options.allTextContents();
        for (const label of set.labels) expect(entries.some(name => name.includes(label)), entries.join(" · ")).toBe(true);
        await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
        await expect(assistant).not.toHaveAttribute("data-assistant-has-scene", "true");
        await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
        await expect(options).toHaveText(entries, { timeout: PREPARE });
        await renderedStageSample(assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first());
        await checkStageAssistantLayout(page, info, "set-restored");
        await page.screenshot({ path: info.outputPath("set-restored.png") });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
