/**
 * 캐릭터 프로젝트 파일 시험용 실제 상태 — 번들 샘플 VRM 바이트, 둘레가 있는 아바타 포지, V3 문서, 3D 펜선,
 * 표면 페인팅 PNG 한 장. 시험 전용 모듈이다(제품 코드에서 가져오지 않는다).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createHash } from "node:crypto";

import { buildStudioPackageArchiveBytes } from "../../studio-package-archive";
import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { createCharacterDocumentV2 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, validateCharacterDocumentV3, type CharacterDocumentV3 } from "../document/character-document-document";
import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument, type CharacterSurfaceInkStroke } from "../surface-ink/character-surface-ink";

import type { CharacterPartPresetV1 } from "../presets/character-part-preset";
import type { StudioVrmSurfacePaintSettings } from "../../vrm/studio-vrm-scene-document";

export const FIXTURE_MODEL_ID = "device-a-model-1";
export const FIXTURE_DOCUMENT_ID = `character-shaper:${FIXTURE_MODEL_ID}`;

function publicFile(path: string): Uint8Array {
  return new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../../../public/${path}`, import.meta.url))));
}

/** 번들 샘플(polybot, CC0 VRM 0.x, 약 1 MB). */
export function fixtureModelBytes(): Uint8Array {
  return publicFile("vrm/Polybot.vrm");
}

/** 번들 샘플(Avatar_Orion, VRM 1.0, 약 2.9 MB). */
export function fixtureVrm1Bytes(): Uint8Array {
  return publicFile("vrm/Avatar_Orion.vrm");
}

/** GLB JSON 청크의 VRM 제목(0.x `meta.title`, 1.0 `meta.name`)만 바꾼 사본. 나머지 청크는 그대로 둔다. */
export function fixtureVrmWithTitle(bytes: Uint8Array, title: string): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as {
    extensions?: { VRM?: { meta: Record<string, unknown> }; VRMC_vrm?: { meta: Record<string, unknown> } };
  };
  if (json.extensions?.VRM) json.extensions.VRM.meta.title = title;
  if (json.extensions?.VRMC_vrm) json.extensions.VRMC_vrm.meta.name = title;
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(encoded.byteLength / 4) * 4;
  const rest = bytes.subarray(20 + jsonLength);
  const out = new Uint8Array(20 + padded + rest.byteLength);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, 0x46546c67, true);
  outView.setUint32(4, 2, true);
  outView.setUint32(8, out.byteLength, true);
  outView.setUint32(12, padded, true);
  outView.setUint32(16, 0x4e4f534a, true);
  out.set(encoded, 20);
  out.fill(0x20, 20 + encoded.byteLength, 20 + padded);
  out.set(rest, 20 + padded);
  return out;
}

/** Blender 파이프라인이 쓰는 모양의 `.toonchar.zip`(UTF-8 플래그 STORE ZIP). `extraFiles`는 무시될 보조 파일 수다. */
export async function fixtureBlenderPackage(vrm: Uint8Array, options: { readonly displayName?: string; readonly extraFiles?: number } = {}): Promise<Uint8Array<ArrayBuffer>> {
  const manifest = {
    schemaVersion: 1, kind: "toonstudio.character-package", characterId: "fixture-hero", displayName: options.displayName ?? "블렌더 히어로",
    pipelineVersion: 1, configDigest: "b".repeat(64),
    quality: { score: 92, passed: true, minimumScore: 86, report: "quality-report.json" },
    capabilities: { authoredHair: { enabled: false, style: null, lodTriangles: [], replacedSourceMeshes: [] },
      semanticFaceShapes: { mode: "none", confidence: 0, objects: [], shapeKeys: [] }, mtoonReady: false, lods: false },
    files: { vrm: { path: "models/character.vrm", bytes: vrm.byteLength, sha256: createHash("sha256").update(vrm).digest("hex") } },
    provenance: { author: "fixture" },
  };
  const extras = Array.from({ length: options.extraFiles ?? 0 }, (_, index) => ({
    path: `delivery/notes/note-${String(index).padStart(3, "0")}.txt`, data: new TextEncoder().encode(`note ${index}`),
  }));
  return new Uint8Array(await buildStudioPackageArchiveBytes([
    { path: "delivery/character-package.json", data: new TextEncoder().encode(JSON.stringify(manifest)) },
    { path: "delivery/models/character.vrm", data: vrm },
    ...extras,
  ], { crc32ExecutionMode: "direct-headless" }));
}

