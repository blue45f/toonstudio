import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { GREETING_POSE, readLinkedScene } from "./helpers/studio-linked-stage";
import { verifyStageArtwork, withRestoredStageArchive } from "./helpers/studio-stage-artwork";
import { checkStageAssistantLayout, createStudioStageJourney, PREPARE, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";

async function names(picker: Locator) {
  await expect(picker).toBeEnabled({ timeout: PREPARE });
  await expect.poll(() => picker.locator("option").evaluateAll(options =>
    options.filter(option => option instanceof HTMLOptionElement && option.value && option.value !== "auto").length,
  ), { timeout: PREPARE }).toBe(3);
  return picker.locator("option").evaluateAll(options => options
    .filter((option): option is HTMLOptionElement => option instanceof HTMLOptionElement && !!option.value && option.value !== "auto")
    .map(option => ({ key: option.value, label: option.label })));
}

async function verifyPortrait(shot: Locator, viewport: Locator) {
  // 휴대폰에서는 원본 렌더 크기를 넘겨 확대하지 않는다.
  const height = await viewport.evaluate((canvas: HTMLCanvasElement) =>
    Math.min(256, canvas.height, Math.round(canvas.width * 16 / 9)));
  expect(height).toBeGreaterThanOrEqual(128);
  const image = shot.locator("img");
  await expect(image).toBeVisible({ timeout: PREPARE });
  await expect(image).toHaveJSProperty("naturalHeight", height, { timeout: PREPARE });
  await expect(image).toHaveJSProperty("naturalWidth", Math.round(height * 9 / 16));
}

async function inspectMarkedCuts(
  assistant: Locator,
  shots: Locator,
  activate: (target: Locator) => Promise<void>,
  info: TestInfo,
) {
  const page = assistant.page();
  const save = assistant.getByTestId("stage-framing-export");
  await expect(shots.first()).toHaveAttribute("data-framing-number", "001");
  await expect(shots.last()).toHaveAttribute("data-framing-number", "002");
  await expect(save).toHaveAccessibleName("표시한 2컷 PNG 저장 (ZIP)");
  await expect(save).toBeEnabled({ timeout: PREPARE });
  const overview = assistant.getByTestId("stage-framing-overview");
  await expect(overview).not.toBeChecked();
  await activate(overview);
  await expect(overview).toBeChecked();
  await save.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("marked.png") });
  const viewport = page.getByTestId("studio-bg3d-viewport").filter({ visible: true }).locator("canvas:visible").first();
  const before = await viewport.boundingBox();
  expect(before).not.toBeNull();
  const [archive] = await Promise.all([
    page.waitForEvent("download", { timeout: 240_000 }),
    (async () => {
      await activate(save);
      await expect(page.getByTestId("bg3d-batch-progress")).toBeVisible({ timeout: PREPARE });
      expect(await viewport.boundingBox()).toEqual(before);
      // 실제로 중단된 경우 다운로드를 기다리는 대신 해당 구도 안내와 사유를 바로 남긴다.
      await expect(save).not.toHaveAttribute("data-export-status", /^(?:pending|idle)$/u, { timeout: 240_000 });
      expect(await save.getAttribute("data-export-status"), await save.evaluate(button =>
        document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent ?? "구도 저장")).toBe("requested-with-overview");
    })(),
  ]);
  await expect.poll(() => viewport.boundingBox()).toEqual(before);
  expect(archive.suggestedFilename()).toBe("toonstudio-framing-2.zip");
  const path = info.outputPath("marked.zip");
  await archive.saveAs(path);
  const files = unzipSync(await readFile(path));
  const images = Object.keys(files).filter(file => file.endsWith(".png")).sort();
  const contact = "contact/contact-sheet-001.png";
  expect(images).toContain(contact);
  const sheet = Buffer.from(files[contact]!);
  expect(sheet.readUInt32BE(0)).toBe(0x89504E47);
  expect([sheet.readUInt32BE(16), sheet.readUInt32BE(20)]).toEqual([928, 856]);
  const rendered = images.filter(file => file !== contact);
  expect(rendered).toEqual(["shots/001/beauty.png", "shots/002/beauty.png"]);
  const samples: number[][] = [];
  for (const file of rendered) {
    const png = Buffer.from(files[file]!);
    expect(png.readUInt32BE(0)).toBe(0x89504E47);
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    expect(height).toBeGreaterThanOrEqual(720);
    expect(Math.abs(width - height * 9 / 16)).toBeLessThanOrEqual(1);
    const pixels = await page.evaluate(async encoded => {
      const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const context = new OffscreenCanvas(36, 64).getContext("2d");
      if (!context) throw new Error("내보낸 PNG를 확인할 수 없어요.");
      context.drawImage(image, 0, 0, 36, 64);
      image.close();
      return Array.from(context.getImageData(0, 0, 36, 64).data);
    }, png.toString("base64"));
    const color = pixels.filter((r, i) => i % 4 === 0 && pixels[i + 3]! > 192 && Math.abs(r - pixels[i + 2]!) > 12);
    expect(color.length).toBeGreaterThan(36 * 64 * 0.1);
    samples.push(pixels);
  }
  expect(samples[0]!.filter((channel, i) => Math.abs(channel - samples[1]![i]!) > 18).length)
    .toBeGreaterThan(samples[0]!.length * 0.06);
  await expect(assistant).not.toHaveAttribute("inert");
  await expect(shots.first()).toHaveAttribute("aria-current", "true");
  await expect(save).toBeEnabled({ timeout: PREPARE });
}

