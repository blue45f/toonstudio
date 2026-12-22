import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import {
  SAMPLE_WALL_PAGE, checkDrawingDesk, checkEpisodeReport, checkFileChoice, checkNightMailReader, checkSeriesReturn, checkShelfActions, checkWebtoonSteps, openStudioPractice,
} from "./webtoon-steps-browser.mjs";
import { checkPublicOpening } from "./public-opening-browser-contract.mjs";
import { installBetaEventDismissal } from "./public-page-event-gate.mjs";

/** 합성 방문자와 로컬 빌드에서만 실행한다. 외부 링크와 생성 도구는 작동시키지 않는다. */
async function measure(page, section, output, label, controls) {
  await expect(section).toBeVisible({ timeout: 25000 });
  await section.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const figures = section.locator("img:visible");
  for (const image of await figures.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node) => node.complete && node.naturalWidth > 0)).toBe(true);
  }
  const report = await section.evaluate((root, selector) => {
    const px = document.createElement("canvas");
    px.width = px.height = 1;
    const ctx = px.getContext("2d", { willReadFrequently: true });
    const luminance = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) return null;
      const linear = (v) => v / 255 <= .04045 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
      return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
    };
    // 고정 스크롤바 여백은 콘텐츠가 아니다. 실제로 가로 스크롤할 수 있는 거리만 측정한다.
    const viewport = document.documentElement.clientWidth;
    const actions = [...root.querySelectorAll(selector)].filter((element) => element.checkVisibility()).map((element) => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      const fg = luminance(css.color);
      const bg = css.backgroundImage === "none" ? luminance(css.backgroundColor) : null;
      const contrast = fg === null || bg === null || !element.textContent.trim()
        ? null : Number(((Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)).toFixed(2));
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        edge: rect.left < -.5 || rect.right > viewport + .5,
        contrast,
      };
    });
    return { width: innerWidth, height: innerHeight, viewport, overflow: Math.max(0, document.documentElement.scrollWidth - viewport), actions };
  }, controls);
  await section.screenshot({ scale: "css", path: `${output}/folio-${label}.png`, animations: "disabled" });
  await writeFile(`${output}/folio-${label}.json`, JSON.stringify(report, null, 2));
  console.log(`UI ${label} ${JSON.stringify(report)}`);
  assert.equal(report.overflow, 0, label + " 가로 넘침");
  assert(report.actions.length > 0, label + " 주요 동작이 보이지 않음");
  for (const action of report.actions) {
    assert(!action.edge && action.width >= 44 && action.height >= 44, label + " 버튼 가장자리·크기");
    if (action.contrast !== null) assert(action.contrast >= 4.5, label + " 단색 버튼 대비 " + action.contrast);
  }
}

/** 첫 화면에서 실제로 받은 큰 파일만 빌드 목록에서 역추적한다. 외부 주소나 본문은 수집하지 않는다. */
function firstPageImports(manifest, scripts, largest) {
  const files = new Set(scripts);
  const visible = new Map(Object.entries(manifest).filter(([, chunk]) => files.has(chunk.file)));
  const parents = new Map();
  for (const [key, chunk] of visible) {
    for (const dependency of chunk.imports ?? []) {
      if (!visible.has(dependency)) continue;
      if (!parents.has(dependency)) parents.set(dependency, new Set());
      parents.get(dependency).add(key);
    }
  }
  const interests = new Set(largest.filter(([file]) => file.endsWith(".js")).map(([file]) => "assets/" + file));
  const paths = [];
  const name = (key) => visible.get(key).file.slice(7).replace(/-[\w-]{8}\.js$/u, "");
  for (const [start, chunk] of visible) {
    if (!interests.has(chunk.file) || chunk.isEntry) continue;
    const visited = new Set([start]);
    const queue = [[start]];
    let matches = 0;
    for (const chain of queue) {
      const key = chain[0];
      const node = visible.get(key);
      if (node.isEntry || node.isDynamicEntry || !parents.has(key)) {
        paths.push(chain.map(name));
        if (++matches >= 4) break;
        continue;
      }
      for (const parent of parents.get(key)) {
        if (visited.has(parent)) continue;
        visited.add(parent);
        queue.push([parent, ...chain]);
      }
    }
  }
  return paths;
}

async function initialImportPaths(page, largest) {
  const file = new URL("../../dist/.vite/manifest.json", import.meta.url);
  const source = await readFile(file, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!source) return [];
  const scripts = await page.evaluate(() => performance.getEntriesByType("resource")
    .filter((item) => item.name.startsWith(location.origin + "/assets/"))
    .map((item) => new URL(item.name).pathname.slice(1))
    .filter((item) => /^assets\/[\w.-]+\.js$/u.test(item)));
  return firstPageImports(JSON.parse(source), scripts, largest);
}

