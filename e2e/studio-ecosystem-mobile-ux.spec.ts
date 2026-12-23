import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 375, height: 812 } });

test.describe("ToonStudio 신규 에코시스템 모바일(375px) UI/UX 검증", () => {
  test("/community/cafes 에서 가로 넘침이 없고 카페 허브 CTA가 44px 이상이다", async ({ page }) => {
    await page.goto("/community/cafes");
    // 작업실·프로젝트 카페 허브는 접혀 있다.
    await page.locator("summary").filter({ hasText: "작업실·프로젝트별 카페 허브 펼치기" }).press("Enter");
    const hub = page.getByRole("region", { name: "작품·팀·스튜디오·프로젝트별 카페 허브" });
    await expect(hub).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const submitBox = await hub.getByRole("button", { name: "게시하기" }).boundingBox();
    expect(submitBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test("/collaborate 에서 구인 광장·RBAC 패널이 가로 넘침 없이 44px 터치 타겟을 충족한다", async ({ page }) => {
    await page.goto("/collaborate");
    // 권한 패널은 협업 도구에 접혀 있고, 광장은 같은 화면의 다른 보기다.
    await page.locator("summary").filter({ hasText: "역할별 권한" }).press("Enter");
    const rbac = page.getByRole("region", { name: "역할별 권한", exact: true });
    await expect(rbac).toBeVisible();
    const roleSelectBox = await rbac.getByRole("combobox", { name: "역할 선택" }).boundingBox();
    expect(roleSelectBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )).toBeLessThanOrEqual(1);

    await page.locator("#collab-view-switch").getByRole("button").click();
    await page.getByRole("button", { name: "구인 광장", exact: true }).click();
    const plaza = page.getByRole("region", { name: "구인 광장", exact: true });
    await expect(plaza).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const createPartyBox = await plaza.getByRole("button", { name: "모집 올리기", exact: true }).boundingBox();
    expect(createPartyBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test("/studio/engines 에서 MCP·CLI 브릿지가 375px에서 가로 넘침 없이 표시된다", async ({ page }) => {
    await page.goto("/studio/engines");
    await page.locator("summary").filter({ hasText: "명령으로 연결" }).press("Enter");
    const bridge = page.getByRole("region", { name: "ToonStudio MCP 및 CLI 통합 제어 브릿지" });
    await expect(bridge).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("/studio/mcp 연동 안내 페이지가 375px에서 가로 넘침 없이 44px 터치 타겟을 충족한다", async ({ page }) => {
    await page.goto("/studio/mcp");
    await expect(page.getByRole("heading", { level: 1, name: "MCP 연동", exact: true })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await page.getByRole("button", { name: "연결하기", exact: true }).click();
    const copyBtnBox = await page.getByRole("button", { name: "설정 복사" }).boundingBox();
    expect(copyBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});
