import { expect, test } from "@playwright/test";

test.describe("ToonStudio 신규 에코시스템 기능 E2E", () => {
  test("/community/cafes 에서 작품·팀·스튜디오·프로젝트별 카페 허브가 동작한다", async ({ page }) => {
    await page.goto("/community/cafes");
    // 허브는 카페 목록 아래 접힌 줄에 있다. 펼치기 전에는 싣지 않는다.
    await page.getByText("작업실·프로젝트별 카페 허브 펼치기", { exact: true }).click();
    const hub = page.getByRole("region", { name: "작품·팀·스튜디오·프로젝트별 카페 허브" });
    await expect(hub).toBeVisible();

    const studioScope = hub.getByRole("group", { name: "카페 단위 선택" }).getByRole("button", { name: "스튜디오별 카페" });
    await studioScope.click();
    await expect(studioScope).toHaveAttribute("aria-pressed", "true");
    await hub.getByPlaceholder("게시글 제목을 입력하세요").fill("E2E 스튜디오 공지");
    await hub
      .getByPlaceholder("원고 피드백, 레퍼런스, 공지 내용을 작성하고 이미지를 첨부해 보세요")
      .fill("이미지 첨부 및 스코프 카페 테스트");
    await hub.getByRole("button", { name: "게시하기" }).click();
    await expect(hub.getByText("E2E 스튜디오 공지")).toBeVisible();
  });

  test("/collaborate 에서 구인 광장 모집 올리기와 RBAC 역할 변경이 동작한다", async ({ page }) => {
    await page.goto("/collaborate");
    // 권한 패널은 접힌 줄로 펼치고, 구인 광장은 같은 목록의 줄에서 광장 보기로 옮겨 간다.
    await page.getByTestId("collab-suite-jump-security-rbac").click();
    const rbac = page.getByRole("region", { name: "역할별 권한", exact: true });
    await expect(rbac).toBeVisible();
    const role = rbac.getByRole("combobox", { name: "역할 선택" });
    await expect(role).toHaveValue("line_assistant");
    await role.selectOption("main_author");
    await expect(role).toHaveValue("main_author");
    await expect(rbac.getByRole("listitem").filter({ hasText: "역할 변경: 선화 어시스턴트 → 메인 작가" })).toBeVisible();

    const plazaRow = page.getByTestId("collab-suite-jump-recruitment-plaza");
    await plazaRow.click();
    await expect(page).toHaveURL(/[?&]view=plaza/u);
    await expect(plazaRow).toHaveAttribute("aria-current", "true");
    const plaza = page.getByRole("region", { name: "구인 광장", exact: true });
    await expect(plaza).toBeVisible();

    const posts = plaza.getByRole("tabpanel", { name: "모집" });
    await posts.getByRole("button", { name: "모집 올리기", exact: true }).click();
    await posts.getByRole("textbox", { name: "제목" }).fill("E2E 로판 원고 모집");
    await posts.getByRole("searchbox", { name: "직군 찾기" }).fill("선화");
    const job = posts.getByRole("radiogroup", { name: "찾은 직군" }).getByRole("radio").first();
    await job.click();
    await expect(job).toBeChecked();
    await posts.locator('form[data-plaza-composer] button[type="submit"]').click();
    // 손님이 올린 모집은 서버에 올라간 척하지 않고 나만 보는 초안으로 남으며, 로그인해 올릴 길을 준다.
    const row = posts.getByRole("listitem").filter({ hasText: "E2E 로판 원고 모집" });
    await expect(row).toBeVisible();
    await expect(row.getByText("초안 · 나만 보여요")).toBeVisible();
    await expect(row.getByRole("button", { name: "로그인하고 올리기" })).toBeVisible();
  });

  test("/studio/mcp 에서 MCP·CLI 연동 안내 페이지와 브라우저 즉시 실행 테스트가 동작한다", async ({ page }) => {
    await page.goto("/studio/mcp");
    await expect(page.getByRole("heading", { level: 1, name: "MCP 연동" })).toBeVisible();

    // 설정과 명령 시험은 접혀 있다. 머리의 연결하기와 접힌 줄로 연다.
    await page.getByRole("button", { name: "연결하기" }).click();
    await page.getByRole("tab", { name: "터미널 CLI" }).click();
    await page.getByText("설정 내용", { exact: true }).click();
    await expect(page.getByText(/pnpm run studio:cli -- draw-demo/u)).toBeVisible();

    await page.getByText("명령 시험", { exact: true }).click();
    await page.getByRole("button", { name: "브라우저 즉시 실행 테스트" }).click();
    await expect(page.getByRole("status").filter({ hasText: /"ok": true/u })).toBeVisible();
  });
});
