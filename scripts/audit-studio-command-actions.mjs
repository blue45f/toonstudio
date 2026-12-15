#!/usr/bin/env node
/** 검색 제공 상태와 구분하여, 격리 원고의 실제 UI 결과가 보이는 명령만 실행한다. */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/studio-command-actions"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("실행 검증은 격리된 로컬 원고에서 실행하세요.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const allGroups = ["tools", "density", "view", "layers", "color-vision", "rulers"];
const groups = process.env.AUDIT_GROUPS?.split(",").map((group) => group.trim()) || allGroups;
if (groups.some((group) => !allGroups.includes(group)) || new Set(groups).size !== groups.length) throw new Error("AUDIT_GROUPS에는 tools,density,view,layers,color-vision,rulers를 중복 없이 사용하세요.");
const targets = process.env.AUDIT_TARGETS?.split(",").map((target) => target.trim());
const availableTargets = profiles.flatMap((profile) => allGroups.map((group) => `${group}-${profile.name}`));
if (targets && (targets.some((target) => !availableTargets.includes(target)) || new Set(targets).size !== targets.length)) throw new Error("AUDIT_TARGETS에는 view-desktop,tools-mobile 같은 그룹-화면 조합을 중복 없이 사용하세요.");
const runs = profiles.flatMap((profile) => groups.map((group) => ({ profile, group }))).filter(({ profile, group }) => !targets || targets.includes(`${group}-${profile.name}`));
if (!runs.length || (targets && runs.length !== targets.length)) throw new Error("AUDIT_GROUPS와 AUDIT_TARGETS가 요청한 화면을 제외합니다. 두 필터의 조합을 확인하세요.");
await mkdir(path.join(output, "screenshots"), { recursive: true });
const results = [];
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
try {
  for (const { profile, group } of runs) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    await context.addInitScript(() => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) return route.fulfill(fixture);
      if (!["GET", "HEAD"].includes(route.request().method())) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const result = { group, viewport: profile.name, sourceEvidence, commands: [], pageErrors: [], status: "running", setup: "fresh-local-guest-canvas; no server writes" };
    page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 500)));
    try {
      await page.goto(new URL("/studio/canvas", base).href, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForFunction(async () => {
        const { getStudioCommandExecutionBindings } = await import("/src/domains/creator/hardware/command-execution-registry.ts");
        const { hasStudioCommandSearchHost } = await import("/src/domains/creator/studio-help-center-channel.ts");
        return hasStudioCommandSearchHost() && getStudioCommandExecutionBindings().size > 0 && Boolean(document.querySelector("#studio-menubar button, #studio-menubar summary"));
      }, undefined, { timeout: 45000 });
      const labels = await page.evaluate(async () => {
        const { STUDIO_COMMAND_CATALOG } = await import("/src/domains/creator/studio-command-catalog.ts");
        return Object.fromEntries(STUDIO_COMMAND_CATALOG.map((command) => [command.id, command.labels.find((label) => label.locale === "ko")?.label ?? command.id]));
      });
      const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const execute = async (id, observe, verify, description, nativeAction) => {
        const entry = { id, label: labels[id], description, status: "running", actions: nativeAction ? [nativeAction.label] : ["편집 캔버스로 초점 이동", "F1", "명령 범위", "한국어 이름 입력", "실제 결과 행 클릭"] };
        result.commands.push(entry);
        try {
          const modalInspector = page.locator("#studio-inspector[aria-modal='true']").filter({ visible: true });
          if (await modalInspector.count()) {
            await page.keyboard.press("Escape");
            await modalInspector.waitFor({ state: "hidden" });
            entry.preparation = "실제 Escape로 모바일 작업 패널을 닫은 뒤 원고 단축키를 사용";
          }
          await page.waitForFunction(async () => {
            const { hasStudioCommandSearchHost } = await import("/src/domains/creator/studio-help-center-channel.ts");
            return hasStudioCommandSearchHost();
          });
          // 새 원고 제목 입력에 초점이 있으면 F1을 받지 않는 기존 편집기 계약을 지킨다.
          const viewport = page.locator("[data-studio-canvas-viewport]").filter({ visible: true }).first();
          await viewport.focus();
          await frame();
          entry.focusBeforeKey = await viewport.evaluate((element) => document.activeElement === element);
          if (!entry.focusBeforeKey) throw new Error("명령 실행 전 실제 캔버스의 초점이 준비되지 않았습니다.");
          entry.before = await observe();
          if (nativeAction) {
            await nativeAction.run();
            entry.offeredAction = "native-user-control";
          } else {
          await page.keyboard.press("F1");
          const input = page.getByPlaceholder("도구나 기능 이름으로 찾기", { exact: true });
          await input.waitFor();
          await page.locator("button[data-scope='command']").click();
          await input.fill(labels[id]);
          await frame();
          const row = page.getByRole("option").filter({ has: page.getByText(labels[id], { exact: true }) });
          if (await row.count() !== 1) throw new Error(`${id}: 이름이 일치하는 명령 행이 하나가 아닙니다.`);
          entry.offeredAction = await row.getAttribute("data-action");
          if (entry.offeredAction !== "execute" || await row.getAttribute("aria-disabled") === "true") {
            entry.status = "blocked"; entry.reason = await row.innerText(); await page.keyboard.press("Escape"); return entry;
          }
          await row.click();
          await input.waitFor({ state: "hidden" });
          }
          if (["tools", "view"].includes(group) && profile.name === "mobile" && await modalInspector.count()) {
            await page.keyboard.press("Escape");
            await modalInspector.waitFor({ state: "hidden" });
            entry.afterPreparation = "실제 Escape로 작업 패널을 닫아 현재 캔버스와 모바일 도구·보기 상태를 확인";
          }
          const deadline = Date.now() + 5000;
          do {
            await frame();
            entry.after = await observe();
            if (verify(entry.before, entry.after)) break;
          } while (Date.now() < deadline);
          entry.status = verify(entry.before, entry.after) ? "pass" : "fail";
          if (entry.status === "fail") entry.reason = "명령은 UI에서 실행했으나 명시한 결과 상태를 확인하지 못했습니다.";
        } catch (error) { entry.status = "fail"; entry.reason = error.message; await page.keyboard.press("Escape").catch(() => undefined); }
        const screenshot = `screenshots/${profile.name}-${group}-${result.commands.length}-${id}.png`;
        await page.screenshot({ path: path.join(output, screenshot), animations: "disabled" });
        entry.screenshot = screenshot;
        return entry;
      };
      const density = () => page.locator("[data-studio-editor='true']").first().getAttribute("data-studio-ui-density");
      if (group === "tools") {
        if (profile.name === "mobile") {
          await page.locator("[data-studio-mobile-editing-dock='true'] [data-studio-mobile-primary-actions='true']").filter({ visible: true }).waitFor({ timeout: 30000 });
          result.mobileDockPreparation = "비동기 모바일 도크가 실제로 표시된 뒤 초기 도구 상태를 수집";
        }
        for (const [id, tool] of [["tool.eraser", "eraser"], ["tool.pen", "pen"], ["tool.select", "select"], ["tool.fill", "fill"]]) {
          const controlSelector = profile.name === "desktop" ? `[data-studio-rail-tool-id='${tool}']`
            : tool === "pen" ? "[data-studio-mobile-primary-actions='true'] [data-studio-primary-action='draw']"
            : tool === "eraser" ? "[data-studio-mobile-primary-actions='true'] [data-studio-mobile-tool='eraser']" : null;
          const observeTool = () => page.evaluate((selector) => {
            const visible = (element) => {
              if (!element || element.closest("[inert], [hidden], [aria-hidden='true']") || !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
              const rect = element.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight;
            };
            const viewport = [...document.querySelectorAll("[data-studio-canvas-viewport]")].find(visible);
            const summary = viewport?.querySelector("[data-studio-canvas-a11y-summary='true']");
            const descriptionIds = viewport?.getAttribute("aria-describedby")?.split(/\s+/) || [];
            return {
              viewportVisible: visible(viewport),
              summaryLinked: Boolean(summary?.id && descriptionIds.includes(summary.id)),
              currentTool: summary?.textContent?.match(/활성 도구 ([^,]+)/)?.[1]?.trim() || null,
              controls: selector ? [...document.querySelectorAll(selector)].map((element) => ({ pressed: element.getAttribute("aria-pressed"), visible: visible(element) })) : [],
            };
          }, controlSelector);
          const ready = (state) => state.viewportVisible && state.summaryLinked && typeof state.currentTool === "string" && (!controlSelector || state.controls.some((control) => control.visible));
          const selected = (state) => tool === "eraser" ? state.currentTool?.startsWith("지우개(") : tool === "pen" ? state.currentTool?.startsWith("펜(") : state.currentTool === (tool === "select" ? "선택 도구" : "채우기");
          const changed = await execute(id, observeTool, (before, after) => ready(before) && ready(after) && !selected(before) && selected(after) && (!controlSelector || after.controls.some((control) => control.visible && control.pressed === "true")), `현재 도구 ${tool}의 선택 변화만 확인; 획·채우기 픽셀 편집 성공과 구분`, tool === "select" ? { label: "공식 오브젝트 선택 단축키 V", run: () => page.keyboard.press("v") } : undefined);
          changed.evidence = controlSelector ? "visible-tool-control-and-visible-canvas-accessible-description" : "visible-canvas-linked-accessible-tool-description";
          if (changed.status !== "pass") break;
        }
      } else if (group === "density") {
        for (const mode of ["full", "focus", "simple"]) await execute(`window.density-${mode}`, density, (_before, after) => after === mode, `편집기 화면 구성 ${mode}`);
        const canvasOnly = () => page.evaluate(() => ({ enabled: document.documentElement.getAttribute("data-studio-canvas-only") === "true", restore: Boolean(document.querySelector("[data-studio-canvas-only-restore='true']")) }));
        await execute("window.canvas-only", canvasOnly, (before, after) => before.enabled !== after.enabled && after.enabled && after.restore, "캔버스만 보기와 복귀 버튼");
        await execute("window.canvas-only", canvasOnly, (before, after) => before.enabled && !after.enabled, "화면에 제공한 복귀 버튼으로 원래 화면 복귀", { label: "캔버스만 보기 복귀 버튼 클릭", run: () => page.locator("[data-studio-canvas-only-restore='true']").click() });
      } else if (group === "view") {
        const opened = await execute("tool.zoom", () => page.locator("[data-studio-view-tools-hud='zoom']").isVisible(), (_before, after) => after, "확대 도구의 실제 배율 HUD 열기", { label: "공식 확대 도구 단축키 Z", run: () => page.keyboard.press("z") });
        if (opened.status !== "pass") throw new Error("배율 HUD를 열지 못해 후속 배율 명령을 실행하지 않았습니다.");
        const zoom = async () => Number(await page.getByLabel("캔버스 확대율 입력", { exact: true }).filter({ visible: true }).inputValue());
        await execute("view.actual-pixels", zoom, (_before, after) => after === 100, "배율100% 표시");
        await execute("view.zoom-in", zoom, (before, after) => Number.isFinite(before) && Number.isFinite(after) && before > 0 && after > before, "실제 확대 배율 증가");
        await execute("view.zoom-out", zoom, (before, after) => Number.isFinite(before) && Number.isFinite(after) && after > 0 && after < before, "실제 축소 배율 감소");
        await execute("view.actual-pixels", zoom, (_before, after) => after === 100, "배율100% 복구");
      } else if (group === "color-vision") {
        const filter = () => page.locator("[data-studio-post-processing-scope]").first().evaluate((element) => element.style.filter);
        for (const mode of ["grayscale", "protanopia", "deuteranopia", "tritanopia"]) await execute(`view.color-vision-${mode}`, filter, (_before, after) => after.includes(`cvd-${mode}`), `${mode} 보기 필터 적용; 출력 픽셀 증거와 구분`);
        await execute("view.color-vision-original", filter, (_before, after) => !after.includes("cvd-"), "색각 미리보기 원본으로 복구");
      } else if (group === "rulers") {
        const rulers = () => page.locator("[data-studio-canvas-rulers='true']").evaluateAll((elements) => elements.map((element) => ({ axes: [...element.querySelectorAll("[data-studio-ruler-axis]")].map((axis) => axis.getAttribute("data-studio-ruler-axis")), visible: element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) })));
        const initial = await rulers();
        if (profile.name === "mobile") {
          result.commands.push({ id: "view.canvas-rulers", label: labels["view.canvas-rulers"], status: "blocked", actions: [], observed: initial, reason: "375px 화면은 StudioCanvasRulerBars의 hidden lg:block 계약으로 시각 눈금자를 제공하지 않습니다. 숨은 DOM 전환을 성공으로 세지 않으며 명령을 실행하지 않았습니다.", supportBoundary: "desktop-fine-pointer-22px" });
        } else {
          const visibleAxes = (state) => state.some((item) => item.visible && item.axes.includes("x") && item.axes.includes("y"));
          const changed = await execute("view.canvas-rulers", rulers, (before, after) => visibleAxes(before) ? after.length === 0 : before.length === 0 && visibleAxes(after), "실제 표시된 x/y px 눈금자 전환");
          if (changed.status === "pass") await execute("view.canvas-rulers", rulers, (_before, after) => initial.length === 0 ? after.length === 0 : visibleAxes(after), "성공한 눈금자 전환 후 최초 표시 상태 복구");
        }
      } else {
        result.commands.push({ id: "layer.new-raster", label: labels["layer.new-raster"], status: "blocked", actions: [], reason: "검색의 layer.new-raster는 도움말 경계이며 미구현 legacy 새 레이어 단축키 표시는 제거됐습니다. 이 driver는 해당 단축키를 실행하지 않습니다. 실제 다이얼·모바일 새 레이어 생성과 동일 ID 실행 취소·복원은 별도 native action 감사에서 확인합니다.", supersededBy: "scripts/audit-studio-drawing-layer-action.mjs" });
      }
      result.status = result.commands.some((command) => command.status === "fail") ? "fail" : result.commands.every((command) => command.status === "blocked") ? "blocked" : result.commands.some((command) => command.status === "blocked") ? "partially-blocked" : "pass";
      if (result.status === "blocked") {
        result.screenshot = `screenshots/${profile.name}-${group}-blocked.png`;
        await page.screenshot({ path: path.join(output, result.screenshot), animations: "disabled" });
      }
    } catch (error) { result.status = "fail"; result.error = error.message; }
    finally { await context.close(); }
    results.push(result);
    await writeFile(path.join(output, `${group}-${profile.name}.json`), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ group, viewport: profile.name, status: result.status, commands: result.commands.map((command) => ({ id: command.id, status: command.status, reason: command.reason })) }));
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, selectedTargets: runs.map(({ profile, group }) => `${group}-${profile.name}`), conditions: "격리 게스트 원고·API503·GPU비활성; 명시한 UI 상태만 실제 실행 증거", uniqueCommandIds: [...new Set(results.flatMap((result) => result.commands.map((command) => command.id)))], results }, null, 2));
}
if (results.some((result) => result.status === "fail")) process.exitCode = 1;