async function firstPageResources(page, output, label, home) {
  const stats = await page.evaluate(async () => {
    // 같은 빌드의 앞뒤 단계만 비교한다. 외부 주소, 화면 텍스트와 계정 정보는 기록하지 않는다.
    const paint = await new Promise((resolve) => {
      if (!globalThis.PerformanceObserver?.supportedEntryTypes.includes("largest-contentful-paint")) {
        resolve(null);
        return;
      }
      const observer = new PerformanceObserver((items) => {
        const last = items.getEntries().at(-1);
        if (!last) return;
        observer.disconnect();
        clearTimeout(timeout);
        resolve({
          element: last.element?.localName,
          cover: last.element?.matches(".home-cover__art, .opening-art") ?? false,
          ms: Math.round(last.startTime),
          loaded: Math.round(last.loadTime),
          rendered: Math.round(last.renderTime),
        });
      });
      const timeout = setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, 500);
      observer.observe({ type: "largest-contentful-paint", buffered: true });
    });
    const staticFiles = performance.getEntriesByType("resource")
      .filter((item) => item.name.startsWith(location.origin + "/assets/"));
    const hints = Array.from(document.head.querySelectorAll("link[data-first-page]"));
    const preloaded = (prefix) => hints.some((link) => link.href?.startsWith(location.origin + "/assets/" + prefix + "-"));
    const covers = performance.getEntriesByType("resource")
      .filter((item) => item.name.startsWith(location.origin + "/brand/ink-tide/scenes/courier-cover-"))
      .map((item) => ({ upright: item.name.includes("-portrait-"), by: item.initiatorType, kb: Math.round(item.encodedBodySize / 1024), start: Math.round(item.startTime) }));
    const ready = performance.getEntriesByType("navigation")[0];
    const offRoute = /\/(?:register-route-chunk-preloaders|DiscoverRecentShelf|MotionWebtoonPage|PersonalInferencePage|EasyComicStudioPage|StudioManualPage|StudioBg3dRetainedOwnerHost|CreatorAdaptiveOnboardingGate|ActiveProjectContextBridge|SiteThemeAmbientArt|RouteAmbientBackdropLayer)-[\w-]+\.js$/u;
    return {
      paint,
      encodedKB: Math.round(staticFiles.reduce((total, item) => total + item.encodedBodySize, 0) / 1024),
      beforePaintKB: paint ? Math.round(staticFiles.reduce((sum, item) => sum + (item.responseEnd <= paint.ms ? item.encodedBodySize : 0), 0) / 1024) : null,
      idleTools: staticFiles.filter((item) => offRoute.test(item.name)).length,
      guestOffer: staticFiles.some((item) => /\/BetaOpenEventGate-[\w-]+\.js$/u.test(item.name)),
      serif: Boolean(document.getElementById("app-serif-webfont")),
      fontKB: Math.round(performance.getEntriesByType("resource")
        .filter((item) => item.name.startsWith(location.origin + "/fonts/"))
        .reduce((sum, item) => sum + item.encodedBodySize, 0) / 1024),
      dpr: devicePixelRatio,
      cover: covers,
      home: preloaded("CreatorHomeExperience"),
      discover: preloaded("DiscoverHubPage"),
      firstPaint: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0),
      ready: Math.round(ready?.domContentLoadedEventEnd ?? 0),
      requests: staticFiles.length,
      decodedKB: Math.round(staticFiles.reduce((total, item) => total + item.decodedBodySize, 0) / 1024),
      largest: staticFiles.filter((item) => item.decodedBodySize > 75000)
        .sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 12)
        .map((item) => [new URL(item.name).pathname.split("/").pop(), Math.round(item.decodedBodySize / 1024)]),
    };
  });
  const paths = await initialImportPaths(page, stats.largest);
  if (paths.length) console.log(`UI imports-${label} ${JSON.stringify(paths)}`);
  console.log(`UI resources-${label} ${JSON.stringify(stats)}`);
  await writeFile(`${output}/folio-resources-${label}.json`, JSON.stringify({ ...stats, paths }, null, 2));
  assert.equal(stats.home, home, "홈 초기 파일 범위");
  assert.equal(stats.discover, !home, "탐색 초기 파일 범위");
  assert.equal(stats.cover.length, home ? 1 : 0, "표지 요청 수");
  assert.equal(stats.idleTools, 0, "기록 없는 첫 화면에서 경로 목록·최근 작품·무관한 편집 도구·계정 안내·선택형 배경을 받지 않음");
  if (home) {
    assert.equal(stats.guestOffer, false, "첫 표지에서는 가입 행사를 받지 않음");
    assert.equal(stats.serif, false, "첫 표지의 글꼴만 준비함");
    assert(["img", "link"].includes(stats.cover[0].by), "홈 첫 표지는 문서가 직접 요청");
    if (stats.dpr >= 3) assert(stats.cover[0].upright, "고밀도 휴대폰에서는 가로 원화 대신 세로 파일 사용");
  }
}

