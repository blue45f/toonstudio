import { readFile, writeFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { assessSelectArrowContrastEvidence, collectOpaqueTextContrastEvidence } from "./fixtures/market-cart-contrast-proof";
import { choosePoseFileOutput } from "./fixtures/poser-output";
import { openPoserTool, poserPageFileItem } from "./fixtures/poser-page";
import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";
import { createHumanoidFbxFixture, createHumanoidGlbFixture, HUMANOID_FIXTURE_JOINTS } from "./helpers/studio-imported-humanoid-fixtures";

const RIG_PANEL = '[data-testid="studio-mannequin-imported-rig"]';
const JOINT_NAMES = HUMANOID_FIXTURE_JOINTS.map(joint => joint.name).sort();

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("실제 포즈 파일의 객체가 없습니다.");
  return Object.fromEntries(Object.entries(value));
}
function snapshot(document: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(["params", "pose", "rig", "partner", "imported"].filter(key => key in document).map(key => [key, document[key]]));
}
function mobile(page: Page): boolean { return (page.viewportSize()?.width ?? 1440) < 768; }
async function activate(target: Locator): Promise<void> {
  await expect(target).toHaveCount(1, { timeout: 10_000 });
  await target.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(target).toBeVisible({ timeout: 10_000 });
  if (mobile(target.page())) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}
