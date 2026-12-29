import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test.describe(`캐릭터 작업실 진입 · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 768, reducedMotion: "reduce" });

    test("3D 모듈을 기다리는 동안 원고 위에 도구 이름과 그림이 보인다", async ({ page }) => {
      // 개발 서버와 정적 빌드 모두 실제 모듈 응답만 잠시 보류한다.
      const { promise: waiting, resolve: release } = Promise.withResolvers<void>();
      await page.route(/\/StudioCharacterSculpt(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/u, async (route) => {
        await waiting;
        await route.continue();
      });
      const loading = page.locator('[data-studio-3d-loading-gate="true"]');
      try {
        await page.goto("/studio/character", { waitUntil: "domcontentloaded" });
        await expect(loading).toBeVisible({ timeout: 45_000 });
        await expect(loading).toHaveRole("status");
        await expect(loading).toContainText("캐릭터 작업실");
        await expect(loading).toHaveAttribute("data-route-pending", "studio-panel");
        await expect(page.locator('[data-studio-mobile-thumb-arc="true"]')).not.toBeVisible();
        await expect(page.locator("#studio-app-shell [data-studio-3d-loading-gate]")).toHaveCount(0);
        await expect.poll(() => loading.evaluate((panel) => {
          const picture = panel.querySelector("img");
          const label = panel.querySelector("span")?.getBoundingClientRect();
          if (!picture || picture.naturalWidth === 0 || !label || label.width === 0 || label.height === 0) return false;
          const top = document.elementFromPoint(label.x + label.width / 2, label.y + label.height / 2);
          return panel.contains(top) && label.left >= 0 && label.right <= innerWidth;
        })).toBe(true);
      } finally {
        release();
      }
      await expect(loading).toHaveCount(0, { timeout: 45_000 });
      await expect(page.locator('[data-studio-vrm-dialog="true"], [data-studio-character-graphics-recovery="true"]').first())
        .toBeVisible({ timeout: 45_000 });
    });
  });
}