async function reviewSavedFrames(
  assistant: Locator,
  shots: Locator,
  viewport: Locator,
  activate: (target: Locator) => Promise<void>,
  info: TestInfo,
) {
  const page = assistant.page();
  const editMarks = assistant.getByTestId("stage-framing-mark");
  await activate(editMarks);
  const options = assistant.getByRole("button", { name: /구도 표시$/u, pressed: false });
  await expect(options).toHaveCount(3);
  await activate(options.last());
  await expect(options).toHaveCount(2);
  await activate(options.first());
  await expect(options).toHaveCount(1);
  await activate(editMarks);
  await expect(shots.first()).toHaveAttribute("data-marked", "true");
  await expect(shots.nth(1)).not.toHaveAttribute("data-marked", "true");
  await activate(assistant.getByTestId("stage-framing-previous"));
  await expect(shots.last()).toHaveAttribute("aria-current", "true");
  await verifyPortrait(shots.last(), viewport);
  await activate(assistant.getByTestId("stage-framing-next"));
  await expect(shots.first()).toHaveAttribute("aria-current", "true");

  const compare = assistant.getByTestId("stage-framing-trace-select");
  await compare.selectOption({ index: 2 });
  const overlay = assistant.getByTestId("stage-framing-trace-overlay");
  await expect(overlay).toHaveCSS("opacity", "0.26");
  await expect(overlay).toHaveCSS("pointer-events", "none");
  const [cut, canvas] = await Promise.all([overlay.boundingBox(), viewport.boundingBox()]);
  if (!cut || !canvas) throw new Error("구도 비교와 장면이 함께 표시되지 않았습니다.");
  expect(Math.abs(cut.width - cut.height * 9 / 16)).toBeLessThan(1);
  expect(Math.abs(cut.x + cut.width / 2 - canvas.x - canvas.width / 2)).toBeLessThan(1);
  expect(Math.abs(cut.y + cut.height / 2 - canvas.y - canvas.height / 2)).toBeLessThan(1);
  await page.screenshot({ path: info.outputPath("overlay.png") });
  const bubbles = assistant.getByTestId("stage-dialogue-guide-overlay");
  const toggle = assistant.getByTestId("stage-dialogue-toggle");
  await activate(toggle);
  const cells = assistant.getByTestId("stage-dialogue-grid").getByRole("button");
  await expect(cells).toHaveCount(9);
  await activate(cells.nth(3));
  await expect(bubbles.locator("[data-dialogue-cell]").first()).toHaveAttribute("data-dialogue-cell", "3");
  await activate(assistant.getByTestId("stage-dialogue-swap"));
  await expect(bubbles.locator("[data-dialogue-cell]").first()).toHaveAttribute("data-dialogue-cell", "2");
  await activate(assistant.getByTestId("stage-dialogue-eye-toggle"));
  const height = assistant.getByRole("slider", { name: "시선 기준선 높이" });
  await height.press("ArrowUp");
  await expect(height).toHaveValue("43");
  // 수평선의 SVG 경계 높이는 0이다. 실제 획과 화면상 양 끝점, 선택한 높이를 비교한다.
  const eyeLine = assistant.getByTestId("stage-dialogue-eye-line");
  const line = eyeLine.locator("path").last();
  await expect.poll(() => line.evaluate(node => {
    const stroke = getComputedStyle(node);
    return stroke.stroke !== "none" && stroke.visibility === "visible" && parseFloat(stroke.strokeWidth) > 0;
  })).toBe(true);
  // 입력값과 카메라 위 SVG 눈금은 서로 다른 프레임에 반영될 수 있다.
  await expect.poll(() => line.evaluate((node, frame) => {
    const rect = node.getBoundingClientRect();
    return Math.max(
      Math.abs(rect.x - frame.x),
      Math.abs(rect.width - frame.width),
      Math.abs(rect.y - (frame.y + frame.height * 0.43)),
    );
  }, cut)).toBeLessThan(1);
  await expect(bubbles).toHaveCSS("pointer-events", "none");
  await expect(overlay).toHaveCSS("opacity", "0.26");
  await expect.poll(() => bubbles.boundingBox()).toEqual(cut);
  await page.screenshot({ path: info.outputPath("guides.png") });
  const value = assistant.getByTestId("stage-value-toggle");
  await expect(value).toHaveAccessibleName("흑백으로 확인");
  const initial = await viewport.evaluate(canvas => getComputedStyle(canvas).filter);
  await activate(value);
  await expect(value).toHaveAttribute("aria-pressed", "true");
  await expect(viewport).toHaveCSS("filter", /grayscale\(1\)/u);
  await expect(overlay).toHaveCSS("filter", "none");
  await expect(bubbles).toHaveCSS("filter", "none");
  await page.screenshot({ path: info.outputPath("grayscale.png") });
  await activate(value);
  await expect(viewport).toHaveCSS("filter", initial);
  await checkStageAssistantLayout(page, info, "guides");
  await activate(toggle);
  await expect(bubbles).toBeVisible();
  await activate(assistant.getByTestId("stage-dialogue-off"));
  await expect(bubbles).toHaveCount(0);
  await expect(overlay).toHaveCSS("opacity", "0.26");
  await activate(assistant.getByTestId("stage-framing-trace-off"));
  await expect(overlay).toHaveCount(0);
  await expect(compare).toHaveValue("");
  await inspectMarkedCuts(assistant, shots, activate, info);
  const moods = assistant.getByTestId("scene-assistant-quick-moods");
  await moods.locator(":scope > div").last().scrollIntoViewIfNeeded();
  const lighting = moods.getByRole("figure", { name: "위에서 본 조명" });
  await expect(lighting.getByRole("img")).toHaveAccessibleName(/인물 3명/u);
  await lighting.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("lighting.png") });
}