async function readyPoser(page: Page): Promise<Locator> {
  const poser = page.locator('[data-studio-mannequin-dialog="true"][data-studio-mannequin-presentation="page"]');
  await expect(poser).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("studio-poser-engine-status")).toHaveAttribute("data-engine-state", "ready", { timeout: 120_000 });
  const viewport = poser.locator('[data-studio-mannequin-viewport="true"]');
  const canvas = viewport.locator("canvas");
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toBeVisible({ timeout: 10_000 });
  expect(await canvas.evaluate(element => element instanceof HTMLCanvasElement && Boolean(element.getContext("webgl2")))).toBe(true);
  try {
    await expect.poll(async () => {
      const rect = await canvas.boundingBox();
      const backing = await canvas.evaluate(element => {
        if (!(element instanceof HTMLCanvasElement)) throw new Error("실제 포저 캔버스가 없습니다.");
        return { width: element.width, height: element.height };
      });
      return Boolean(rect && rect.width >= 100 && rect.height >= 100 && backing.width >= 100 && backing.height >= 100);
    }, { timeout: 10_000, message: "화면과 실제 렌더 버퍼가 모두 100px 이상으로 준비되어야 합니다." }).toBe(true);
  } catch (cause) {
    const diagnostics = await canvas.evaluate(element => {
      if (!(element instanceof HTMLCanvasElement)) throw new Error("실제 포저 캔버스가 없습니다.");
      const ancestors = [];
      let current: Element | null = element;
      for (let depth = 0; current && depth < 5; depth += 1) {
        const rect = current.getBoundingClientRect(), style = getComputedStyle(current);
        ancestors.push({ depth, tag: current.tagName, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          style: { display: style.display, position: style.position, width: style.width, height: style.height,
            minWidth: style.minWidth, minHeight: style.minHeight, maxHeight: style.maxHeight, flex: style.flex,
            flexDirection: style.flexDirection, alignItems: style.alignItems, alignSelf: style.alignSelf,
            overflow: style.overflow, contentVisibility: style.contentVisibility } });
        current = current.parentElement;
      }
      return { backing: { width: element.width, height: element.height }, viewport: { width: innerWidth, height: innerHeight }, ancestors };
    }).catch(error => ({ unavailable: String(error) }));
    await test.info().attach("poser-layout-not-ready", { body: JSON.stringify(diagnostics), contentType: "application/json" });
    throw cause;
  }
  const bounds = await canvas.boundingBox();
  if (!bounds || bounds.width < 100 || bounds.height < 100) throw new Error("실제 포저 렌더링 영역이 없습니다.");
  const backing = await canvas.evaluate(element => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error("실제 포저 캔버스가 없습니다.");
    return { width: element.width, height: element.height };
  });
  expect(backing.width).toBeGreaterThanOrEqual(100); expect(backing.height).toBeGreaterThanOrEqual(100);
  await choosePoseFileOutput(page, activate);
  return poser;
}
async function rigPanel(poser: Locator): Promise<Locator> {
  await openPoserTool(poser, "카메라", activate);
  const panel = poser.locator(RIG_PANEL);
  await expect(panel).toHaveCount(1, { timeout: 10_000 });
  await panel.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(panel).toBeVisible({ timeout: 10_000 });
  return panel;
}
async function exportPose(page: Page, info: TestInfo, label: string) {
  const action = await poserPageFileItem(page, "export", activate);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), activate(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(label + ".mannequin");
  await download.saveAs(path);
  const bytes = await readFile(path), document = record(JSON.parse(bytes.toString("utf8")));
  expect(document.params).toBeDefined(); expect(document.pose).toBeDefined();
  return { bytes, document };
}
async function importPose(page: Page, bytes: Buffer): Promise<void> {
  const action = await poserPageFileItem(page, "import", activate);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10_000 }), activate(action)]);
  await chooser.setFiles({ name: "owned-humanoid-roundtrip.mannequin", mimeType: "application/json", buffer: bytes });
}
async function chooseModel(page: Page, panel: Locator, format: "glb" | "fbx"): Promise<Locator> {
  const rights = panel.getByRole("checkbox", { name: "이 모델을 사용할 권한을 확인했어요", exact: true });
  const input = panel.getByLabel("모델과 연결 파일 선택", { exact: true });
  if (!await rights.isChecked()) {
    await expect(input).toBeDisabled();
    await activate(rights.locator(".."));
  }
  await expect(rights).toBeChecked(); await expect(input).toBeEnabled({ timeout: 10_000 });
  const buffer = format === "glb" ? createHumanoidGlbFixture() : createHumanoidFbxFixture();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10_000 }), activate(input)]);
  await chooser.setFiles({ name: "toonstudio-owned-humanoid-t." + format,
    mimeType: format === "glb" ? "model/gltf-binary" : "application/octet-stream", buffer });
  const mapping = panel.locator("fieldset").filter({ has: panel.page().locator("legend").filter({ hasText: /^실제 뼈 연결 확인/u }) });
  await expect(mapping).toHaveCount(1, { timeout: 90_000 });
  const apply = panel.locator("button").filter({ hasText: /^중립 자세로 모델 적용$/u });
  await apply.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(apply).toBeEnabled({ timeout: 30_000 });
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await expect(mapping.locator("select")).toHaveCount(19);
  const chosen = await mapping.locator("select").evaluateAll(elements => elements.map(element => {
    if (!(element instanceof HTMLSelectElement)) throw new Error("실제 관절 선택 상자가 없습니다.");
    return { value: element.value, name: element.selectedOptions[0]?.textContent?.split(" · ")[0] ?? "" };
  }));
  expect(chosen.map(value => value.name).sort()).toEqual(JOINT_NAMES);
  expect(new Set(chosen.map(value => value.value)).size).toBe(19);
  for (const choice of chosen) expect(choice.value).toMatch(/^(?:0|[1-9]\d*)(?:\/(?:0|[1-9]\d*))*$/u);
  return mapping;
}
async function reviewMapping(panel: Locator, mapping: Locator): Promise<void> {
  const pelvis = mapping.getByRole("combobox", { name: "골반", exact: true }), head = mapping.getByRole("combobox", { name: "머리", exact: true });
  const previous = await head.inputValue();
  await head.selectOption(await pelvis.inputValue());
  const apply = panel.locator("button").filter({ hasText: /^중립 자세로 모델 적용$/u });
  await expect(apply).toBeDisabled();
  await head.selectOption(previous);
  await expect(apply).toBeEnabled();
  const controls = await panel.locator('button, select, input[type="file"], label:has(input[type="checkbox"])').evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return { label: element.getAttribute("aria-label") ?? element.textContent?.slice(0, 80), width: bounds.width, height: bounds.height };
  }));
  for (const control of controls) { expect(control.width, String(control.label)).toBeGreaterThanOrEqual(44); expect(control.height, String(control.label)).toBeGreaterThanOrEqual(44); }
}
async function applyModel(panel: Locator): Promise<void> {
  await activate(panel.locator("button").filter({ hasText: /^중립 자세로 모델 적용$/u }));
  await expect(panel.getByRole("status").filter({ hasText: "검증한 모델을 중립 자세로 적용했어요." })).toBeVisible({ timeout: 30_000 });
  await expect(panel.locator("fieldset")).toHaveCount(0);
  await expect(panel.locator("button").filter({ hasText: /^기본 인형으로 돌아가기$/u })).toBeEnabled();
}
function importedState(document: Record<string, unknown>) {
  expect(document.version).toBe(4);
  const actor = record(record(document.imported).lead), model = record(actor.model), joints = record(actor.joints);
  expect(Object.keys(actor).sort()).toEqual(["calibration", "joints", "model", "version"]);
  expect(actor.version).toBe(1); expect(actor.calibration).toBe("canonical-rest-v1");
  expect(Object.keys(joints).sort()).toEqual(JOINT_NAMES);
  expect(new Set(Object.values(joints)).size).toBe(19);
  for (const value of Object.values(joints)) expect(value).toMatch(/^(?:0|[1-9]\d*)(?:\/(?:0|[1-9]\d*))*$/u);
  expect(model.mime).toBe("model/gltf-binary"); expect(model.source).toBe("local-library");
  expect(model.hash).toMatch(/^sha256:[0-9a-f]{64}$/u); expect(model.byteSize).toEqual(expect.any(Number));
  expect(Number(model.byteSize)).toBeGreaterThan(0);
  // 사용 권한 확인을 원작 소유권 선언으로 바꾸지 않고 정본 업로더의 권리 기본값을 보존한다.
  expect(model.rights).toEqual({ status: "unknown", commercialUse: false, attributionRequired: false });
  for (const key of ["storageId", "storageKey", "url", "assetUrl", "blob", "dataUrl"]) expect(model[key]).toBeUndefined();
  expect(JSON.stringify(actor)).not.toMatch(/(?:blob:|data:|https?:\/\/)/u);
  return actor;
}
async function capturePng(page: Page, poser: Locator, info: TestInfo, label: string): Promise<Buffer> {
  await openPoserTool(poser, "카메라", activate);
  // 저장 안내가 차지하는 높이가 픽셀 비교의 기준 프레임을 바꾸지 않도록 같은 안정 상태에서 캡처한다.
  await expect(poser.getByText(/^(?:PNG로 저장했어요 \(|포즈 상태 저장 중$)/u)).toHaveCount(0, { timeout: 12_000 });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  // 포즈 JSON이 저장하지 않는 orbit/target 대신 모든 캡처에 같은 공개 화면 맞춤을 명시한다.
  await activate(poser.getByTitle("카메라 초기 위치로", { exact: true }));
  const action = poser.locator("button").filter({ hasText: /^PNG로 저장$/u });
  await action.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await expect(action).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), activate(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(label + ".png"); await download.saveAs(path);
  const bytes = await readFile(path);
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(100); expect(bytes.readUInt32BE(20)).toBeGreaterThan(100);
  return bytes;
}
async function skinComparison(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(async ({ left, right }) => {
    async function decode(source: string) {
      const image = new Image(); image.src = source; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d"); if (!context) throw new Error("실제 캡처 PNG 픽셀을 읽지 못했습니다.");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const mask = new Uint8Array(canvas.width * canvas.height);
      let magenta = 0;
      for (let index = 0; index < mask.length; index += 1) {
        const offset = index * 4, r = pixels[offset] ?? 0, g = pixels[offset + 1] ?? 0, b = pixels[offset + 2] ?? 0;
        if ((pixels[offset + 3] ?? 0) > 200 && r > 80 && b > 55 && r > g * 1.5 + 20 && b > g * 1.2 + 20) { mask[index] = 1; magenta += 1; }
      }
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", mask.buffer));
      return { width: canvas.width, height: canvas.height, mask, magenta, maskSha256: Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("") };
    }
    const a = await decode(left), b = await decode(right);
    let changedMask = 0;
    if (a.width === b.width && a.height === b.height) for (let index = 0; index < a.mask.length; index += 1) if (a.mask[index] !== b.mask[index]) changedMask += 1;
    const facts = (value: typeof a) => ({ width: value.width, height: value.height, magenta: value.magenta, maskSha256: value.maskSha256 });
    return { before: facts(a), after: facts(b), changedMask };
  }, { left: "data:image/png;base64," + before.toString("base64"), right: "data:image/png;base64," + after.toString("base64") });
}
async function turnArm(page: Page, poser: Locator): Promise<number> {
  await openPoserTool(poser, "관절", activate);
  const joint = poser.getByRole("combobox", { name: "편집할 관절 선택", exact: true });
  await joint.selectOption("leftUpperArm");
  const angle = poser.getByRole("slider", { name: /^Z 회전 -?\d+°$/u });
  await angle.scrollIntoViewIfNeeded({ timeout: 10_000 }); await expect(angle).toBeEnabled();
  const read = () => angle.evaluate(element => Number(element instanceof HTMLInputElement ? element.value : element.getAttribute("aria-valuenow")));
  const initial = await read(); expect(Math.abs(initial)).toBeLessThan(0.1);
  if (mobile(page)) {
    const box = await angle.boundingBox(); if (!box) throw new Error("실제 관절 슬라이더가 없습니다.");
    await page.touchscreen.tap(box.x + box.width * 0.75, box.y + box.height / 2);
  } else {
    await angle.focus();
    for (let step = 0; step < 45; step += 1) await angle.press("ArrowRight");
  }
  await expect.poll(read, { timeout: 10_000 }).not.toBe(initial);
  const result = await read(); expect(Math.abs(result - initial)).toBeGreaterThan(15);
  return result;
}

for (const [width, height] of [[1440, 900], [375, 812]]) {
  const touch = width < 768;
  test.describe(width + "px 실제 사람형 GLB·FBX", () => {
    test.use({ viewport: { width, height }, isMobile: touch, hasTouch: touch, actionTimeout: 10_000 });
    test("직접 만든 스킨 파일의 매핑·포즈·PNG·저장 복원과 후보 취소를 보존한다", async ({ page }, info) => {
      test.setTimeout(420_000);
      const pageErrors: string[] = [], blockedProviderCalls: string[] = [], inferenceModels: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      page.on("pageerror", error => pageErrors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      page.on("response", response => {
        const url = new URL(response.url());
        if (response.status() === 503 && url.origin === new URL(page.url()).origin && url.pathname.startsWith("/api/")) offlineResponses.add(response.url());
      });
      page.on("request", request => { if (/\.onnx$/iu.test(new URL(request.url()).pathname)) inferenceModels.push(request.url()); });
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() === "POST" && /(?:studio-ai\/(?:images|chat)|generate|chat\/completions|responses)/u.test(url.pathname)) {
          blockedProviderCalls.push(url.origin + url.pathname); await route.abort();
        } else await route.fallback();
      });
      await page.goto("/studio/poser", { waitUntil: "domcontentloaded" });
      let poser = await readyPoser(page);
      let panel: Locator; await rigPanel(poser);
      const initial = await exportPose(page, info, "pose-initial");
      expect(initial.document.imported).toBeUndefined();
      const facts: Record<string, unknown>[] = [];
      let finalPose: Awaited<ReturnType<typeof exportPose>> | null = null;
      let finalPng: Buffer | null = null;
      for (const format of ["glb", "fbx"] as const) {
        panel = await rigPanel(poser);
        const beforeCandidate = await exportPose(page, info, format + "-before-candidate");
        await chooseModel(page, panel, format);
        await activate(panel.locator("button").filter({ hasText: /^모델 가져오기 취소$/u }));
        await expect(panel.locator("fieldset")).toHaveCount(0);
        await expect(panel.getByRole("status").filter({ hasText: "모델 가져오기를 취소했어요. 현재 인물은 그대로예요." })).toBeVisible();
        const cancelled = await exportPose(page, info, format + "-cancelled");
        expect(snapshot(cancelled.document)).toEqual(snapshot(beforeCandidate.document));
        await chooseModel(page, panel, format);
        const rights = panel.getByRole("checkbox", { name: "이 모델을 사용할 권한을 확인했어요", exact: true });
        await activate(rights.locator(".."));
        await expect(rights).not.toBeChecked();
        await expect(panel.locator("fieldset")).toHaveCount(0);
        await expect(panel.locator('input[type="file"]')).toBeDisabled();
        const withdrawn = await exportPose(page, info, format + "-withdrawn");
        expect(snapshot(withdrawn.document)).toEqual(snapshot(beforeCandidate.document));
        const mapping = await chooseModel(page, panel, format);
        await reviewMapping(panel, mapping);
        await mapping.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(format + "-mapping-" + width + ".png"), timeout: 30_000 });
        await applyModel(panel);
        const neutralDocument = await exportPose(page, info, format + "-neutral");
        const descriptor = importedState(neutralDocument.document);
        const neutral = await capturePng(page, poser, info, format + "-neutral-skin");
        const degrees = await turnArm(page, poser);
        const posed = await capturePng(page, poser, info, format + "-posed-skin");
        const changed = await skinComparison(page, neutral, posed);
        expect(changed.before.width).toBe(changed.after.width); expect(changed.before.height).toBe(changed.after.height);
        expect(changed.before.magenta).toBeGreaterThan(100); expect(changed.after.magenta).toBeGreaterThan(100);
        expect(changed.changedMask).toBeGreaterThan(Math.max(40, changed.before.magenta * 0.015));
        const edited = await exportPose(page, info, format + "-edited");
        expect(importedState(edited.document)).toEqual(descriptor);
        const rotation = record(record(edited.document.pose).joints).leftUpperArm;
        if (!Array.isArray(rotation) || typeof rotation[2] !== "number") throw new Error("저장된 실제 위팔 회전이 없습니다.");
        expect(rotation[2]).toBeCloseTo(degrees * Math.PI / 180, 3);
        if (format === "glb") await test.step("그래픽을 다시 연결해도 불러온 모델과 위팔 회전이 같은 픽셀로 돌아온다", async () => {
          const viewport = poser.locator('[data-studio-mannequin-viewport="true"] canvas');
          await viewport.evaluate(element => {
            const context = element instanceof HTMLCanvasElement && element.getContext("webgl2");
            const loss = context && context.getExtension("WEBGL_lose_context");
            if (!loss) throw new Error("이 브라우저는 WebGL 연결 끊김 검사를 지원하지 않습니다.");
            loss.loseContext();
          });
          const recovery = poser.getByTestId("studio-mannequin-webgl-recovery");
          await expect(recovery).toBeVisible();
          await activate(recovery.getByRole("button", { name: "다시 연결 시도" }));
          await expect(recovery).toBeHidden();
          poser = await readyPoser(page);
          const restoredRig = await rigPanel(poser);
          await expect(restoredRig.getByRole("button", { name: "기본 인형으로 돌아가기" })).toBeEnabled({ timeout: 90_000 });
          const after = await exportPose(page, info, "glb-reconnected");
          expect(snapshot(after.document)).toEqual(snapshot(edited.document));
          const pixels = await skinComparison(page, posed, await capturePng(page, poser, info, "glb-reconnected-skin"));
          expect(pixels.after).toEqual(pixels.before);
          expect(pixels.changedMask).toBe(0);
        });
        panel = await rigPanel(poser);
        await panel.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(format + "-applied-controls-" + width + ".png"), timeout: 30_000 });
        const contrast = await new AxeBuilder({ page }).include(RIG_PANEL).withRules(["color-contrast"]).analyze();
        // axe가 배경 그림 때문에 판정 못 한 단일 선택 상자만 실제 DOM/CSS와 글자 폭으로 독립 증명한다.
        // 다른 미판정이나 대비 위반은 그대로 실패시키고 원본 증거를 남긴다.
        const candidates = contrast.incomplete.filter(rule => rule.id === "color-contrast").flatMap(rule => rule.nodes).flatMap(node => {
          const [selector] = node.target;
          return node.target.length === 1 && typeof selector === "string" && node.all.length === 0 && node.none.length === 0
            && node.any.length > 0 && node.any.every(check => check.id === "color-contrast" && check.data?.messageKey === "bgImage")
            ? [{ node, selector }] : [];
        });
        const evidence = await page.evaluate(collectOpaqueTextContrastEvidence, [...new Set(candidates.map(candidate => candidate.selector))]);
        const proofs = evidence.map(item => ({ evidence: item, assessment: assessSelectArrowContrastEvidence(item) }));
        const resolved = new Set(candidates.filter(candidate => proofs.some(proof =>
          proof.evidence.selector === candidate.selector && proof.assessment.passed)).map(candidate => candidate.node));
        const unresolved = contrast.incomplete.map(rule => ({ ...rule, nodes: rule.nodes.filter(node => !resolved.has(node)) }))
          .filter(rule => rule.nodes.length > 0);
        const contrastPath = info.outputPath(format + "-applied-controls-contrast.json");
        await writeFile(contrastPath, JSON.stringify({ violations: contrast.violations, axeIncomplete: contrast.incomplete, proofs, unresolved }, null, 2));
        await info.attach(format + "-applied-controls-contrast", { contentType: "application/json", path: contrastPath });
        expect(contrast.violations).toEqual([]); expect(unresolved, "독립 대비 증명으로 해결하지 못한 axe 미판정").toEqual([]);
        expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
        await activate(panel.locator("button").filter({ hasText: /^기본 인형으로 돌아가기$/u }));
        const removed = await exportPose(page, info, format + "-removed");
        expect(removed.document.imported).toBeUndefined();
        const procedural = await capturePng(page, poser, info, format + "-default-skin");
        const removedPixels = await skinComparison(page, posed, procedural);
        expect(removedPixels.after.magenta).toBeLessThan(Math.max(20, removedPixels.before.magenta * 0.05));
        await importPose(page, edited.bytes);
        panel = poser.locator(RIG_PANEL);
        await panel.scrollIntoViewIfNeeded({ timeout: 10_000 });
        await expect(panel.locator("button").filter({ hasText: /^기본 인형으로 돌아가기$/u })).toBeEnabled({ timeout: 90_000 });
        const restored = await exportPose(page, info, format + "-restored");
        expect(snapshot(restored.document)).toEqual(snapshot(edited.document));
        expect(importedState(restored.document)).toEqual(descriptor);
        const restoredPng = await capturePng(page, poser, info, format + "-restored-skin");
        const restoredPixels = await skinComparison(page, posed, restoredPng);
        expect(restoredPixels.after).toEqual(restoredPixels.before); expect(restoredPixels.changedMask).toBe(0);
        facts.push({ format, degrees, changed, removedPixels, restoredPixels, descriptor });
        finalPose = restored; finalPng = restoredPng;
      }
      if (!finalPose || !finalPng) throw new Error("두 형식의 실제 저장 검증이 완료되지 않았습니다.");
      await page.reload({ waitUntil: "domcontentloaded" });
      poser = await readyPoser(page); panel = await rigPanel(poser);
      await expect(panel.locator("button").filter({ hasText: /^기본 인형으로 돌아가기$/u })).toBeEnabled({ timeout: 90_000 });
      const reopened = await exportPose(page, info, "pose-reopened");
      expect(snapshot(reopened.document)).toEqual(snapshot(finalPose.document));
      const reopenedPng = await capturePng(page, poser, info, "pose-reopened-skin");
      const reopenedPixels = await skinComparison(page, finalPng, reopenedPng);
      expect(reopenedPixels.after).toEqual(reopenedPixels.before); expect(reopenedPixels.changedMask).toBe(0);
      await poser.locator('[data-studio-mannequin-viewport="true"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("reopened-actual-skin-" + width + ".png"), timeout: 30_000 });
      const unexpectedConsoleErrors = consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      await info.attach("mapped-humanoid-evidence", { body: JSON.stringify({ viewport: { width, height }, touch,
        facts, reopenedPixels, source: "repository-generated geometry; no external model data", blockedProviderCalls,
        inferenceModels, pageErrors, consoleErrors, offlineResponses: [...offlineResponses], unexpectedConsoleErrors }), contentType: "application/json" });
      expect(blockedProviderCalls).toEqual([]); expect(inferenceModels).toEqual([]);
      expect(pageErrors).toEqual([]); expect(unexpectedConsoleErrors).toEqual([]);
    });
  });
}