/** 편집기 계정이나 외부 자료가 없어도 보고 움직일 수 있어야 하는 화면들이다. */
export async function assertFolioJourney({ browser, origin, output, check, width, height }) {
  await checkPublicOpening({ browser, origin, output, check, width, height });
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: width < 480 ? 3 : 1, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    performance.setResourceTimingBufferSize(2500);
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem("toonstudio-guest-session-v1", JSON.stringify({ id: "guest_folio", createdAt: Date.now() }));
    localStorage.setItem("toonstudio-creator-experience-mode-v1", JSON.stringify({ mode: "classic" }));
  });
  const page = await context.newPage();
  await installBetaEventDismissal(page);
  page.setDefaultTimeout(12000);
  const open = async (route, selector) => {
    await page.goto(origin + route, { waitUntil: "domcontentloaded" });
    const target = page.locator(selector);
    await expect(target).toBeVisible({ timeout: 25000 });
    return target;
  };
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === origin && /^(?:script|stylesheet|image|font)$/u.test(response.request().resourceType())
      && response.status() >= 400) errors.push(`${response.status()} ${url.pathname}`);
  });
  try {
    await check(`작품 시작과 개인 홈 ${width}`, async () => {
      const hero = await open("/", '[data-home-band="hero"]');
      await measure(page, hero, output, `cover-${width}`, ".home-cover__dock a, .home-cover__dock button");
      await firstPageResources(page, output, `cover-${width}`, true);
      // 둘째 길(작품 보기)은 마지막 컷의 ⋯ 안에 있고, 열어 보기만 해서는 자리를 옮기지 않는다.
      const more = page.locator('[data-home-band="finale"] .more-menu__trigger');
      await more.press("Enter");
      const browse = page.locator('.more-menu__item[href="/discover"]');
      await browse.focus();
      await expect(browse).toBeFocused();
      assert.equal(new URL(page.url()).pathname, "/");
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
      const home = await open("/home", "[data-manuscript-shelf=empty]");
      await expect(page.locator("#workspace-title")).toHaveText("작업 홈");
      await expect(page).toHaveTitle(/작업 홈/u);
      await measure(page, home, output, `home-${width}`, ".workspace-current-actions a");
      await checkShelfActions(home, width);
      await home.locator("[data-tour-target=continue]").click();
      const choices = page.getByTestId("create-start-persona-guide");
      await expect(choices).toBeVisible({ timeout: 25000 });
      const notice = page.locator('.create-notice-slot [data-site-beta-notice-reason="first-visit"]');
      await expect(notice).toBeVisible({ timeout: 15000 });
      const checkNotice = async () => {
        const [banner, cards] = await Promise.all([notice.boundingBox(), choices.boundingBox()]);
        assert.ok(banner && cards && banner.y + banner.height <= cards.y + 0.5, "안내가 작품 선택지를 가림");
      };
      await checkNotice();
      await expect(notice).toContainText("원고는 파일로도 저장");
      await measure(page, choices, output, `create-${width}`, ".create-start-choice-select");
      await notice.locator("[data-site-beta-notice-acknowledge]").press("Enter");
      await expect(notice).toHaveCount(0);
      // 확인한 뒤에도 작업공간 머리의 ⋯에서 백업 안내 전문을 다시 읽을 수 있다.
      await open("/production", "main h1");
      await page.locator(".workspace-more-trigger").press("Enter");
      await page.locator(".more-menu__item").filter({ hasText: /^베타 안내$/u }).press("Enter");
      const details = page.locator('[data-site-beta-notice-reason="requested"]');
      await expect(details.getByText("중요한 작업은 별도 백업", { exact: true })).toBeVisible();
      await details.locator("[data-site-beta-notice-acknowledge]").press("Enter");
      await expect(details).toHaveCount(0);
    });
    await check(`홈 연습장에서 그린 선을 투명 PNG로 받아 다시 쓰기 ${width}`, async () => {
      const stage = await open("/", ".home-try__stage");
      await stage.scrollIntoViewIfNeeded();
      const pad = stage.locator("[data-proof-card=local-sketch]");
      await expect(pad).toHaveAttribute("data-persistence", "yes", { timeout: 18000 });
      await expect(pad).toHaveAttribute("data-stroke-count", "0");
      const palette = pad.getByRole("radiogroup", { name: "잉크 색", exact: true });
      const vermilion = palette.getByRole("radio", { name: "주황", exact: true });
      // 그린 것이 없으면 지울 것도 없다.
      await expect(pad.getByRole("button", { name: "지우기", exact: true })).toHaveAttribute("aria-disabled", "true");
      await palette.getByRole("radio", { name: "먹", exact: true }).focus();
      await page.keyboard.press("End");
      await expect(palette.getByRole("radio", { name: "군청", exact: true })).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(vermilion).toBeFocused();
      await expect(vermilion).toHaveAttribute("aria-checked", "true");
      await expect(palette.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
      const example = pad.getByRole("button", { name: "예시 선 긋기", exact: true });
      await example.press("Enter");
      await expect(pad).toHaveAttribute("data-stroke-count", "1");
      await expect(pad).toContainText("이 브라우저에 남았어요");
      await measure(page, pad, output, `sketch-${width}`, "button");
      const save = pad.getByRole("button", { name: "투명 PNG 받기", exact: true });
      const [file] = await Promise.all([page.waitForEvent("download"), save.press("Enter")]);
      assert.equal(file.suggestedFilename(), "toonstudio-sketch.png");
      const bytes = await readFile(await file.path());
      const picture = await page.evaluate(async (encoded) => {
        const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        const img = await createImageBitmap(new Blob([data], { type: "image/png" }));
        const canvas = document.createElement("canvas");
        const width = canvas.width = img.width;
        const height = canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        img.close();
        const row = ctx.getImageData(0, 0, width, height).data;
        let drawn = false;
        let outside = false;
        for (let i = 3; i < row.length; i += 4) {
          if (!row[i]) continue;
          if (row[i] === 255 && row[i - 3] > row[i - 1]) drawn = true;
          if (Math.floor(i / 4 / width) > height / 2 || (i >> 2) % width < 50) outside = true;
        }
        return { width, height, drawn, outside };
      }, bytes.toString("base64"));
      assert.deepEqual(picture, { width: 1280, height: 960, drawn: true, outside: false });
      await page.reload({ waitUntil: "domcontentloaded" });
      await stage.scrollIntoViewIfNeeded();
      await expect(pad).toHaveAttribute("data-stroke-count", "1", { timeout: 18000 });
      const clear = pad.getByRole("button", { name: "지우기", exact: true });
      await clear.press("Enter");
      await expect(pad).toHaveAttribute("data-stroke-count", "0");
      const undo = pad.getByRole("button", { name: "되돌리기", exact: true });
      await expect(undo).toBeFocused();
      await undo.press("Enter");
      await expect(clear).toBeFocused();
      await expect(pad).toHaveAttribute("data-stroke-count", "1");
    });
    await check(`탐색에서는 홈 원화를 받지 않음 ${width}`, async () => {
      await page.mouse.move(0, 0);
      await open("/discover", "#discover-title");
      await page.waitForLoadState("load");
      await firstPageResources(page, output, `discover-${width}`, false);
    });
    await check(`세 컷 읽기와 같은 회차의 검수 실습, 접은 뒤 키보드 복귀 ${width}`, () =>
      checkNightMailReader({ page, open, measure, output, width }));
    await check(`작품을 읽다 떠오른 장면에서 내 이야기 질문으로 바로 가기 ${width}`, async () => {
      await open("/discover", "#discover-title");
      // 내 이야기로 가는 길은 그림 머리의 ⋯ 안에 있다.
      await page.locator("main .scene-head__more").press("Enter");
      const next = page.locator(".more-menu__item").filter({ hasText: /^3컷 시작$/u });
      await expect(next).toBeVisible();
      await expect(next).toHaveAttribute("href", "/create?intent=my-story");
      await next.press("Enter");
      await expect(page.getByRole("heading", { level: 1, name: "내 이야기를 웹툰으로" })).toBeVisible({ timeout: 25000 });
      await page.goBack();
      await expect(page.locator("#discover-title")).toBeVisible();
    });
    await check(`첫 컷에서 장면 컷과 노을까지, 처음과 끝에 같은 시작 버튼 ${width}`, async () => {
      const hero = await open("/", '[data-home-band="hero"]');
      await expect(hero.locator(".home-cover__start")).toHaveAttribute("href", "/create");
      const start = page.locator('[data-home-band="start"]');
      await expect(start.getByRole("link")).toHaveCount(3);
      await measure(page, start, output, `cuts-${width}`, "a");
      const finale = page.locator('[data-home-band="finale"]');
      await expect(finale.locator(".home-finale__start")).toHaveAttribute("href", "/create");
      await measure(page, finale, output, `finale-${width}`, "a, button");
    });
    await check(`작품 소개에서 회차별 할 일과 그림 보기 ${width}`, async () => {
      const week = await open("/about", ".series-week");
      const issues = week.locator(".series-week__issues button");
      await expect(issues).toHaveCount(3);
      await expect(issues.nth(1)).toHaveAttribute("aria-pressed", "true");
      for (const [index, scene, due] of [[0, "sunset", "공개 전"], [2, "storyboard", "다음 주"], [1, "chase", "금요일 마감"]]) {
        await issues.nth(index).press("Enter");
        await expect(issues.nth(index)).toHaveAttribute("aria-pressed", "true");
        await expect(week.locator("button[aria-pressed=true]")).toHaveCount(1);
        await expect(week.locator("[role=status]")).toContainText(due);
        await expect(week.locator("img")).toHaveAttribute("src", `/brand/ink-tide/${scene}-small.jpg`);
      }
      await measure(page, week, output, `about-${width}`, "button");
    });
    await check(`작업실 소개 여섯 컷에서 원고와 팀 일정으로 이동 ${width}`, async () => {
      await openStudioPractice(page, origin);
      const strip = page.locator(".studio-strip");
      await expect(strip).toBeVisible({ timeout: 25000 });
      const links = strip.locator("a.studio-strip__link");
      await expect(links).toHaveCount(6);
      const destinations = [
        "/story-lab", "/create?intent=my-story", "/studio",
        "/production/projects/sample-project/review", "/studio/publish", "/production",
      ];
      for (const [index, destination] of destinations.entries()) {
        const link = links.nth(index);
        await expect(link).toHaveAttribute("href", destination);
        await link.focus();
        await expect(link).toBeFocused();
        await expect(link.locator(".studio-strip__art svg")).toBeVisible();
      }
      await expect(page.locator("#beta-open-gate-title")).toHaveCount(0);
      await measure(page, strip, output, `strip-${width}`, ".studio-strip__link");
      await links.last().press("Enter");
      await expect(page).toHaveURL(origin + "/production");
      await expect(page.locator(SAMPLE_WALL_PAGE).first()).toBeVisible({ timeout: 30000 });
    });
    await check(`기능 지도에서 검색과 만드는 순서로 검수 찾기 ${width}`, async () => {
      const field = await open("/features", "#features-overview-search");
      await field.fill("원고 ");
      await expect(field).toHaveValue("원고 ");
      await field.pressSequentially("review");
      await expect(page.locator('#features-production a[href="/studio/publish"]')).toBeVisible();
      await field.fill("no-such-feature-1234");
      await page.locator("main .scene-head__more").press("Enter");
      const csv = page.locator(".more-menu__item").filter({ hasText: /^검색 결과 CSV 받기$/u });
      await expect(csv).toHaveAttribute(width < 768 ? "disabled" : "aria-disabled", width < 768 ? "" : "true");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "검색 초기화", exact: true }).press("Enter");
      await expect(field).toBeFocused();
      await page.locator("main summary").filter({ hasText: /^만드는 순서/u }).press("Enter");
      const steps = page.locator('section[aria-labelledby="features-workflow-title"]');
      await steps.getByRole("button", { name: "기획·콘티", exact: true }).focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
      await expect(steps.getByRole("button", { name: "검수·연재 협업", exact: true })).toBeFocused();
      await measure(page, steps, output, `feature-steps-${width}`, "button, a");
      await steps.getByRole("link", { name: "제작 과정에서 보기", exact: true }).press("Enter");
      const sample = page.locator('.stage-cut[data-stage-cut="review"] a[href="/production/projects/sample-project/review"]');
      await expect(sample).toBeVisible();
      await sample.press("Enter");
      await expect(page).toHaveURL(origin + "/production/projects/sample-project/review");
      await expect(page.getByRole("heading", { name: "밤의 우편배달부", level: 1 })).toBeVisible({ timeout: 30000 });
    });
    await check(`작업실 그림의 번호와 설명이 같은 도구 열기 ${width}`, () =>
      checkDrawingDesk({ page, origin, width, height }));
    await check(`일곱 장면으로 제작 순서를 읽고 선택 도구를 지나 연재 관리 열기 ${width}`, () =>
      checkWebtoonSteps({ page, open, measure, output, width }));
    await check(`제작 안내에서 검수·내보내기와 연재 관리를 따로 열기 ${width}`, async () => {
      const cut = page.locator(".stage-cut");
      await open("/about/workflow?stage=save", '.stage-cut[data-stage-cut="save"]');
      await expect(cut.getByRole("link", { name: "저장 열기", exact: true })).toHaveAttribute("href", "/studio/publish");
      await expect(cut).toContainText("저장·내보내기만으로는 공개되지 않아요");
      await open("/about/workflow?stage=release", '.stage-cut[data-stage-cut="release"]');
      const release = cut.getByRole("link", { name: "연재 열기", exact: true });
      await expect(release).toHaveAttribute("href", "/production");
      await measure(page, cut, output, `workflow-${width}`, "a, button");
      await release.press("Enter");
      await expect(page.locator(SAMPLE_WALL_PAGE).first()).toBeVisible({ timeout: 30000 });
      await expect(page).toHaveTitle(/연재 관리/u);
      const wall = page.getByRole("region", { name: "이번 주 원고 벽", exact: true });
      await measure(page, wall, output, `series-${width}`, "a, button");
      await page.locator(".production-home__head .more-menu__trigger").press("Enter");
      await expect(page.locator(".more-menu__item").filter({ hasText: /^새 작품 시작$/u })).toHaveAttribute("href", "/create");
      await page.keyboard.press("Escape");
    });
    await check(`선택한 회차의 공개 기록과 대본, 뒤로 가기 ${width}`, () =>
      checkSeriesReturn({ page, open, measure, output, width }));
    await check(`내보내기의 점검 기록에서 같은 회차로 복귀 ${width}`, () =>
      checkEpisodeReport({ page, open, measure, output, width }));
    await check(`실습 팀의 선택 회차와 교정 그림, 인계 기준 확인 ${width}`, async () => {
      await open("/production", `${SAMPLE_WALL_PAGE} >> nth=0`);
      const pages = page.locator(SAMPLE_WALL_PAGE);
      await expect(pages).toHaveCount(3);
      for (const [index, episode] of [[0, 11], [2, 13], [1, 12]]) {
        await expect(pages.nth(index)).toHaveAttribute("href", `/production/projects/sample-project/episodes/episode-${episode}`);
        await expect(pages.nth(index)).toHaveAccessibleName(new RegExp(`^밤의 우편배달부 ${episode}화`, "u"));
        await pages.nth(index).focus();
        await expect(pages.nth(index)).toBeFocused();
      }
      await pages.nth(1).press("Enter");
      await expect(page.locator('[data-route-ready="production-episode"] h1').filter({ hasText: "12화 · 돌아온 봉투" })).toBeVisible({ timeout: 30000 });
      const example = page.getByTestId("episode-room-rea-redline-bar");
      await expect(example).toHaveJSProperty("open", false);
      await expect(example.locator("image")).toHaveCount(0);
      await example.locator("summary").press("Enter");
      await expect(example).toHaveJSProperty("open", true);
      const art = example.locator("svg[data-lesson]");
      await expect(art).toBeVisible();
      for (const lesson of ["balloon-tail-lead", "lighting-continuity", "anatomical-pose-fix"]) {
        const choice = example.getByTestId("episode-room-rea-layer-" + lesson);
        await choice.press("Enter");
        await expect(choice).toHaveAttribute("aria-pressed", "true");
        await expect(art).toHaveAttribute("data-lesson", lesson);
        if (lesson === "balloon-tail-lead") await measure(page, example, output, `handoff-${width}`, "button, summary");
      }
      await example.locator("summary").press("Enter");
      await expect(example).toHaveJSProperty("open", false);
    });
    await check(`수업 실습 값 전달과 초기화 ${width}`, async () => {
      const lesson = await open("/learn?view=today", ".learn-classroom-feature");
      const range = lesson.locator('input[type="range"]');
      const link = lesson.locator("a.learn-primary");
      const original = await link.getAttribute("href");
      const initial = await range.inputValue();
      await range.press(initial === await range.getAttribute("max") ? "Home" : "End");
      const adjusted = await range.inputValue();
      assert.notEqual(initial, adjusted);
      await expect(link).toHaveAttribute("href", /lesson-step=practice/u);
      const practice = new URL(await link.getAttribute("href"), origin);
      assert.equal(practice.searchParams.get("labValue"), adjusted);
      await measure(page, lesson, output, `learn-${width}`, "a.learn-primary, .learn-feature-study button");
      await lesson.getByRole("button", { name: "실습 예제 초기화" }).click();
      await expect(link).toHaveAttribute("href", original);
      await expect(range).toHaveValue(initial);
    });
    await check(`구도 용어에서 그림을 조절해도 검색 결과 유지 ${width}`, async () => {
      const card = await open("/learn/glossary?term=headroom", ".learn-term-card:has(.learn-framing-study)");
      const slider = card.getByRole("slider", { name: "머리 위 여백" });
      const frame = card.locator(".learn-framing-study svg");
      await slider.press("Home");
      await expect(frame).toHaveAttribute("data-frame-value", "0");
      const before = await frame.locator("g[transform]").first().getAttribute("transform");
      await slider.press("End");
      await expect(frame).toHaveAttribute("data-frame-value", "100");
      assert.notEqual(await frame.locator("g[transform]").first().getAttribute("transform"), before);
      assert.equal(new URL(page.url()).searchParams.get("term"), "headroom");
      await measure(page, card, output, `framing-${width}`, 'input[type="range"], button, summary, .learn-next');
    });
    await check(`항구 관찰과 자료 찾기 ${width}`, async () => {
      await open("/research", "main h1");
      await page.getByRole("main").getByRole("button", { name: "소개·소리·숫자", exact: true }).press("Enter");
      const study = page.locator(".research-scene-study");
      await expect(study).toBeVisible({ timeout: 25000 });
      const expand = study.locator(".research-study-toggle");
      if (await expand.isVisible()) await expand.click();
      const buttons = study.locator(".research-study-lenses button");
      await expect(buttons).toHaveCount(3);
      await buttons.nth(1).press("Enter");
      await expect(study.locator("svg.research-harbor")).toHaveAttribute("data-study-lens", "light");
      await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
      await measure(page, study, output, `study-${width}`, ".research-study-lenses button");
    });
    await check(`생성 요청 없이 외부 도구 비교 ${width}`, async () => {
      const guide = await open("/settings/integrations?view=guide", ".integration-guide");
      const picker = guide.locator(".integration-guide-picker button");
      await expect(picker).toHaveCount(3);
      for (const [index, name] of ["sunset", "storyboard", "chase"].entries()) {
        await picker.nth(index).press("Enter");
        await expect(picker.nth(index)).toHaveAttribute("aria-pressed", "true");
        await expect(guide.locator(".integration-guide-scene img")).toHaveAttribute("src", `/brand/ink-tide/${name}-small.jpg`);
      }
      await measure(page, guide, output, `guide-${width}`, ".integration-guide-picker button");
      await expect(page).toHaveURL((url) => url.searchParams.get("scene") === "motion");
      await page.goBack({ waitUntil: "domcontentloaded" });
      await expect(picker.nth(1)).toHaveAttribute("aria-pressed", "true");
      await expect(guide.locator(".integration-guide-primary")).toHaveAttribute("href", "https://aistudio.google.com/");
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(picker.nth(1)).toHaveAttribute("aria-pressed", "true", { timeout: 25000 });
      const board = guide.locator(".integration-guide-scene img");
      await expect.poll(() => board.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
      if (width <= 480) {
        assert.equal(await board.evaluate((image) => new URL(image.currentSrc).pathname), "/brand/ink-tide/storyboard-small.jpg");
      }
    });
    let projectPath = "";
    let manuscriptPath = "";
    await check(`처음 그린 원고를 새로고침 후 같은 탭에서 다시 열기 ${width}`, async () => {
      const hero = await open("/", '[data-home-band="hero"]');
      const draw = hero.locator(".home-cover__start");
      await draw.click();
      await expect(page).toHaveURL(/\/studio\/p\/[^/]+\/d\/[^/?]+/u, { timeout: 45000 });
      const path = new URL(page.url()).pathname;
      manuscriptPath = path;
      projectPath = path.split("/d/")[0];
      await expect.poll(() => page.evaluate(() => {
        return window.sessionStorage.getItem("toonstudio:tab-document:v1") !== null;
      }), { timeout: 30000 }).toBe(true);
      await open("/", '[data-home-band="hero"]');
      const checkVisit = await page.evaluate(() => {
        const [project, document, scope] = JSON.parse(sessionStorage.getItem("toonstudio:tab-document:v1") ?? "[]");
        const works = JSON.parse(localStorage.getItem("toonspectrum:studio-project-library:v1") ?? "{}");
        const projectEntry = works.projects?.find((item) => item.id === project);
        const pages = JSON.parse(localStorage.getItem("toonspectrum:studio-project-documents:v1:" + encodeURIComponent(project)) ?? "{}");
        return {
          guest: scope === "guest",
          active: projectEntry?.status === "active",
          latest: projectEntry?.lastOpenedDocumentId === document,
          found: pages.documents?.some((item) => item.id === document && item.status === "active") ?? false,
        };
      });
      // 합성 방문자의 상태만 기록한다. 문서 번호·계정·원고 원문은 진단에 포함하지 않는다.
      console.log(`UI visit-${width} ${JSON.stringify(checkVisit)}`);
      assert.deepEqual(checkVisit, { guest: true, active: true, latest: true, found: true });
      const back = page.locator('[data-now-card="document"]').getByRole("link", { name: "원고 이어하기", exact: true });
      await expect(back).toBeVisible({ timeout: 25000 });
      await expect(back).toHaveAccessibleDescription(/새 웹툰/u);
      expect(new URL(await back.getAttribute("href"), origin).pathname).toBe(path);
      await back.press("Enter");
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000 }).toBe(path);
    });
    await check(`작업 홈에서 같은 작품의 회차와 검수를 열고 연재 관리 구분하기 ${width}`, async () => {
      assert.ok(projectPath, "새 원고의 프로젝트가 필요함");
      const desk = await open("/home?project=" + projectPath.split("/").at(-1), ".workspace-home-layout");
      await expect(desk.locator("[data-manuscript-shelf=selected]")).toBeVisible();
      for (const [step, path] of [
        ["story", projectPath + "/story?view=episodes"],
        ["board", projectPath + "/production?view=board"],
        ["review", projectPath + "/review?view=inbox"],
        ["export", projectPath + "/export?view=preflight"],
        ["series", "/production"],
      ]) {
        await expect(desk.locator(`a[data-work-link="${step}"]`)).toHaveAttribute("href", path);
      }
      await measure(page, desk, output, `desk-${width}`, ".workspace-current-actions a, .workspace-worklinks a");
      await checkShelfActions(desk, width);
    });
    await check(`원고를 파일로 받기와 회차 게시 구분하기 ${width}`, () =>
    checkFileChoice({ page, open, measure, output, width, projectPath }));
  await check(`검토 예시에서 말풍선 위치 변경과 원고 복귀 ${width}`, async () => {
      assert.ok(projectPath, "새 원고의 프로젝트가 필요함");
      const example = await open(projectPath + "/review", "[data-studio-project-task=review] .studio-review-example");
      await example.locator("summary").press("Enter");
      const actions = example.locator(".studio-review-example-controls button");
      const stage = example.locator("[data-demo-step]");
      const balloon = stage.locator(".studio-review-speech");
      await expect(actions).toHaveCount(3);
      await expect(stage).toHaveAttribute("data-demo-step", "0");
      const center = await balloon.evaluate((el) => el.getBoundingClientRect().x);
      await actions.nth(1).press("Enter");
      await expect(stage).toHaveAttribute("data-demo-step", "1");
      await expect(stage.locator("i")).toBeVisible();
      await actions.nth(2).press("Enter");
      await expect(actions.nth(2)).toHaveAttribute("aria-pressed", "true");
      await expect(stage.locator("i")).toHaveCount(0);
      await expect.poll(() => balloon.evaluate((el) => el.getBoundingClientRect().x)).toBeLessThan(center);
      await measure(page, example, output, `review-${width}`, ".studio-review-example-controls button");
      const resume = page.locator("[data-studio-project-header-continue=true]").first();
      await expect(resume).toBeVisible();
      assert.equal(new URL(await resume.getAttribute("href"), origin).pathname, manuscriptPath);
    });
    await check(`같은 작품의 검토에서 내보내기로 이동해 세 단계와 규격 확인 ${width}`, async () => {
      assert.ok(projectPath, "새 원고의 프로젝트가 필요함");
      const stage = page.getByRole("navigation", { name: "프로젝트 주요 단계" }).getByRole("button");
      await stage.press("Enter"); const next = page.locator("a.more-menu__item").filter({ hasText: /^배포$/u });
      assert.equal(new URL(await next.getAttribute("href"), origin).pathname, projectPath + "/export");
      await next.press("Enter");
      const panel = page.getByTestId("studio-export-panel");
      await expect(panel).toBeVisible({ timeout: 30000 });
      await expect(stage).toHaveText("배포");
      const specs = panel.locator("summary").filter({ hasText: /^연재 규격과 순서/u });
      await specs.press("Enter");
      await expect(specs).toBeFocused();
      const route = panel.locator(".studio-export-route");
      const steps = route.locator("button");
      await expect(steps).toHaveCount(3);
      await expect(route.locator("[aria-current=step]")).toHaveCount(1);
      await measure(page, route, output, `export-${width}`, "button");
      for (const step of await steps.all()) {
        await step.press("Enter");
        await expect.poll(() => step.evaluate((el) => el.getAttribute("aria-controls") === document.activeElement?.id)).toBe(true);
      }
      const map = panel.locator(".studio-export-page-map");
      await expect(map).toBeVisible();
      await expect(map.locator("figcaption b")).toHaveText(/\d+ × \d+ px/u);
      await expect(map.locator(".studio-reading-window > svg")).toBeVisible();
      const strip = map.locator(".studio-export-map-strip");
      if (await strip.count()) {
        await expect(strip.locator("button[aria-pressed=true]")).toHaveCount(1);
      } else {
        await expect(map.getByRole("button", { name: /페이지 규격 확인/u })).toHaveCount(0);
      }
      const slider = map.getByRole("slider", { name: "원고에서 볼 위치" });
      if (await slider.count()) {
        const viewport = map.locator("[data-reading-viewport]");
        const first = await viewport.getAttribute("viewBox");
        await slider.press("End");
        await expect(slider).toHaveAttribute("aria-valuetext", /100%/u);
        await expect(viewport).not.toHaveAttribute("viewBox", first);
        await slider.press("Home");
        await expect(viewport).toHaveAttribute("viewBox", first);
      }
      assert(await map.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), "출력 순서 가로 넘침");
      await map.screenshot({ scale: "css", path: `${output}/folio-page-map-${width}.png`, animations: "disabled" });
      await panel.locator("summary").filter({ hasText: /^다음 화/u }).press("Enter");
      const afterExport = panel.getByTestId("studio-export-next-episode");
      await measure(page, afterExport, output, `next-episode-${width}`, "a");
      const nextLinks = afterExport.locator("a");
      await expect(nextLinks.nth(0)).toHaveAttribute("href", projectPath + "/story?view=episodes");
      await expect(nextLinks.nth(1)).toHaveAttribute("href", "/production");
    });
    await check(`이야기 자료 북마크에서 스토리 연구실 열기 ${width}`, async () => {
      await page.goto(origin + "/research/story", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/story-lab$/u, { timeout: 25000 });
      await expect(page.locator("#main-content")).toBeVisible({ timeout: 25000 });
      await expect(page).toHaveTitle(/스토리 연구실/u);
    });
    await check(`정적 자원과 화면 예외 ${width}`, async () => assert.deepEqual(errors, []));
  } finally {
    await context.close();
  }
}

