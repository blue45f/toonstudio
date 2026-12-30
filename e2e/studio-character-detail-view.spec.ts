import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { closeStageSheet, readStageSnapshot, selectStageActor, waitForLinkedActor } from "./helpers/studio-linked-stage";
import { changedArea, checkStageAssistantLayout, checkStudioToolLayout, createStudioStageJourney, frameSample, PREPARE, stageFrame, waitForStageAssistant, waitForStageInsertion } from "./helpers/studio-stage-journey";

/** 고급 편집에서 손·소품을 그리는 원고 영역이 카메라 버튼 뒤에 가려지면 안 된다. */
async function checkCameraTools(page: Page, info: TestInfo, id: string) {
  const stage = page.locator(".studio-vrm-framing");
  const frame = stage.locator(".studio-vrm-frame");
  await expect(frame.locator("canvas:visible").first()).toBeVisible({ timeout: PREPARE });
  const controls = stage.locator(".studio-vrm-camera-tools button, .studio-vrm-history-tools button");
  await expect(controls).toHaveCount(6);
  await expect.poll(() => stage.evaluate(root => {
    const rect = root.querySelector(".studio-vrm-frame")?.getBoundingClientRect();
    if (!rect || rect.height < 100 || rect.width < 68) return ["미리보기"];
    const bounds = root.getBoundingClientRect();
    const controls = [...root.querySelectorAll(".studio-vrm-camera-tools button, .studio-vrm-history-tools button")];
    const boxes = controls.map(node => node.getBoundingClientRect());
    const intersects = (a: DOMRect, b: DOMRect) =>
      a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
    return controls.flatMap((button, index) => {
      const box = boxes[index];
      const clipped = box.top < bounds.top || box.left < bounds.left || box.bottom > bounds.bottom || box.right > bounds.right;
      const overlaps = intersects(box, rect) || boxes.some((other, i) => i !== index && intersects(box, other));
      return clipped || overlaps || box.width < 44 || box.height < 44 ? [button.getAttribute("aria-label")] : [];
    });
  }), { timeout: 10_000 }).toEqual([]);
  await checkStudioToolLayout(page, info, id, '[data-studio-vrm-dialog="true"]');
  await page.screenshot({ path: info.outputPath(id + ".png") });
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 캐릭터의 세부 모습", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("두상 스타일을 한 번에 바꾸고 머리핀을 더해도 헤어 색과 시점을 이어 쓴다", async ({ page, baseURL }, info) => {
      test.setTimeout(450_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const stage = editor.locator("[data-character-shaper-stage] canvas").first();
      const place = editor.locator('[data-character-dock-action="place-bg3d"]');
      const tabs = editor.getByRole("tablist", { name: "시트 내용" });
      const adjust = () => activate(tabs.getByRole("tab", { name: "정밀 조절" }));
      const category = (id: string) => activate(editor.locator('[data-character-category="' + id + '"]'));
      const section = (name: string) => editor.locator("summary").filter({ hasText: name });
      const number = (label: string) => editor.getByRole("textbox", { name: label + " 값 입력", exact: true });
      const set = async (name: string, value: string) => {
        const field = number(name);
        await field.fill(value);
        await field.press("Enter");
        await expect.poll(async () => Number(await field.inputValue())).toBe(Number(value));
      };
      const undo = editor.getByRole("button", { name: "실행 취소", exact: true });
      const redo = editor.getByRole("button", { name: "다시 실행", exact: true });
      const capture = async (name: string) => {
        await page.screenshot({ path: info.outputPath(name + ".png") });
        await checkStageAssistantLayout(page, info, name, "character");
      };
      try {
        await prepare(page, "/studio/draft/face-hair-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(place).toBeEnabled({ timeout: PREPARE });
        const guide = editor.locator("[data-character-gesture-guide]");
        if (await guide.isVisible()) await activate(guide.getByRole("button", { name: "확인" }));
        await category("face");
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="face-shape"]'));
        await activate(editor.locator('[data-character-detail-view="inspect"]'));
        await adjust();
        await set("얼굴 너비", "1.1");
        await set("얼굴 길이", "1.04");
        await activate(section("3D 두상 모델 믹서"));
        const head = editor.getByTestId("studio-3d-head-mixer-panel");
        const toggle = head.getByRole("switch", { name: /루미스/u });
        if (await toggle.getAttribute("aria-checked") !== "true") await activate(toggle);
        const turn = head.getByRole("group", { name: "참고도 시점" }).getByRole("button", { name: "오른쪽" });
        await activate(turn);
        await expect(turn).toHaveAttribute("aria-pressed", "true");
        await capture("head-guide");
        await activate(head.getByRole("button", { name: /^현대 드라마/u }));
        await expect(head.locator('[role="status"]')).toContainText("변경할 부위");
        await expect(number("얼굴 길이")).toHaveValue("1.04");
        const apply = head.getByRole("button", { name: "혼합 적용" });
        await apply.scrollIntoViewIfNeeded();
        await capture("head-plan");
        await activate(apply);
        await expect(number("얼굴 길이")).not.toHaveValue("1.04");
        const heightAfter = await number("얼굴 길이").inputValue();
        await expect(number("얼굴 너비")).toHaveValue(/^1\.10?$/u);
        await activate(undo);
        await expect(number("얼굴 길이")).toHaveValue("1.04");
        await expect(number("얼굴 너비")).toHaveValue(/^1\.10?$/u);
        await activate(redo);
        await expect(number("얼굴 길이")).toHaveValue(heightAfter);

        await category("hair");
        await adjust();
        await activate(section("머리카락 움직임"));
        await set("공기 저항", "145");
        for (const axis of ["중력", "탄성"]) await expect(number(axis)).toHaveValue("100");
        await capture("hair-motion");
        await activate(undo);
        await expect(number("공기 저항")).toHaveValue("100");
        await activate(redo);
        await expect(number("공기 저항")).toHaveValue("145");
        await activate(editor.getByRole("button", { name: "머리카락 움직임 초기화" }));
        await expect(number("공기 저항")).toHaveValue("100");
        await activate(section("헤어 팔레트"));
        const before = await frameSample(stage);
        await activate(editor.getByRole("button", { name: "로즈 핑크", exact: true }));
        await expect.poll(async () => changedArea(before, await frameSample(stage))).toBeGreaterThan(0.02);
        const keep = editor.getByRole("switch", { name: "내 색 유지" });
        await activate(keep);
        await expect(keep).toHaveAttribute("aria-checked", "true");
        const side = editor.getByRole("group", { name: "헤어 카드 시점" }).getByRole("button", { name: "옆면" });
        await activate(side);
        await capture("hair-compare");
        await activate(section("머리 장식"));
        const pin = editor.locator('[data-character-hair-clip="petalHairClip"]');
        await activate(pin);
        await expect(pin).toHaveAttribute("aria-pressed", "true");
        await expect(place).toBeEnabled({ timeout: PREPARE });
        const returnView = editor.locator('[data-character-detail-view="return"]');
        await expect(returnView).toBeVisible();
        const swap = editor.getByRole("button", { name: "동백 머리핀 오른쪽 관자놀이", exact: true });
        await activate(swap);
        await expect(swap).toHaveAttribute("aria-pressed", "true");
        await capture("pin-side");
        const petal = editor.getByRole("textbox", { name: "동백 머리핀 꽃잎 색 HEX 값", exact: true });
        const originalPetal = await petal.inputValue();
        await petal.fill("#FFE695");
        await petal.press("Enter");
        await expect(petal).toHaveValue("#FFE695");
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await activate(undo);
        await expect(petal).toHaveValue(originalPetal);
        await expect(swap).toHaveAttribute("aria-pressed", "true");
        await activate(redo);
        await expect(petal).toHaveValue("#FFE695");
        await expect(returnView).toBeVisible();
        await capture("pin-color");
        await expect(keep).toHaveAttribute("aria-checked", "true");
        await expect(side).toHaveAttribute("aria-pressed", "true");
        const bob = editor.getByRole("group", { name: "헤어 조합 적용" }).getByRole("button", { name: "시스루 단발", exact: true });
        await activate(bob);
        await expect(bob).toHaveAttribute("aria-pressed", "true");
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await capture("rose-bob");
        await activate(undo);
        await expect(bob).toHaveAttribute("aria-pressed", "false");
        await expect(keep).toHaveAttribute("aria-checked", "true");
        await expect(pin).toHaveAttribute("aria-pressed", "true");
        await expect(returnView).toBeVisible();
        await activate(redo);
        await expect(bob).toHaveAttribute("aria-pressed", "true");
        await expect(petal).toHaveValue("#FFE695");
        await expect(swap).toHaveAttribute("aria-pressed", "true");
        await activate(tabs.getByRole("tab", { name: "프리셋" }));
        await category("props");
        await expect(editor.locator('[data-character-slot-card="accessory:petalHairClip"]')).toHaveAttribute("aria-pressed", "true");
        await category("hair");
        await adjust();
        await expect(keep).toHaveAttribute("aria-checked", "true");
        await expect(side).toHaveAttribute("aria-pressed", "true");
        await test.step("조형한 얼굴과 염색, 꽃핀을 그대로 배경에 놓고 원고에 넣는다", async () => {
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await activate(place);
          await expect(editor).toBeHidden({ timeout: PREPARE });
          const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          const assistant = await waitForStageAssistant(dialog, activate);
          await activate(assistant.getByTestId("webtoon-stage-add-last-bus"));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          const next = assistant.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await expect(next).toBeEnabled({ timeout: PREPARE });
            await activate(next);
            await expect(assistant).toHaveAttribute("data-step", step);
          }
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await page.screenshot({ path: info.outputPath("styled-actor.png") });
          await activate(next);
          await waitForStageInsertion(dialog, assistant, info);
          const { snapshot } = await readStageSnapshot(page, info, "styled-actor");
          expect(snapshot.character).toMatchObject({
            appearance: { avatarForge: {
              semanticFaceMorphs: { eyeSize: expect.any(Number) },
              hair: { baseColor: "#9d174d", frontPart: "front-see-through" },
            } },
            props: { items: expect.arrayContaining([expect.objectContaining({ propId: "petalHairClip" })]) },
          });
        });
        assertClean();
      } finally {
        await info.attach("face-hair-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("얼굴과 헤어 각도, 양손을 확대해 확인하고 원래 전신 구도로 돌아간다", async ({ page, baseURL, browserName }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const canvas = editor.locator("[data-character-shaper-stage] canvas").first();
      const cameras = editor.getByRole("group", { name: "카메라 프리셋" });
      const camera = (name: string) => cameras.getByRole("button", { name, exact: true });
      const close = editor.locator('[data-character-detail-view="return"]');
      const open = editor.locator('[data-character-detail-view="inspect"]');
      const show = async (category: string, slot: string, label: string) => {
        const tab = editor.locator('[data-character-category="' + category + '"]');
        await activate(tab);
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        if (category === "hair") {
          // 헤어는 세부 부위가 하나여서 별도의 하위 탭을 띄우지 않는다.
          await expect(editor.locator('[data-character-subslot-tabs="hair"]')).toHaveCount(0);
        } else {
          await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
        }
        if (slot === "hand-pose") {
          await expect(close).toHaveAccessibleName("원래 구도로 돌아가기", { timeout: PREPARE });
          await expect(close).toBeInViewport({ ratio: 0.97 });
          return;
        }
        await expect(open).toHaveAccessibleName(label + " 잠깐 확대");
        await expect(open).toBeEnabled({ timeout: PREPARE });
        await expect(open).toBeInViewport({ ratio: 0.97 });
      };
      // 캔버스의 그림만 비교한다. 툴팁은 브라우저가 찍는 화면에도 합성된다.
      const clearHint = async () => {
        if (mobile) return;
        await page.mouse.move(1, 1);
        await expect(page.locator('[data-app-tooltip-layer="true"]')).toBeHidden();
      };
      // 확대를 닫을 때 카메라와 정지 화면 해상도가 차례로 복원된다.
      // 전환 중인 프레임을 다음 실행 취소의 기준으로 삼지 않는다.
      const stableSample = async (region: "full" | "center") => {
        let previous = stageFrame(await canvas.screenshot());
        await expect.poll(async () => {
          const sample = stageFrame(await canvas.screenshot());
          const delta = changedArea(previous[region], sample[region]);
          previous = sample;
          return delta;
        }, { timeout: 25_000 }).toBeLessThan(0.008);
        return previous;
      };
      const inspect = async (button: string, name: string) => {
        const before = await stableSample("full");
        const start = name === "peace" ? await open.boundingBox() : null;
        await activate(open);
        if (name === "peace") {
          const end = await close.boundingBox();
          if (!start || !end) throw new Error("손 확대와 복귀 버튼을 찾을 수 없습니다.");
          expect(Math.abs(start.x - end.x)).toBeLessThan(1);
          expect(Math.abs(start.y - end.y)).toBeLessThan(1);
        }
        await clearHint();
        await expect(close).toHaveAccessibleName("원래 구도로 돌아가기");
        await expect(camera(button)).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(before.full, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.08);
        await page.screenshot({ path: info.outputPath(name + ".png") });
        return before;
      };
      const restore = async (before: number[]) => {
        await activate(close);
        await clearHint();
        await expect(open).toBeEnabled();
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.045);
      };
      try {
        await prepare(page, "/studio/draft/details-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(canvas).toBeVisible({ timeout: PREPARE });
        await expect(editor.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });
        const guide = editor.locator("[data-character-gesture-guide]");
        if (await guide.isVisible()) await activate(guide.getByRole("button", { name: "확인" }));
        await show("face", "face-shape", "얼굴");
        await activate(camera("전신"));
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        const beforeFace = await inspect("얼굴 줌", "face");
        const face = await frameSample(canvas);
        const leftAngle = camera("왼쪽 사선");
        await activate(leftAngle);
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
        await page.screenshot({ path: info.outputPath("face-left.png") });
        await activate(editor.locator('[data-character-category="hair"]'));
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        await activate(editor.locator('[data-character-category="face"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="expression"]'));
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        const fromLeft = await frameSample(canvas);
        await activate(camera("오른쪽 사선"));
        await expect(camera("오른쪽 사선")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(fromLeft, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
        await page.screenshot({ path: info.outputPath("face-right.png") });
        await checkStageAssistantLayout(page, info, "detail-face", "character");
        await restore(beforeFace.full);
        await show("hair", "hair", "헤어");
        const beforeHair = await inspect("헤어 정면", "front");
        for (const [label, view] of [["헤어 측면", "profile"], ["헤어 후면", "back"]]) {
          await activate(camera(label));
          await expect(camera(label)).toHaveAttribute("aria-pressed", "true");
          await expect(close).toBeInViewport({ ratio: 0.97 });
          await expect(editor.locator('[data-character-performance-render="hair:short"]')).toHaveCSS(
            "background-image", new RegExp("-hair-" + view + "[.]webp", "u"), { timeout: PREPARE },
          );
          await page.screenshot({ path: info.outputPath(view + ".png") });
        }
        await checkStageAssistantLayout(page, info, "detail-hair", "character");
        await restore(beforeHair.full);
        await show("pose", "hand-pose", "손");
        const detailBar = editor.locator("[data-character-shaper-camera-pill-bar][data-detail-camera]");
        await expect(detailBar).toBeVisible();
        const handControls = detailBar.getByRole("button").filter({ visible: true });
        await expect.poll(() => handControls.count()).toBeGreaterThanOrEqual(5);
        for (const control of await handControls.all()) {
          await expect(control).toBeInViewport({ ratio: 0.97 });
          const rect = await control.boundingBox();
          expect(rect?.width).toBeGreaterThanOrEqual(44);
          expect(rect?.height).toBeGreaterThanOrEqual(44);
        }
        const sides = editor.getByRole("group", { name: "적용할 손" });
        await activate(sides.getByRole("button", { name: "왼손" }));
        await expect(camera("왼손 확대")).toHaveAttribute("aria-pressed", "true");
        const readFingers = () => frameSample(canvas, "center");
        const initialFingers = (await stableSample("center")).center;
        await page.screenshot({ path: info.outputPath("finger-start.png") });
        const peace = editor.locator('[data-character-slot-card="hand-pose:peace"]');
        await activate(peace);
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await expect(camera("왼손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(initialFingers, await readFingers()), { timeout: 25_000 }).toBeGreaterThan(0.04);
        const gesture = await readFingers();
        const automatic = await frameSample(canvas);
        await page.screenshot({ path: info.outputPath("auto-hand.png") });
        const compare = editor.getByRole("button", { name: "손가락만 비교 (누르고 있기)" });
        await expect(compare).toBeEnabled();
        await expect(compare).toBeInViewport({ ratio: 0.97 });
        await expect(compare).toHaveAccessibleDescription(/손을 떼면/u);
        const touch = mobile && browserName === "chromium" ? await page.context().newCDPSession(page) : null;
        if (touch) {
          const point = await compare.boundingBox();
          if (!point) throw new Error("손 비교 버튼을 찾을 수 없습니다.");
          await touch.send("Input.dispatchTouchEvent", { type: "touchStart",
            touchPoints: [{ x: point.x + point.width / 2, y: point.y + point.height / 2 }] });
        } else if (mobile) {
          await compare.focus();
          await page.keyboard.down("Space");
        } else {
          await compare.hover();
          await page.mouse.down();
        }
        try {
          await expect(compare).toHaveAttribute("aria-pressed", "true");
          await expect(camera("왼손 확대")).toHaveAttribute("aria-pressed", "true");
          await page.screenshot({ path: info.outputPath("finger-hold.png") });
          // 해상도와 윤곽선만 달라진 경우는 통과시키지 않는다. 처음 손으로 돌아가야 한다.
          await expect.poll(async () => changedArea(initialFingers, await readFingers()), { timeout: 25_000 }).toBeLessThan(0.008);
          expect(changedArea(gesture, await readFingers())).toBeGreaterThan(0.04);
          await expect(editor.getByText(/후보 미리보기 중/u)).toHaveCount(0);
          await page.screenshot({ path: info.outputPath("finger-compare.png") });
        } finally {
          if (touch) {
            await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await touch.detach();
          } else if (mobile) await page.keyboard.up("Space");
          else await page.mouse.up();
        }
        await expect(compare).toHaveAttribute("aria-pressed", "false");
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(gesture, await readFingers()), { timeout: 25_000 }).toBeLessThan(0.008);
        await page.screenshot({ path: info.outputPath("finger-return.png") });
        await activate(close);
        await clearHint();
        await expect(open).toHaveAccessibleName("손 잠깐 확대");
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(automatic, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.08);
        const beforeHand = await inspect("왼손 확대", "peace");
        const left = await frameSample(canvas);
        await activate(sides.getByRole("button", { name: "오른손" }));
        await expect(camera("오른손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(left, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.06);
        await page.screenshot({ path: info.outputPath("other-hand.png") });
        await activate(camera("왼손 확대"));
        await expect(sides.getByRole("button", { name: "왼손" })).toHaveAttribute("aria-pressed", "true");
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        const both = sides.getByRole("button", { name: "양손" });
        await activate(both);
        await activate(camera("오른손 확대"));
        await expect(both).toHaveAttribute("aria-pressed", "true");
        await expect(editor.getByText("양손 적용 · 오른손 보기", { exact: true })).toBeVisible();
        await page.screenshot({ path: info.outputPath("both-hands.png") });
        await checkStageAssistantLayout(page, info, "detail-hand", "character");
        const undo = editor.getByRole("button", { name: "실행 취소", exact: true });
        const redo = editor.getByRole("button", { name: "다시 실행", exact: true });
        const raisedSide = (side: string) => editor.locator('[data-character-raise-hand="' + side + '"]');
        // 밝은 상의와 어두운 반바지가 중앙에 남아도 화면 차이는 크다.
        // 루미의 손바닥이 실제로 가운데에 올라왔는지도 색 표본으로 확인한다.
        const palmInFrame = async () => {
          const rgba = await frameSample(canvas);
          let visible = 0;
          for (let y = 15; y < 22; y++) {
            for (let x = 21; x < 27; x++) {
              const i = (y * 48 + x) * 4;
              if (rgba[i] > 186 && rgba[i] - rgba[i + 1] > 5 && rgba[i + 1] > 141) visible++;
            }
          }
          return visible;
        };
        const right = raisedSide("right");
        await expect(right).toHaveAccessibleName("오른손 들기");
        await expect(right).toBeInViewport({ ratio: 0.97 });
        const resting = await readFingers();
        await activate(right);
        await expect(both).toHaveAttribute("aria-pressed", "true");
        await expect(camera("오른손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(resting, await readFingers()), { timeout: 25_000 }).toBeGreaterThan(0.08);
        await expect.poll(palmInFrame, { timeout: 25_000 }).toBeGreaterThan(8);
        const lifted = await readFingers();
        await page.screenshot({ path: info.outputPath("raised-right.png") });
        await activate(undo);
        await expect.poll(async () => changedArea(resting, await readFingers()), { timeout: 25_000 }).toBeLessThan(0.045);
        await activate(redo);
        await expect.poll(async () => changedArea(lifted, await readFingers()), { timeout: 25_000 }).toBeLessThan(0.045);
        await activate(undo);
        await expect.poll(async () => changedArea(resting, await readFingers()), { timeout: 25_000 }).toBeLessThan(0.045);
        await activate(sides.getByRole("button", { name: "왼손" }));
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await activate(raisedSide("left"));
        await expect(camera("왼손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(left, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.07);
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await expect.poll(palmInFrame, { timeout: 25_000 }).toBeGreaterThan(8);
        await page.screenshot({ path: info.outputPath("raised-peace.png") });
        await checkStageAssistantLayout(page, info, "raised-peace", "character");
        await activate(close);
        await clearHint();
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        // 와이드 화면에서 양옆 여백까지 세면 팔이 차지하는 표본이 15개뿐이다.
        // 같은 캡처에서 인물 중심의 변화와 되돌린 뒤 전신 구도까지 모두 확인한다.
        await expect.poll(async () => changedArea(beforeHand.center, await frameSample(canvas, "center")), { timeout: 25_000 }).toBeGreaterThan(0.01);
        await page.screenshot({ path: info.outputPath("raised-full.png") });
        await activate(undo);
        await clearHint();
        await expect.poll(async () => {
          const restored = stageFrame(await canvas.screenshot());
          return Math.max(changedArea(beforeHand.full, restored.full), changedArea(beforeHand.center, restored.center));
        }, { timeout: 25_000 }).toBeLessThan(0.01);
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({ path: info.outputPath("restored.png") });
        await activate(sides.getByRole("button", { name: "왼손" }));
        const tabs = editor.getByRole("tablist", { name: "시트 내용" });
        await activate(tabs.getByRole("tab", { name: "정밀 조절" }));
        const section = (title: string) => editor.locator("details > summary").filter({ hasText: title });
        await activate(section("왼손 손가락 하나씩"));
        const curl = editor.getByRole("textbox", { name: "왼손 검지 값 입력", exact: true });
        const beforeCurl = await curl.inputValue();
        await activate(section("손가락 벌림"));
        const finger = editor.getByRole("combobox", { name: "벌림을 조절할 손가락" });
        await finger.selectOption("index");
        const spread = editor.getByRole("textbox", { name: "왼손 검지 벌림 값 입력", exact: true });
        await expect(spread).toBeEnabled();
        const previous = await spread.inputValue();
        const changed = Number(previous) === 0 ? "7" : "0";
        await spread.fill(changed);
        await spread.press("Enter");
        await expect(spread).toHaveValue(changed);
        await expect(curl).toHaveValue(beforeCurl);
        await activate(editor.getByRole("button", { name: "실행 취소", exact: true }));
        await expect(spread).toHaveValue(previous);
        await expect(curl).toHaveValue(beforeCurl);
        await activate(editor.getByRole("button", { name: "다시 실행", exact: true }));
        await expect(spread).toHaveValue(changed);
        await expect(curl).toHaveValue(beforeCurl);
        await spread.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("spread.png") });
        await checkStageAssistantLayout(page, info, "detail-spread", "character");
        assertClean();
      } finally {
        await info.attach("detail-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("검지의 굽힘과 벌림을 잠그고 나머지 손가락만 쥔 뒤 한 번에 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const button = (name: string) => editor.getByRole("button", { name, exact: true }).filter({ visible: true });
      const tab = (name: string) => editor.getByRole("tablist", { name: "시트 내용" }).getByRole("tab", { name });
      const field = (name: string) => editor.getByRole("textbox", { name: "왼손 " + name + " 값 입력", exact: true });
      const details = async () => {
        await activate(tab("정밀 조절"));
        for (const title of ["왼손 손가락 하나씩", "손가락 벌림"]) {
          const summary = editor.locator("details > summary").filter({ hasText: title });
          await expect(summary).toBeAttached({ timeout: PREPARE });
          if (!await summary.evaluate(node => node.parentElement?.hasAttribute("open"))) await activate(summary);
        }
      };
      const curl = field("검지");
      const spread = field("검지 벌림");
      const middle = field("중지");
      const lock = button("왼손 검지 잠금");
      const keep = async () => {
        await expect(lock).toHaveAttribute("aria-pressed", "true");
        await expect(curl).toBeDisabled();
        await expect(curl).toHaveValue("11");
        await expect(spread).toBeDisabled();
        await expect(spread).toHaveValue("7");
      };
      try {
        await prepare(page, "/studio/draft/hand-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(editor.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });
        await activate(editor.locator('[data-character-category="pose"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="hand-pose"]'));
        await activate(editor.getByRole("group", { name: "적용할 손" }).getByRole("button", { name: "왼손" }));
        await activate(editor.locator('[data-character-slot-card="hand-pose:peace"]'));
        await details();
        for (const [key, value] of [[curl, "11"], [spread, "7"]] as const) {
          await key.fill(value);
          await key.press("Enter");
          await expect(key).toHaveValue(value);
        }
        const oldMiddle = await middle.inputValue();
        await activate(lock);
        await keep();
        await checkStageAssistantLayout(page, info, "fingers-held", "character");
        await activate(tab("프리셋"));
        await activate(editor.locator('[data-character-slot-card="hand-pose:fist"]'));
        await details();
        await keep();
        await expect.poll(async () => Number(await middle.inputValue())).toBeGreaterThan(Number(oldMiddle) + 12);
        const bent = await middle.inputValue();
        await lock.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("index-held.png") });
        await activate(button("실행 취소"));
        await keep();
        await expect(middle).toHaveValue(oldMiddle);
        await activate(button("다시 실행"));
        await keep();
        await expect(middle).toHaveValue(bent);
        const more = editor.locator("[data-character-summary-more]").filter({ visible: true });
        if (await more.isVisible()) await activate(more);
        await activate(page.getByRole("button", { name: "고급 편집", exact: true }).filter({ visible: true }));
        await expect(page.getByRole("heading", { name: "3D 캐릭터 작업실", exact: true })).toBeVisible();
        await activate(page.locator("#vrm-tab-pose"));
        const panel = page.locator("[data-vrm-finger-controls]");
        await activate(panel.locator("summary"));
        const indexRange = panel.getByRole("slider", { name: "왼손 검지 굽힘", exact: true });
        await expect(indexRange).toBeDisabled();
        if (!mobile) await expect(indexRange).toBeInViewport({ ratio: 0.97 });
        await expect(indexRange).toHaveValue("11");
        const inspect = panel.getByRole("button", { name: "왼손 확대", exact: true });
        await activate(inspect);
        await expect(inspect).toHaveAttribute("aria-pressed", "true");
        const handles = page.locator("button[data-bone]");
        await expect(handles).toHaveCount(1);
        await expect(handles).toHaveAttribute("data-bone", "leftHand");
        const issues = await panel.evaluate(node => Array.from(node.querySelectorAll("summary, button, input")).flatMap(el => {
          const rect = el.getBoundingClientRect(), parent = node.getBoundingClientRect();
          return rect.width < 44 || rect.height < 44 || rect.right > parent.right + 1 || rect.left < parent.left - 1
            ? [el.getAttribute("aria-label") ?? el.textContent?.trim()] : [];
        }));
        expect(issues).toEqual([]);
        await page.screenshot({ path: info.outputPath("advanced-hand.png") });
        await activate(panel.getByRole("button", { name: "잠금 제외 양손 초기화" }));
        await expect(indexRange).toHaveValue("11");
        await expect(panel.getByRole("slider", { name: "왼손 중지 굽힘", exact: true })).toHaveValue("0");
        const whole = panel.getByRole("button", { name: "전신 보기", exact: true });
        await activate(whole);
        await expect(whole).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator('button[data-bone="hips"]')).toBeVisible();
        await activate(page.locator("[data-character-shaper-return]"));
        await activate(editor.locator('[data-character-category="pose"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="hand-pose"]'));
        await details();
        await keep();
        await activate(lock);
        await expect(curl).toBeEnabled();
        await expect(spread).toBeEnabled();
        await checkStageAssistantLayout(page, info, "fingers-free", "character");
        assertClean();
      } finally {
        await info.attach("finger-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });

    test("양손에 서로 다른 소품을 쥐고 한쪽만 놓거나 뒤집어도 배경과 원고에 그대로 남는다", async ({ page, baseURL, context }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const place = editor.locator('[data-character-dock-action="place-bg3d"]');
      const button = (name: string) => editor.getByRole("button", { name, exact: true }).filter({ visible: true });
      const pencil = button("왼손 연필 쥐기");
      const phone = button("오른손 스마트폰 쥐기");
      const enterHandItems = async (scope: Locator) => {
        await activate(scope.locator('[data-character-category="pose"]'));
        await activate(scope.locator('[data-character-subslot-tabs] [data-character-slot="hand-pose"]'));
        await activate(scope.getByRole("group", { name: "적용할 손", exact: true }).getByRole("button", { name: "양손" }));
        const detail = scope.getByRole("tablist", { name: "시트 내용" }).getByRole("tab", { name: "정밀 조절" });
        if (await detail.getAttribute("aria-selected") !== "true") await activate(detail);
      };
      const openPencil = async (current: Page) => {
        const scope = current.locator('[data-character-shaper="true"]');
        const more = scope.locator("[data-character-summary-more]").filter({ visible: true });
        if (await more.isVisible()) await activate(more);
        await activate(current.getByRole("button", { name: "고급 편집", exact: true }).filter({ visible: true }));
        await activate(current.locator("#vrm-tab-props"));
        const panel = current.locator("#vrm-panel-body");
        const items = panel.getByRole("list", { name: "현재 장착된 소품 2개" });
        const fitted = items.locator("button[aria-expanded]").filter({ hasText: "연필" });
        if (await fitted.getAttribute("aria-expanded") !== "true") await activate(fitted);
        const tip = panel.getByRole("switch", { name: "연필심 쪽 잡기" });
        const offset = panel.getByRole("textbox", { name: "미세 위치 X축 직접 입력" });
        return { panel, tip, offset };
      };
      let restoredPage: Page | undefined;
      try {
        await prepare(page, "/studio/draft/grip-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "vrm3d");
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await enterHandItems(editor);
        await test.step("왼손과 오른손의 선택과 되돌리기가 다른 손을 건드리지 않는다", async () => {
          await activate(pencil);
          await expect(pencil).toHaveAttribute("aria-pressed", "true");
          const fingers = button("엄지 쪽에서 손끝 보기");
          await activate(fingers);
          await expect(fingers).toHaveAttribute("aria-pressed", "true");
          await page.screenshot({ path: info.outputPath("thumb-pencil.png") });
          await activate(phone);
          await expect(button("오른손 확대")).toHaveAttribute("aria-pressed", "true");
          await expect(fingers).toHaveAttribute("aria-pressed", "true");
          await expect(phone).toHaveAttribute("aria-pressed", "true");
          await expect(pencil).toHaveAttribute("aria-pressed", "true");
          await checkStageAssistantLayout(page, info, "hand-items", "character");
          await page.screenshot({ path: info.outputPath("two-items.png") });
          await activate(button("왼손 소품 놓기"));
          await expect(pencil).toHaveAttribute("aria-pressed", "false");
          await expect(phone).toHaveAttribute("aria-pressed", "true");
          await activate(button("실행 취소"));
          await expect(pencil).toHaveAttribute("aria-pressed", "true");
          await activate(button("다시 실행"));
          await expect(pencil).toHaveAttribute("aria-pressed", "false");
          await activate(button("실행 취소"));
          await expect(pencil).toHaveAttribute("aria-pressed", "true");
          await expect(phone).toHaveAttribute("aria-pressed", "true");
        });
        await test.step("고급 편집에서 연필을 뒤집고 3mm 옮겨도 손과 접점이 유지된다", async () => {
          const { panel, tip, offset } = await openPencil(page);
          await expect(tip).toHaveAttribute("aria-checked", "true");
          const inspect = panel.getByRole("button", { name: "연필 부착부 확대 확인", exact: true });
          const restore = panel.getByRole("button", { name: "원래 구도로 돌아가기", exact: true });
          await activate(inspect);
          await expect(restore).toBeVisible();
          await activate(tip);
          await expect(tip).toHaveAttribute("aria-checked", "false");
          await checkStudioToolLayout(page, info, "eraser-grip", "#vrm-panel-body");
          await checkCameraTools(page, info, "eraser");
          if (mobile) {
            for (const [w, h] of [[812, 375], [320, 568]] as const) {
              await page.setViewportSize({ width: w, height: h });
              await expect(restore).toBeVisible();
              await checkCameraTools(page, info, "eraser-" + w);
            }
            await page.setViewportSize({ width, height });
          }
          await offset.fill("0.003");
          await offset.press("Enter");
          await offset.blur();
          await expect(offset).toHaveValue("0.003");
          await expect(restore).toBeEnabled();
          await checkStudioToolLayout(page, info, "grip-position", "#vrm-panel-body");
          await page.screenshot({ path: info.outputPath("moved-items.png") });
          await activate(restore);
          await expect(inspect).toBeVisible();
          await activate(page.locator("[data-character-shaper-return]"));
          await expect(place).toBeEnabled({ timeout: PREPARE });
        });
        const saved = await test.step("같은 장면에서 두 소품의 손과 수치를 확인한다", async () => {
          await activate(place);
          await expect(editor).toBeHidden({ timeout: PREPARE });
          const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
          const assistant = await waitForStageAssistant(dialog, activate);
          await activate(assistant.getByTestId("webtoon-stage-add-last-bus"));
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          const next = assistant.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await expect(next).toBeEnabled({ timeout: PREPARE });
            await activate(next);
            await expect(assistant).toHaveAttribute("data-step", step);
          }
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await page.screenshot({ path: info.outputPath("holding-both.png") });
          await activate(next);
          await waitForStageInsertion(dialog, assistant, info);
          const original = await readStageSnapshot(page, info, "holding-both");
          expect(original.snapshot.character).toMatchObject({ props: { items: expect.arrayContaining([
            expect.objectContaining({ propId: "pencil", bone: "leftHand", rig: expect.objectContaining({
              anchorId: "primary", autoFingerPose: true, deltaPosition: [0.003, 0, 0],
            }) }),
            expect.objectContaining({ propId: "smartphone", bone: "rightHand", rig: expect.objectContaining({ autoFingerPose: true }) }),
          ]) } });
          await saveDraft(page);
          return original;
        });
        await test.step("새 탭에서 원고와 연결된 원본을 다시 열어 양손과 3mm 보정을 확인한다", async () => {
          const current = await context.newPage();
          restoredPage = current;
          await page.close();
          await prepare(current, url);
          await waitForStudioPageRestored(current, saved.sheet);
          await closeStageSheet(current, activate);
          const restored = await readStageSnapshot(current, info, "reopened-hands");
          expect(restored.snapshot).toEqual(saved.snapshot);
          await selectStudioLayerThroughNavigator(current, restored.snapshot.backgroundId);
          await closeStageSheet(current, activate);
          await openTool(current, "bg3d");
          const { assistant } = await waitForLinkedActor(current, activate);
          await activate(assistant.getByRole("button", { name: "2. 배치·포즈", exact: true }).filter({ visible: true }));
          // 정류장과 자판기가 각각 독립된 물체이고, 원고에서 불러온 인물이 하나 더 있다.
          expect(await selectStageActor(assistant, 3)).toBe("linked:" + saved.snapshot.actorId);
          const edit = assistant.getByRole("button", { name: "원본 캐릭터 편집", exact: true }).filter({ visible: true });
          await expect(edit).toBeEnabled({ timeout: PREPARE });
          await activate(edit);
          const source = current.locator('[data-character-shaper="true"]');
          const returnToScene = source.getByRole("button", { name: "저장하고 장면으로 돌아가기", exact: true }).filter({ visible: true });
          await expect(returnToScene).toBeEnabled({ timeout: PREPARE });
          await enterHandItems(source);
          for (const name of ["왼손 연필 쥐기", "오른손 스마트폰 쥐기"]) {
            await expect(source.getByRole("button", { name, exact: true }).filter({ visible: true })).toHaveAttribute("aria-pressed", "true");
          }
          const { tip, offset } = await openPencil(current);
          await expect(tip).toHaveAttribute("aria-checked", "false");
          await expect(offset).toHaveValue("0.003");
          await offset.scrollIntoViewIfNeeded();
          await current.screenshot({ path: info.outputPath("reopened-items.png") });
        });
        assertClean();
      } finally {
        await restoredPage?.close();
        await info.attach("hand-item-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
