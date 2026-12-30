import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { buildStudioBg3dImageCharacterAsset, cropStudioBg3dImageCharacter, encodeStudioBg3dImageCharacterPng } from "./studio-bg3d-image-character-asset";
import { decodeAuthoredImagePng, imageCharacterFixture, imageCharacterPixels } from "./studio-bg3d-image-character.test-fixture";
import { readStudioBg3dImageCharacterMetadata, STUDIO_BG3D_IMAGE_CHARACTER_KEY } from "./studio-bg3d-image-character-format";
import { readStudioBg3dImageCharacterSource, studioBg3dImageCharacterFoot, applyStudioBg3dImageCharacterDefaults } from "./studio-bg3d-image-character-source";
import { loadStudioBg3dMetricAttachment, measureStudioBg3dPlacementAsset, placeStudioBg3dCatalogFurniture } from "./studio-bg3d-model-metric-placement";
import { createBgCustomModelInstance, createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";
import { decodeStudioBg3dImageCharacter } from "./studio-bg3d-image-character-import";
import { calculateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";

describe("이미지 캐릭터의 실제 GLB와 미터 배치", () => {
  it("원본 low-alpha RGB·투명 구멍을 premultiply 손실 없이 내장 PNG로 왕복한다", () => {
    const image = imageCharacterPixels(), png = encodeStudioBg3dImageCharacterPng(image), decoded = decodeAuthoredImagePng(png);
    expect(decoded).toEqual(image); expect(decoded.data.slice(20, 24)).toEqual(new Uint8Array([37, 149, 229, 1]));
    const trimmed = cropStudioBg3dImageCharacter(image, true);
    expect(trimmed.crop).toEqual({ x: 1, y: 1, width: 2, height: 2 });
    expect(trimmed.image.data).toEqual(new Uint8Array([37, 149, 229, 1, 230, 30, 10, 128, 30, 240, 70, 255, 1, 2, 3, 0]));
    expect(cropStudioBg3dImageCharacter(image, false).image).toEqual(image);
  });
  it("실제 glTF parser가 unlit·양면·BLEND·UV·발 기준점과 내장 PNG를 복원한다", async () => {
    const f = await imageCharacterFixture();
    try {
      const source = readStudioBg3dImageCharacterSource(f.root); if (!source) throw new Error("이미지 표면 없음");
      expect(source.metadata).toEqual(f.asset.metadata);
      expect(source.mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(source.mesh.material).toMatchObject({ transparent: true, alphaTest: 0, depthWrite: false, side: THREE.DoubleSide, map: f.texture });
      expect(source.mesh.geometry.getAttribute("uv").getY(0)).toBe(1); expect(source.mesh.geometry.getAttribute("uv").getY(2)).toBe(0);
      expect(studioBg3dImageCharacterFoot(f.root).toArray()).toEqual([0, 0, 0]);
      const clone = await createStudioBg3dEditableThreeClone(f.root);
      try { expect(readStudioBg3dImageCharacterSource(clone.root)?.metadata).toEqual(f.asset.metadata); }
      finally { clone.dispose(); }
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", f.asset.bytes));
      const hash = `sha256:${Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("")}`;
      const verified = await validateStudioBg3dGlb(f.asset.bytes, { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
        declared: { sha256: hash, byteSize: f.asset.bytes.length, mimeType: "model/gltf-binary" }, cumulative: { usedBytes: 0, maximumBytes: 100 * 1024 * 1024 } });
      expect(verified.ok).toBe(true);
    } finally { f.dispose(); }
  });
  it("평면 이미지만 고스트 두께를 보완하며 실제 quad·키·접지는 유지한다", async () => {
    const f = await imageCharacterFixture();
    try {
      f.root.scale.setScalar(2); f.root.position.set(3, -0.7, 1);
      const bounds = new THREE.Box3().setFromObject(f.root), before = [...bounds.min.toArray(), ...bounds.max.toArray()];
      const asset = measureStudioBg3dPlacementAsset(f.root);
      expect(asset.size[0]).toBeCloseTo(3.4); expect(asset.size[1]).toBeCloseTo(3.4); expect(asset.size[2]).toBeCloseTo(0.0034);
      expect(asset.localInsertionPoint).toEqual([3, -0.7, 1]);
      const instance = placeStudioBg3dCatalogFurniture(createBgCustomModelInstance("image", 0), { root: f.root, normalizationScale: 2 }, "floor");
      expect(instance.scale).toEqual([0.5, 0.5, 0.5]); expect(instance.position[1]).toBeCloseTo(0.35);
      expect(applyStudioBg3dImageCharacterDefaults(instance, f.root).billboard).toBe("upright");
      const after = new THREE.Box3().setFromObject(f.root); expect([...after.min.toArray(), ...after.max.toArray()]).toEqual(before);
      expect(readStudioBg3dImageCharacterSource(f.root)?.mesh.geometry.getAttribute("position").getZ(0)).toBe(0);
      delete f.root.userData[STUDIO_BG3D_IMAGE_CHARACTER_KEY];
      expect(() => measureStudioBg3dPlacementAsset(f.root)).toThrow("model-bounds-unavailable");
    } finally { f.dispose(); }
  });
  it("GLB extras만 위조한 상자·퇴화 표면은 이미지의 평면 예외로 통과하지 않는다", async () => {
    const f = await imageCharacterFixture();
    try {
      const source = readStudioBg3dImageCharacterSource(f.root); if (!source) throw new Error("표면 없음");
      const original = source.mesh.geometry; source.mesh.geometry = new THREE.PlaneGeometry();
      expect(readStudioBg3dImageCharacterSource(f.root)).toBeNull(); expect(() => measureStudioBg3dPlacementAsset(f.root)).toThrow();
      source.mesh.geometry.dispose(); source.mesh.geometry = original;
      f.root.userData[STUDIO_BG3D_IMAGE_CHARACTER_KEY] = { ...f.asset.metadata, crop: { x: -1, y: 1, width: 2, height: 2 } };
      expect(readStudioBg3dImageCharacterSource(f.root)).toBeNull();
    } finally { f.dispose(); }
  });
  it("다시 배치할 이미지에 미터 정책을 붙이되 기존 연결과 원본 포맷을 덮지 않는다", async () => {
    const f = await imageCharacterFixture();
    try {
      const attachment: StudioBg3dModelAttachment = { id: "image", name: "image.glb", source: "upload", hash: `sha256:${"a".repeat(64)}`, byteSize: f.asset.bytes.length,
        mime: "model/gltf-binary", rights: { status: "owned", commercialUse: true, attributionRequired: false } };
      const cached = { root: f.root, normalizationScale: 1 };
      const next = await loadStudioBg3dMetricAttachment(attachment, undefined, attachment.hash, cached);
      expect(next.metricPolicy).toBe("authored-metres"); expect(next.generic3dWorkflow).toBeUndefined();
      expect(await loadStudioBg3dMetricAttachment(attachment, attachment, attachment.hash, cached)).toBe(attachment);
    } finally { f.dispose(); }
  });
  it("유효하지 않은 치수·과도한 키·완전 투명·애니메이션 입력을 디코딩 전에 거부한다", async () => {
    const image = imageCharacterPixels(), options = { trim: true, heightMetres: 1.7, facing: "upright" as const };
    expect(() => buildStudioBg3dImageCharacterAsset({ ...image, width: 4097 }, options)).toThrow(/4096/);
    expect(() => buildStudioBg3dImageCharacterAsset({ ...image, data: new Uint8Array(64) }, options)).toThrow(/모든 픽셀/);
    expect(() => buildStudioBg3dImageCharacterAsset(image, { ...options, heightMetres: 0 })).toThrow(/키/);
    expect(readStudioBg3dImageCharacterMetadata({ version: 1, sourceWidth: 4, sourceHeight: 4, crop: { x: 0, y: 0, width: 4, height: 4 }, heightMetres: 1, facing: "camera", extra: true })).toBeNull();
    const bitmap = vi.fn(); vi.stubGlobal("createImageBitmap", bitmap);
    try {
      await expect(decodeStudioBg3dImageCharacter(new Blob(["GIF89a"], { type: "image/gif" }), new AbortController().signal)).rejects.toThrow(/PNG/);
      await expect(decodeStudioBg3dImageCharacter(new Blob([new Uint8Array(32)], { type: "image/webp" }), new AbortController().signal)).rejects.toThrow();
      const png = encodeStudioBg3dImageCharacterPng(image), animated = new Uint8Array(png.length + 20);
      animated.set(png.subarray(0, 33)); animated.set(png.subarray(33), 53);
      const view = new DataView(animated.buffer); view.setUint32(33, 8); animated.set(new TextEncoder().encode("acTL"), 37); view.setUint32(41, 2);
      view.setUint32(49, calculateStudioCrc32(animated.subarray(37, 49)));
      await expect(decodeStudioBg3dImageCharacter(new Blob([animated], { type: "image/png" }), new AbortController().signal)).rejects.toThrow();
      expect(bitmap).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
    expect(createDefaultStudioBg3dSceneDocument().nodes).toEqual([]);
  });
});
