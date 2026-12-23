import { readFile } from "node:fs/promises";
import { buffer } from "node:stream/consumers";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { studioHistoryControlSelector } from "../scripts/lib/studio-verify-history-controls.mts";

import { choosePoseFileOutput } from "./fixtures/poser-output";
import { isPoserPage, openPoserPageTool, openPoserTool, poserPageFileItem } from "./fixtures/poser-page";
import { closeDrawingInspector } from "./helpers/studio-ai-drawing-layer-ui";
import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";
import { restoreIfPrompted, waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { downloadStudioProjectBackup } from "./helpers/studio-project-backup";

type JsonRecord = Record<string, unknown>;
const FILE_MENU = "데생 인형 파일·공유 메뉴 (내보내기, 가져오기, 공유, 사진 포즈)";
const EXPECTED_MODEL = "fixture-returned-hand-reference";
const releasePending = new WeakMap<Page, () => void>();
function record(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("실제 JSON 객체가 없습니다.");
  return Object.fromEntries(Object.entries(value));
}
function mobile(page: Page) { return (page.viewportSize()?.width ?? 1440) < 768; }
async function activate(target: Locator) {
  await expect(target).toHaveCount(1, { timeout: 10_000 });
  await target.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(target).toBeVisible({ timeout: 10_000 });
  if (mobile(target.page())) await target.tap({ timeout: 10_000 }); else await target.click({ timeout: 10_000 });
}
function history(page: Page, kind: "undo" | "redo") {
  return page.locator(studioHistoryControlSelector(kind))
    .or(page.getByRole("button", { name: kind === "undo" ? "되돌리기" : "다시 하기", exact: true }))
    .filter({ visible: true }).first();
}
async function fixtureApi(page: Page) {
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
  const requests: { body: JsonRecord; operationId: string | null }[] = [], blocked: string[] = [], models: string[] = [];
  const expectedFailureUrls = new Set<string>(), consoleErrors: { text: string; url: string }[] = [], pageErrors: string[] = [];
  const pending: (() => void)[] = [];
  let mode: "success" | "hold" | "forbidden" = "success", output = "";
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
  page.on("response", response => {
    if ([403, 503].includes(response.status()) && new URL(response.url()).pathname.startsWith("/api/")) expectedFailureUrls.add(response.url());
  });
  page.on("request", request => { if (/\.onnx$/iu.test(new URL(request.url()).pathname)) models.push(request.url()); });
  await page.route("**/api/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/session")) {
      await route.fulfill({ json: { authenticated: true, user: { id: "123e4567-e89b-42d3-a456-000000000059",
        name: "원근·손 검증 작가", email: "hands@example.test", image: null, role: "creator" } } }); return;
    }
    if (path.endsWith("/studio-ai/status")) {
      await route.fulfill({ json: { configured: false, provider: "none", model: "", providers: [], capabilities: [], requiresAuth: true,
        images: { configured: true, model: "fixture-default", width: 1024, height: 1024, userDailyLimit: 20,
          references: { configured: true, model: "fixture-reference-alias", maxReferences: 2, maxEdge: 1024 } } } }); return;
    }
    if (path.endsWith("/studio-ai/images") && request.method() === "POST") {
      const requestMode = mode;
      requests.push({ body: record(request.postDataJSON()), operationId: await request.headerValue("idempotency-key") });
      if (requestMode === "forbidden") {
        await route.fulfill({ status: 403, json: { error: "forbidden", message: "Fixture reference permission denied" } }); return;
      }
      if (requestMode === "hold") await new Promise<void>(resolve => pending.push(resolve));
      if (!output) throw new Error("응답 PNG fixture가 준비되지 않았습니다.");
      try {
        await route.fulfill({ json: { provider: "cloudflare", model: EXPECTED_MODEL,
          image: { contentType: "image/png", base64: output.split(",")[1], width: 256, height: 256 },
          quota: { utcDate: "2026-12-09", userRemaining: 19, userDailyLimit: 20 } } });
      } catch (cause) {
        // 중단한 브라우저 요청은 늦은 응답을 받을 수 없다. 기존 E2E의 닫힌 요청 경계만 허용한다.
        if (!/Target closed|Target page|Request.*(intercept|handled)|Invalid InterceptionId|Route is already handled/iu.test(String(cause))) throw cause;
      }
      return;
    }
    await route.fallback();
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (/\.onnx$/iu.test(url.pathname)) { await route.abort(); return; }
    if (request.method() === "POST" && !url.pathname.startsWith("/api/") && /images|generate|chat\/completions|responses/u.test(url.pathname)) {
      blocked.push(url.origin + url.pathname); await route.abort();
    } else await route.fallback();
  });
  await page.addLocatorHandler(page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기" }), async () => {
    await page.getByRole("button", { name: "나중에 설정", exact: true }).click({ timeout: 10_000 });
  });
  const release = () => { mode = "success"; for (const resolve of pending.splice(0)) resolve(); };
  releasePending.set(page, release);
  return { requests, blocked, models, pageErrors, consoleErrors, expectedFailureUrls,
    setMode: (value: typeof mode) => { mode = value; }, setOutput: (value: string) => { output = value; }, release };
}

