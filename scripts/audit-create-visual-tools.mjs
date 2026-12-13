#!/usr/bin/env node
/** /create의 실제 입력·링크·접기 UI를 감사한다. 문서 생성·AI 생성·게시 성공을 대신하지 않는다. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { collectExperienceArtworkFacts } from "./lib/experience-artwork-facts.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { auditExperienceContrast, experienceContrastPolicy, summarizeExperienceContrast } from "./lib/experience-contrast-audit.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) throw new Error("자격증명 없는 loopback 서버를 AUDIT_BASE_URL로 지정하세요.");
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/create-visual-tools"));
const allProfiles = [{ id: "desktop", width: 1440, height: 900 }, { id: "mobile", width: 375, height: 812 }, { id: "landscape", width: 812, height: 375 }];
const allCases = ["formats", "custom", "pipeline", "long-text"];
function selected(raw, choices, name) {
  const values = [...new Set(raw.split(",").map(value => value.trim()).filter(Boolean))];
  if (!values.length || values.some(value => !choices.includes(value))) throw new Error(`${name}에 지원 값을 지정하세요: ${choices.join(", ")}`);
  return values;
}
const profiles = selected(process.env.AUDIT_VIEWPORTS || "desktop,mobile", allProfiles.map(profile => profile.id), "AUDIT_VIEWPORTS").map(id => allProfiles.find(profile => profile.id === id));
const themes = selected(process.env.AUDIT_THEMES || "light", ["light", "dark", "contrast"], "AUDIT_THEMES");
const cases = selected(process.env.AUDIT_CASES || allCases.join(","), allCases, "AUDIT_CASES");
const motion = process.env.AUDIT_MOTION || "reduce";
if (!["reduce", "no-preference"].includes(motion)) throw new Error("AUDIT_MOTION은 reduce 또는 no-preference로 지정하세요.");
if (!process.env.AUDIT_SOURCE_MANIFEST && execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all", "--", "apps/web", "packages"], { cwd: root, encoding: "utf8" }).trim()) throw new Error("미커밋 제품은 현재 파일을 검증하는 AUDIT_SOURCE_MANIFEST가 필요합니다.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const conditions = {
  route: "/create", locale: "ko-KR", reducedMotion: motion, gpu: "disabled", concurrency: "one browser, one active page",
  authentication: "fresh isolated guest; no successful-auth fixture", api: "guest session only; all other API responses 503",
  safety: "external origins, non-GET/HEAD HTTP and WebSockets blocked; downloads cancelled; no store/handler/document injection",
  scope: "native disclosure, format ratio geometry, custom settings handoff, keyboard link activation, long Korean input preservation and visible layout",
  exclusions: "no proof of document creation, save, AI generation, publishing, server mutation, download bytes or destination production features",
  formatBoundary: "landscape quick-start checks its actual link, keyboard reachability and diagram only; creation is not invoked",
  contrast: experienceContrastPolicy,
};
await mkdir(path.join(output, "screenshots"), { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, profiles, themes, cases, status: "prepared-not-executed" }, null, 2));
if (process.argv.includes("--plan")) { console.log(JSON.stringify({ output, status: "prepared-not-executed" })); process.exit(0); }

const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const results = [];
let browser, page, current, driverFailure = null;
function check(ok, description, observed) {
  current.checks.push({ description, passed: Boolean(ok), observed });
  if (!ok) throw new Error(description);
}
async function step(description, action) {
  const entry = { description, status: "running", urlBefore: page.url() }; current.steps.push(entry);
  try { const value = await action(); entry.status = "done"; entry.urlAfter = page.url(); return value; }
  catch (error) { entry.status = "failed"; entry.error = String(error.message || error).slice(0, 1600); throw error; }
}
async function waitState(read, predicate, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  let value;
  do { value = await read(); if (predicate(value)) break; await page.waitForTimeout(100); } while (Date.now() < deadline);
  check(predicate(value), description, value);
  return value;
}
async function targetFacts(locator) {
  await locator.waitFor({ state: "visible" });
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { width: rect.width, height: rect.height, x: rect.x, y: rect.y, hittable: Boolean(hit && (hit === element || element.contains(hit))), disabled: element.matches(":disabled,[aria-disabled=true]"), excluded: Boolean(element.closest("[inert],[hidden],[aria-hidden=true]")), tag: element.tagName, name: element.getAttribute("aria-label") || element.textContent?.trim() };
  });
}
async function checkTarget(locator, label) {
  const facts = await targetFacts(locator);
  check(facts.width >= 44 && facts.height >= 44 && facts.hittable && !facts.disabled && !facts.excluded, `${label}: 실제 44px 조작 영역`, facts);
}
async function tabTo(locator, label) {
  await locator.waitFor({ state: "visible" });
  for (let count = 0; count <= 120; count += 1) {
    if (await locator.evaluate(element => element === document.activeElement)) {
      const facts = await targetFacts(locator);
      check(facts.hittable && !facts.excluded && !facts.disabled, `${label}: 실제 Tab 초점 도달`, { tabs: count, ...facts });
      return;
    }
    await page.keyboard.press("Tab");
  }
  check(false, `${label}: 120회의 실제 Tab으로 도달하지 못함`, await page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.slice(0, 150) })));
}
async function disclosure(id, open = true, keyboard = false) {
  const details = page.getByTestId(id), summary = details.locator(":scope > summary");
  await details.waitFor({ state: "attached", timeout: 30000 });
  if (await details.evaluate(element => element.open) === open) return details;
  await checkTarget(summary, id);
  if (keyboard) {
    await tabTo(summary, id);
    await step(`${id}: 키보드 Enter로 ${open ? "펼침" : "접기"}`, () => page.keyboard.press("Enter"));
  } else await step(`${id}: 실제 summary로 ${open ? "펼침" : "접기"}`, () => summary.click());
  await waitState(() => details.evaluate(element => element.open), value => value === open, `${id}: 펼침 상태 반영`);
  return details;
}

// 값과 DOM 기하학만 읽는다. 단일 줄 입력의 내부 가로 스크롤은 페이지 넘침과 분리한다.
function layoutFacts(element) {
  const shown = node => {
    if (node.closest("[hidden],.sr-only")) return false;
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      if (parent.tagName === "DETAILS" && !parent.open && !parent.querySelector(":scope > summary")?.contains(node)) return false;
    }
    return true;
  };
  const rectOf = node => { const rect = node.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom }; };
  const containers = [element, ...element.querySelectorAll("form,.create-start-custom-workspace,.create-start-custom-builder,.create-start-custom-fields,.biw-footer,.biw-actions,.webtoon-route__stages,.webtoon-route__alternatives")].filter(shown).map(node => ({ tag: node.tagName, marker: node.getAttribute("data-testid") || node.className, rect: rectOf(node), overflowPixels: Math.max(0, node.scrollWidth - node.clientWidth) }));
  const fields = [...element.querySelectorAll("input,textarea,select")].filter(shown).map(node => ({ name: node.getAttribute("aria-label") || node.labels?.[0]?.textContent?.trim(), value: node.value, maxlength: node.getAttribute("maxlength"), rect: rectOf(node), internalScrollWidth: node.scrollWidth, clientWidth: node.clientWidth }));
  const images = [...element.querySelectorAll("img")].filter(shown).map(image => ({ src: (image.currentSrc || image.src).slice(0, 600), complete: image.complete, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, rect: rectOf(image), fallback: Boolean(image.closest("[data-artwork-fallback]")) }));
  return { pageOverflowPixels: Math.max(0, document.documentElement.scrollWidth - innerWidth), containers, fields, images, unavailableArtwork: [...element.querySelectorAll('[data-artwork-unavailable="true"]')].filter(shown).map(node => node.getAttribute("data-visual-purpose")), text: element.innerText?.slice(0, 10000) };
}
async function snapshot(name, scope = page.locator(".create-start-page"), contrastRequested = true) {
  const filename = `screenshots/${current.id}-${current.viewport}-${current.theme}-${current.snapshots.length + 1}-${name}.png`;
  await page.screenshot({ path: path.join(output, filename), animations: "disabled" });
  const entry = { name, screenshot: filename, url: page.url(), pageMetrics: await page.evaluate(measureExperienceClarity), artwork: await page.evaluate(collectExperienceArtworkFacts) };
  if (await scope.count()) entry.scope = await scope.first().evaluate(layoutFacts);
  entry.contrast = await auditExperienceContrast({ page, root, scope: contrastRequested ? scope : null, label: name });
  current.snapshots.push(entry);
  return entry;
}
async function checkLayout(scope, label) {
  const facts = await scope.evaluate(layoutFacts);
  check(facts.pageOverflowPixels <= 1 && facts.containers.every(container => container.overflowPixels <= 1), `${label}: 페이지·폼 가로 넘침 없음`, facts);
  check(facts.unavailableArtwork.length === 0, `${label}: 이미지 없음 대체 표시 없음`, facts.unavailableArtwork);
  return facts;
}
async function checkArtwork(scope, label) {
  const illustrations = scope.locator('[data-artwork-concept="true"]').filter({ visible: true });
  const facts = [];
  for (let index = 0; index < await illustrations.count(); index += 1) {
    const illustration = illustrations.nth(index);
    await illustration.scrollIntoViewIfNeeded();
    const fact = await waitState(() => illustration.evaluate(element => {
      const image = element.querySelector("img"), rect = element.getBoundingClientRect();
      return { kind: element.getAttribute("data-visual-purpose"), loaded: Boolean(image?.complete && image.naturalWidth > 0 && !image.hidden), unavailable: element.getAttribute("data-artwork-unavailable") === "true", fallback: element.hasAttribute("data-artwork-fallback"), width: rect.width, height: rect.height, src: (image?.currentSrc || image?.src || "").slice(0, 600) };
    }), value => value.loaded && !value.unavailable && value.width > 0 && value.height > 0, `${label}: ${index + 1}번 그림 로드`);
    facts.push(fact);
  }
  current.artworkChecks.push({ label, facts });
  return facts;
}
async function enterCreate() {
  await step("실제 /create 열기", () => page.goto(new URL("/create", base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
  await page.locator('button[data-create-start-selection="draw"]').waitFor({ state: "visible", timeout: 30000 });
  await page.getByTestId("create-start-toolbox").waitFor({ state: "visible" });
}
async function enterFormats() {
  await enterCreate();
  await disclosure("create-start-toolbox");
  await disclosure("create-atelier-disclosure");
  await page.getByTestId("create-grand-atelier-presets").waitFor({ state: "visible", timeout: 30000 });
}
async function diagramFacts(locator) {
  return locator.evaluate(element => {
    const paper = element.querySelector("rect"), box = element.getBoundingClientRect(), rect = paper?.getBoundingClientRect();
    return { width: Number(element.getAttribute("data-create-canvas-width")), height: Number(element.getAttribute("data-create-canvas-height")), svgViewBox: element.querySelector("svg")?.getAttribute("viewBox"), paperWidth: Number(paper?.getAttribute("width")), paperHeight: Number(paper?.getAttribute("height")), ratio: rect && rect.height > 0 ? rect.width / rect.height : null, paper: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null, contained: Boolean(rect && rect.width > 0 && rect.height > 0 && rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1) };
  });
}
function ratioMatches(fact, width, height) {
  return fact.width === width && fact.height === height && fact.contained && fact.ratio !== null && Math.abs(fact.ratio - width / height) <= 0.01 && Math.abs(fact.paperWidth / fact.paperHeight - width / height) < 0.000001;
}
async function formatsJourney() {
  await enterFormats();
  const presets = page.getByTestId("create-grand-atelier-presets");
  check(await presets.locator("[data-create-format]").count() === 4, "기존 네 가지 시작 카드 제공");
  const expected = [
    { id: "webtoon-standard", width: 800, height: 12800, href: "/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=300" },
    { id: "instatoon-square", width: 1080, height: 1080, href: "/studio/new?lane=blank&preset=instatoon-square&width=1080&height=1080&dpi=300" },
    { id: "story-script", href: "/create?intent=my-story" },
    { id: "quick-sketch", width: 1600, height: 1200, href: "/studio/new?kind=illustration&template=quick-sketch" },
  ];
  for (const item of expected) {
    const card = presets.locator(`[data-create-format="${item.id}"]`), link = card.getByRole("link");
    await checkTarget(link, item.id);
    check(await link.getAttribute("href") === item.href, `${item.id}: 기존 실제 링크 보존`, await link.getAttribute("href"));
    if (item.width) check(ratioMatches(await diagramFacts(card.locator("[data-create-canvas-width]")), item.width, item.height), `${item.id}: 실제 비율 도형`, await diagramFacts(card.locator("[data-create-canvas-width]")));
    else check((await checkArtwork(card, item.id)).length === 1, "이야기 카드 실제 그림 한 개");
    await tabTo(link, item.id);
  }
  await presets.scrollIntoViewIfNeeded();
  await checkLayout(presets, "규격 카드");
  await snapshot("format-ratios", presets);
  const square = presets.locator('[data-create-format="instatoon-square"]').getByRole("link");
  await step("4컷 비율 카드로 실제 설정 화면 이동", () => square.click());
  await page.waitForURL(url => url.pathname === "/studio/new" && url.searchParams.get("width") === "1080" && url.searchParams.get("height") === "1080", { timeout: 30000 });
  check(new URL(page.url()).searchParams.get("preset") === "instatoon-square", "선택한 비율의 기존 프리셋 전달", page.url());
  await snapshot("square-settings", page.locator("main"), false);
  current.functionalScope = "네 카드의 그림·href·Tab 접근, 정사각 카드 클릭의 설정 화면 전달. 가로 스케치 생성과 새 원고 생성은 실행하지 않음.";
}
async function readCustom(builder) {
  const width = builder.getByRole("spinbutton", { name: "캔버스 가로 폭 픽셀", exact: true });
  const height = builder.getByRole("spinbutton", { name: "캔버스 세로 높이 픽셀", exact: true });
  return { width: await width.inputValue(), height: await height.inputValue(), output: await builder.getByLabel("만들 원고 규격", { exact: true }).textContent(), href: await builder.getByTestId("create-inline-spec-submit").getAttribute("href"), diagram: await diagramFacts(builder.getByTestId("create-inline-spec-preview")), dpiPressed: await builder.getByRole("button", { name: /해상도/ }).getAttribute("aria-pressed"), teamPressed: await builder.getByRole("button", { name: /팀 공동작업/ }).getAttribute("aria-pressed") };
}
async function expectCustom(builder, width, height, dpi = 350, team = false) {
  return waitState(() => readCustom(builder), value => {
    const url = new URL(value.href, base);
    return value.width === String(width) && value.height === String(height) && value.output === `${width} × ${height} px` && ratioMatches(value.diagram, width, height)
      && url.pathname === "/studio/new" && url.searchParams.get("width") === String(width) && url.searchParams.get("height") === String(height)
      && url.searchParams.get("dpi") === String(dpi) && url.searchParams.has("collab") === team && value.dpiPressed === String(dpi === 350) && value.teamPressed === String(team);
  }, "입력·도형·표시·실제 시작 링크가 같은 규격을 가리킴");
}
async function customJourney() {
  await enterFormats();
  await disclosure("create-pro-tools-disclosure");
  const builder = page.getByTestId("create-inline-spec-builder");
  const width = builder.getByRole("spinbutton", { name: "캔버스 가로 폭 픽셀", exact: true }), height = builder.getByRole("spinbutton", { name: "캔버스 세로 높이 픽셀", exact: true });
  await checkTarget(width, "가로 폭"); await checkTarget(height, "세로 높이");
  // height의 min=320, step=100에 맞는 값으로 시작해야 native ArrowUp이 정확히 한 step 증가한다.
  await step("가로 1200·세로 1620 실제 숫자 입력", async () => { await width.fill("1200"); await height.fill("1620"); });
  await expectCustom(builder, 1200, 1620, 300, true);
  await builder.scrollIntoViewIfNeeded(); await snapshot("custom-portrait", builder);
  await step("숫자 입력의 native ArrowUp", async () => { await width.click(); await page.keyboard.press("ArrowUp"); await height.click(); await page.keyboard.press("ArrowUp"); });
  await expectCustom(builder, 1210, 1720, 300, true);
  const dpi = builder.getByRole("button", { name: /해상도/ }), team = builder.getByRole("button", { name: /팀 공동작업/ });
  await checkTarget(dpi, "해상도"); await checkTarget(team, "팀 공동작업");
  await step("해상도·공동작업 설정 선택", async () => { await dpi.click(); await team.click(); });
  const before = await expectCustom(builder, 1210, 1720);
  for (const id of ["create-pro-tools-disclosure", "create-atelier-disclosure", "create-start-toolbox"]) {
    await disclosure(id, false); await disclosure(id, true);
    const after = await expectCustom(builder, 1210, 1720);
    check(after.href === before.href, `${id}: 접고 다시 열어도 입력·선택·규격 보존`, after);
  }
  await checkLayout(builder, "직접 규격 폼");
  await builder.scrollIntoViewIfNeeded(); await snapshot("custom-restored", builder);
  const submit = builder.getByTestId("create-inline-spec-submit");
  await checkTarget(submit, "이 크기로 시작");
  await tabTo(submit, "이 크기로 시작");
  await step("정한 규격의 실제 링크를 Enter로 열기", () => page.keyboard.press("Enter"));
  await page.waitForURL(url => url.pathname === "/studio/new" && url.searchParams.get("width") === "1210" && url.searchParams.get("height") === "1720" && url.searchParams.get("dpi") === "350" && !url.searchParams.has("collab"), { timeout: 30000 });
  check(true, "설정한 규격의 새 작업 양식으로 전달됨", page.url());
  await snapshot("custom-settings", page.locator("main"), false);
  current.functionalScope = "native 입력·ArrowUp·도식·DPI·협업 설정·접기 수명과 설정 링크 전달. 새 원고 생성 버튼과 서버 쓰기는 실행하지 않음.";
}
async function pipelineJourney() {
  const targets = [
    { href: "/story-lab", label: "기획" },
    { href: "/studio/assets/characters/new", label: "캐릭터·세계" },
    { href: "/studio/comic", label: "대본·콘티" },
    { href: "/studio/new", label: "작화" },
    { href: "/home", label: "검수·협업" },
    { href: "/studio/publish", label: "저장·내보내기" },
    { href: "/production", label: "연재 관리" },
  ];
  for (const [index, target] of targets.entries()) {
    await enterCreate(); await disclosure("create-start-toolbox"); await disclosure("create-workflow-disclosure", true, true);
    const pipeline = page.getByTestId("create-rea-story-pipeline"), links = pipeline.getByRole("list", { name: "제작 순서", exact: true }).getByRole("link");
    await pipeline.waitFor({ state: "visible", timeout: 30000 });
    check(await links.count() === targets.length, "제작과 연재 관리의 일곱 가지 링크");
    if (index === 0) {
      check((await checkArtwork(pipeline, "제작 순서")).length === targets.length, "일곱 단계에 실제 그림 한 개씩 제공");
      for (let position = 0; position < targets.length; position += 1) {
        await checkTarget(links.nth(position), targets[position].label);
        check(await links.nth(position).getAttribute("href") === targets[position].href, `${targets[position].label}: 기존 href`, await links.nth(position).getAttribute("href"));
      }
      const publishNote = await links.nth(5).evaluate(link => document.getElementById(link.getAttribute("aria-describedby") || "")?.textContent);
      check(publishNote?.includes("파일 준비만으로 외부에 게시되지 않아요"), "게시 링크에 실제 게시 범위 안내 연결", publishNote);
      await checkLayout(pipeline, "일곱 단계 그림");
      await pipeline.scrollIntoViewIfNeeded(); await snapshot("pipeline", pipeline);
    }
    const link = links.nth(index);
    await tabTo(link, target.label);
    const navigationStart = current.navigations.length;
    await step(`${target.label}: 실제 Tab 초점에서 Enter`, () => page.keyboard.press("Enter"));
    await waitState(async () => ({ url: page.url(), navigations: current.navigations.slice(navigationStart) }), value => [value.url, ...value.navigations].some(url => new URL(url).origin === base.origin && new URL(url).pathname === target.href), `${target.label}: 키보드로 지정 href에 실제 진입`, 30000);
    await snapshot(`pipeline-${index + 1}-destination`, page.locator("main"), false);
    current.destinations.push({ target: target.href, actualUrl: page.url(), scope: "link activation only; destination production features not tested" });
  }
  current.functionalScope = "일곱 그림의 실제 로드·44px·href·Tab/Enter 이동 및 게시 안내. 도착 화면의 편집·게시 기능이나 자동 원고 생성 결과는 검증하지 않음.";
}
async function longTextJourney() {
  await enterFormats();
  const wizard = page.getByTestId("beginner-instant-comic-wizard"), title = wizard.getByRole("textbox", { name: "제목", exact: true });
  const longTitle = "비가그친새벽헌책방에서내일의일기장을발견한주인공과길고긴여행이야기".repeat(3).slice(0, 60);
  await checkTarget(title, "긴 한국어 제목");
  check(await title.getAttribute("maxlength") === "60", "실제 제목 길이 제한 확인");
  await step("제목에 60자 한국어 입력", () => title.fill(longTitle));
  check(await title.inputValue() === longTitle, "긴 제목 입력값 보존");
  const launchHref = await wizard.getByTestId("biw-launch-cta").getAttribute("href");
  check(new URL(launchHref, base).searchParams.get("title") === longTitle, "긴 제목이 기존 새 작업 링크에 보존됨", launchHref);
  await checkLayout(wizard, "긴 제목 폼"); await snapshot("long-title", wizard);
  await disclosure("create-ai-blueprint-disclosure");
  const composer = page.getByTestId("ai-quick-blueprint-composer");
  await composer.waitFor({ state: "visible", timeout: 30000 });
  const idea = composer.getByRole("textbox", { name: "웹툰 아이디어 한 줄 입력", exact: true });
  const longIdea = "서로다른시간을사는두친구가헌책방의낡은편지를통해잃어버린기억을찾고매일새로운선택을하는이야기입니다. ".repeat(5).slice(0, 200);
  await checkTarget(idea, "긴 한국어 아이디어");
  check(await idea.getAttribute("maxlength") === "200", "실제 아이디어 길이 제한 확인");
  await step("아이디어에 200자 한국어 입력", () => idea.fill(longIdea));
  check(await idea.inputValue() === longIdea, "긴 아이디어 입력값 보존");
  await checkLayout(composer, "긴 아이디어 폼"); await snapshot("long-idea", composer);
  await disclosure("create-ai-blueprint-disclosure", false); await disclosure("create-ai-blueprint-disclosure", true);
  await disclosure("create-start-toolbox", false); await disclosure("create-start-toolbox", true);
  check(await idea.inputValue() === longIdea && await title.inputValue() === longTitle, "AI 도구·전체 도구를 닫았다 열어도 두 입력 보존");
  await checkLayout(page.locator(".create-start-page"), "재열린 도구와 한국어 입력");
  await idea.scrollIntoViewIfNeeded(); await snapshot("long-inputs-restored", composer);
  current.functionalScope = "실제 제목·아이디어 폼의 긴 한국어 입력, 링크 인코딩, 접기 수명과 overflow. AI 생성과 제목을 사용한 원고 생성은 실행하지 않음.";
}

try {
  browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
  for (const profile of profiles) for (const theme of themes) for (const id of cases) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: motion, isMobile: profile.id !== "desktop", hasTouch: profile.id !== "desktop", serviceWorkers: "block", acceptDownloads: false });
    current = { id, viewport: profile.id, dimensions: profile, theme, sourceEvidence, driverSha256, status: "running", steps: [], checks: [], snapshots: [], artworkChecks: [], destinations: [], navigations: [], pageErrors: [], consoleErrors: [], staticHttpErrors: [], blockedRequests: [], fixtureResponses: {}, downloads: [] };
    results.push(current);
    const downloadCleanup = [];
    await context.addInitScript(selectedTheme => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: selectedTheme, studioPreference: selectedTheme }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid"); sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    }, theme);
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base.origin || !["GET", "HEAD"].includes(request.method())) {
        if (current.blockedRequests.length < 100) current.blockedRequests.push({ path: url.pathname, method: request.method(), external: url.origin !== base.origin });
        return route.abort();
      }
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) { const key = `${fixture.status} ${url.pathname}`; current.fixtureResponses[key] = (current.fixtureResponses[key] || 0) + 1; return route.fulfill(fixture); }
      return route.continue();
    });
    await context.routeWebSocket("**", socket => socket.close());
    page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) current.navigations.push(frame.url()); });
    page.on("pageerror", error => current.pageErrors.push(String(error.message || error).slice(0, 1500)));
    page.on("console", message => { if (message.type() === "error" && current.consoleErrors.length < 100) current.consoleErrors.push(message.text().slice(0, 800)); });
    page.on("response", response => { const url = new URL(response.url()); if (url.origin === base.origin && !url.pathname.startsWith("/api/") && response.status() >= 400 && current.staticHttpErrors.length < 100) current.staticHttpErrors.push({ path: url.pathname, status: response.status() }); });
    page.on("download", download => {
      const entry = { filename: download.suggestedFilename(), cancellation: "requested" }; current.downloads.push(entry);
      downloadCleanup.push(download.cancel().then(() => { entry.cancellation = "cancelled"; }, error => { entry.cancellation = "failed"; entry.error = String(error.message || error).slice(0, 500); }));
    });
    try {
      if (id === "formats") await formatsJourney();
      else if (id === "custom") await customJourney();
      else if (id === "pipeline") await pipelineJourney();
      else await longTextJourney();
      current.status = "pass";
    } catch (error) {
      current.status = "fail"; current.error = String(error.message || error).slice(0, 2200);
      try { await snapshot("failed", page.locator("body"), false); } catch (captureError) { current.captureError = String(captureError.message || captureError).slice(0, 800); }
    } finally {
      const cancellations = await Promise.allSettled(downloadCleanup);
      current.downloadCleanup = cancellations.map(result => result.status === "fulfilled" ? "cancelled" : String(result.reason).slice(0, 500));
      await context.close();
      if (current.status === "pass" && (current.pageErrors.length || current.staticHttpErrors.length || current.downloads.length)) { current.status = "fail"; current.error = "pageerror·정적 파일 HTTP 오류 또는 예상하지 않은 다운로드가 관측됨"; }
      current.functionalStatus = current.status;
      current.contrast = summarizeExperienceContrast(current.snapshots.map(entry => entry.contrast));
      if (current.contrast.failed) { current.status = "fail"; current.error ||= "실제 UI의 텍스트 대비 위반 또는 대비 검사 오류가 관측됨"; }
      await writeFile(path.join(output, `${id}-${profile.id}-${theme}.json`), JSON.stringify(current, null, 2));
      console.log(JSON.stringify({ id, viewport: profile.id, theme, status: current.status, complete: results.length, planned: profiles.length * themes.length * cases.length }));
    }
  }
} catch (error) { driverFailure = String(error.message || error).slice(0, 2200); }
finally {
  try { await browser?.close(); } catch (error) { driverFailure ??= String(error.message || error); }
  let sourceEvidenceAfter = null;
  try {
    sourceEvidenceAfter = await experienceAuditSource(root);
    if (JSON.stringify(sourceEvidenceAfter) !== JSON.stringify(sourceEvidence)) driverFailure ??= "실행 중 소스 근거가 바뀌었습니다. 현재 manifest를 확인하고 새 output에 다시 실행하세요.";
  } catch (error) { driverFailure ??= String(error.message || error); }
  const planned = profiles.length * themes.length * cases.length;
  const counts = { pass: results.filter(result => result.status === "pass").length, fail: results.filter(result => result.status === "fail").length, incomplete: results.filter(result => result.status === "running").length, "not-run": planned - results.length };
  const contrast = summarizeExperienceContrast(results.flatMap(result => result.snapshots.map(entry => entry.contrast)));
  const failed = Boolean(driverFailure || counts.fail || counts.incomplete || counts["not-run"] || !results.length);
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, sourceEvidenceAfter, driverSha256, conditions, planned, counts, contrast, results, driverFailure, status: failed ? "fail" : contrast.status === "pass" ? "pass" : "completed-with-boundaries" }, null, 2));
  if (failed) process.exitCode = 1;
}
