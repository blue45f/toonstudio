#!/usr/bin/env node
/** 시작·보관·복구는 새 브라우저의 QA 전용 원고 메타데이터로만 조작한다. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/start-library-journeys"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("이 여정은 격리 로컬 원고에서만 실행하세요.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const { waitForAuditRouteReadiness, classifyAuditRouteCoverage } = await import(pathToFileURL(path.join(root, "scripts/lib/sitewide-visual-ux-audit.mjs")));
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const definitions = [
  { id: "S01", title: "6목적 그림의 실제 한 번 클릭 이동", route: "/create" },
  { id: "S02", title: "도구의 점진 공개와 작성 내용 유지", route: "/create" },
  { id: "S03", title: "아이디어/해시 직접 진입과 콘티 초안", route: "/create?idea=우주에서%20편지를%20배달하는%20고양이#ai-composer" },
  { id: "S04", title: "이름·보관·복원·휴지통·삭제 취소/확정", route: "/studio", fixture: "three-local-metadata-only-projects" },
  { id: "S05", title: "검색 빈 결과·초점·지우기·정렬", route: "/studio", fixture: "six-local-metadata-only-projects" },
  { id: "S06", title: "저장소 읽기 실패의 오류/재시도", route: "/studio", fixture: "library-storage-read-denied" },
  { id: "S07", title: "기본 실습 원고의 실제 이어하기", route: "/studio" },
  { id: "S08", title: "공개 작업실 사용법의 실제 새 레이어 안내", route: "/create" },
];
const requested = process.env.AUDIT_CASES?.split(",");
if (requested?.some((id) => !definitions.some((entry) => entry.id === id))) throw new Error("AUDIT_CASES는 S01~S08 범위에서 지정하세요.");
const targets = requested ? definitions.filter((entry) => requested.includes(entry.id)) : definitions;
const fixtureProjects = [1, 2, 3, 4, 5, 6].map((index) => ({ id: `qa-clarity-library-${index}`, title: `QA 감사 원고 ${index}`, kind: "webtoon", status: "active", statusBeforeTrash: null, templateId: null, description: "격리 감사 전용 메타데이터", primaryLocale: "ko", createdAt: "2026-12-07T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z", lastOpenedAt: "2026-12-08T00:00:00.000Z", lastOpenedDocumentId: null, thumbnailUrl: null }));
await mkdir(path.join(output, "screenshots"), { recursive: true });
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
const results = [];
try {
  for (const profile of profiles) for (const target of targets) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    await context.addInitScript(({ projects, fixture }) => {
      const key = "toonspectrum:studio-project-library:v1";
      if (!sessionStorage.getItem("qa-library-initialized")) {
        localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
        localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
        localStorage.setItem("toonstudio:site-experience:v1", "vivid");
        sessionStorage.setItem("toonstudio-compat-dismissed", "true");
        if (["three-local-metadata-only-projects", "six-local-metadata-only-projects"].includes(fixture)) localStorage.setItem(key, JSON.stringify({ schemaVersion: 1, projects: fixture === "three-local-metadata-only-projects" ? projects.slice(0, 3) : projects, updatedAt: "2026-12-08T00:00:00.000Z" }));
        sessionStorage.setItem("qa-library-initialized", "true");
      }
      if (fixture === "library-storage-read-denied") {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function (name) { if (name === key) throw new DOMException("격리 감사: 원고 목록 저장소 읽기 차단", "SecurityError"); return read.call(this, name); };
      }
    }, { projects: fixtureProjects, fixture: target.fixture });
    const result = { ...target, viewport: profile.name, sourceEvidence, status: "running", actions: [], checks: [], pageErrors: [], requests: [], screenshots: [] };
    await context.route("**/*", (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base.origin) return route.abort();
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) { result.requests.push({ path: url.pathname, method: request.method(), fixture: fixture.status }); return route.fulfill(fixture); }
      return ["GET", "HEAD"].includes(request.method()) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 400)));
    const check = (label, actual, expected) => { result.checks.push({ label, actual, expected }); assert.deepEqual(actual, expected, label); };
    const action = async (label, perform) => { const entry = { label, before: page.url(), status: "started" }; result.actions.push(entry); await perform(); await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))); entry.after = page.url(); entry.status = "done"; };
    const go = async (route) => { await page.goto(new URL(route, base).href, { waitUntil: "domcontentloaded", timeout: 60000 }); await page.locator("main").waitFor(); };
    const click = (locator, label) => action(label, () => locator.click());
    const screenshot = async (name) => { const filename = `screenshots/${target.id}-${profile.name}-${name}.png`; await page.screenshot({ path: path.join(output, filename), animations: "disabled" }); result.screenshots.push(filename); };
    try {
      await go(target.route);
      if (target.id === "S01") {
        const expected = ["/studio/easy-comic", "/studio/bg3d", "/studio/poser", "/studio/motion-webtoon", "/studio/storyworld", "/studio/manual"];
        const links = page.getByRole("navigation", { name: "작업실 바로 가기", exact: true }).locator("a");
        await links.first().waitFor();
        check("등록된 목적지6개", await links.evaluateAll((elements) => elements.map((element) => element.getAttribute("href"))), expected);
        result.destinations = [];
        for (const href of expected) {
          await go("/create");
          await click(page.locator(`.create-start-destination[href='${href}']`), `목적 그림 ${href}`);
          await page.waitForURL((url) => url.pathname !== "/create");
          const readiness = await waitForAuditRouteReadiness(page, { timeoutMs: 20000 });
          result.destinations.push({ href, finalUrl: page.url(), coverage: classifyAuditRouteCoverage(readiness, href), clicksFromCreate: 1, functionalScope: "클릭 이동만 확인; 목적지 엔진 실행은 별도" });
        }
      } else if (target.id === "S02" || target.id === "S03") {
        const outer = page.getByTestId("create-start-toolbox");
        await outer.waitFor();
        check("도구 초기 펼침", await outer.evaluate((element) => element.open), target.id === "S03");
        if (target.id === "S02") {
          check("비활성AI도구초기미장착", await page.getByTestId("ai-quick-blueprint-composer").count(), 0);
          await click(outer.locator(":scope > summary"), "더 많은 도구 열기");
          await click(page.getByTestId("create-ai-blueprint-disclosure").locator(":scope > summary"), "AI 콘티 도구 열기");
        }
        const composer = page.getByTestId("ai-quick-blueprint-composer");
        const input = composer.getByLabel("웹툰 아이디어 한 줄 입력", { exact: true });
        await input.waitFor();
        if (target.id === "S03") check("URL 아이디어 전달", await input.inputValue(), "우주에서 편지를 배달하는 고양이");
        await action("로컬 콘티 아이디어 작성", () => input.fill("QA 비 오는 날 우체통의 비밀"));
        await click(outer.locator(":scope > summary"), "작성 도구 접기");
        await click(outer.locator(":scope > summary"), "작성 도구 다시 열기");
        check("작성내용 보존", await input.inputValue(), "QA 비 오는 날 우체통의 비밀");
        await click(page.getByTestId("ai-blueprint-generate-btn"), "클라이언트 콘티 초안 만들기");
        await page.getByTestId("ai-blueprint-result-panel").waitFor();
        result.resultScope = "현재 클라이언트 콘티 초안 UI; 외부 AI 생성·서버 저장 성공으로 세지 않음";
      } else if (target.id === "S08") {
        await click(page.getByTestId("create-start-toolbox").locator(":scope > summary"), "더 많은 도구 열기");
        await click(page.getByTestId("create-atelier-disclosure").locator(":scope > summary"), "규격·제작 도구 열기");
        await click(page.getByTestId("create-allinone-pro-suite-disclosure").getByRole("button", { name: "고급 도구 더 보기", exact: true }), "고급 도구 열기");
        const pro = page.getByTestId("studio-ppt-pro-drawing-panel");
        await click(pro.getByRole("tab", { name: "색역·시선·굿즈·BGM·태블릿·XR 기기", exact: true }), "제작·기기 도구 탭 열기");
        const search = page.getByTestId("studio-hub-calm-search-input").filter({ visible: true });
        await action("공개 도구에서 작업실 사용법 찾기", () => search.fill("작업실 사용법"));
        await click(page.locator("button[data-hub-module-id='manualGuide']").filter({ visible: true }), "작업실 사용법 열기");
        const card = page.getByTestId("guide-card-guide-layer-clipping-basics");
        await card.waitFor({ timeout: 30000 });
        check("실제 클리핑 단축키만 표시", await card.locator("kbd").allTextContents(), ["Ctrl+Alt+G"]);
        await click(card.getByRole("button", { name: "따라하기 보기", exact: true }), "레이어 분리·클리핑 따라하기 펼치기");
        const details = page.getByTestId("guide-details-guide-layer-clipping-basics");
        await details.waitFor();
        const text = await details.innerText();
        const expectedSteps = [
          "레이어 패널의 [새 레이어]를 눌러 밑색 레이어를 만들고 선화 레이어 바로 아래로 드래그해요.",
          "밑색 위에 명암을 그린 다음 해당 항목을 선택하고 Ctrl+Alt+G로 아래 밑색 영역에 클리핑해요.",
        ];
        for (const step of expectedSteps) check("공개 따라하기의 실제 조작 안내", text.includes(step), true);
        check("미구현 새 레이어 단축키 안내 제거", /Ctrl\s*\+\s*Shift\s*\+\s*N|CtrlShiftN/iu.test(`${await card.innerText()} ${text}`), false);
        result.guide = { id: "guide-layer-clipping-basics", expectedSteps, displayedDetails: text, displayedShortcut: "Ctrl+Alt+G" };
        result.resultScope = "한국어 공개 UI의 가이드 표시만 확인. 안내의 클리핑 처리나 영어 locale 렌더 성공을 증명하지 않음";
      } else if (target.id === "S04") {
        const card = (title) => page.locator("[data-studio-project-card='true']").filter({ has: page.locator("[data-studio-project-title='true']", { hasText: title }) });
        const original = card("QA 감사 원고 1");
        await original.waitFor();
        await click(original.locator("summary"), "QA 원고 관리 열기");
        await click(original.locator("[data-studio-project-rename]"), "이름 바꾸기");
        const input = page.getByLabel("작품 이름", { exact: true });
        await action("빈 이름 입력", () => input.fill(""));
        await click(page.locator("[data-studio-project-rename-form]").getByRole("button", { name: "저장", exact: true }), "빈 이름 저장 시도");
        check("빈 이름 검증", await input.getAttribute("aria-invalid"), "true");
        await action("새 이름 입력", () => input.fill("QA 이름을 바꾼 원고"));
        await action("Enter로 이름 저장", () => input.press("Enter"));
        await card("QA 이름을 바꾼 원고").waitFor();
        await action("새로고침 후 이름 유지", () => page.reload({ waitUntil: "domcontentloaded" }));
        const renamed = card("QA 이름을 바꾼 원고");
        await renamed.waitFor();
        await click(renamed.locator("summary"), "QA 원고 관리 다시 열기");
        await click(renamed.getByRole("button", { name: "보관", exact: true }), "QA 원고 보관");
        await click(page.locator("a[href='/studio?view=archived']:visible").first(), "보관함 열기");
        await click(card("QA 이름을 바꾼 원고").getByRole("button", { name: "복원", exact: true }), "보관된 QA 원고 복원");
        await click(page.locator("[data-studio-library-views] a[href='/studio']:visible"), "활성 원고로 돌아가기");
        await card("QA 이름을 바꾼 원고").waitFor();
        await click(card("QA 이름을 바꾼 원고").locator("summary"), "QA 원고 관리 열기");
        await click(card("QA 이름을 바꾼 원고").getByRole("button", { name: "휴지통", exact: true }), "QA 원고 휴지통 이동");
        await click(page.locator("a[href='/studio?view=trash']:visible").first(), "휴지통 열기");
        await click(card("QA 이름을 바꾼 원고").getByRole("button", { name: "완전 삭제", exact: true }), "QA 원고 삭제 보호 대화상자");
        const dialog = page.getByRole("alertdialog", { name: "완전히 삭제할까요?", exact: true });
        await click(dialog.getByRole("button", { name: "취소", exact: true }), "삭제 취소");
        check("취소한 원고 유지", await card("QA 이름을 바꾼 원고").count(), 1);
        await click(card("QA 이름을 바꾼 원고").getByRole("button", { name: "완전 삭제", exact: true }), "QA 원고 삭제 다시 열기");
        await click(dialog.getByRole("button", { name: "완전 삭제", exact: true }), "격리된 QA 메타데이터만 영구삭제");
        await card("QA 이름을 바꾼 원고").waitFor({ state: "detached" });
        result.resultScope = "QA 전용 메타데이터의 실제 UI CRUD; 실사용자·서버 원고는 접근하지 않음";
      } else if (target.id === "S05") {
        const search = page.locator("[data-studio-library-search-input='true']");
        await search.waitFor();
        await action("일치 원고 검색", () => search.fill("QA 감사 원고 2"));
        await page.locator("[data-studio-project-title]").filter({ hasText: "QA 감사 원고 2" }).waitFor();
        await action("Enter로 첫 원고 초점", () => search.press("Enter"));
        check("첫 결과 초점", await page.locator("[data-studio-card-continue]").first().evaluate((element) => document.activeElement === element), true);
        await action("없는 원고 검색", () => search.fill("존재하지 않는 QA 원고"));
        await page.locator("[data-studio-empty-state='search']").waitFor();
        await screenshot("empty-search");
        await click(page.getByRole("button", { name: "검색어 지우기", exact: true }).first(), "검색어 지우기");
        check("검색어 초기화", await search.inputValue(), "");
        await click(page.locator(".studio-library-list-options > summary"), "정렬 도구 열기");
        await action("이름순 선택", () => page.getByRole("combobox", { name: "정렬", exact: true }).selectOption("name"));
        check("이름순 선택값", await page.getByRole("combobox", { name: "정렬", exact: true }).inputValue(), "name");
      } else if (target.id === "S06") {
        const alert = page.getByRole("alert").filter({ hasText: /저장|불러|확인/u }).first();
        await alert.waitFor();
        result.errorBefore = await alert.innerText();
        const retry = page.getByRole("button", { name: /다시|불러오기/u }).first();
        await click(retry, "저장소 거절 상태에서 다시 시도");
        check("실패조건 지속시 오류안내 유지", await alert.isVisible(), true);
      } else {
        const link = page.locator("[data-studio-card-continue='true']").first();
        await link.waitFor();
        const href = await link.getAttribute("href");
        await click(link, "실습 원고 이어서 작업");
        await page.waitForURL((url) => url.pathname !== "/studio");
        await page.locator("[data-studio-editor='true']").waitFor({ timeout: 45000 });
        result.resume = { requestedHref: href, finalUrl: page.url(), evidence: "실제 편집기 마운트; 저장 성공 증거는 별도" };
      }
      await screenshot("final");
      result.metrics = await page.evaluate(measureExperienceClarity);
      result.status = "pass";
    } catch (error) { result.status = "fail"; result.error = error.message; await screenshot("failed").catch(() => undefined); }
    finally { result.finalUrl = page.url(); await context.close(); }
    result.completedActions = result.actions.filter((entry) => entry.status === "done").length;
    results.push(result);
    await writeFile(path.join(output, `${target.id}-${profile.name}.json`), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ id: target.id, viewport: profile.name, status: result.status, completedActions: result.completedActions, error: result.error }));
  }
} finally { await browser.close(); await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, expected: profiles.length * targets.length, results }, null, 2)); }
if (results.some((entry) => entry.status === "fail")) process.exitCode = 1;