/** 실제 PNG(32×32 파비콘). */
export function fixturePngBytes(): Uint8Array {
  return publicFile("brand/jewel-atelier-v1/favicon-32.png");
}

export function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export function fixtureAvatarForge(): AvatarForgeState {
  const base = createAvatarForgeState();
  return sanitizeAvatarForgeState({
    ...base,
    proportions: { ...base.proportions, legLength: 1.12, headBodyRatio: 0.9, bodyShape: { chestWidth: 0.4, waistWidth: -0.35, thighThickness: 0.25 } },
    hair: { ...base.hair, length: 0.7 },
  });
}

export function fixtureDocument(modelId = FIXTURE_MODEL_ID): CharacterDocumentV3 {
  const document = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: `character-shaper:${modelId}`,
    model: { assetId: modelId, assetVersion: "legacy-runtime", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "B", supported: ["pose", "surface-ink"], partial: [], unsupported: [], sourceRevision: "character-capability-profile-v1" },
    recipe: {
      version: 2,
      slots: { eyes: { entryId: "eyes:cat", entryVersion: "1", providerId: "toonstudio", catalogRevision: "catalog:1" } },
      accessories: [],
      handPose: {},
    },
    colors: { skin: "#f5c6a0", hairBase: "#1f1a1c", hairTip: null, iris: null, top: null, bottom: null, shoes: null },
    customControls: { "morph.eyeSize": 0.4 },
    expression: { activeEntryId: "xf_joy", weights: { happy: 0.8 } },
    pose: { activeEntryId: "pose:custom", source: "manual", bones: { head: [0, 0, 0, 1] } },
    transparentBackground: true,
    revision: 4,
    now: "2026-12-01T00:00:00.000Z",
  }));
  const topology = document.topology.revision;
  const stroke = (strokeId: string, triangle: number): CharacterSurfaceInkStroke => {
    const revision = `${modelId}:Root/Body:geometry-v2:5f2c`;
    const anchor = (index: number) => ({
      meshAssetId: "Root/Body", topologyRevision: revision, primitiveIndex: 0, triangleIndex: triangle + index,
      barycentric: [0.2, 0.3, 0.5] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
      skinIndices: [0, 1, 0, 0] as const, skinWeights: [0.75, 0.25, 0, 0] as const, pressure: 0.6, width: 1,
    });
    return {
      strokeId, meshAssetId: "Root/Body", topologyRevision: revision, anchors: [anchor(0), anchor(1), anchor(2)], status: "valid",
      style: {
        color: "#111111", widthMode: "surface", baseWidth: 0.004, opacity: 1, taperStart: 0.1, taperEnd: 0.2,
        pressureWidth: 0.5, pressureOpacity: 0, smoothing: 0.4, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
      },
    };
  };
  const ink = addCharacterSurfaceInkStroke(
    addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "ink:main", stroke("stroke:a", 10)),
    "ink:main",
    stroke("stroke:b", 40),
  );
  return validateCharacterDocumentV3({
    ...document,
    surfaceInk: ink,
    groom: { ...document.groom, topologyRevision: topology },
    // 셰이퍼가 처음 문서를 만들 때 남기는 호환 투영 영수증처럼, 지문 문자열 안에 모델 ID가 들어 있다.
    sourceReceipts: [...document.sourceReceipts, {
      kind: "compatibility-projection",
      sourceFingerprint: JSON.stringify({ model: document.model, recipe: document.recipe }),
      sourceRevision: 0,
    }],
  });
}

export function fixturePaintSettings(png: Uint8Array, hash: string): StudioVrmSurfacePaintSettings {
  const { width, height } = pngDimensions(png);
  return {
    version: 1,
    textures: [{
      bindingKey: "gltf-material-0-baseColor", materialLocator: "gltf-material:0", textureSlot: "baseColor",
      hash: `sha256:${hash}`, mime: "image/png", byteSize: png.byteLength, width, height,
    }],
  };
}

export function fixturePreset(presetId: string, assetId: string, entryId = "eyes:cat"): CharacterPartPresetV1 {
  return {
    schemaVersion: 1, presetId, version: 1, kind: "slot", name: `프리셋 ${presetId}`, description: "",
    sourceModel: { assetId, assetVersion: "legacy-runtime", topologyFamily: null },
    payload: { slot: "eyes", selections: [{ entryId, entryVersion: "1", providerId: "toonstudio", catalogRevision: "catalog:1" }] },
    compatibility: { topologyFamilies: [], requiredCapabilities: [], allowPartial: true },
    tags: [], scope: "personal", createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z",
  };
}
