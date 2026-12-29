import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { chromium } from "playwright";

const base = "http://127.0.0.1:4173";
const output = "artifacts/studio-manual";
await mkdir(output, { recursive: true });
const server = spawn("pnpm", ["exec", "vite", "preview", "--config", "apps/web/vite.config.ts", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], { stdio: "inherit" });
const serverExit = new Promise((resolve) => server.once("exit", resolve));
let browser;
const checks = [];
try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Preview server exited before readiness");
    try {
      const response = await fetch(base, { signal: AbortSignal.timeout(1500) });
      if (response.ok) { ready = true; break; }
    } catch { /* readiness retry */ }
    await delay(300);
  }
  assert.ok(ready, "Preview server must start");
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  await context.addInitScript(() => {
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await context.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: null, items: [], data: [] }) }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const more = page.locator(".studio-manual .scene-head__more");
  const menuItem = (name) => page.locator(".more-menu__item").filter({ hasText: new RegExp(`^${name}$`, "u") });
  const search = page.getByRole("searchbox", { name: "매뉴얼 검색어" });
  const firstResultIsBrush = () => page.waitForFunction(() => {
    const cards = document.querySelectorAll(".manual-result");
    return cards.length > 0 && cards.length < 18 && cards[0]?.textContent?.includes("브러시와 지우개");
  });

  // 첫 화면은 그림 지도다. 도구 타일은 접힌 안내를 열어 사용하고, 전체 목차·시작 안내는 ⋯에서 연다.
  const editorMap = page.getByRole("region", { name: "스튜디오 편집기 위치 도식" });
  const toolDisclosure = page.locator("summary").getByText("자주 쓰는 도구 12", { exact: true });
  const toolGroup = page.getByRole("group", { name: "무엇을 하고 싶나요?" });
  await page.goto(`${base}/studio/manual`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "매뉴얼", exact: true, level: 1 }).waitFor();
  assert.match(await page.title(), /스튜디오 매뉴얼/);
  await editorMap.waitFor();
  const mapRegions = editorMap.locator(".manual-map__grid").getByRole("button");
  assert.equal(await mapRegions.count(), 5);
  assert.deepEqual(await mapRegions.evaluateAll((buttons) => buttons.map((button) => [button.getAttribute("aria-label"), button.getAttribute("aria-pressed")])), [
    ["상단 바", "false"], ["도구 레일", "false"], ["캔버스", "false"], ["레이어·속성 패널", "false"], ["페이지 스트립", "false"],
  ]);
  const rail = editorMap.getByRole("button", { name: "도구 레일", exact: true });
  await rail.click();
  assert.equal(await rail.getAttribute("aria-pressed"), "true");
  await editorMap.getByRole("heading", { name: "도구 레일", exact: true }).waitFor();
  await editorMap.getByText("브러시, 지우개, 선택, 채우기, 텍스트", { exact: true }).waitFor();
  assert.ok(await editorMap.getByRole("link").count() > 0, "Map region must link to relevant manual articles");
  await rail.click();
  assert.equal(await rail.getAttribute("aria-pressed"), "false");
  await editorMap.getByRole("button", { name: /화면 바꾸기$/u }).click();
  await page.getByRole("menuitemcheckbox", { name: "3D 캐릭터·배경 작업실", exact: true }).click();
  const threeMap = page.getByRole("region", { name: "3D 캐릭터·배경 작업실 위치 도식" });
  await threeMap.getByRole("button", { name: "3D 뷰포트", exact: true }).waitFor();
  await threeMap.getByRole("button", { name: /화면 바꾸기$/u }).click();
  await page.getByRole("menuitemcheckbox", { name: "스튜디오 편집기", exact: true }).click();
  await editorMap.waitFor();
  assert.equal(await toolGroup.count(), 0, "Core tools are collapsed on the picture home");
  assert.equal(await page.locator("canvas").count(), 0, "Manual must not initialize an editor canvas");
  await page.screenshot({ path: `${output}/desktop-home.png` });
  await toolDisclosure.click();
  await toolGroup.waitFor();
  assert.equal(await toolGroup.getByRole("button").count(), 12);
  const fillTool = toolGroup.getByRole("button", { name: "채우기", exact: true });
  await fillTool.click();
  assert.equal(await fillTool.getAttribute("aria-pressed"), "true");
  await page.locator(".manual-tools__stage figcaption").filter({ hasText: "닫힌 칸을 눌러 채워요" }).waitFor();
  await fillTool.click();
  assert.equal(await fillTool.getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("canvas").count(), 0, "Manual tool preview must not initialize an editor canvas");
  await search.fill("스머지");
  await firstResultIsBrush();
  await search.press("Escape");
  await editorMap.waitFor();
  await toolDisclosure.click();
  await toolGroup.waitFor();
  assert.equal(await toolGroup.getByRole("button").count(), 12);
  await toolDisclosure.click();
  await more.click();
  await menuItem("전체 목차").click();
  await page.getByRole("heading", { name: "전체 목차", exact: true, level: 1 }).waitFor();
  const contents = page.getByRole("navigation", { name: "전체 매뉴얼 목차" });
  assert.equal(await contents.locator("section").count(), 7);
  assert.equal(await contents.locator("section a").count(), 18);
  checks.push("picture map selection and screen switching, 12 core task tiles through disclosure, in-place search, full contents from the more menu");

  await more.click();
  await menuItem("시작 안내").click();
  await page.getByRole("heading", { name: "무엇을 도와드릴까요?", exact: true }).waitFor();
  // 시작 안내는 분류 카드 7장(.manual-category-card)과 그 안의 문서 링크 18개로 구성된다(옛 .manual-card 는 없다).
  assert.equal(await page.locator(".manual-category-card").count(), 7);
  assert.equal(await page.locator(".manual-category-card li a").count(), 18);
  // S1-7: 시작하기 분류의 첫 문서는 "한 화 완성 흐름"이다(인앱 정본 studio-manual-data.ts 순서 고정).
  assert.match(await page.locator(".manual-category-card li a").first().innerText(), /한 화 완성 흐름/);
  assert.equal(await page.locator("canvas").count(), 0, "Manual must not initialize an editor canvas");
  await page.screenshot({ path: `${output}/desktop-index.png` });
  checks.push("getting-started guide, 7 topic cards / 18 articles, independent editor-free route");

  await search.fill("스머지");
  await firstResultIsBrush();
  assert.match(await page.locator(".manual-result").first().innerText(), /브러시와 지우개/);
  await search.fill("not-a-real-term-938271");
  await page.getByRole("heading", { name: "검색 결과가 없어요" }).waitFor();
  await page.getByRole("button", { name: "전체 문서 보기", exact: true }).click();
  assert.equal(await page.locator(".manual-category-card li a").count(), 18);
  await page.getByLabel("매뉴얼 분류", { exact: true }).selectOption("three");
  assert.equal(await page.locator(".manual-result").count(), 2);
  await page.getByRole("button", { name: "검색 초기화" }).click();
  checks.push("ranked alias search including body mentions, empty state, reset, category filtering");

  await page.goto(`${base}/studio/manual/save-recovery#backup`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "저장과 백업, 복구", exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "저장과 백업, 복구", exact: true }).waitFor();
  await page.waitForFunction(() => {
    // 접힌 섹션을 가리키는 주소면 먼저 펴진다. 조각 이동의 계약은 "목표 제목이 앱 셸 머리글 바로 아래(실측 약 97px)로 올라온다"이다.
    const target = document.getElementById("backup");
    if (!target || target.closest("details:not([open])")) return false;
    const targetTop = target.getBoundingClientRect().top;
    return targetTop >= 0 && targetTop <= 200 && targetTop < innerHeight;
  });
  assert.match(await page.title(), /저장과 백업, 복구/);
  await page.screenshot({ path: `${output}/desktop-article.png` });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const backupSection = page.locator('.manual-section[aria-labelledby="backup"]');
  await backupSection.getByRole("button", { name: /섹션 링크 복사$/u }).click();
  await backupSection.locator('button[title="복사됨"]').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /save-recovery#backup$/);
  await more.click();
  await menuItem("매뉴얼 주소 복사").click();
  await page.waitForFunction(async () => /\/studio\/manual\/save-recovery$/u.test(await navigator.clipboard.readText()));
  // 인쇄할 때는 접힌 섹션까지 모두 펴고, 화면용 조작은 종이에 싣지 않는다.
  const closedFolds = page.locator(".manual-section > details:not([open])");
  const closedBefore = await closedFolds.count();
  assert.ok(closedBefore > 0, "Later sections start folded");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  assert.equal(await closedFolds.count(), 0);
  assert.equal(await more.isVisible(), false);
  assert.equal(await page.locator("#main-content").evaluate((element) => getComputedStyle(element).overflow), "visible");
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  assert.equal(await closedFolds.count(), closedBefore);
  checks.push("direct article URL, reload and fragment scrolling, article title, copy with anchor, print unclipping");

  await page.goto(`${base}/studio/manual/not-a-chapter`);
  await page.getByRole("heading", { name: "문서를 찾을 수 없어요", exact: true }).waitFor();
  await page.getByRole("link", { name: "매뉴얼 홈으로 돌아가기" }).click();
  await page.getByRole("heading", { name: "매뉴얼", exact: true, level: 1 }).waitFor();
  await page.keyboard.press("/");
  assert.equal(await search.evaluate((element) => element === document.activeElement), true);
  await search.fill("임시");
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  checks.push("friendly unknown URL, keyboard search, Escape reset");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/studio/manual/save-recovery`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "저장과 백업, 복구, 매뉴얼", exact: true }).click();
  await menuItem("기본 단축키 찾아보기").click();
  await page.waitForURL("**/studio/manual/shortcuts");
  await page.getByRole("heading", { name: "기본 단축키 찾아보기", exact: true, level: 1 }).waitFor();
  await page.locator(".more-menu__item").first().waitFor({ state: "detached" });
  const shortcuts = page.locator('.manual-section[aria-labelledby="shortcut-table"]');
  await shortcuts.locator("summary").click();
  await shortcuts.getByRole("table").waitFor();
  assert.equal(await page.locator("tbody tr").count(), 14);
  assert.equal(await shortcuts.getByRole("row").count(), 15);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Page must not overflow horizontally");
  assert.ok(await page.locator(".studio-manual").evaluate((element) => element.scrollWidth <= element.clientWidth), "Manual must not overflow horizontally");
  await page.screenshot({ path: `${output}/mobile-shortcuts.png` });
  checks.push("390px article switcher, deep link, 14 shortcut rows, no horizontal overflow");
  assert.deepEqual(errors, [], "No uncaught browser exceptions");
  await writeFile(`${output}/results.json`, JSON.stringify({ status: "passed", checks, errors }, null, 2));
  console.log(JSON.stringify({ status: "passed", checks }, null, 2));
} catch (error) {
  await writeFile(`${output}/results.json`, JSON.stringify({ status: "failed", checks, error: String(error) }, null, 2));
  throw error;
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  await Promise.race([serverExit, delay(5000)]);
}
