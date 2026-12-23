import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import type {
  SupportConversationDetail,
  SupportMessageRole,
} from "@toonstudio/contracts/customer-support";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "검증용 관리자",
  email: "support-qa@example.test",
  image: null,
  role: "admin",
};
const CONVERSATION_ID = "22222222-2222-4222-8222-222222222222";
const SUBJECT = "브러시 저장 문의";
const DATE = "2026-10-30T00:00:00.000Z";
const DESK = "section[aria-labelledby='customer-support-title']";
const isApi = (url: URL) => url.pathname.startsWith("/api/");

// 실제 로그인·상담 서버를 대신하는 HTTP 경계 fixture다. 등록하지 않은 조회에는 장애로 답한다.
async function mockSupportDesk(page: Page) {
  const detail: SupportConversationDetail = {
    conversation: { id: CONVERSATION_ID, subject: SUBJECT, status: "waiting", createdAt: DATE, updatedAt: DATE },
    messages: [],
  };
  const state = { denyAdmin: false };
  const append = (role: SupportMessageRole, content: string) => {
    detail.messages.push({ id: randomUUID(), conversationId: CONVERSATION_ID, role, content, createdAt: DATE });
  };
  append("user", "저장 문제를 확인해 주세요.");
  for (let index = 0; index < 8; index += 1) append("user", `추가 확인 요청 ${index + 1}`);
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  await page.route(isApi, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const conversations = "/api/admin/support/conversations";
    if (path === "/api/auth/session") return route.fulfill({ json: { authenticated: true, user: USER } });
    if (path === "/api/admin/me") return route.fulfill({ json: USER });
    if (path === conversations) {
      return state.denyAdmin
        ? route.fulfill({ status: 403, json: { message: "검증용 권한 해제" } })
        : route.fulfill({ json: { items: [detail.conversation], total: 1 } });
    }
    if (path === `${conversations}/${CONVERSATION_ID}`) return route.fulfill({ json: detail });
    if (path === `${conversations}/${CONVERSATION_ID}/messages`) {
      append("admin", (request.postDataJSON() as { content: string }).content);
      detail.conversation.status = "open";
      return route.fulfill({ json: detail });
    }
    if (path === "/api/admin/business-inquiries" || path.includes("business-verifications")) {
      return route.fulfill({ json: { items: [], total: 0 } });
    }
    return route.fulfill({ status: 503, json: { message: "로컬 고객상담 브라우저 검증" } });
  });
  return state;
}

/** 관리자 앱은 기기의 밝기·고대비 설정을 따른다. 네 가지 모두에서 심각한 접근성 문제가 없어야 한다. */
async function expectAccessibleDesk(page: Page) {
  for (const media of [
    { colorScheme: "light", contrast: "no-preference" },
    { colorScheme: "dark", contrast: "no-preference" },
    { colorScheme: "light", contrast: "more" },
    { colorScheme: "dark", contrast: "more" },
  ] as const) {
    await page.emulateMedia({ ...media, reducedMotion: "reduce" });
    const result = await new AxeBuilder({ page }).include(DESK)
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(result.violations
      .filter(({ impact }) => impact === "serious" || impact === "critical")
      .map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })),
    JSON.stringify(media)).toEqual([]);
  }
}

test("관리자가 답변하고 권한이 해제되면 비공개 대화를 지운다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = await mockSupportDesk(page);
  await page.goto("/admin/growth/inquiries/", { waitUntil: "domcontentloaded" });
  const desk = page.locator(DESK);
  const reply = desk.getByLabel("상담원 답변", { exact: true });
  await desk.getByRole("button", { name: new RegExp(SUBJECT, "u") }).click();
  await expect(desk.getByRole("log")).toContainText("저장 문제를 확인해 주세요.");
  await reply.fill("문의하신 저장 문제를 확인했습니다.");
  await desk.getByRole("button", { name: "답변 보내기", exact: true }).click();
  await expect(desk.getByRole("log")).toContainText("문의하신 저장 문제를 확인했습니다.");
  await reply.fill("접근성 확인을 위한 작성 중 초안");
  await expectAccessibleDesk(page);

  state.denyAdmin = true;
  await desk.getByRole("button", { name: "고객 상담 새로고침", exact: true }).click();
  await expect(desk.getByRole("alert")).toContainText(/관리자 권한을 확인할 수 없(?:습니다|어요)/u);
  await expect(desk.getByRole("log")).toHaveCount(0);
  await expect(reply).toHaveCount(0);
});
