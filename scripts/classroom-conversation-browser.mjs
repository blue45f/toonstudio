#!/usr/bin/env node
/** 실제 교실 UI·CSS·auth store의 Chrome 검증. 네트워크만 명시적 loopback fixture이며 운영 API/DB 증거가 아니다. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createServer } from "vite";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requestedProfile = process.env.CLASSROOM_CONVERSATION_BROWSER_PROFILE?.trim() || "";
const requestedTheme = process.env.CLASSROOM_CONVERSATION_BROWSER_THEME?.trim() || "";
const filtered = Boolean(requestedProfile || requestedTheme);
const outputProfile = ["desktop", "mobile"].includes(requestedProfile) ? requestedProfile : "all";
const outputTheme = ["light", "dark", "contrast"].includes(requestedTheme) ? requestedTheme : "all";
const output = resolve(process.env.CLASSROOM_CONVERSATION_BROWSER_OUTPUT || join(root, "artifacts/classroom-conversation-browser",
  filtered ? `debug-${outputProfile}-${outputTheme}` : ""));
const entry = "/__classroom-conversation-browser";
const collection = "/api/education/classes/browser-classroom/conversations";
const inviteCollection = "/api/education/classes/browser-classroom/invites";
const sampleCodes = ["ABCDEFGH2345", "JKLMNPQR6789"];
const actors = { student: "browser-student", teacher: "browser-teacher", "other-student": "browser-other-student" };
const actorLabels = { student: "학생 계정", teacher: "교사 계정", "other-student": "다른 학생 계정" };
const allProfiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .flatMap((profile) => ["light", "dark", "contrast"].map((theme) => ({ ...profile, theme })));
const profiles = allProfiles.filter((profile) => (!requestedProfile || profile.name === requestedProfile) && (!requestedTheme || profile.theme === requestedTheme));
const report = {
  scope: "실제 EducationConversationShareDialog·Section·ReviewPanel·SentencePractice·StudentInviteManager, 제품 CSS, auth store의 DEV Chrome 검증",
  apiEvidence: "명시적 loopback fixture API/HttpOnly fixture 쿠키. 실제 PostgreSQL·운영 API 권한 검증은 별도이며 이 보고서가 대체하지 않는다.",
  sourceHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workingTreeDirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()),
  selection: { mode: filtered ? "filtered-debug" : "full-matrix", profile: requestedProfile || "all", theme: requestedTheme || "all", selectedCount: profiles.length, fullCount: allProfiles.length },
  startedAt: new Date().toISOString(), aiRequestsExecuted: 0, profiles: [], errors: [], serverErrors: [],
};
let server;
let browser;
let origin = "";
let fixture = freshFixture();
const log = (message) => console.log(`[classroom-browser] ${message}`);

function freshFixture() { return { rows: new Map(), invites: [], removed: false, requests: [], holdNextShare: false, pending: null }; }
function actorOf(request) {
  const cookie = /(?:^|;\s*)classroom-browser-fixture=([^;]+)/u.exec(request.headers.cookie ?? "");
  return cookie && Object.hasOwn(actors, cookie[1]) ? actors[cookie[1]] : null;
}
function send(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" });
  response.end(JSON.stringify(body));
}
async function readBody(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; assert.ok(size <= 128_000, "fixture 요청 본문이 너무 큽니다."); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
function summary(row) {
  return {
    id: row.id, classId: row.classId, studentId: row.studentId, title: row.title,
    status: row.status, revision: row.revision, messageCount: row.messages.length,
    reviewReason: row.reviewReason, reviewedBy: row.reviewedBy, reviewedAt: row.reviewedAt,
    consentedAt: row.consentedAt, revokedAt: row.revokedAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}
function detail(row) {
  return { ...summary(row), messages: row.messages, consentVersion: row.consentVersion };
}

async function fixtureApi(request, response, pathname) {
  const actor = actorOf(request);
  const recorded = { method: request.method, path: pathname, actor };
  fixture.requests.push(recorded);
  if (pathname === "/__classroom-conversation-fixture/session" && request.method === "POST") {
    const body = await readBody(request);
    assert.ok(Object.hasOwn(actors, body.actor), "명시한 fixture 계정만 사용할 수 있습니다.");
    recorded.sessionUserId = actors[body.actor];
    response.setHeader("Set-Cookie", `classroom-browser-fixture=${body.actor}; HttpOnly; SameSite=Strict; Path=/`);
    send(response, 200, { fixture: true, userId: actors[body.actor] }); return;
  }
  if (!actor) { send(response, 401, { message: "브라우저 fixture 계정이 필요합니다." }); return; }
  if (request.method === "POST") assert.equal(request.headers["x-toonstudio-csrf"], "1", "실제 API 클라이언트의 CSRF 헤더가 빠졌습니다.");
  if (pathname === "/api/education/classes/me" && request.method === "GET") {
    send(response, 200, { items: [{ institutionName: "브라우저 검증학교", role: actor === actors.teacher ? "instructor" : "student",
      class: { id: "browser-classroom", institutionId: "browser-school", name: "연출 탐구반", templateId: "story-direction",
        description: "브라우저 검증 전용", status: "active", createdBy: actors.teacher,
        createdAt: "2026-12-10T01:00:00.000Z", updatedAt: "2026-12-10T01:00:00.000Z" } }] }); return;
  }
  if (pathname === "/api/education/institutions/browser-school/enrollment" && request.method === "GET") {
    assert.equal(actor, actors.teacher);
    const count = fixture.removed ? 0 : 1;
    send(response, 200, { institutionId: "browser-school", students: count, memberships: count, recordedSeats: 2 }); return;
  }
  if (pathname === "/api/education/classes/browser-classroom/members/enrolled-one/remove" && request.method === "POST") {
    assert.equal(actor, actors.teacher);
    assert.equal(fixture.removed, false);
    const joinedAt = "2026-12-10T00:00:00.000Z";
    assert.deepEqual(await readBody(request), { studentId: actors.student, joinedAt });
    fixture.removed = true;
    send(response, 200, { member: { id: "enrolled-one", classId: "browser-classroom", userId: actors.student,
      role: "student", roleLabel: "학생", joinedAt, status: "removed", canRemove: false } }); return;
  }
  if (pathname === inviteCollection || pathname.startsWith(inviteCollection + "/")) {
    assert.equal(actor, actors.teacher, "교사 외 계정에서 초대 내역을 요청했습니다.");
    if (pathname === inviteCollection && request.method === "GET") {
      send(response, 200, { items: fixture.invites }); return;
    }
    if (request.method === "POST" && pathname === inviteCollection + "/students") {
      assert.deepEqual(await readBody(request), { count: 2 });
      assert.equal(fixture.invites.length, 0, "학생 코드를 중복 발급했습니다.");
      const now = Date.now();
      fixture.invites = sampleCodes.map(() => ({
        id: randomUUID(), classId: "browser-classroom", role: "student", roleLabel: "학생",
        expiresAt: new Date(now + 30 * 86_400_000).toISOString(), maxUses: 1, usedCount: 0,
        revokedAt: null, createdAt: new Date(now).toISOString(),
      }));
      send(response, 201, { items: fixture.invites.map((invite, index) => ({ invite, code: sampleCodes[index] })) }); return;
    }
    if (request.method === "POST" && pathname === inviteCollection + "/" + fixture.invites[0]?.id + "/revoke") {
      assert.deepEqual(await readBody(request), {});
      const invite = fixture.invites[0];
      assert.ok(invite && !invite.revokedAt, "유효한 첫 번째 코드만 취소할 수 있습니다.");
      invite.revokedAt = new Date().toISOString();
      send(response, 200, { invite }); return;
    }
    throw new Error("허용하지 않은 검증용 초대 API입니다.");
  }
  if (pathname === collection && request.method === "POST") {
    assert.notEqual(actor, actors.teacher, "교사 계정이 학생 사본을 제출했습니다.");
    const input = await readBody(request);
    assert.equal(input.consent, true); assert.equal(input.consentVersion, 1);
    assert.ok(typeof input.title === "string" && input.title.trim().length >= 2);
    assert.ok(typeof input.requestId === "string" && /^[a-f0-9-]{36}$/u.test(input.requestId));
    assert.equal(input.messages.length, 2);
    assert.deepEqual(input.messages.map((message) => message.id), ["selected-question", "selected-answer"]);
    assert.ok(input.messages[0].content.includes("\n"), "줄바꿈이 제출 전 손실됐습니다.");
    let row = [...fixture.rows.values()].find((item) => item.studentId === actor && item.requestId === input.requestId);
    if (!row) {
      const now = "2026-12-10T01:00:00.000Z";
      row = { id: randomUUID(), classId: "browser-classroom", studentId: actor, title: input.title,
        messages: structuredClone(input.messages), requestId: input.requestId, consentVersion: 1,
        status: "pending", revision: 1, messageCount: input.messages.length, reviewReason: "", reviewedBy: null,
        reviewedAt: null, revokedAt: null, consentedAt: now, createdAt: now, updatedAt: now };
      fixture.rows.set(row.id, row);
    }
    if (fixture.holdNextShare) {
      fixture.holdNextShare = false;
      await new Promise((release) => { fixture.pending = { release, rowId: row.id }; });
    }
    send(response, 201, { conversation: detail(row) }); return;
  }
  if (pathname === collection && request.method === "GET") {
    const items = [...fixture.rows.values()].filter((row) => actor === actors.teacher ? row.status !== "revoked" : row.studentId === actor);
    send(response, 200, { role: actor === actors.teacher ? "instructor" : "student", items: items.map(summary), nextCursor: null }); return;
  }
  if (pathname.startsWith(`${collection}/`)) {
    const [id, action] = pathname.slice(collection.length + 1).split("/");
    const row = fixture.rows.get(id);
    if (!row || (actor !== actors.teacher && row.studentId !== actor)) { send(response, 404, { message: "fixture 공유 내역이 없습니다." }); return; }
    if (request.method === "GET" && !action && row.status !== "revoked") { send(response, 200, { conversation: detail(row) }); return; }
    if (request.method === "POST" && action === "review") {
      assert.equal(actor, actors.teacher); assert.notEqual(row.status, "revoked");
      const input = await readBody(request);
      assert.equal(input.revision, row.revision);
      assert.ok(input.status === "approved" || input.status === "rejected");
      if (input.status === "rejected") assert.ok(input.reason.trim().length > 0);
      Object.assign(row, { status: input.status, reviewReason: input.reason, revision: row.revision + 1,
        reviewedBy: actor, reviewedAt: "2026-12-10T01:01:00.000Z", updatedAt: "2026-12-10T01:01:00.000Z" });
      send(response, 200, { conversation: detail(row) }); return;
    }
    if (request.method === "POST" && action === "revoke") {
      assert.equal(actor, row.studentId); assert.deepEqual(await readBody(request), {});
      Object.assign(row, { title: "철회한 대화", messages: [], messageCount: 0, status: "revoked", revision: row.revision + 1,
        reviewReason: "", reviewedBy: null, reviewedAt: null, revokedAt: "2026-12-10T01:02:00.000Z", updatedAt: "2026-12-10T01:02:00.000Z" });
      send(response, 200, { conversation: summary(row) }); return;
    }
  }
  throw new Error(`허용하지 않은 fixture API: ${request.method} ${pathname}`);
}

async function capture(page, key, state, result, selector = '[data-testid="classroom-conversation-fixture"]') {
  await page.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(done)); });
  const facts = await page.evaluate((scopeSelector) => {
    const scope = document.querySelector(scopeSelector);
    if (!scope) throw new Error("검증할 교실 UI가 없습니다.");
    const visible = (node) => { const box = node.getBoundingClientRect(); const style = getComputedStyle(node);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none" && !node.closest('[hidden],[aria-hidden="true"]'); };
    const bounds = (node) => { const box = node.getBoundingClientRect(); return { width: box.width, height: box.height }; };
    const controls = [...scope.querySelectorAll("button,input,select,textarea,summary,a[href]")].filter(visible).map((node) => {
      const label = node.matches("input[type=checkbox],input[type=radio]") ? [...node.labels].find(visible) : null;
      const target = label && Math.min(...Object.values(bounds(label))) > Math.min(...Object.values(bounds(node))) ? label : node;
      return { tag: node.tagName, type: node.getAttribute("type"), text: (node.getAttribute("aria-label") || target.textContent || "").trim().slice(0, 100),
        target: target === node ? "control" : "associated-label", ...bounds(target) };
    });
    return { theme: document.documentElement.dataset.designTheme,
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      scopeOverflow: Math.max(0, scope.scrollWidth - scope.clientWidth), wordBreak: getComputedStyle(scope).wordBreak,
      brokenImages: [...document.images].filter(visible).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.alt),
      selectStyles: [...scope.querySelectorAll("select")].filter(visible).map((select) => {
        const style = getComputedStyle(select);
        return { id: select.id, backgroundImage: style.backgroundImage, backgroundColor: style.backgroundColor, color: style.color };
      }),
      touchTargets: controls, smallTargets: controls.filter((control) => control.width < 43.5 || control.height < 43.5) };
  }, selector);
  const screenshot = `${key}-${state}.png`;
  await page.screenshot({ path: join(output, screenshot), fullPage: true });
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const issues = (rows) => rows.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  result.states.push({ state, screenshot, ...facts, violations: issues(axe.violations), unresolved: issues(axe.incomplete) });
  log(`${key} ${state}: overflow=${facts.overflow}, axe=${axe.violations.length}, incomplete=${axe.incomplete.length}, touch<44=${facts.smallTargets.length}`);
}

async function expectActor(page, actor) {
  await expect.poll(() => page.evaluate(() => window.classroomConversationBrowserFixture?.authState().userId), { message: "실제 인증 상태의 계정 전환" }).toBe(actors[actor]);
  await expect(page.getByTestId("fixture-actor")).toContainText(actors[actor]);
  const snapshot = await page.evaluate(() => window.classroomConversationBrowserFixture.authState().actor);
  await expect(page.getByTestId("classroom-conversation-fixture")).toHaveAttribute("data-auth-scope", snapshot);
}
async function changeActor(page, actor) {
  await page.getByRole("button", { name: actorLabels[actor], exact: true }).click();
  await expectActor(page, actor);
}

async function openShare(page) {
  await page.getByRole("button", { name: "선택한 대화 공유 창 열기", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "선택한 대화를 교사에게 공유", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeEnabled();
  await dialog.getByRole("combobox").selectOption("browser-classroom");
  return dialog;
}
async function openSubmissions(page) {
  await page.getByRole("button", { name: "선택한 대화 검토·철회", exact: true }).click();
  await expect(page.getByRole("heading", { name: "학생이 선택해 공유한 대화", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "공유 목록 새로 불러오기", exact: true })).toBeEnabled();
}

async function checkSentencePractice(page, key, result) {
  const toggle = page.getByRole("button", { name: "문장 연습 검증", exact: true });
  await toggle.click();
  const selector = "#sentence-practice-fixture .sentence-practice";
  const sheet = page.locator(selector);
  const button = (name) => sheet.getByRole("button", { name, exact: true });
  const field = (name) => sheet.getByRole("textbox", { name, exact: true });
  const original = "지우가 파란 우산을 펼쳤다.";
  await expect(button("읽기")).toBeDisabled();
  await button("예시 불러오기").click();
  const draft = field("연습할 글");
  await expect(draft).toHaveValue(/^지우가 파란 우산을 펼쳤다\./u);
  const text = (await draft.inputValue()) + "\n  네 번째 문장에도  공백이 남는다.  ";
  await draft.fill(text);
  await expect(sheet.getByText("연습할 문장 4", { exact: true })).toBeVisible();
  const pendingFile = page.waitForEvent("download");
  await button("글 TXT 저장").click();
  const file = await pendingFile;
  assert.equal(file.suggestedFilename(), "practice.txt");
  assert.equal(await readFile(await file.path(), "utf8"), text, "연습 원고의 줄바꿈 또는 공백 손실");
  await file.delete();
  await capture(page, key, "practice-writing", result, selector);

  await button("읽기").click();
  await button("크게 보기").click();
  await button("읽음 표시").click();
  await button("다음 문장").click();
  await expect(sheet.getByText("읽음 1 / 4", { exact: true })).toBeVisible();
  await expect(sheet.getByText("우산 안쪽에는 작은 별들이 빛났다.", { exact: true })).toBeVisible();
  await capture(page, key, "practice-reading", result, selector);

  await button("이전 문장").click();
  await button("타자").click();
  const typed = field("따라 쓸 문장");
  await typed.fill(original);
  // 브라우저의 합성 조합 이벤트로 제출 시점을 검증한다. OS 입력기 자동화는 아니다.
  await typed.dispatchEvent("compositionstart");
  await expect(button("채점")).toBeDisabled();
  await typed.press("Enter");
  await expect(sheet.getByText(/정확도/u)).toHaveCount(0);
  await typed.dispatchEvent("compositionend");
  await expect(button("채점")).toBeEnabled();
  await typed.press("Enter");
  await expect(sheet.getByRole("status")).toContainText("정확도 100%");
  await capture(page, key, "practice-typing", result, selector);

  await button("빈칸 퀴즈").click();
  await expect(sheet.getByText("정답 0 / 4", { exact: true })).toBeVisible();
  const answer = field("빈칸에 들어갈 말");
  await answer.fill("하늘");
  await button("채점").click();
  await expect(sheet.getByRole("status")).toContainText("지우가");
  await button("다음 문장").click();
  await button("오답 다시 풀기").click();
  await expect(answer).toHaveValue("");
  await expect(sheet.getByText("____ 파란 우산을 펼쳤다.", { exact: true })).toBeVisible();
  await answer.fill("지우가");
  await button("채점").click();
  await expect(sheet.getByText("정답 1 / 4", { exact: true })).toBeVisible();
  await capture(page, key, "practice-quiz", result, selector);

  await changeActor(page, "student");
  await expect(draft).toHaveValue("");
  await expect(button("타자")).toBeDisabled();
  await expect(answer).toHaveCount(0);
  await capture(page, key, "practice-account-switched", result, selector);
  await toggle.click();
  result.actions.push({ action: "write-read-type-quiz-account-switch", sentences: 4, textRoundTrip: true, composition: "synthetic", correctAfterRetry: 1 });
}

async function checkStudentInvites(page, key, result) {
  const toggle = page.getByRole("button", { name: "학생 초대 검증", exact: true });
  const selector = "#student-invite-fixture";
  const manager = page.locator(selector);
  const button = (name) => manager.getByRole("button", { name, exact: true });
  await expect(toggle).toHaveCount(0);
  await changeActor(page, "teacher");
  await toggle.click();
  await button("학생별 코드").click();
  await manager.getByRole("spinbutton", { name: "학생 수", exact: true }).fill("2");
  await button("일회용 코드 발급").click();
  for (const code of sampleCodes) await expect(manager).toContainText(code);
  assert.equal(fixture.invites.length, 2);
  assert.ok(fixture.requests.some((request) => request.path === inviteCollection && request.method === "GET"));
  const [file] = await Promise.all([page.waitForEvent("download"), button("코드 TXT 저장").click()]);
  const rows = (await readFile(await file.path(), "utf8")).trim().split(/\r?\n/u);
  assert.deepEqual(rows, sampleCodes.map((code, index) => [index + 1, code, fixture.invites[index].id].join("\t")));
  await file.delete();
  await capture(page, key, "student-invites-issued", result, selector);
  await button("1번 코드 취소").click();
  assert.equal(fixture.invites[0].revokedAt, null);
  await button("취소 확정").click();
  await expect(manager).not.toContainText(sampleCodes[0]);
  await expect(manager).toContainText(sampleCodes[1]);
  assert.ok(fixture.invites[0].revokedAt);
  assert.equal(fixture.invites[1].revokedAt, null);
  await capture(page, key, "student-invite-revoked", result, selector);
  await button("기관 재학 현황 확인").click();
  await expect(manager).toContainText("재학생 1명 · 장부 2석");
  const remove = button("browser-student 학생 반에서 제외");
  await remove.click();
  await button("유지").click();
  assert.equal(fixture.removed, false);
  await remove.click();
  await capture(page, key, "student-removal-confirm", result, selector);
  await button("제외 확정").click();
  await button("기관 재학 현황 확인").click();
  await expect(manager).toContainText("재학생 0명 · 장부 2석");
  await expect(remove).toHaveCount(0);
  assert.equal(fixture.removed, true);
  await capture(page, key, "student-removed", result, selector);
  await changeActor(page, "other-student");
  await expect(toggle).toHaveCount(0);
  await expect(manager).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(sampleCodes[1]);
  result.actions.push({ action: "teacher-issue-download-revoke-switch", api: "fixture", issued: 2, textLines: rows.length, revoked: 1 });
}

async function runProfile(profile) {
  fixture = freshFixture();
  const key = `${profile.name}-${profile.theme}`;
  const result = { profile, states: [], actions: [], consoleErrors: [], pageErrors: [], failedResponses: [], failedRequests: [], expectedAborts: [], blockedRequests: [], functionalPass: false };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: 1,
    locale: "ko-KR", timezoneId: "Asia/Seoul", colorScheme: profile.theme === "light" ? "light" : "dark",
    reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) {
      result.blockedRequests.push({ origin: url.origin, path: url.pathname }); await route.abort("blockedbyclient"); return;
    }
    await route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  let phase = "student-share";
  page.on("console", (message) => { if (message.type() === "error") result.consoleErrors.push(message.text().slice(0, 1200)); });
  page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 1200)));
  page.on("response", (response) => { if (response.status() >= 400) result.failedResponses.push({ path: new URL(response.url()).pathname, status: response.status() }); });
  page.on("requestfailed", (request) => {
    const failure = { path: new URL(request.url()).pathname, method: request.method(), error: request.failure()?.errorText, phase };
    if (phase === "account-switch" && failure.path === collection && failure.method === "POST" && failure.error?.includes("ERR_ABORTED")) result.expectedAborts.push(failure);
    else result.failedRequests.push(failure);
  });
  try {
    await page.goto(`${origin}${entry}?theme=${profile.theme}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await expectActor(page, "student");
    const dialog = await openShare(page);
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    await expect(dialog.getByRole("button", { name: "선택한 대화 공유", exact: true })).toBeDisabled();
    assert.equal(fixture.rows.size, 0, "동의 전에 공유 API가 실행됐습니다.");
    await dialog.getByRole("textbox", { name: "공유 제목", exact: true }).fill("장면 구성 질문 · 실제 브라우저 확인");
    await dialog.getByRole("checkbox").check();
    await capture(page, key, "student-consent", result, '[role="dialog"]');
    await dialog.getByRole("button", { name: "선택한 대화 공유", exact: true }).click();
    await expect(dialog.getByText(/선택한 대화 사본을 제출했어요/u)).toBeVisible();
    await expect(page.getByTestId("fixture-shared-count")).toHaveText("1");
    assert.equal(fixture.rows.size, 1);
    const shared = [...fixture.rows.values()][0];
    assert.equal(shared.status, "pending"); assert.equal(shared.messages.length, 2);
    await dialog.getByRole("button", { name: "닫기", exact: true }).click();

    phase = "teacher-review";
    await changeActor(page, "teacher");
    await openSubmissions(page);
    await expect(page.getByText(`제출 학생: ${shared.studentId}`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "대화 사본 열기", exact: true }).click();
    await expect(page.getByRole("region", { name: "공유 대화 상세", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "공유 대화 상세" }).getByText(`제출 학생: ${shared.studentId}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "사유와 함께 반려", exact: true })).toBeDisabled();
    await page.getByRole("textbox", { name: /검토 사유/u }).fill("장면의 의도가 분명합니다. 이 사본을 승인합니다.");
    await capture(page, key, "teacher-review", result);
    await page.getByRole("button", { name: "사본 검토 승인", exact: true }).click();
    await expect(page.getByText("검토 결과를 저장했어요.", { exact: true })).toBeVisible();
    assert.equal(shared.status, "approved"); assert.equal(shared.revision, 2);
    await capture(page, key, "teacher-approved", result);
    await page.getByRole("button", { name: "대화 사본 열기", exact: true }).click();
    await page.getByRole("textbox", { name: /검토 사유/u }).fill("두 번째 질문의 근거를 보완해 주세요.");
    await page.getByRole("button", { name: "사유와 함께 반려", exact: true }).click();
    await expect(page.getByText("검토 결과를 저장했어요.", { exact: true })).toBeVisible();
    assert.equal(shared.status, "rejected"); assert.equal(shared.revision, 3);

    phase = "student-withdraw";
    await changeActor(page, "student");
    await openSubmissions(page);
    await page.getByRole("button", { name: "대화 사본 열기", exact: true }).click();
    await expect(page.getByRole("button", { name: "사본 검토 승인", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "공유 철회 및 사본 삭제", exact: true }).click();
    await expect(page.getByText("공유를 철회하고 서버의 대화 내용을 삭제했어요.", { exact: true })).toBeVisible();
    assert.equal(shared.status, "revoked"); assert.deepEqual(shared.messages, []); assert.equal(shared.reviewReason, "");
    await expect(page.getByRole("button", { name: "대화 사본 열기", exact: true })).toHaveCount(0);
    await capture(page, key, "student-withdrawn", result);
    phase = "withdrawn-teacher-view";
    await changeActor(page, "teacher");
    await openSubmissions(page);
    await expect(page.getByText(/공유한 대화가 없어요/u)).toBeVisible();
    result.actions.push({ action: "explicit-consent-share-approve-return-withdraw", api: "fixture", savedCopies: 1, reviewedRevision: 3, withdrawnBodyCount: shared.messages.length });

    phase = "delayed-share";
    await changeActor(page, "student");
    const delayedDialog = await openShare(page);
    await delayedDialog.getByRole("checkbox").check();
    fixture.holdNextShare = true;
    await delayedDialog.getByRole("button", { name: "선택한 대화 공유", exact: true }).click();
    await expect.poll(() => Boolean(fixture.pending)).toBe(true);
    phase = "account-switch";
    // 다른 탭의 계정 변경 상황: 실제 auth store 전환을 호출하고 제품 Dialog의 취소/응답 방어를 확인한다.
    await page.evaluate(() => window.classroomConversationBrowserFixture.switchActor("other-student"));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectActor(page, "other-student");
    fixture.pending.release();
    await expect.poll(() => result.expectedAborts.length).toBe(1);
    await expect(page.getByTestId("fixture-shared-count")).toHaveText("1");
    const receipts = await page.evaluate(() => window.classroomConversationBrowserFixture.receipts());
    assert.equal(receipts.length, 1); assert.equal(receipts[0].actorId, actors.student);
    await openSubmissions(page);
    await expect(page.getByText(/공유한 대화가 없어요/u)).toBeVisible();
    await expect(page.getByText("장면 구성 질문 · 실제 브라우저 확인", { exact: true })).toHaveCount(0);
    await capture(page, key, "account-switched", result);
    result.actions.push({ action: "auth-switch-aborts-outstanding-share", expectedAborts: result.expectedAborts.length, completionCallbacks: receipts.length });
    phase = "sentence-practice";
    await checkSentencePractice(page, key, result);
    phase = "student-invites";
    await checkStudentInvites(page, key, result);
    result.functionalPass = true;
  } catch (error) {
    result.error = error.stack || String(error);
    result.errorPhase = phase;
    log(`${key} 실패 (${phase}): ${error.message || String(error)}`);
    try {
      result.authDiagnostic = await page.evaluate(() => ({
        actual: window.classroomConversationBrowserFixture?.authState?.(),
        rendered: document.querySelector('[data-testid="fixture-actor"]')?.textContent,
        renderedScope: document.querySelector('[data-testid="classroom-conversation-fixture"]')?.getAttribute("data-auth-scope"),
      }));
    } catch (diagnosticError) { result.authDiagnosticError = diagnosticError.message; }
    try { await page.screenshot({ path: join(output, `${key}-failure.png`), fullPage: true }); }
    catch (screenshotError) { result.screenshotError = screenshotError.message; }
  } finally {
    fixture.pending?.release();
    result.fixtureRequests = fixture.requests.map((request) => ({ ...request }));
    await context.close();
  }
}

try {
  assert.ok(["", "desktop", "mobile"].includes(requestedProfile), "CLASSROOM_CONVERSATION_BROWSER_PROFILE은 desktop 또는 mobile이어야 합니다.");
  assert.ok(["", "light", "dark", "contrast"].includes(requestedTheme), "CLASSROOM_CONVERSATION_BROWSER_THEME은 light, dark, contrast 중 하나여야 합니다.");
  log(`${filtered ? "부분 디버깅" : "전체 검증"}: ${profiles.length}/${allProfiles.length} 조건`);
  await mkdir(output, { recursive: true });
  process.env.NEST_API_URL = "http://127.0.0.1:1";
  process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  const dependencies = await realpath(join(root, "node_modules/.pnpm"));
  server = await createServer({ root: join(root, "apps/web"), configFile: join(root, "apps/web/vite.config.ts"), envDir: false,
    cacheDir: join(output, "vite-cache"), logLevel: "warn", define: { "import.meta.env.VITE_API_BASE": JSON.stringify("") },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{ name: "classroom-conversation-browser-fixture", apply: "serve", enforce: "pre",
      config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true,
        include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "@radix-ui/react-dialog", "@toonstudio/react-compiler-runtime-cjs"] }; },
      configureServer(vite) { vite.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname === entry) {
          void vite.transformIndexHtml(entry, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
            <link rel="stylesheet" href="/src/app/styles/globals.css">
            <link rel="stylesheet" href="/src/app/styles/design-themes.css">
            <link rel="stylesheet" href="/src/app/styles/unified-theme-contract.css">
            <title>교실 대화 공유 실제 UI 검증</title></head><body class="bg-canvas text-fg"><div id="root"></div><script type="module" src="/src/domains/learn/__fixtures__/classroom-conversation-browser-fixture.tsx"></script></body></html>`)
            .then((html) => { response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end(html); }).catch(next);
          return;
        }
        if (pathname.startsWith("/api/") || pathname.startsWith("/__classroom-conversation-fixture/")) {
          void fixtureApi(request, response, pathname).catch((error) => { report.serverErrors.push(error.message); send(response, 500, { message: "브라우저 fixture API 오류" }); });
          return;
        }
        next();
      }); },
    }],
  });
  await server.listen();
  const address = server.httpServer?.address();
  assert.ok(address && typeof address === "object", "Vite loopback 포트를 열지 못했습니다.");
  origin = `http://127.0.0.1:${address.port}`;
  const executablePath = process.env.CHROME_EXECUTABLE_PATH || process.env.PLAYWRIGHT_EXECUTABLE_PATH
    || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: "chrome" }), headless: true });
  report.browserVersion = browser.version();
  for (const profile of profiles) await runProfile(profile);
} catch (error) {
  report.errors.push(error.stack || String(error));
  log(`실행 실패: ${error.message}. 설치된 Chrome은 CHROME_EXECUTABLE_PATH로 지정하세요. 자동 설치는 수행하지 않습니다.`);
} finally {
  fixture.pending?.release();
  await browser?.close(); await server?.close();
  report.completedAt = new Date().toISOString();
  report.selectedProfilesPassed = profiles.length > 0 && report.errors.length === 0 && report.serverErrors.length === 0 && report.profiles.length === profiles.length
    && report.profiles.every((profile) => profile.functionalPass && ["consoleErrors", "pageErrors", "failedResponses", "failedRequests", "blockedRequests"].every((key) => profile[key].length === 0)
      && profile.states.length >= 14 && profile.states.every((state) => state.theme === profile.profile.theme && state.overflow === 0 && state.scopeOverflow === 0
        && state.wordBreak === "keep-all" && state.brokenImages.length === 0 && state.smallTargets.length === 0 && state.violations.length === 0 && state.unresolved.length === 0
        && state.selectStyles.every((select) => select.backgroundImage === "none")));
  report.fullMatrixPassed = !filtered && profiles.length === allProfiles.length && report.selectedProfilesPassed;
  report.passed = report.fullMatrixPassed;
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
}
log(`보고서: ${join(output, "report.json")} / ${report.fullMatrixPassed ? "전체 6조건 PASS" : report.selectedProfilesPassed ? "부분 조건만 PASS · 전체 6조건 미검증" : "미충족"}`);
if (!report.selectedProfilesPassed) process.exitCode = 1;
