import { buffer } from "node:stream/consumers";

import { expect, type Page, type TestInfo } from "@playwright/test";

import { downloadStudioProjectBackup } from "./studio-project-backup";

export type WebtoonScene = {
  background: { skyPresetId: string; fogEnabled: boolean };
  shots?: { camera: { fovDegrees: number; target: number[] }; output?: { exportAspectRatio?: number | null } }[];
  lighting: { ambientIntensity: number; key: { intensity: number } };
  camera: { target: number[]; fovDegrees: number };
  output: { exportAspectRatio: number | null };
  nodes: {
    id: string;
    name: string;
    kind: string;
    attachmentId: string;
    parentId?: string | null;
    handGrip?: { side: "left" | "right"; before: { jointKey: string; rotationOffset: number[] }[] };
    transform: { position: number[] };
    pose?: { enabled: boolean; joints: unknown[] };
    morph?: { enabled: boolean; weight: number; targets: { targetKey: string; weightOffset: number }[] };
  }[];
  attachments: { id: string; hash: string; rights: Record<string, unknown> }[];
};

type Sheet = Record<string, unknown> & { elements: { id: string; src?: string; bg3dScene?: WebtoonScene }[] };

export async function readStage(page: Page, info: TestInfo, label: string) {
  const download = await downloadStudioProjectBackup(page, info, label);
  const stream = await download.createReadStream();
  if (!stream) throw new Error("저장한 원고를 읽을 수 없습니다.");
  const backup: { payload: { data: { pagesList: Sheet[] } } } = JSON.parse((await buffer(stream)).toString("utf8"));
  const layers = backup.payload.data.pagesList.flatMap(sheet =>
    sheet.elements.filter(layer => layer.bg3dScene).map(layer => ({ sheet, layer })),
  );
  expect(layers).toHaveLength(1);
  const [{ sheet, layer }] = layers;
  expect(layer.src).toBeTruthy();
  const scene = layer.bg3dScene;
  if (!scene) throw new Error("다시 편집할 장면이 없습니다.");
  await info.attach(label, { body: JSON.stringify(scene, null, 2), contentType: "application/json" });
  return { sheet, layerId: layer.id, scene };
}