/** PNG/실제 요청의 JPEG를 브라우저로 디코딩한다. 제품 저장소에는 접근하지 않는다. */
async function pixels(page: Page, source: string) {
  return page.evaluate(async dataUrl => {
    const image = new Image(); image.src = dataUrl; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d"); if (!context) throw new Error("픽셀 디코더가 없습니다.");
    context.drawImage(image, 0, 0);
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const halves = [new Set<string>(), new Set<string>()], visible = [0, 0];
    let opaque = 0;
    const woodRows = new Set<number>();
    for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
      const index = (y * canvas.width + x) * 4, a = rgba[index + 3] ?? 0;
      const side = x < canvas.width / 2 ? 0 : 1;
      if (a === 255) opaque += 1;
      // 화면 중앙의 기본 나무 인형만 골라 격자·조작 패드를 제외한 전신 높이를 잰다.
      if (x > canvas.width / 3 && x < canvas.width * 2 / 3 && a === 255
        && (rgba[index] ?? 0) > (rgba[index + 2] ?? 0) + 32
        && (rgba[index + 1] ?? 0) > (rgba[index + 2] ?? 0) + 7) woodRows.add(y);
      if (a > 0) { visible[side] = (visible[side] ?? 0) + 1; halves[side]?.add([rgba[index], rgba[index + 1], rgba[index + 2], a].join(",")); }
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(rgba).buffer));
    return { width: canvas.width, height: canvas.height, figureRatio: woodRows.size / canvas.height, opaque, visible, uniqueColors: halves.map(half => half.size),
      rgbaSha256: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") };
  }, source);
}
async function outputFixture(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256;
    const context = canvas.getContext("2d"); if (!context) throw new Error("응답 PNG를 만들 수 없습니다.");
    context.fillStyle = "#3178cc"; context.fillRect(0, 0, 256, 256); return canvas.toDataURL("image/png");
  });
}
async function importPose(poser: Locator, file: JsonRecord) {
  const page = poser.page();
  let action = poser.getByRole("button", { name: "가져오기", exact: true });
  if (await isPoserPage(poser)) action = await poserPageFileItem(page, "import", activate);
  else if (mobile(page)) {
    await activate(poser.getByRole("button", { name: FILE_MENU, exact: true }));
    const menu = page.getByRole("menu", { name: FILE_MENU, exact: true });
    action = menu.getByRole("menuitem", { name: /^가져오기/u });
  }
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), activate(action)]);
  await picker.setFiles({ name: "pose.mannequin", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
}

async function verifyDuoTarget(poser: Locator, info: TestInfo, original: JsonRecord, surface: "page" | "modal") {
  const page = poser.page();
  const stage = poser.locator('[data-studio-mannequin-stage="true"]');
  const { params, pose } = original;
  await importPose(poser, { kind: original.kind, version: 2, params, pose, partner: { params, pose, offset: [0.76, 0, 0], yawRad: -0.4 } });
  const group = stage.getByRole("group", { name: "조작할 인형", exact: true });
  const partner = group.getByRole("button", { name: "상대", exact: true });
  await activate(partner);
  await expect(partner).toHaveAttribute("aria-pressed", "true");
  const buttons = await group.getByRole("button").evaluateAll(items => items.map(item => {
    const { width, height } = item.getBoundingClientRect();
    return { width, height };
  }));
  expect(buttons).toHaveLength(2);
  expect(buttons.every(button => button.height >= 44 && button.width >= 44)).toBe(true);
  expect(await stage.evaluate(element => {
    const box = element.getBoundingClientRect();
    return !!document.elementFromPoint(box.x + box.width / 2, box.y + 34)?.closest("[data-studio-mannequin-viewport]");
  })).toBe(true);
  if (surface === "page") await openPoserPageTool(poser, "빠른 조절", activate);
  const bar = page.getByTestId("studio-3d-pose-quick-gizmo-bar").filter({ visible: true });
  const handMenu = bar.locator("summary").filter({ hasText: /손 파지/u });
  if (surface === "page") await activate(handMenu);
  await activate(bar.getByTestId("quick-region-btn-fingers"));
  await expect(partner).toHaveAttribute("aria-pressed", "true");
  await expect(stage.getByRole("button", { name: "선택 관절 위 회전", exact: true })).toBeEnabled();
  await expect(bar.getByTestId("quick-multi-hand-sync-btn")).toHaveAttribute("aria-pressed", "false");
  const grip = bar.getByTestId("quick-hand-grip-coffee-cup");
  await activate(grip);
  await expect(grip).toBeInViewport({ ratio: 1 });
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath(surface === "modal" ? "pose-mobile-partner.png" : "pose-page-partner.png") });
  await activate(group.getByRole("button", { name: "주인공", exact: true }));
  await expect(grip).toHaveAttribute("aria-pressed", "false");
  await activate(partner);
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  const undoPose = bar.getByRole("button", { name: "포즈 되돌리기", exact: true });
  const redoPose = bar.getByRole("button", { name: "포즈 다시 실행", exact: true });
  await expect(undoPose).toBeEnabled();
  await expect(redoPose).toBeDisabled();
  await activate(undoPose);
  await expect(grip).toHaveAttribute("aria-pressed", "false");
  await expect(redoPose).toBeEnabled();
  await activate(redoPose);
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  if (surface === "page") await activate(handMenu);
  const authored = await exportPose(page, poser, info, "duo-grip-" + surface);
  const hands = record(record(authored.partner).hands);
  expect(record(record(hands.fingerPose).left).index).toEqual([62, 62, 62]);
  await test.step("상대의 왼손 검지만 고정한 채 양손을 펴고 한 단계로 되돌린다", async () => {
    await openPoserTool(poser, "포즈", activate);
    const toggle = poser.getByRole("button", { name: "손가락 고정과 쥐기" });
    await activate(toggle);
    const lock = poser.getByRole("button", { name: "상대 왼손 검지 고정" });
    await activate(lock);
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    const locks = poser.getByRole("button", { name: /^상대 (왼손|오른손) .+ 고정$/u });
    await expect(locks).toHaveCount(10);
    const geometry = await locks.evaluateAll(items => items.map(item => {
      const { width, height } = item.getBoundingClientRect();
      return { width, height };
    }));
    expect(geometry.every(item => item.width >= 44 && item.height >= 44)).toBe(true);
    const strength = poser.getByRole("slider", { name: "전체 쥐기", exact: true });
    await strength.scrollIntoViewIfNeeded();
    await strength.press("Home");
    await expect(strength).toHaveAttribute("aria-valuetext", "0%");
    expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0);
    await page.screenshot({ path: info.outputPath("pose-lock-" + surface + ".png") });
    const edited = await exportPose(page, poser, info, "locked-grip-" + surface);
    const fingers = record(record(record(edited.partner).hands).fingerPose);
    expect(record(fingers.left).index).toEqual([62, 62, 62]);
    expect(record(fingers.left).middle).toEqual([0, 0, 0]);
    expect(record(fingers.right).index).toEqual([0, 0, 0]);
    expect(edited.hands).toEqual(authored.hands);
    // 독립 편집기는 파일을 내보내기 전에 손 메뉴를 닫는다. 옆 패널의 실행 취소를 사용한다.
    await activate(surface === "page" ? poser.getByRole("button", { name: /^되돌리기 \(\d+개 가능\)$/u }) : undoPose);
    const undone = await exportPose(page, poser, info, "undo-locked-grip-" + surface);
    expect(record(undone.partner).hands).toEqual(hands);
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await activate(lock);
    await activate(toggle);
    await openPoserTool(poser, "카메라", activate);
  });
  await importPose(poser, original);
  await expect(group).toHaveCount(0);
  await importPose(poser, authored);
  await expect(partner).toBeVisible();
  const reopened = await exportPose(page, poser, info, "duo-grip-reopened-" + surface);
  expect(record(reopened.partner).hands).toEqual(hands);
  expect(reopened.hands).toEqual(authored.hands);
  await importPose(poser, original);
  await expect(group).toHaveCount(0);
}

