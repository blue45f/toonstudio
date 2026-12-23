import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const base = new URL(process.env.STUDIO_QA_BASE_URL ?? "http://127.0.0.1:4187");
assert(["127.0.0.1", "localhost"].includes(base.hostname), "Use an isolated local browser");
const output = process.env.QA_OUT ?? "/tmp/toon-final-unified-workflow";
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const cases = [], failures = [];
const routes = ["/studio/new", "/studio/import", "/studio/assets", "/studio/review", "/studio/versions", "/production", "/help", "/discover", "/ranking", "/market"];
const FOCUSED_ROUTES = new Set(["/studio/new", "/studio/import"]);
const PUBLIC_ROUTES = new Set(["/help", "/discover", "/ranking", "/market"]);

/** 틀마다 전역 이동은 하나고 목적지는 다섯이다. 집중 틀은 돌아가는 길 하나만 둔다. */
async function assertGlobalNavigation(page, frame, width) {
  const workspace = page.getByRole("navigation", { name: "주 메뉴", exact: true });
  if (frame === "focused") {
    assert.equal(await workspace.count(), 0, "A focused page hides the global navigation");
    assert.equal(await page.locator(".workspace-back:visible").count(), 1, "One way back");
    return;
  }
  const wide = width >= 1024;
  const nav = frame === "task" ? workspace : page.getByRole("navigation", { name: wide ? "주요 메뉴" : "빠른 이동", exact: true });
  assert.equal(await nav.count(), 1, "Exactly one GNB");
  const entries = frame === "task" ? "[data-navigation-entry]" : wide ? ".site-header__primary-link" : "[data-mobile-tab]";
  assert.equal(await nav.locator(entries + ":visible").count(), 5, "Five global destinations");
}

/** 음표는 소리가 날 때만 보인다. 평소에는 넓은 화면은 머리의 ⋯, 폰은 아래 탭의 전체 메뉴에서 연다. */
async function assertMusicFromMenu(page, width) {
  assert.equal(await page.getByRole("button", { name: "OST 설정", exact: true }).count(), 0, "The note stays hidden while silent");
  if (width < 768) {
    await page.getByRole("button", { name: "전체 메뉴", exact: true }).click();
    await page.getByRole("dialog", { name: "전체 메뉴", exact: true }).getByRole("button", { name: "배경 음악", exact: true }).click();
  } else {
    await page.locator('[data-slot="workspace-topbar"]').getByRole("button", { name: "작업 화면 도구", exact: true }).click();
    await page.getByRole("menuitem", { name: "배경 음악", exact: true }).click();
  }
  const volume = page.getByLabel("OST 음량", { exact: true });
  await volume.waitFor();
  await page.keyboard.press("Escape");
  await volume.waitFor({ state: "hidden" });
}

try {
  for (const [width, height] of [[1440, 900], [820, 1180], [390, 844], [320, 740]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", locale: "ko-KR" });
    await context.route("**/api/auth/session", (route) => route.fulfill({ json: { user: null } }));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    for (const route of routes) {
      const name = `${route.replaceAll("/", "-").slice(1)}-${width}`, errors = [];
      const capture = error => errors.push(error.message);
      page.on("pageerror", capture);
      try {
        await page.goto(base.origin + route, { waitUntil: "domcontentloaded" });
        await page.locator('main h1').first().waitFor({ state: 'visible' });
        await page.waitForTimeout(1600);
        // 새 작품·가져오기는 집중 틀, 제작 화면은 작업 틀, 도움말·작품·마켓은 공개 틀을 쓴다.
        const frame = FOCUSED_ROUTES.has(route) ? "focused" : PUBLIC_ROUTES.has(route) ? "public" : "task";
        assert.equal(await page.locator('[data-workspace-surface="' + frame + '"]').count(), frame === "public" ? 0 : 1, `${frame} frame owns the page`);
        await assertGlobalNavigation(page, frame, width);
        const geometry = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        assert(geometry.document <= geometry.viewport + 1, `Horizontal overflow: ${JSON.stringify(geometry)}`);
        assert.equal(await page.locator("main").count(), 1, "One main landmark");
        assert.deepEqual(errors, [], "Runtime errors");
        const audio = page.locator('[data-site-ost="mounted"]');
        if (frame === "task" && await audio.count()) assert(await audio.evaluate(el => !!el.closest('#workspace-audio-dock')), "Task OST is in the header, not covering content");
        if (route === "/production") await assertMusicFromMenu(page, width);
        if (route === "/studio/new") {
          const create = page.getByRole('button', { name: /^세로 웹툰 · / });
          await create.waitFor();
          if (width === 1440) assert((await create.boundingBox()).y < height - 80, 'Desktop create action is above the fold');
          assert.equal(await page.getByText('이 기기에 저장됨', { exact: true }).count(), 0, 'No pre-creation saved claim');
          if (width === 1440) {
            const audit = await new AxeBuilder({page}).include('[data-workspace-surface="focused"]').withTags(['wcag2a','wcag2aa']).analyze();
            cases.push({name: 'new-work-accessibility', violations: audit.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)}))});
            assert.deepEqual(audit.violations, [], 'New work accessibility');
          }
        }
        await page.screenshot({ path: path.join(output, name+'.png') });
        cases.push({ name, geometry, errors });
      } catch (error) {
        failures.push({ name, message: String(error) });
        await page.screenshot({ path: path.join(output, name+'-failed.png') }).catch(()=>{});
      } finally { page.off('pageerror', capture); }
    }
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'ko-KR' });
  const writes = [], telemetry = [];
  await context.route('**/api/**', route => {
    const request = route.request();
    if (new URL(request.url()).pathname.endsWith('/auth/session')) return route.fulfill({json:{user:null}});
    // A production build reports page views. Keep telemetry isolated from manuscript writes.
    if (new URL(request.url()).pathname === '/api/analytics/traffic/page-view' && request.method() === 'POST') {
      telemetry.push('/api/analytics/traffic/page-view');
      return route.fulfill({ status: 204 });
    }
    if (!['GET','HEAD','OPTIONS'].includes(request.method())) { writes.push(new URL(request.url()).pathname); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  try {
    await page.goto(base.origin+'/studio/new');
    // 판형 하나를 누르면 이름을 묻지 않고 바로 원고가 열린다.
    await page.getByRole('button',{name:/^세로 웹툰 · /}).click();
    await page.waitForURL(url => url.pathname !== '/studio/new', {timeout:60000});
    const created = page.url();
    assert(new URL(created).pathname.startsWith('/studio/'), 'Creation stays in the actual studio');
    await page.goto(base.origin+'/studio');
    await page.getByRole('link', {name:/^이어서 작업: 새 세로 웹툰/}).first().waitFor({timeout:60000});
    await page.screenshot({path:path.join(output,'created-work-library.png')});
    assert.deepEqual(writes, [], 'Anonymous creation uses local storage, not server writes');
    cases.push({name:'create-and-find-local-work',createdPath:new URL(created).pathname,writes,interceptedTelemetry:telemetry.length});
  } catch (error) { failures.push({name:'create-and-find-local-work',message:String(error)}); }
  finally { await context.close(); }
} finally {
  await browser.close();
  const report = { generatedAt: new Date().toISOString(), base: base.origin, cases, failures };
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  if (failures.length) process.exitCode = 1;
}
