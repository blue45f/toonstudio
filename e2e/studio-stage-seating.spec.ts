import { createHash, randomUUID } from "node:crypto";

import { expect, test, type Locator } from "@playwright/test";

import { selectStudioLayerThroughNavigator } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioPageRestored } from "./helpers/studio-editor-restore-readiness";
import { readStageSnapshot } from "./helpers/studio-linked-stage";
import { verifyStageArtwork } from "./helpers/studio-stage-artwork";
import {
  changedArea, checkStageAssistantLayout, checkStagePanelEdges, createStudioStageJourney, frameSample, openStageFilters, openStageGoals,
  PREPARE, renderedStageSample, waitForStageAssistant, waitForStageInsertion,
} from "./helpers/studio-stage-journey";
import { readStage } from "./helpers/studio-webtoon-scene";

const JIHU = "ts-vrm-hero-v1-academy-male";

async function sceneObjects(picker: Locator, count: number) {
  await expect(picker).toBeEnabled({ timeout: PREPARE });
  const options = picker.locator("option:enabled");
  await expect(options).toHaveCount(count, { timeout: PREPARE });
  return options.evaluateAll(items => items.map(item => ({
    id: item.getAttribute("value"), name: item.textContent,
  })));
}

function checkCafe({ snapshot, placement }: Awaited<ReturnType<typeof readStageSnapshot>>) {
  expect(snapshot.character).toMatchObject({
    model: { source: "bundled", id: JIHU }, presetSelection: { poseId: "xp_chair_sit" },
  });
  const { nodes, background } = snapshot.background;
  expect(background).toMatchObject({ skyPresetId: "sage", stageScenery: "room" });
  expect(nodes).toHaveLength(5);
  expect(nodes.every(node => node.kind === "model")).toBe(true);
  const guest = nodes.find(node => node.name.startsWith("카시안"));
  const cafe = nodes.find(node => node.name.startsWith("창가의 카페"));
  const table = nodes.find(node => node.name.startsWith("딸기 케이크 찻상"));
  const stools = nodes.filter(node => node.name.startsWith("청자빛 스툴"))
    .sort((a, b) => a.transform.position[0] - b.transform.position[0]);
  if (!guest || !cafe || !table) throw new Error("카페의 상대역이나 찻상이 원고에 없습니다.");
  expect(guest).toMatchObject({ pose: { enabled: true, weight: 1 } });
  expect(stools).toHaveLength(2);
  expect(cafe.transform.position[2]).toBeLessThan(-1);
  expect(placement.position[0]).toBeCloseTo(-0.73, 3);
  expect(placement.rotationY).toBeCloseTo(Math.PI * 0.42, 3);
  expect(guest.transform.rotation[1]).toBeCloseTo(-Math.PI * 0.42, 3);
  // 인물의 원점과 골반의 중심은 다르다. 각 좌판이 자기 인물 아래에서 상대방을 향하는지 확인한다.
  const [left, right] = stools.map(node => node.transform);
  for (const [seat, actor, sign] of [[left, placement, 1], [right, guest.transform, -1]] as const) {
    const [x, , z] = seat.position;
    expect(Math.hypot(x - actor.position[0], z - actor.position[2])).toBeLessThan(0.24);
    expect(sign * Math.sin(seat.rotation[1])).toBeGreaterThan(0.85);
    expect(seat.scale[1]).toBeGreaterThan(0);
  }
  expect(right.position[0] - left.position[0]).toBeGreaterThan(1);
  // 두 원본 가구의 바닥 중심은 모델 원점에서 수 mm 벗어나므로 월드 좌표에서 1cm까지 허용한다.
  for (const axis of [0, 2]) {
    const middle = (left.position[axis] + right.position[axis]) / 2;
    expect(Math.abs(table.transform.position[axis] - middle)).toBeLessThan(0.01);
  }
}

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 한 사람의 착석 자세", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("등받이 의자를 착석한 한 사람에게 맞추고 원고를 다시 연다", async ({ page, context, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, saveDraft, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const actor = mobile ? "서윤" : "도진";
      const chair = mobile ? "표준 의자" : "원목 의자";
      const file = mobile ? "/assets/3d/chair.glb" : "/assets/3d/refined-v8/chair.glb";
      const picker = (panel: Locator) => panel.getByRole("combobox", { name: "장면에서 편집할 물체" });
      const choose = async (panel: Locator, id: string, name: string) => {
        if (mobile && await panel.getAttribute("data-sheet-state") === "peek") {
          await activate(panel.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
        }
        const select = picker(panel);
        await expect(select).toBeEnabled({ timeout: PREPARE });
        if (await select.inputValue() !== id) await select.selectOption(id);
        await expect(select).toHaveValue(id);
        await expect(panel.locator("[data-stage-selected-object]")).toContainText(name);
      };
      try {
        await prepare(page, "/studio/draft/backrest-seat-" + randomUUID() + "?workspace=draw");
        const url = page.url();
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const panel = await waitForStageAssistant(dialog, activate);
        const before = await test.step("인물의 착석 자세만 먼저 고른다", async () => {
          await openStageGoals(panel, activate);
          await activate(panel.locator('[data-scene-goal="character"]'));
          const library = panel.getByTestId("webtoon-stage-library");
          await openStageFilters(library, activate);
          const pose = library.getByRole("combobox", { name: "배치할 포즈" });
          await pose.selectOption({ label: "착석" });
          await expect(pose).toHaveValue("chair-seated");
          await expect(library.getByText(/의자는 따로 놓아 주세요/u)).toBeVisible();
          const card = library.getByTestId(mobile ? "webtoon-stage-add-seoyun" : "webtoon-stage-add-dojin");
          await expect(card).toHaveAccessibleName(new RegExp(actor + ".*착석", "u"));
          await activate(card);
          await expect(panel).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
          const objects = await sceneObjects(picker(panel), 1);
          expect(objects[0].name).toContain(actor);
          await expect(panel.getByTestId("unified-pose-preset-chair-seated")).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
          return objects;
        });
        const actorId = before[0].id;
        if (!actorId) throw new Error("앉은 인물을 찾을 수 없습니다.");
        const seating = panel.locator("[data-stage-seating]");
        const summary = seating.locator(":scope > summary");
        const standard = seating.getByRole("button", { name: "표준 의자 맞추기", exact: true });
        const wooden = seating.getByRole("button", { name: "원목 의자 맞추기", exact: true });
        const button = mobile ? standard : wooden;
        const expand = async () => {
          await expect(summary).toHaveText("앉은 인물에 가구 맞추기");
          if (!await seating.evaluate(node => node.hasAttribute("open"))) await activate(summary);
          await expect(button).toBeEnabled({ timeout: PREPARE });
        };
        await test.step("두 의자의 모양과 이름을 확인하고 맞지 않는 의자는 그대로 둔다", async () => {
          await expand();
          await expect(seating.getByRole("button", { name: "의자와 찻상" })).toHaveCount(0);
          await expect(seating).toContainText("등받이가 옷에 걸리면 놓지 않아요.");
          await button.scrollIntoViewIfNeeded();
          await expect(standard.locator('svg[viewBox="0 0 96 60"]')).toBeVisible();
          await expect.poll(() => wooden.locator("img").evaluate(image => image instanceof HTMLImageElement && image.naturalWidth > 0)).toBe(true);
          await checkStagePanelEdges(panel);
          await checkStageAssistantLayout(page, info, "backrest-choices");
          await page.screenshot({ path: info.outputPath("backrest-choices.png") });
          if (mobile) {
            await activate(wooden);
            await expect(seating.getByRole("status")).toContainText("자세나 옷차림에 맞지 않아요.");
            expect(await sceneObjects(picker(panel), 1)).toEqual(before);
          }
        });
        const [response] = await Promise.all([
          page.waitForResponse(item => new URL(item.url()).pathname === file, { timeout: PREPARE }),
          mobile ? activate(button) : button.press("Enter"),
        ]);
        expect(response.ok()).toBe(true);
        const hash = "sha256:" + createHash("sha256").update(await response.body()).digest("hex");
        const furnished = await sceneObjects(picker(panel), 2);
        const chairId = furnished.find(item => item.name?.includes(chair))?.id;
        if (!chairId || chairId === actorId) throw new Error("인물과 분리된 등받이 의자가 없습니다.");
        const canvas = panel.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const undo = panel.getByRole("button", { name: "장면 실행 취소", exact: true });
        const redo = panel.getByRole("button", { name: "장면 다시 실행", exact: true });
        await test.step("같은 자리에 더 놓지 않고 의자 하나만 취소하고 복원한다", async () => {
          await choose(panel, chairId, chair);
          await choose(panel, actorId, actor);
          await expand();
          await activate(button);
          await expect(seating.getByRole("status")).toHaveText(/기존 가구를 조정해 주세요|이미 가구가 있어요/u);
          expect(await sceneObjects(picker(panel), 2)).toEqual(furnished);
          await activate(undo);
          expect(await sceneObjects(picker(panel), 1)).toEqual(before);
          await activate(redo);
          expect(await sceneObjects(picker(panel), 2)).toEqual(furnished);
          await activate(panel.getByRole("button", { name: "장면 전체 보기", exact: true }));
          await renderedStageSample(canvas, undefined, PREPARE);
          await page.screenshot({ path: info.outputPath("backrest-seated.png") });
        });
        await test.step("옆에서 무릎과 좌판을 확인하고 동행 이동 전 구도로 돌아온다", async () => {
          await choose(panel, actorId, actor);
          const view = panel.getByRole("group", { name: "선택 인물 확대", exact: true });
          const side = view.getByRole("button", { name: "옆모습 보기", exact: true });
          const back = panel.getByRole("button", { name: "확대 전 구도로 돌아가기", exact: true });
          await expect(side).toBeEnabled({ timeout: PREPARE });
          await side.scrollIntoViewIfNeeded();
          await expect(side).toBeInViewport({ ratio: 0.98 });
          await checkStageAssistantLayout(page, info, "seat-side-action");
          const front = await renderedStageSample(canvas, undefined, PREPARE);
          await activate(side);
          await expect(back).toBeVisible();
          const angled = await renderedStageSample(canvas, undefined, PREPARE);
          expect(changedArea(front, angled)).toBeGreaterThan(0.055);
          await expect(view.getByRole("button", { pressed: true })).toHaveAccessibleName("옆모습 보기");
          await expect(panel.getByRole("button", { name: "손등 맞춤", exact: true })).toHaveCount(0);
          if (mobile) {
            const buttons = view.getByRole("button");
            await expect(buttons).toHaveCount(5);
            await Promise.all((await buttons.all()).map(button => expect(button).toBeInViewport({ ratio: 0.98 })));
          }
          await page.screenshot({ path: info.outputPath("backrest-profile.png") });
          await activate(back);
          await expect(back).toHaveCount(0);
          await expect.poll(async () => changedArea(front, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.04);
          await expect(view.getByRole("button", { pressed: false })).toHaveCount(5);
          expect(await sceneObjects(picker(panel), 2)).toEqual(furnished);
        });
        const positions = async (root: Locator) => {
          const position = async (id: string, name: string) => {
            await choose(root, id, name);
            const label = root.locator("[data-stage-selection-position]");
            await expect(label).toBeVisible();
            const match = /^가로 (-?\d+) cm\s*깊이 (-?\d+) cm$/u.exec(await label.innerText());
            if (!match) throw new Error(name + "의 가로·깊이 위치가 없습니다.");
            return { x: Number(match[1]), z: Number(match[2]) };
          };
          // 의자를 먼저 확인해 다음 이동은 인물 한 명만 선택한 상태에서 시작한다.
          return { seat: await position(chairId, chair), person: await position(actorId, actor) };
        };
        const { start, moved } = await test.step("인물만 골라 화면 오른쪽으로 10 cm 옮기고 의자와 함께 취소·복원한다", async () => {
          const start = await positions(panel);
          const label = panel.locator("[data-stage-selection-position]");
          const origin = await label.innerText();
          if (mobile) {
            const toggle = panel.getByRole("button", { name: "위에서 배치", exact: true });
            const plan = panel.getByRole("group", { name: "위에서 본 장면" });
            await activate(toggle);
            await expect(plan.locator("[data-stage-plan-selection]")).toContainText(actor);
            await activate(plan.getByRole("button", { name: "화면 오른쪽으로 10 cm", exact: true }));
            await activate(toggle);
            await expect(plan).toHaveCount(0);
          } else {
            await activate(panel.getByRole("button", { name: "화면에서 발 위치 찍기", exact: true }));
            const floor = panel.getByRole("button", { name: "발 위치 지정", exact: true });
            await expect(floor).toBeFocused();
            await floor.press("ArrowRight");
            await expect(floor).toBeHidden();
          }
          await expect(label).not.toHaveText(origin, { useInnerText: true });
          const end = await positions(panel);
          // 화면 오른쪽은 카메라 각도에 따라 두 축에 걸친다. 패널에는 좌표가 정수 cm로 표시된다.
          const dx = end.person.x - start.person.x;
          const dz = end.person.z - start.person.z;
          expect(Math.abs(Math.hypot(dx, dz) - 10)).toBeLessThanOrEqual(Math.SQRT2);
          expect(Math.abs(end.seat.x - start.seat.x - dx)).toBeLessThanOrEqual(1);
          expect(Math.abs(end.seat.z - start.seat.z - dz)).toBeLessThanOrEqual(1);
          await activate(undo);
          expect(await positions(panel)).toEqual(start);
          await activate(redo);
          expect(await positions(panel)).toEqual(end);
          expect(await sceneObjects(picker(panel), 2)).toEqual(furnished);
          await renderedStageSample(canvas, undefined, PREPARE);
          await page.screenshot({ path: info.outputPath("backrest-moved.png") });
          return { start, moved: end };
        });
        const saved = await test.step("원고에 인물의 자세와 독립된 의자 한 개의 접지·배율을 저장한다", async () => {
          const next = panel.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await activate(next);
            await expect(panel).toHaveAttribute("data-step", step, { timeout: PREPARE });
          }
          await expect(next).toBeEnabled({ timeout: PREPARE });
          await activate(next);
          await waitForStageInsertion(dialog, panel, info);
          await saveDraft(page);
          const saved = await readStage(page, info, "backrest-saved");
          const { nodes, attachments, camera } = saved.scene;
          expect(nodes).toHaveLength(2);
          const person = nodes.find(item => item.id === actorId);
          const seat = nodes.find(item => item.id === chairId);
          if (!person || !seat) throw new Error("원고에 저장된 인물이나 의자가 없습니다.");
          expect(person).toMatchObject({ kind: "model", name: expect.stringContaining(actor), pose: { enabled: true } });
          expect(seat).toMatchObject({ kind: "model", name: expect.stringContaining(chair) });
          // 전체 보기 이후 구도를 바꾸지 않았다. 원고 카메라로 화면 오른쪽을 구해 반대로 이동한 경우도 잡는다.
          if (!("position" in camera) || !Array.isArray(camera.position)) throw new Error("원고 카메라 위치가 없습니다.");
          const rightX = camera.position[2] - camera.target[2];
          const rightZ = camera.target[0] - camera.position[0];
          const length = Math.hypot(rightX, rightZ);
          expect(length).toBeGreaterThan(0);
          for (const [node, from, to] of [[person, start.person, moved.person], [seat, start.seat, moved.seat]] as const) {
            const [x, , z] = node.transform.position;
            // 패널의 cm 반올림 오차와 저장 시 부동소수점 오차만 허용한다.
            expect(Math.abs(x * 100 - to.x)).toBeLessThanOrEqual(0.501);
            expect(Math.abs(z * 100 - to.z)).toBeLessThanOrEqual(0.501);
            expect(Math.abs(x * 100 - from.x - 10 * rightX / length)).toBeLessThanOrEqual(0.501);
            expect(Math.abs(z * 100 - from.z - 10 * rightZ / length)).toBeLessThanOrEqual(0.501);
          }
          expect(seat.handGrip).toBeUndefined();
          expect(seat.parentId ?? null).toBeNull();
          expect(attachments.find(item => item.id === seat.attachmentId)).toMatchObject({
            hash, rights: { status: "public-domain", licenseName: "CC0-1.0", attributionRequired: false },
          });
          const [x, y, z] = seat.transform.position;
          expect(Math.abs(y)).toBeLessThan(0.005);
          expect(Math.hypot(x - person.transform.position[0], z - person.transform.position[2])).toBeLessThan(0.3);
          if (!("scale" in seat.transform) || !Array.isArray(seat.transform.scale)) throw new Error("의자 배율이 없습니다.");
          // 가장 긴 변을 2m로 정규화한다. 각 원본 GLB의 좌판 비율로 발밑에서 골반까지의 높이를 복원한다.
          const scale = seat.transform.scale[1];
          expect(seat.transform.scale).toEqual([scale, scale, scale]);
          const seatHeight = 2 * scale * (mobile ? 0.478929 / 0.96524 : 0.521079 / 0.96578);
          expect(Math.abs(seatHeight - (mobile ? 0.438 : 0.463))).toBeLessThan(0.01);
          return saved;
        });
        await test.step("새 탭에서 같은 컷의 인물과 의자를 다시 편집한다", async () => {
          await page.close();
          const fresh = await context.newPage();
          try {
            await prepare(fresh, url);
            await waitForStudioPageRestored(fresh, saved.sheet);
            await selectStudioLayerThroughNavigator(fresh, saved.layerId);
            const sheet = fresh.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
            if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
            await expect(sheet).toBeHidden();
            expect((await readStage(fresh, info, "backrest-restored")).scene).toEqual(saved.scene);
            await openTool(fresh, "bg3d");
            const restored = await waitForStageAssistant(fresh.getByTestId("studio-bg3d-dialog").filter({ visible: true }), activate);
            expect(await positions(restored)).toEqual(moved);
            await expect(restored.getByTestId("unified-pose-preset-chair-seated")).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
            await fresh.screenshot({ path: info.outputPath("backrest-restored.png") });
          } finally {
            await fresh.close();
          }
        });
        assertClean();
      } finally {
        await info.attach("backrest-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });

  test.describe(width + "px 카페에서 마주 앉은 두 사람", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("지후와 상대역의 앉은 자세에 의자와 찻상을 맞추고 한 컷으로 저장한다", async ({ page, baseURL }, info) => {
      test.setTimeout(990_000);
      const { prepare, diagnostics, openTool, saveDraft, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const capture = async (name: string, area: "character" | "scene" = "scene") => {
        await checkStageAssistantLayout(page, info, name, area);
        await page.screenshot({ path: info.outputPath(name + ".png") });
      };
      try {
        await prepare(page, "/studio/draft/seating-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        const shaper = page.locator('[data-character-shaper="true"]');
        const place = shaper.locator('[data-character-dock-action="place-bg3d"]');
        await test.step("캐릭터 라이브러리에서 지후를 찾아 주연으로 고른다", async () => {
          await expect(shaper.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
          await expect(place).toBeEnabled({ timeout: PREPARE });
          if (mobile) {
            await activate(shaper.locator('[data-character-category="face"]'));
            await activate(shaper.getByRole("button", { name: "캐릭터 라이브러리", exact: true }));
          }
          const shelf = shaper.locator("[data-character-library]").filter({ visible: true });
          const search = shelf.getByRole("textbox", { name: "캐릭터 검색" });
          await activate(search);
          await search.fill("지후");
          const lead = shelf.getByRole("button", { name: /^캐릭터 선택: 지후/u });
          await expect(lead).toHaveAttribute("data-character-library-entry", JIHU);
          if (!mobile) {
            await search.press("ArrowDown");
            await expect(lead).toBeFocused();
          }
          await activate(lead);
          await expect(lead).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await lead.scrollIntoViewIfNeeded();
          await capture("lead", "character");
        });

        await test.step("두 사람의 마주 앉기 자세와 간격을 확인하고 새 장면으로 보낸다", async () => {
          await activate(shaper.locator('[data-character-category="pose"]'));
          await activate(shaper.locator('[data-character-subslot-tabs] [data-character-slot="pose"]'));
          const cast = shaper.locator("[data-character-cast-trigger]");
          await expect(cast).toHaveAccessibleName("상대역 추가");
          await activate(cast);
          const editor = page.getByRole("dialog", { name: "출연진과 배치" });
          await expect(editor.getByRole("button", { name: "패널 닫기" })).toBeFocused();
          await expect(editor.getByRole("button", { name: "두 사람" })).toHaveAttribute("aria-pressed", "true");
          if (mobile) await activate(editor.getByRole("button", { name: "배치 맞추기" }));
          const seated = editor.getByRole("button", { name: "마주 앉기" });
          await activate(seated);
          await expect(seated).toHaveAttribute("aria-pressed", "true");
          await expect(editor.getByRole("img", { name: "왼쪽부터 주연, 상대역" })).toBeVisible();
          await expect(editor.getByRole("slider", { name: "인물 간격" })).toHaveValue("1.46");
          const leadPose = editor.getByRole("checkbox", { name: "주연도 의자에 앉히기" });
          await expect(leadPose).toBeChecked();
          await leadPose.scrollIntoViewIfNeeded();
          await capture("cast", "character");
          await activate(editor.getByRole("button", { name: "2인 구성 적용" }));
          await expect(editor).toBeHidden();
          await expect(cast).toBeFocused();
          await expect(place).toHaveAccessibleName("2인 새 장면 만들기");
          await expect(place).toBeEnabled({ timeout: PREPARE });
          await activate(place);
          await expect(shaper).toBeHidden({ timeout: PREPARE });
        });

        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const assistant = await waitForStageAssistant(dialog, activate);
        await expect(page.getByRole("dialog", { name: "출연진 배치" })).toBeHidden({ timeout: PREPARE });
        await test.step("검색 결과가 없을 때 목록으로 돌아가 기존 두 사람에게 카페 배경만 추가한다", async () => {
          await expect(assistant).toHaveAttribute("data-step", "choose");
          const library = assistant.getByTestId("webtoon-stage-library");
          const setOnly = library.getByRole("button", { name: "배경만", exact: true });
          await expect(setOnly).toHaveAttribute("aria-pressed", "true");
          const search = library.getByRole("searchbox", { name: "장면 검색" });
          await activate(search);
          await search.fill("카페 은하 태오");
          await expect(library).toContainText("조건에 맞는 항목이 없어요.");
          await expect(library.getByTestId(/^webtoon-stage-add-/u)).toHaveCount(0);
          const reset = library.getByRole("button", { name: "전체 목록 보기" });
          await reset.scrollIntoViewIfNeeded();
          await capture("empty-search");
          await activate(reset);
          await expect(search).toBeFocused();
          await expect(search).toHaveValue("");
          await search.fill("카페");
          await expect(setOnly).toHaveAttribute("aria-pressed", "true");
          const cafe = library.getByTestId("webtoon-stage-add-coffee-break");
          await expect(cafe).toHaveAccessibleName("오후의 커피 추가 · 창가의 카페");
          await expect(cafe).toHaveCSS("word-break", "keep-all");
          await cafe.scrollIntoViewIfNeeded();
          await capture("cafe");
          await activate(cafe);
          await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
        });

        await test.step("스툴 두 개와 찻상 한 개를 한 번만 놓고 한 동작으로 취소하고 복원한다", async () => {
          const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const before = await sceneObjects(picker, 3);
          expect(before.map(item => item.name)).toEqual(expect.arrayContaining([
            expect.stringContaining("원고 인물"), expect.stringContaining("카시안"), "창가의 카페 1",
          ]));
          const seating = assistant.locator("[data-stage-seating]");
          const summary = seating.locator(":scope > summary");
          await expect(summary).toHaveText("앉은 인물에 가구 맞추기");
          await activate(summary);
          await expect(seating).toHaveCSS("word-break", "keep-all");
          const credit = seating.locator("details").filter({ hasText: "작업 의자 출처와 이용 조건" });
          await activate(credit.locator("summary"));
          await expect(credit.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", /^https:\/\/creativecommons\.org\/licenses\/by\/4\.0\//u);
          await activate(credit.locator("summary"));
          const stool = seating.getByRole("button", { name: "작업 의자 놓기", exact: true });
          await expect(stool).toBeEnabled({ timeout: PREPARE });
          await activate(stool);
          const workshop = await sceneObjects(picker, 5);
          expect(workshop.map(item => item.name)).toEqual(expect.arrayContaining(["낮은 작업 의자 1", "낮은 작업 의자 2"]));
          await expect(stool).toBeEnabled({ timeout: PREPARE });
          await capture("workshop-seats");
          await activate(assistant.getByRole("button", { name: "장면 실행 취소" }));
          expect(await sceneObjects(picker, 3)).toEqual(before);
          const add = seating.getByRole("button", { name: "의자와 찻상", exact: true });
          await expect(add).toBeEnabled({ timeout: PREPARE });
          await add.scrollIntoViewIfNeeded();
          await capture("furniture");
          await activate(add);
          const furnished = await sceneObjects(picker, 6);
          expect(furnished.map(item => item.name)).toEqual(expect.arrayContaining([
            "청자빛 스툴 1", "청자빛 스툴 2", "딸기 케이크 찻상 1",
          ]));
          await expect(add).toBeEnabled({ timeout: PREPARE });
          await add.scrollIntoViewIfNeeded();
          await capture("seated");
          await activate(add);
          await expect(seating.getByRole("status")).toHaveText("이 자리에는 이미 가구가 있어요.");
          expect(await sceneObjects(picker, 6)).toEqual(furnished);
          const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
          const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
          await expect(undo).toBeInViewport({ ratio: 1 });
          await activate(undo);
          expect(await sceneObjects(picker, 3)).toEqual(before);
          await expect(redo).toBeInViewport({ ratio: 1 });
          await activate(redo);
          expect(await sceneObjects(picker, 6)).toEqual(furnished);
        });

        await test.step("원고 인물과 상대역을 각각 자기 스툴과 함께 옮기고 한 번에 되돌린다", async () => {
          const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
          const options = await sceneObjects(picker, 6);
          const takeSeat = assistant.locator("[data-stage-seating]");
          const undo = assistant.getByRole("button", { name: "장면 실행 취소" });
          const redo = assistant.getByRole("button", { name: "장면 다시 실행" });
          const locate = assistant.getByRole("button", { name: "화면에서 발 위치 찍기", exact: true });
          const floor = assistant.getByRole("button", { name: "발 위치 지정", exact: true });
          const offset = assistant.getByRole("group", { name: "가로", exact: true }).locator("strong");
          const choose = async (name: string) => {
            const id = options.find(option => option.name?.includes(name))?.id;
            if (!id) throw new Error("장면에서 인물을 찾지 못했습니다. " + name);
            if (await picker.inputValue() !== id) await picker.selectOption(id);
            await expect(picker).toHaveValue(id);
            await expect(locate).toBeEnabled({ timeout: PREPARE });
            await expect(assistant.locator("[data-stage-transform-target]")).toContainText(name);
            if (!id.startsWith("linked:")) {
              const fine = assistant.locator("details").filter({ has: page.locator("summary").filter({ hasText: "조금씩 이동" }) });
              if (!await fine.evaluate(node => node.hasAttribute("open"))) await activate(fine.locator("summary"));
            }
            await expect(offset).toHaveText(/^-?\d+ cm$/u);
          };
          const checkPair = async () => {
            // 스툴이 10cm만 뒤처져도 겹침 오류다. 두 좌판이 따라왔을 때만 이미 배치됐다고 안내한다.
            if (!await takeSeat.evaluate(el => el.hasAttribute("open"))) await activate(takeSeat.locator(":scope > summary"));
            await activate(takeSeat.getByRole("button", { name: "청자빛 의자 놓기", exact: true }));
            await expect(takeSeat.getByRole("status")).toHaveText("이 자리에는 이미 가구가 있어요.");
            expect(await sceneObjects(picker, 6)).toEqual(options);
          };
          const planToggle = assistant.getByRole("button", { name: "위에서 배치", exact: true });
          const plan = assistant.getByRole("group", { name: "위에서 본 장면" });
          for (const [name, arrow, screen] of [["원고 인물", "ArrowLeft", "lead-seat"], ["카시안", "ArrowRight", "guest-seat"]] as const) {
            await choose(name);
            const before = await offset.innerText();
            await activate(locate);
            await expect(floor).toBeFocused();
            await floor.press(arrow);
            await expect(floor).toBeHidden();
            await expect(offset).not.toHaveText(before);
            const after = await offset.innerText();
            expect(Math.abs(parseInt(after, 10) - parseInt(before, 10))).toBeGreaterThanOrEqual(7);
            await checkPair();
            await capture(screen);
            await activate(undo);
            await choose(name);
            await expect(offset).toHaveText(before);
            await activate(redo);
            await choose(name);
            await expect(offset).toHaveText(after);
            await activate(undo);
            await choose(name);
            await expect(offset).toHaveText(before);

            const left = arrow === "ArrowLeft";
            const nudge = assistant.getByRole("button", { name: left ? "가로 -10 cm" : "가로 +10 cm", exact: true });
            const detach = assistant.getByRole("checkbox", { name: "높이를 유지하고 인물만 이동" });
            await expect(detach).not.toBeChecked();
            await activate(nudge);
            await expect(offset).toHaveText(String(parseInt(before, 10) + (left ? -10 : 10)) + " cm");
            await checkPair();
            await activate(undo);
            await choose(name);
            await expect(offset).toHaveText(before);

            await activate(planToggle);
            await activate(plan.getByRole("button", { name: left ? "화면 왼쪽으로 10 cm" : "화면 오른쪽으로 10 cm", exact: true }));
            await expect(offset).toHaveText(after);
            const selected = plan.locator("[data-stage-plan-selection]");
            await expect(selected).toContainText(name);
            await expect(selected).toBeInViewport({ ratio: 0.99 });
            await expect(selected).toContainText(left ? "2번 선택" : "1번 선택");
            await expect(assistant.locator("[data-stage-selection-position]")).toContainText("가로 " + after);
            await checkStagePanelEdges(assistant);
            await capture(screen + "-plan");
            await activate(planToggle);
            await expect(plan).toHaveCount(0);
            await checkPair();
            await activate(undo);
            await choose(name);
            await expect(offset).toHaveText(before);

            const turn = assistant.getByRole("button", { name: "회전 +15°", exact: true });
            const angle = assistant.getByRole("group", { name: "회전", exact: true }).locator("strong");
            const facing = await angle.innerText();
            for (let i = 0; i < 4; i++) await activate(turn);
            await expect(angle).toHaveText((parseInt(facing, 10) + 60) + "°");
            await checkPair();
            for (let i = 0; i < 4; i++) await activate(undo);
            await choose(name);
            await expect(angle).toHaveText(facing);
            await expect(offset).toHaveText(before);
          }
        });

        await test.step("원고와 프로젝트에 같은 카페 장면과 편집 가능한 인물이 남는다", async () => {
          const primary = assistant.locator(".scene-assistant__primary");
          for (const step of ["frame", "finish"]) {
            await activate(primary);
            await expect(assistant).toHaveAttribute("data-step", step);
            await expect(primary).toBeEnabled({ timeout: PREPARE });
          }
          await page.screenshot({ path: info.outputPath("finish.png") });
          await activate(primary);
          await waitForStageInsertion(dialog, assistant, info);
          const saved = await readStageSnapshot(page, info, "cafe-scene");
          checkCafe(saved);
          const layer = saved.sheet.elements.find(item => item.id === saved.snapshot.backgroundId);
          if (!layer?.src) throw new Error("원고에 삽입한 카페 장면이 없습니다.");
          await verifyStageArtwork(page, info, layer.src, "seating");
          await saveDraft(page);
          await page.screenshot({ path: info.outputPath("manuscript.png") });
        });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