/** 로컬 데모에서만 앱의 인증 화면을 확인한다. 외부 계정 연결은 제공하지 않고 폼을 전송하지 않는다. */
export async function assertFolioAccount({ browser, origin, output, check, width, height }) {
  const hasTouch = width < 768;
  const context = await browser.newContext({
    viewport: { width, height }, locale: "ko-KR", hasTouch, isMobile: hasTouch,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  const page = await context.newPage();
  await installBetaEventDismissal(page);
  page.setDefaultTimeout(12000);
  await page.route("**/auth/providers*", (route) => route.fulfill({ json: {} }));
  try {
    await check(`로그인과 가입 전환·닫기·초점 복귀 ${width}`, async () => {
      await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
      const trigger = page.locator('button[data-auth-trigger="signed-out"]:visible').first();
      await expect(trigger).toBeVisible({ timeout: 24000 });
      if (hasTouch) await trigger.tap();
      else await trigger.click();
      const modal = page.locator('[data-auth-modal="true"]');
      const login = modal.getByRole("tab", { name: "로그인" });
      const signup = modal.getByRole("tab", { name: "회원가입" });
      await expect(login).toBeVisible({ timeout: 20000 });
      await expect(hasTouch ? login : modal.locator('input[name="email"]')).toBeFocused();
      await login.press("ArrowRight");
      await expect(signup).toBeFocused();
      await expect(signup).toHaveAttribute("aria-selected", "true");
      await expect(modal.getByRole("tabpanel", { name: "회원가입" })).toBeVisible();
      await measure(page, modal, output, `signup-${width}`, '[role="tab"], button[type="submit"]');
      await modal.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(modal.getByRole("button", { name: "로그인 창 닫기" })).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press("Escape");
      await expect(modal).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
    await check(`계정 화면과 입력 순서 ${width}`, async () => {
      await page.goto(origin + "/auth/login", { waitUntil: "domcontentloaded" });
      const form = page.locator("[data-auth-form]");
      await expect(form).toHaveAttribute("data-auth-mode", "login", { timeout: 22000 });
      await expect(page.locator(".auth-manuscript img:visible")).toHaveCount(hasTouch ? 1 : 2);
      const login = form.getByRole("tab", { name: "로그인" });
      await login.press("End");
      await page.keyboard.press("Tab");
      await expect(form.locator('input[name="email"]')).toBeFocused();
      // 표시 이름은 고르는 항목이라 접혀 있고, 펼치면 바로 이어서 적을 수 있다.
      const nickname = form.locator('input[name="name"]');
      await expect(nickname).toBeHidden();
      await form.locator("details").filter({ has: page.locator('input[name="name"]') }).locator("summary").press("Enter");
      await nickname.focus();
      await expect(nickname).toBeFocused();
      await form.getByRole("tab", { name: "회원가입" }).press("Home");
      await expect(login).toBeFocused();
      await measure(page, form, output, `login-${width}`, '[role="tab"], button[type="submit"]');
    });
  } finally {
    await context.close();
  }
}

/** 앱에 넣는 HTML·그림과 연결 스크립트를 그대로 사용한다. 기기 권한은 사용하지 않고 서버 응답은 격리한다. */
export async function assertMobileShell({ browser, output, check }) {
  const root = new URL("../../apps/mobile/shell/", import.meta.url);
  const files = ["index.html", "offline.html", "server.js", "launch.js", "offline.js", "mobile.css", "icon-192.png"];
  const host = "https://localhost";
  const scenarios = [
    { width: 320, height: 568, colorScheme: "light", scale: 1 },
    { width: 375, height: 812, colorScheme: "dark", scale: 1 },
    { width: 812, height: 375, colorScheme: "light", scale: 1 },
    { width: 375, height: 812, colorScheme: "dark", scale: 2 },
  ];
  for (const { width, height, colorScheme, scale } of scenarios) {
    const label = `offline-${width}-${scale}`;
    await check(`앱의 오프라인 안내와 재연결 ${width} · 글자 ${scale}배`, async () => {
      const context = await browser.newContext({
        viewport: { width, height }, colorScheme, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
      });
      try {
        const errors = [];
        const page = await context.newPage();
        page.on("pageerror", (error) => errors.push(error.name));
        // 기기 설정이 없을 때는 안내에 머문다. 재연결 주소도 로컬 응답으로만 확인한다.
        await page.addInitScript(() => {
          if (location.pathname === "/offline.html") window.toonStudioMobileServerUrl = "https://localhost/";
        });
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          const file = files.find((item) => url.pathname === "/" + item);
          if (url.origin === host && file) {
            return route.fulfill({ path: fileURLToPath(new URL(file, root)) });
          }
          if (url.origin === host && (url.pathname === "/" || url.pathname === "/favicon.ico")) {
            return route.fulfill({ status: 204 });
          }
          errors.push("허용하지 않은 요청");
          return route.abort();
        });
        await page.goto(host + "/index.html");
        await expect(page.getByRole("status")).toContainText("연결 설정");
        await expect(page.locator("#retry")).toBeHidden();
        await expect(page.locator(".skeleton-stage")).toBeHidden();
        await page.goto(host + "/offline.html");
        await page.evaluate((factor) => { document.documentElement.style.fontSize = factor * 100 + "%"; }, scale);
        const retry = page.getByRole("button", { name: "다시 연결" });
        const link = page.getByRole("link", { name: "스튜디오 열기" });
        await expect(link).toHaveAttribute("href", host + "/");
        await expect(page.locator(".skeleton-stage .gull")).toHaveCSS("animation-name", "none");
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await expect(page.getByRole("status")).toContainText("연결이 끊겼어요");
        await measure(page, page.locator("main"), output, label, "#retry, #open-studio");
        await page.keyboard.press("Tab");
        await expect(retry).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(link).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(retry).toBeFocused();
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await expect(page.getByRole("status")).toContainText("연결이 감지됐어요");
        await Promise.all([
          page.waitForRequest(host + "/", { timeout: 5000 }),
          retry.press("Enter"),
        ]);
        await expect(retry).toHaveAttribute("aria-disabled", "true");
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await expect(retry).not.toHaveAttribute("aria-disabled", "true");
        await expect(retry).toBeFocused();
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
}
