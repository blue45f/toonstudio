import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { expect } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");

// 이미지 디코더가 없는 Node에서도 실제 메시와 바인드 행렬을 사용한다.
export async function loadStageMesh(assetUrl: string) {
  const bytes = readFileSync(join(publicDir, assetUrl));
  const length = bytes.readUInt32LE(12);
  const data = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as { materials?: unknown[] };
  data.materials = data.materials?.map(() => ({}));
  const encoded = JSON.stringify(data);
  if (Buffer.byteLength(encoded) > length) throw new Error("재질 정리 후 GLB 헤더 크기가 커졌습니다.");
  bytes.fill(32, 20, 20 + length);
  bytes.write(encoded, 20);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: root } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  return { root, byteLength: bytes.length };
}

export async function loadStageActor(name: WebtoonStageActor, profile: "desktop" | "mobile") {
  const entry = webtoonStageModel(name, profile);
  const { root } = await loadStageMesh(entry.assetUrl);
  return { root, entry };
}

/** 손의 회전 부호 한 곳만 정본과 달라도 원고 변환 시 인물이 빠질 수 있다. */
export function reopenStageActors(models: readonly BgCustomModelInstance[], entries: readonly Pick<StudioStageActorCatalogEntry, "id" | "sha256" | "byteLength">[]) {
  const attachments = entries.map(entry => {
    const item = normalizeStudioBg3dGlbAttachment({
      id: "attachment-" + entry.id, name: entry.id + ".glb", source: "local-library",
      byteSize: entry.byteLength, hash: "sha256:" + entry.sha256, mime: STUDIO_BG3D_GLB_MIME,
      rights: { status: "owned", commercialUse: true, attributionRequired: false },
    });
    if (!item) throw new Error("인물 첨부를 만들 수 없습니다.");
    return item;
  });
  const stored = adaptStudioBg3dRuntimeToDocument({
    customModels: [...models], primitives: [],
    attachmentByStorageModelId: new Map(attachments.map((item, i) => [entries[i].id, item])),
  });
  expect(stored.diagnostics).toEqual([]);
  const document = parseStudioBg3dSceneDocument(stored.serialized);
  if (!document) throw new Error("저장한 장면을 열 수 없습니다.");
  const result = hydrateStudioBg3dDocumentToRuntime({
    document, storageModelIdByAttachmentId: new Map(attachments.map((item, i) => [item.id, "loaded-" + entries[i].id])),
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.customModels.map(actor => actor.pose)).toEqual(models.map(actor => actor.pose));
  return result.customModels;
}