async function auditPoseTools(poser: Locator, info: TestInfo, original: JsonRecord) {
  const page = poser.page();
  const toolbar = poser.getByRole("toolbar", { name: "핵심 포즈 조작", exact: true });
  const toggle = toolbar.getByRole("button", { name: "추가 포즈 도구", exact: true });
  const mirror = toolbar.getByTestId("quick-mirror-lr-btn");
  if (mobile(page)) {
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(mirror).toBeHidden();
    await activate(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  } else {
    await expect(toggle).toBeHidden();
  }
  await expect(mirror).toBeVisible();
  const chips = toolbar.locator("button:visible, select:visible");
  const sizes = await chips.evaluateAll(elements => elements.map(element => {
    const { width, height } = element.getBoundingClientRect();
    return { width, height };
  }));
  expect(sizes).toHaveLength(mobile(page) ? 9 : 8);
  expect(sizes.every(size => size.width >= 44 && size.height >= 44)).toBe(true);
  if (mobile(page)) {
    const presets = poser.getByTestId("studio-3d-pose-quick-gizmo-bar").locator("summary").filter({ hasText: /손 파지/u });
    await activate(presets);
    const open = poser.getByTestId("quick-hand-grip-open-hand");
    await open.scrollIntoViewIfNeeded();
    await expect(open).toBeInViewport({ ratio: 1 });
    const stage = poser.locator('[data-studio-mannequin-stage="true"]');
    await expect(stage).toBeInViewport({ ratio: 1 });
    expect((await stage.boundingBox())?.height).toBeGreaterThanOrEqual(184);
    await page.screenshot({ path: info.outputPath("pose-mobile-tools.png") });
    await verifyDuoTarget(poser, info, original, "modal");
    await activate(presets);
    await activate(toggle);
    await expect(mirror).toBeHidden();
    expect((await stage.boundingBox())?.height).toBeGreaterThanOrEqual(256);
  }
}
async function assertViewport(poser: Locator, info: TestInfo) {
  const canvas = poser.locator('[data-studio-mannequin-viewport="true"] canvas');
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await canvas.scrollIntoViewIfNeeded();
  await expect.poll(async () => canvas.evaluate(element => {
    if (!(element instanceof HTMLCanvasElement)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width >= 100 && rect.height >= 100 && element.width >= 100 && element.height >= 100;
  }), { timeout: 10_000 }).toBe(true);
  expect(await canvas.evaluate(element => element instanceof HTMLCanvasElement && Boolean(element.getContext("webgl2")))).toBe(true);
  const controls = poser.getByRole("group", { name: "선택 관절 회전", exact: true });
  if (await isPoserPage(poser)) {
    // 독립 화면의 회전 버튼은 돌릴 관절을 고른 뒤에 나타난다.
    await openPoserTool(poser, "관절", activate);
    await poser.getByRole("combobox", { name: "편집할 관절 선택", exact: true }).selectOption("leftUpperArm");
  }
  await expect(controls).toBeVisible();
  const viewport = await canvas.boundingBox();
  const rotation = await controls.boundingBox();
  if (!viewport || !rotation) throw new Error("인형 뷰포트나 관절 회전 버튼을 찾지 못했습니다.");
  // 기본 전신 구도에서 화면 가운데 1/3은 다리와 발끝까지 비워 둔다.
  expect(rotation.x + rotation.width).toBeLessThanOrEqual(viewport.x + viewport.width / 3);
  const directions = controls.getByRole("button");
  await expect(directions).toHaveCount(4);
  for (const direction of await directions.all()) {
    const bounds = await direction.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  await info.attach("real-viewport", { body: JSON.stringify({ viewport, rotation }), contentType: "application/json" });
}
async function exportPose(page: Page, poser: Locator, info: TestInfo, label: string) {
  let action: Locator;
  if (await isPoserPage(poser)) action = await poserPageFileItem(page, "export", activate);
  else if (mobile(page)) {
    await activate(poser.getByRole("button", { name: FILE_MENU, exact: true }));
    const menu = page.getByRole("menu", { name: FILE_MENU, exact: true });
    await expect(menu).toBeVisible({ timeout: 10_000 });
    action = menu.getByRole("menuitem", { name: "내보내기 — 포즈 및 체형 JSON 다운로드", exact: true });
  } else action = poser.getByRole("button", { name: "내보내기", exact: true }).filter({ visible: true });
  await expect(action).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), activate(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(label + ".mannequin"); await download.saveAs(path);
  const document = record(JSON.parse((await readFile(path)).toString("utf8")));
  expect(document.params).toBeDefined(); expect(document.pose).toBeDefined();
  return document;
}
async function capturePng(page: Page, poser: Locator, info: TestInfo, label: string) {
  const action = poser.locator("button").filter({ hasText: /^PNG로 저장$/u });
  await action.scrollIntoViewIfNeeded(); await expect(action).toBeEnabled({ timeout: 30_000 });
  // 이 비교에서는 강도 변경만 수행한다. 매번 다시 프레이밍해 원근 차이를 가리지 않는다.
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), activate(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(label + ".png"); await download.saveAs(path);
  const bytes = await readFile(path);
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const decoded = await pixels(page, "data:image/png;base64," + bytes.toString("base64"));
  expect(decoded.width).toBe(bytes.readUInt32BE(16)); expect(decoded.height).toBe(bytes.readUInt32BE(20));
  expect(decoded.width).toBeGreaterThan(100); expect(decoded.height).toBeGreaterThan(100);
  await expect(action).toBeEnabled({ timeout: 30_000 });
  // 캡처 안내의 실제 종료를 기다려 다음 비교에서 레이아웃 상태를 맞춘다.
  await expect(poser.getByText(/^PNG로 저장했어요 \(/u)).toBeHidden({ timeout: 10_000 });
  return decoded;
}
async function openEditor(page: Page, url = "/studio/canvas") {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const entry = mobile(page) ? '[data-studio-clarity-more-trigger="true"]'
    : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]';
  await expect(page.locator(entry).filter({ visible: true }).first()).toBeVisible({ timeout: 120_000 });
}
async function readProjectPage(page: Page) {
  const download = await downloadStudioProjectBackup(page, undefined, "project", 30_000);
  expect(await download.failure()).toBeNull();
  const stream = await download.createReadStream(); if (!stream) throw new Error("정본 원고 백업 스트림이 없습니다.");
  const archive = record(JSON.parse((await buffer(stream)).toString("utf8")));
  const data = record(record(archive.payload).data);
  if (!Array.isArray(data.pagesList)) throw new Error("정본 원고 페이지가 없습니다.");
  const current = data.pagesList.map(record).find(item => item.id === data.currentPageId);
  if (!current || !Array.isArray(current.elements)) throw new Error("현재 페이지 요소가 없습니다.");
  return { ...current, elements: current.elements.map(record) };
}
async function projectElements(page: Page) {
  return (await readProjectPage(page)).elements;
}
async function openModalPoser(page: Page, info: TestInfo, initialPose?: JsonRecord) {
  const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
  if (!await workflow.isVisible()) {
    const menu = await openStudioMainMenu(page, "ai"); await activate(menu.locator('[data-studio-menu-item-id="ai-assist"]'));
  }
  await expect(workflow).toBeVisible({ timeout: 10_000 });
  await activate(workflow.getByRole("button", { name: "콘티", exact: true }));
  await activate(workflow.getByRole("button", { name: "3D 포즈·카메라 열기", exact: true }));
  const poser = page.getByRole("dialog", { name: "3D 데생 인형", exact: true });
  await expect(poser).toBeVisible({ timeout: 120_000 });
  await assertViewport(poser, info);
  if (initialPose) await auditPoseTools(poser, info, initialPose);
  await openPoserTool(poser, "카메라", activate);
  const assist = poser.getByTestId("composition-image-assist"); await assist.scrollIntoViewIfNeeded();
  const hands = assist.getByRole("checkbox", { name: "좌우 손 확대 참조 추가", exact: true });
  await expect(hands).toBeEnabled({ timeout: 30_000 });
  if (!await hands.isChecked()) await activate(hands.locator(".."));
  await expect(hands).toBeChecked();
  return { poser, assist };
}
async function closeModal(poser: Locator) {
  await poser.page().keyboard.press("Escape");
  await expect(poser).toBeHidden({ timeout: 30_000 });
}
function originalPoseFields(document: JsonRecord) {
  return Object.fromEntries(["params", "pose", "hands", "partner", "imported"].filter(key => key in document).map(key => [key, document[key]]));
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});
test.afterEach(async ({ page }) => { releasePending.get(page)?.(); releasePending.delete(page); });
for (const [width, height] of [[1440, 900], [375, 812]]) {
  test.describe(width + "px 원근 과장과 손 확대 참조", () => {
    test.use({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768 });
    test("서로 바라보기는 자세와 손을 유지하고 두 인형을 함께 복원한다", async ({ page }, info) => {
      test.setTimeout(180_000);
      const api = await fixtureApi(page);
      await page.goto("/studio/poser", { waitUntil: "domcontentloaded" });
      const poser = page.locator('[data-studio-mannequin-dialog="true"][data-studio-mannequin-presentation="page"]');
      await expect(poser).toBeVisible({ timeout: 120_000 });
      await expect(page.getByTestId("studio-poser-engine-status")).toHaveAttribute("data-engine-state", "ready", { timeout: 120_000 });
      const source = await exportPose(page, poser, info, "initial");
      await importPose(poser, {
        ...source, version: 2,
        partner: {
          params: { ...record(source.params), heightCm: 153 },
          pose: source.pose, handPresetId: "hand-fist", offset: [0.68, 0, 0.85], yawRad: -2.7,
        },
      });
      await openPoserTool(poser, "포즈", activate);
      const gaze = poser.getByRole("button", { name: "서로 바라보기", exact: true });
      await expect(gaze).toBeEnabled();
      const initial = await exportPose(page, poser, info, "before-gaze");
      const bounds = await gaze.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
      await activate(gaze);
      await expect(poser.getByRole("button", { name: "상대 되돌리기", exact: true })).toBeEnabled();
      await page.screenshot({ path: info.outputPath("matched-gaze.png") });
      const changed = await exportPose(page, poser, info, "after-gaze");
      const withoutGaze = (person: JsonRecord) => {
        const pose = record(person.pose);
        const body = Object.entries(record(pose.joints)).filter(([name]) => name !== "head" && name !== "neck");
        return { ...pose, joints: Object.fromEntries(body) };
      };
      for (const [before, after] of [[initial, changed], [record(initial.partner), record(changed.partner)]]) {
        expect(before.pose).not.toEqual(after.pose);
        expect(withoutGaze(after)).toEqual(withoutGaze(before));
        for (const key of ["params", "hands", "offset", "yawRad", "rig"]) expect(after[key]).toEqual(before[key]);
      }
      await activate(poser.getByRole("button", { name: "상대 되돌리기", exact: true }));
      const undone = await exportPose(page, poser, info, "undo-gaze");
      expect(originalPoseFields(undone)).toEqual(originalPoseFields(initial));
      await activate(poser.getByRole("button", { name: "상대 다시 실행", exact: true }));
      const restored = await exportPose(page, poser, info, "redo-gaze");
      expect(originalPoseFields(restored)).toEqual(originalPoseFields(changed));
      await importPose(poser, source);
      await expect(gaze).toHaveCount(0);
      await importPose(poser, changed);
      await expect(gaze).toBeEnabled();
      const readback = await exportPose(page, poser, info, "reopened-gaze");
      expect(originalPoseFields(readback)).toEqual(originalPoseFields(changed));
      expect(api.requests).toEqual([]);
      expect(api.pageErrors).toEqual([]);
    });

    test("실제 비례·0% 복원과 두 참조 요청·취소·권한 거절을 확인한다", async ({ page }, info) => {
      test.setTimeout(360_000);
      const api = await fixtureApi(page);
      await page.goto("/studio/poser", { waitUntil: "domcontentloaded" });
      const poser = page.locator('[data-studio-mannequin-dialog="true"][data-studio-mannequin-presentation="page"]');
      await expect(poser).toBeVisible({ timeout: 120_000 });
      await expect(page.getByTestId("studio-poser-engine-status")).toHaveAttribute("data-engine-state", "ready", { timeout: 120_000 });
      if (!mobile(page)) {
        const view = poser.locator('[data-studio-mannequin-viewport="true"] canvas');
        for (const size of [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width, height }]) {
          await page.setViewportSize(size);
          await expect.poll(async () => {
            const png = await view.screenshot();
            return (await pixels(page, "data:image/png;base64," + png.toString("base64"))).figureRatio;
          }, { timeout: 15_000 }).toBeGreaterThan(0.57);
        }
      }
      await assertViewport(poser, info); await choosePoseFileOutput(page, activate); await openPoserTool(poser, "카메라", activate);
      const controls = poser.locator('[data-studio-mannequin-perspective="true"]');
      await controls.scrollIntoViewIfNeeded();
      const profile = controls.getByRole("combobox", { name: "원근 과장 방식", exact: true });
      const strength = controls.getByRole("slider", { name: /원근 과장 강도/u });
      await expect(strength).toBeEnabled({ timeout: 30_000 });
      await profile.selectOption("simple"); await strength.press("Home");
      await expect(controls).toHaveAttribute("data-strength", "0");
      await activate(poser.getByTitle("카메라 초기 위치로", { exact: true }));
      const documentBefore = await exportPose(page, poser, info, "perspective-before-" + width);
      const original = await capturePng(page, poser, info, "perspective-original-" + width);
      await strength.scrollIntoViewIfNeeded(); await strength.press("End");
      await expect(controls).toHaveAttribute("data-strength", "200");
      const simple = await capturePng(page, poser, info, "perspective-simple-" + width);
      await profile.selectOption("comic"); await expect(controls).toHaveAttribute("data-profile", "comic");
      const comic = await capturePng(page, poser, info, "perspective-comic-" + width);
      const documentComic = await exportPose(page, poser, info, "perspective-comic-" + width);
      expect(record(documentComic.rig).perspectiveExaggeration).toEqual({ profile: "comic", strength: 200 });
      expect(originalPoseFields(documentComic)).toEqual(originalPoseFields(documentBefore));
      expect(simple.rgbaSha256).not.toBe(original.rgbaSha256); expect(comic.rgbaSha256).not.toBe(simple.rgbaSha256);
      await activate(controls.getByRole("button", { name: "과장 끄기", exact: true }));
      await expect(controls).toHaveAttribute("data-strength", "0");
      const restored = await capturePng(page, poser, info, "perspective-restored-" + width);
      expect(restored).toEqual(original);
      const documentRestored = await exportPose(page, poser, info, "perspective-restored-" + width);
      expect(originalPoseFields(documentRestored)).toEqual(originalPoseFields(documentBefore));
      await controls.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("perspective-controls-" + width + ".png") });
      for (const control of [profile, strength, controls.getByRole("button", { name: "과장 끄기", exact: true })]) {
        const bounds = await control.boundingBox(); expect(bounds?.width).toBeGreaterThanOrEqual(44); expect(bounds?.height).toBeGreaterThanOrEqual(44);
      }
      const contrast = await new AxeBuilder({ page }).include('[data-studio-mannequin-perspective="true"]').withRules(["color-contrast"]).analyze();
      expect(contrast.violations).toEqual([]);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBe(0);
      expect(api.requests).toEqual([]);

      if (!mobile(page)) await verifyDuoTarget(poser, info, documentRestored, "page");
      await openEditor(page); api.setOutput(await outputFixture(page));
      const baseline = await projectElements(page);
      let modal = await openModalPoser(page, info, documentRestored);
      expect(api.requests).toEqual([]);
      const handLabel = modal.assist.getByRole("checkbox", { name: "좌우 손 확대 참조 추가", exact: true }).locator("..");
      await handLabel.evaluate(label => label.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
      await expect(handLabel).toBeInViewport({ ratio: 1 });
      const handBounds = await handLabel.boundingBox();
      expect(handBounds?.width).toBeGreaterThanOrEqual(44); expect(handBounds?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("hand-reference-option-" + width + ".png") });
      const handContrast = await new AxeBuilder({ page }).include('[data-studio-mannequin-hand-reference="true"]').withRules(["color-contrast"]).analyze();
      expect(handContrast.violations).toEqual([]);
      const generate = () => modal.assist.locator("button").filter({ hasText: /^이 구도로 생성하기$/u });
      await activate(generate());
      await expect.poll(() => api.requests.length, { timeout: 30_000 }).toBe(1);
      const request = api.requests[0]; if (!request || !Array.isArray(request.body.references)) throw new Error("실제 두 참조 요청이 없습니다.");
      expect(request.body.references).toHaveLength(2); expect(request.operationId).toBeTruthy();
      const sent: Awaited<ReturnType<typeof pixels>>[] = [];
      for (const [index, item] of request.body.references.entries()) {
        const image = record(item);
        if (typeof image.contentType !== "string" || typeof image.base64 !== "string") throw new Error("참조 이미지 바이트가 없습니다.");
        sent.push(await pixels(page, "data:" + image.contentType + ";base64," + image.base64));
        if (index === 1) {
          await info.attach("pose-hand-closeups-" + width, { body: Buffer.from(image.base64, "base64"), contentType: image.contentType });
        }
      }
      const primary = sent[0], hands = sent[1]; if (!primary || !hands) throw new Error("참조 픽셀 두 장이 없습니다.");
      expect(hands.width).toBe(1016); expect(hands.height).toBe(508);
      expect(hands.visible.every(count => count > 100)).toBe(true); expect(hands.uniqueColors.every(count => count > 8)).toBe(true);
      expect(hands.rgbaSha256).not.toBe(primary.rgbaSha256);
      expect(request.body.prompt).toEqual(expect.stringContaining("Reference image 1: Left and right hand close-ups"));
      await expect(modal.assist.getByRole("status").filter({ hasText: "생성 이미지를 캔버스에 넣었어요." })).toBeVisible({ timeout: 30_000 });
      await closeModal(modal.poser);
      const appliedPage = await readProjectPage(page);
      const applied = appliedPage.elements;
      expect(applied).toHaveLength(baseline.length + 1);
      const oldIds = new Set(baseline.map(item => item.id)), added = applied.filter(item => !oldIds.has(item.id));
      expect(added).toHaveLength(1);
      expect(added[0]).toMatchObject({ type: "image", width: 256, height: 256,
        aiProvenance: { provider: "cloudflare", model: EXPECTED_MODEL, action: "generated", transport: "server" } });
      await activate(history(page, "undo")); expect(await projectElements(page)).toEqual(baseline);
      await activate(history(page, "redo")); expect(await projectElements(page)).toEqual(applied);
      await activate(history(page, "undo")); expect(await projectElements(page)).toEqual(baseline);

      modal = await openModalPoser(page, info); api.setMode("hold"); await activate(generate());
      await expect.poll(() => api.requests.length, { timeout: 30_000 }).toBe(2);
      const cancel = modal.assist.getByRole("button", { name: "생성 취소", exact: true });
      await expect(cancel).toBeInViewport({ ratio: 1, timeout: 10_000 });
      const cancelBounds = await cancel.boundingBox();
      expect(cancelBounds?.width).toBeGreaterThanOrEqual(44);
      expect(cancelBounds?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("hand-reference-cancel-" + width + ".png") });
      await activate(cancel);
      await expect(modal.assist.getByRole("status").filter({ hasText: /생성을 취소했어요/u })).toBeVisible({ timeout: 15_000 });
      api.release(); await closeModal(modal.poser); expect(await projectElements(page)).toEqual(baseline);

      modal = await openModalPoser(page, info); api.setMode("forbidden"); await activate(generate());
      await expect.poll(() => api.requests.length, { timeout: 30_000 }).toBe(3);
      await expect(modal.assist.getByRole("alert")).toContainText("참조 이미지 생성에 실패", { timeout: 30_000 });
      await closeModal(modal.poser); expect(await projectElements(page)).toEqual(baseline);

      // 빈 초기 화면과 복원 완료를 구별하도록 성공한 이미지 레이어를 다시 남긴다.
      await activate(history(page, "redo")); expect(await projectElements(page)).toEqual(applied);
      await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
      const originalUrl = page.url();
      modal = await openModalPoser(page, info); api.setMode("hold"); await activate(generate());
      await expect.poll(() => api.requests.length, { timeout: 30_000 }).toBe(4);
      // 실제 페이지 전환으로 기존 생성 창을 폐기한 뒤 늦은 응답이 원고에 들어오지 않는지 읽는다.
      await page.goto("/studio/poser", { waitUntil: "domcontentloaded" }); api.release();
      await openEditor(page, originalUrl);
      await restoreIfPrompted(page, () => page.locator('[data-studio-canvas-viewport][data-studio-canvas-input-state="ready"]').first().isVisible());
      await waitForStudioPageRestored(page, appliedPage);
      await closeDrawingInspector(page);
      expect(page.url()).toBe(originalUrl);
      expect(await projectElements(page)).toEqual(applied);
      expect(api.requests).toHaveLength(4); expect(api.blocked).toEqual([]); expect(api.models).toEqual([]); expect(api.pageErrors).toEqual([]);
      const unexpectedConsole = api.consoleErrors.filter(item => !(api.expectedFailureUrls.has(item.url)
        && /^Failed to load resource: the server responded with a status of (403|503) /u.test(item.text)));
      expect(unexpectedConsole).toEqual([]);
      await info.attach("perspective-hand-reference-evidence", { body: JSON.stringify({
        viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768, original, simple, comic, restored,
        poseUnchanged: true, sent, explicitRequests: api.requests.length, successfulInsertions: 1,
        cancelNoMutation: true, server403NoMutation: true, pageGenerationNoMutation: true,
        axeViolations: contrast.violations.length, axeIncomplete: contrast.incomplete.length,
        handAxeViolations: handContrast.violations.length, handAxeIncomplete: handContrast.incomplete.length,
        realProviderCalls: api.blocked, consoleErrors: api.consoleErrors,
      }), contentType: "application/json" });
    });
  });
}