function checkDialoguePositions(saved: Awaited<ReturnType<typeof readLinkedScene>>, guestKey: string, thirdKey: string) {
  const { snapshot: { background: { nodes } }, placement } = saved;
  expect(nodes).toHaveLength(4);
  const actorAt = (key: string) => {
    const identity: unknown = JSON.parse(key);
    if (!Array.isArray(identity) || identity[0] !== "model") throw new Error("장면 속 배역을 찾을 수 없습니다.");
    const actor = nodes.find(node => node.kind === "model" && node.id === identity[1]);
    if (!actor) throw new Error("저장한 장면에 상대역이 없습니다.");
    return actor.transform;
  };
  const other = actorAt(thirdKey);
  const guest = actorAt(guestKey);
  const [otherX, otherY, otherZ] = other.position;
  const [guestX, , guestZ] = guest.position;
  const [leadX, , leadZ] = placement.position;
  // 자동 맞춤 캐시의 최장 축은 2m다. 두 상대역이 각자의 카탈로그 신장으로 들어왔는지 검사한다.
  for (const [actor, height] of [[guest, 1.5766], [other, 1.6614]] as const) {
    expect(actor.scale).toHaveLength(3);
    for (const scale of actor.scale) expect(2 * scale).toBeCloseTo(height, 5);
  }
  // 서연의 원본 바닥 중앙은 원점보다 9.36mm 뒤에 있다. 회전과 배율을 적용해 배치점을 복원한다.
  const yaw = other.rotation[1];
  const metres = 2 * other.scale[1] / 1.6622895;
  const footZ = -0.009355307 * metres;
  expect(yaw).toBeCloseTo(-0.22, 5);
  expect(otherX + Math.sin(yaw) * footZ).toBeCloseTo(0.95, 4);
  expect(otherY - 0.000919218 * metres).toBeCloseTo(0, 4);
  expect(otherZ + Math.cos(yaw) * footZ).toBeCloseTo(-0.25, 4);
  // 대화하는 두 명은 배치 전 루미와 지후의 중심을 유지한 채 서로 마주 보게 된다.
  expect(leadX + guestX).toBeCloseTo(-0.953, 2);
  expect(leadZ + guestZ).toBeCloseTo(-0.01344, 2);
  const dx = guestX - leadX, dz = guestZ - leadZ;
  const distance = Math.hypot(dx, dz);
  expect(distance).toBeCloseTo(1.05, 2);
  const toward = Math.sin(placement.rotationY) * dx + Math.cos(placement.rotationY) * dz;
  expect(toward / distance).toBeCloseTo(Math.sin(52 * Math.PI / 180), 2);
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 주연과 두 상대역", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("포즈에서 세 명을 배치하고 배경을 더해 두 사람의 세로 컷을 원고에 넣는다", async ({ page, browser, baseURL }, info) => {
      test.setTimeout(990_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/ensemble-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        const shaper = page.locator('[data-character-shaper="true"]');
        const place = shaper.locator('[data-character-dock-action="place-bg3d"]');
        await expect(shaper.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
        await expect(place).toBeEnabled({ timeout: PREPARE });
        for (const [category, slot, preset] of [["face", "face-shape", "oval"], ["pose", "pose", GREETING_POSE]]) {
          await activate(shaper.locator('[data-character-category="' + category + '"]'));
          await activate(shaper.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
          const card = shaper.locator('[data-character-slot-card="' + slot + ":" + preset + '"]');
          await activate(card);
          await expect(card).toHaveAttribute("aria-pressed", "true");
          await expect(place).toBeEnabled({ timeout: PREPARE });
        }
        const cast = shaper.locator("[data-character-cast-trigger]");
        await expect(cast).toHaveAccessibleName("상대역 추가");
        await checkStageAssistantLayout(page, info, "before-cast", "character");
        await activate(cast);
        const editor = page.getByRole("dialog", { name: "출연진과 배치" });
        await expect(editor.getByRole("button", { name: "패널 닫기" })).toBeFocused();
        await activate(editor.getByRole("button", { name: "세 사람" }));
        const portraits = editor.getByRole("group", { name: "3. 조연 고르기" });
        await activate(portraits.getByRole("button", { name: /지후/u }));
        await expect(editor.getByRole("combobox", { name: /조연/u })).toHaveValue("ts-vrm-hero-v1-academy-male");
        await page.screenshot({ path: info.outputPath("roster.png") });
        await checkStageAssistantLayout(page, info, "roster", "character");
        if (mobile) await activate(editor.getByRole("button", { name: "배치 맞추기" }));
        await expect(editor.getByRole("img", { name: "왼쪽부터 상대역, 주연, 조연" })).toBeVisible();
        await activate(editor.getByRole("button", { name: "자리 바꾸기" }));
        await expect(editor.getByRole("img", { name: "왼쪽부터 조연, 주연, 상대역" })).toBeVisible();
        const look = editor.getByRole("button", { name: "주연 보기", exact: true });
        await expect(look).toHaveAttribute("aria-pressed", "false");
        await activate(look);
        await expect(look).toHaveAttribute("aria-pressed", "true");
        await expect(editor.getByRole("img", { name: /조연, 주연, 상대역\. 상대역과 조연이 주연을 바라봅니다/u })).toBeVisible();
        await page.screenshot({ path: info.outputPath("facing.png") });
        await checkStageAssistantLayout(page, info, "facing", "character");
        await activate(editor.getByRole("button", { name: "3인 삼각", exact: true }));
        await expect(look).toHaveAttribute("aria-pressed", "false");
        await editor.getByRole("button", { name: "자리 바꾸기" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("cast.png") });
        await checkStageAssistantLayout(page, info, "cast", "character");
        await activate(editor.getByRole("button", { name: "3인 구성 적용" }));
        await expect(editor).toBeHidden();
        await expect(cast).toBeFocused();
        await expect(place).toHaveAccessibleName("3인 새 장면 만들기");
        if (mobile) {
          // 첫 요청을 끊어도 편집기에서 키보드와 터치로 같은 배역을 다시 불러올 수 있다.
          await page.route(url => url.pathname === "/vrm/toonstudio-hero-v1/academy-male.vrm"
            && /^[a-f0-9]{64}$/u.test(url.searchParams.get("sha256") ?? ""), route => route.fulfill({
            status: 200, contentType: "model/gltf-binary", body: "incomplete",
          }), { times: 1 });
        }
        await activate(place);
        await expect(shaper).toBeHidden({ timeout: PREPARE });
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        const arrival = page.getByRole("dialog", { name: "출연진 배치" });
        if (mobile) {
          await expect(arrival.getByRole("alert")).toContainText("상대역", { timeout: PREPARE });
          await page.keyboard.press("Tab");
          await expect.poll(() => arrival.evaluate(element => element.contains(document.activeElement))).toBe(true);
          await activate(arrival.getByRole("button", { name: "다시 시도" }));
        }
        await expect(arrival).toBeHidden({ timeout: PREPARE });
        await expect(assistant).toHaveAttribute("data-step", "choose");
        // 주연만 보이는 동안에는 상대역이 아직 원고에 함께 출력될 수 없다.
        await expect(assistant.locator('[data-stage-character-capture="included"] [role="status"]'))
          .toHaveText("출력 3명 · 원고 1명 + 장면 2명", { timeout: PREPARE });
        const primary = assistant.locator(".scene-assistant__primary");
        const library = assistant.getByTestId("webtoon-stage-library");
        await expect(library.getByRole("button", { name: "배경만", exact: true })).toHaveAttribute("aria-pressed", "true");
        if (mobile) {
          await expect(assistant).toHaveAttribute("data-sheet-state", "half");
          const frame = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
          const panel = assistant.locator(".scene-assistant__panel");
          await expect.poll(async () => {
            const [target, controls] = await Promise.all([frame.boundingBox(), panel.boundingBox()]);
            return target && controls ? Math.min(target.height, controls.y - target.y) : 0;
          }).toBeGreaterThan(180);
        }
        await page.screenshot({ path: info.outputPath("arrived.png") });
        await activate(library.getByTestId("webtoon-stage-add-last-bus"));
        await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        await test.step("원고 인물과 배경을 번갈아 고르고 선택을 완전히 해제한다", async () => {
          const object = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const placement = assistant.getByTestId("linked-cast-position");
          const linkedId = await object.locator("option").filter({ hasText: "원고 인물" }).first().getAttribute("value");
          const backgroundId = await object.locator('option:enabled:not([value^="linked:"])').first().getAttribute("value");
          if (!linkedId || !backgroundId) throw new Error("배경과 원고 인물 모두 필요합니다.");
          const clear = assistant.getByRole("button", { name: "선택 해제", exact: true });
          await object.selectOption(linkedId);
          await expect(placement).toBeVisible();
          await object.selectOption(backgroundId);
          await expect(placement).toHaveCount(0);
          await activate(clear);
          await expect(object).toHaveValue("");
          await expect(placement).toHaveCount(0);
          await object.selectOption(linkedId);
          await expect(placement).toBeVisible();
          await activate(clear);
          await expect(object).toHaveValue("");
          await expect(placement).toHaveCount(0);
          await expect(clear).toHaveCount(0);
        });
        const first = assistant.getByRole("combobox", { name: "첫 번째 대화 인물" });
        const second = assistant.getByRole("combobox", { name: "두 번째 대화 인물" });
        const options = await names(first);
        const linked = options.find(actor => actor.label.includes("원고"));
        const guest = options.find(actor => actor.label.includes("지후"));
        if (!linked || !guest) throw new Error("원고 인물과 상대역을 구분할 수 없습니다.");
        const third = options.find(actor => actor.key !== linked.key && actor.key !== guest.key);
        if (!third) throw new Error("세 번째 인물이 없습니다.");
        if (await second.inputValue() === linked.key) {
          await second.selectOption(await first.inputValue() === guest.key ? third.key : guest.key);
        }
        await first.selectOption(linked.key);
        await second.selectOption(guest.key);
        const overhead = assistant.getByRole("button", { name: "위에서 배치", exact: true });
        await activate(overhead);
        const plan = assistant.getByRole("group", { name: "위에서 본 장면" });
        const leadMarker = plan.getByRole("button", { name: /평면에서 .*원고 인물 선택/u });
        await expect(leadMarker).toBeVisible({ timeout: PREPARE });
        await activate(leadMarker);
        await expect(leadMarker).toHaveAttribute("aria-pressed", "true");
        await expect(plan.getByText(/번과 \d+번 · \d+\.\d+ m/u)).toBeVisible();
        await expect(plan.locator("[data-stage-plan-grid]")).toBeInViewport({ ratio: 0.98 });
        await expect(plan.getByRole("button", { name: "화면 오른쪽으로 10 cm" })).toBeInViewport({ ratio: 0.98 });
        await page.screenshot({ path: info.outputPath("overhead-cast.png") });
        await checkStageAssistantLayout(page, info, "overhead-cast");
        await activate(overhead);
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        const turn = assistant.getByRole("button", { name: /비스듬히/u });
        await expect(turn).toBeEnabled({ timeout: PREPARE });
        await activate(turn);
        await expect(assistant.getByText("비스듬히 배치를 적용했어요.")).toHaveCount(1);
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        const gaze = assistant.getByTestId("stage-guest-gaze");
        await expect(gaze).toHaveAccessibleName("지후가 루미 보기");
        await expect(gaze).toBeEnabled({ timeout: PREPARE });
        await activate(gaze);
        await expect(assistant.getByText("원고 인물을 향해 고개만 돌렸어요.")).toBeVisible();
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        await gaze.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("gaze.png") });
        await activate(gaze);
        await expect(assistant.getByText("이미 원고 인물을 바라보고 있어요.")).toBeVisible();
        await turn.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("actors.png") });
        await checkStageAssistantLayout(page, info, "actors");
        await activate(primary);
        await expect(assistant).toHaveAttribute("data-step", "frame");
        await expect(first).toHaveValue(linked.key);
        await expect(second).toHaveValue(guest.key);
        const both = assistant.getByRole("button", { name: "두 사람 함께 담기" });
        await expect(both).toBeEnabled({ timeout: PREPARE });
        await activate(both);
        const ratio = assistant.getByRole("combobox", { name: "삽입 비율" });
        await ratio.selectOption("9-16");
        const refit = assistant.getByRole("button", { name: "이 비율에 다시 맞추기" });
        await expect(refit).toBeEnabled({ timeout: PREPARE });
        await activate(refit);
        await expect(refit).toBeHidden();
        await expect(ratio).toHaveValue("9-16");
        await activate(assistant.getByRole("button", { name: "대화 3컷 저장" }));
        const shots = assistant.getByTestId("stage-saved-framing").getByRole("button", { name: /구도 불러오기$/u });
        await expect(shots).toHaveCount(3);
        await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
        await expect(shots).toHaveCount(0);
        await activate(assistant.getByRole("button", { name: "장면 다시 실행" }));
        await expect(shots).toHaveCount(3);
        await expect(shots.first().locator("svg[data-framing]")).toHaveAttribute("data-framing", "both");
        await expect(shots.nth(1)).toContainText("9:16");
        const sides = await shots.locator("svg[data-framing]").evaluateAll(items => items.map(item => item.getAttribute("data-framing")));
        expect(sides.slice(1).sort()).toEqual(["left", "right"]);
        await activate(shots.nth(1));
        const viewport = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        await verifyPortrait(shots.nth(1), viewport);
        await page.screenshot({ path: info.outputPath("speaker.png") });
        await activate(shots.first());
        await verifyPortrait(shots.first(), viewport);
        await expect(ratio).toHaveValue("9-16");
        await page.screenshot({ path: info.outputPath("portrait.png") });
        await reviewSavedFrames(assistant, shots, viewport, activate, info);
        await checkStageAssistantLayout(page, info, "portrait");
        await activate(primary);
        await expect(assistant).toHaveAttribute("data-step", "finish");
        await expect(ratio).toHaveValue("9-16");
        await activate(primary);
        await waitForStageInsertion(dialog, assistant, info);
        const saved = await readLinkedScene(page, info, "ensemble");
        checkDialoguePositions(saved, guest.key, third.key);
        const nodes = saved.snapshot.background.nodes;
        const dialogue = {
          background: {
            mode: "sky-preset", skyPresetId: "apricot", stageScenery: "street", fogColor: "#f9e0c5", fogEnabled: true,
          },
          lighting: { ambientIntensity: 1.25, key: { intensity: 1.8 }, environment: { source: "procedural", intensity: 0.2 } },
          shots: [
            { name: "1. 두 사람", camera: { fovDegrees: 40 }, dialogue: { subject: "both", actorKeys: [linked.key, guest.key] } },
            { camera: { fovDegrees: 30 }, dialogue: { subject: "first" } },
            { camera: { fovDegrees: 30 }, dialogue: { subject: "second" } },
          ],
        };
        expect(saved.snapshot.background).toMatchObject({ ...dialogue, output: { exportAspectRatio: 9 / 16 } });
        const scene = saved.sheet.elements.find(layer => layer.id === saved.snapshot.backgroundId);
        if (!scene?.src) throw new Error("저장한 세로 컷이 없습니다.");
        await verifyStageArtwork(page, info, scene.src, "ensemble");
        await saveDraft(page);
        await page.screenshot({ path: info.outputPath("manuscript.png") });
        if (!mobile) {
          await page.close();
          await withRestoredStageArchive(browser, info, "ensemble", baseURL, prepare, saved.sheet, saved.snapshot.backgroundId, async fresh => {
            const restored = await readLinkedScene(fresh, info, "imported-ensemble");
            checkDialoguePositions(restored, guest.key, third.key);
            expect(restored.snapshot.background.nodes).toEqual(nodes);
            expect(restored.snapshot.background).toMatchObject(dialogue);
            expect(restored.snapshot.links).toEqual(saved.snapshot.links);
            await openTool(fresh, "bg3d");
            const frame = await waitForStageAssistant(fresh.getByTestId("studio-bg3d-dialog"), activate);
            const restoredPicker = frame.getByRole("combobox", { name: "첫 번째 대화 인물" });
            await names(restoredPicker);
            await activate(frame.getByRole("navigation", { name: "장면 제작 단계" })
              .getByRole("button", { name: "3. 구도 잡기" }));
            await expect(frame).toHaveAttribute("data-step", "frame");
            const ratioAfterImport = frame.getByRole("combobox", { name: "삽입 비율" });
            await ratioAfterImport.selectOption("16-9");
            await activate(frame.getByRole("button", { name: /^2\. .* 구도 불러오기$/u }));
            await expect(restoredPicker).toHaveValue(linked.key);
            await expect(frame.getByRole("combobox", { name: "두 번째 대화 인물" })).toHaveValue(guest.key);
            await activate(frame.getByRole("button", { name: "이 비율에 다시 맞추기" }));
            await expect(ratioAfterImport).toHaveValue("16-9");
            await fresh.screenshot({ path: info.outputPath("restored.png") });
          });
        }
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
