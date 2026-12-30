import { buffer } from "node:stream/consumers";

import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

import { downloadStudioProjectBackup } from "./studio-project-backup";
import { type createStudioStageJourney, PREPARE, waitForStageAssistant } from "./studio-stage-journey";

export const GREETING_POSE = "xp_wave_greeting";

type SceneLayer = {
  id: string;
  src?: string;
  hidden?: boolean;
  bg3dLtBundleId?: string;
  bg3dScene?: {
    nodes: { id: string; name: string; kind: string; attachmentId?: string; parentId?: string | null; transform: { position: number[]; rotation: number[]; scale: number[] } }[];
    attachments: { id: string; hash: string; source: string; metricPolicy?: string; rights: Record<string, unknown> }[];
    background: { skyPresetId?: string; stageScenery?: string };
    output: {
      line: { enabled: boolean; depthEnabled: boolean; depthOutlineOnly: boolean; textureLineEnabled: boolean };
      tone: { mode: string };
    };
    camera: { target: number[]; fovDegrees: number };
  };
  vrmScene?: {
    model: { source: string; id: string };
    pose: { bones: Record<"rightHand" | "leftEye" | "rightEye", { rotation: number[] }> };
  };
};

type SavedPage = Record<string, unknown> & {
  id: string;
  elements: SceneLayer[];
  shared3dStage: {
    stages: {
      capturePolicy: string;
      background: { bundleId: string };
      characters: { elementId: string; placement: { position: number[]; rotationY: number } }[];
    }[];
    visibilityReceipts: { elementId: string }[];
  };
};

export async function readStageSnapshot(page: Page, info: TestInfo, label: string) {
  const download = await downloadStudioProjectBackup(page, info, label);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("저장한 원고를 읽을 수 없습니다.");
  const backup: { payload: { data: { pagesList: SavedPage[] } } } = JSON.parse((await buffer(stream)).toString("utf8"));
  const pages = backup.payload.data.pagesList.filter(p => p.elements.some(layer => layer.vrmScene));
  expect(pages).toHaveLength(1);
  const [sheet] = pages;
  const actors = sheet.elements.filter(layer => layer.vrmScene);
  const backgrounds = sheet.elements.filter(layer => layer.bg3dScene);
  expect(actors).toHaveLength(1);
  expect(backgrounds).toHaveLength(1);
  const [actor] = actors;
  const [background] = backgrounds;
  if (!actor.vrmScene || !background.bg3dScene) throw new Error("편집 가능한 3D 원본이 없습니다.");
  expect(actor.id).toBeTruthy();
  expect(background.id).toBeTruthy();
  expect(background.id).not.toBe(actor.id);
  expect(actor.src).toBeTruthy();
  expect(background.src).toBeTruthy();
  expect(actor.hidden).toBe(true);
  expect(actor.vrmScene.model.id).toBeTruthy();

  // 위치는 이 배경에만 귀속된다. 원본 캐릭터의 루트 좌표와 구분해 확인한다.
  expect(background.bg3dLtBundleId).toBeTruthy();
  expect(sheet.shared3dStage.stages).toHaveLength(1);
  const [stage] = sheet.shared3dStage.stages;
  expect(stage.background.bundleId).toBe(background.bg3dLtBundleId);
  expect(stage.capturePolicy).toBe("require-all-linked");
  expect(stage.characters).toHaveLength(1);
  expect(stage.characters[0].elementId).toBe(actor.id);
  expect(sheet.shared3dStage.visibilityReceipts.map(item => item.elementId)).toEqual([actor.id]);
  const snapshot = {
    pageId: sheet.id, layerIds: sheet.elements.map(layer => layer.id), actorId: actor.id, backgroundId: background.id,
    character: actor.vrmScene, background: background.bg3dScene, links: sheet.shared3dStage,
  };
  await info.attach(label, { body: JSON.stringify(snapshot, null, 2), contentType: "application/json" });
  return { sheet, snapshot, placement: stage.characters[0].placement };
}

type Activate = ReturnType<typeof createStudioStageJourney>["activate"];

export async function waitForLinkedActor(page: Page, activate: Activate) {
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const assistant = await waitForStageAssistant(dialog, activate);
  // 바닥만 그려진 첫 프레임에서 다음 단계로 넘어가지 않는다.
  await expect(assistant.locator('[data-stage-character-capture="included"] [role="status"]'))
    .toHaveText("원고 인물 1명 포함", { timeout: PREPARE });
  return { dialog, assistant };
}

export async function selectStageActor(assistant: Locator, expectedObjectCount = 2) {
  await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  const picker = assistant.getByRole("combobox", { name: "장면에서 편집할 물체" });
  await expect(picker.locator("option:enabled")).toHaveCount(expectedObjectCount, { timeout: PREPARE });
  const actor = picker.locator('option[value^="linked:"]');
  await expect(actor).toHaveCount(1);
  const key = await actor.getAttribute("value");
  if (!key) throw new Error("원고와 연결된 인물을 찾지 못했어요.");
  if (await picker.inputValue() !== key) await picker.selectOption(key);
  await expect(picker).toHaveValue(key);
  await expect(assistant.getByTestId("linked-cast-position").getByRole("button", { name: "가로 +10 cm", exact: true }).filter({ visible: true })).toBeEnabled({ timeout: PREPARE });
  return key;
}

export async function closeStageSheet(page: Page, activate: Activate) {
  const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (await sheet.isVisible()) await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(sheet).toBeHidden();
}

export async function readLinkedScene(page: Page, info: TestInfo, label: string) {
  const scene = await readStageSnapshot(page, info, label);
  expect(scene.snapshot.character).toMatchObject({
    model: { source: "bundled" },
    presetSelection: { poseId: GREETING_POSE },
    appearance: { avatarForge: { face: { headWidth: 0.97, headHeight: 1.05 } } },
  });
  expect(Math.hypot(...scene.snapshot.character.pose.bones.rightHand.rotation)).toBeGreaterThan(0.1);
  return scene;
}
