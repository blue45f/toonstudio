/**
 * PSD 「눈 하이라이트」 레이어(G10): 잘린 레이어의 계약, 작업자 프로토콜(패스 상한 · 바이트 예산 그대로), 조립 위치 ·
 * 혼합 방식, 캡처에서 오버레이가 미리보기와 자기 패스·합성 기준에만 보이는지.
 */
import { initializeCanvas, readPsd } from "ag-psd";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { CHARACTER_EYE_HIGHLIGHT_MARKER } from "../runtime/character-eye-highlight-surfaces";

import { cropCharacterPsdLayer, isCharacterPsdCroppedLayer, CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME } from "./character-psd-eye-highlight";
import {
  CHARACTER_PSD_MAX_INPUT_BYTES, CHARACTER_PSD_MAX_PASSES, CHARACTER_PSD_WORKER_VERSION, isCharacterPsdWorkerRequest, validateCharacterPsdPasses,
} from "./character-sculpt-psd-worker-protocol";
import { buildCharacterSemanticPsd, captureCharacterSemanticPasses } from "./character-sculpt-semantic-psd";

import type { CharacterSemanticPass, CharacterSemanticPassId } from "./character-sculpt-contract";
import type { VRM } from "@pixiv/three-vrm";

initializeCanvas(
  (): HTMLCanvasElement => { throw new Error("PSD 검증에서는 캔버스를 만들지 않습니다."); },
  (width: number, height: number): ImageData => ({ colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4), height, width }),
);

const WIDTH = 6;
const HEIGHT = 4;

function frame(fill: (x: number, y: number) => readonly [number, number, number, number] | null): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) {
    const value = fill(x, y);
    if (value) rgba.set(value, (y * WIDTH + x) * 4);
  }
  return rgba;
}

const pass = (id: CharacterSemanticPassId, rgba: Uint8ClampedArray): CharacterSemanticPass => ({ id, width: WIDTH, height: HEIGHT, rgba });
const OPAQUE = frame(() => [150, 120, 110, 255]);
/** 오른쪽 위 2×1 픽셀에만 흰 하이라이트. */
const HIGHLIGHT = frame((x, y) => (y === 1 && (x === 3 || x === 4) ? [255, 255, 255, x === 3 ? 255 : 128] : null));
/** GPU sRGB 렌더는 선형광에서 흰색을 128/255로 합성한다: [150,120,110] → [211,203,200]. */
function eyeReference(shaded: Uint8ClampedArray): Uint8ClampedArray {
  const rgba = shaded.slice();
  rgba.set([255, 255, 255, 255], (WIDTH + 3) * 4);
  rgba.set([211, 203, 200, 255], (WIDTH + 4) * 4);
  return rgba;
}

describe("PSD 눈 하이라이트 — 잘린 레이어", () => {
  it("덮인 픽셀의 경계 상자만 잘라 내고, 덮인 픽셀이 없으면 null 이다", () => {
    const crop = cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT);
    expect(crop).toMatchObject({ left: 3, top: 1, width: 2, height: 1 });
    expect([...crop!.rgba]).toEqual([255, 255, 255, 255, 255, 255, 255, 128]);
    expect(cropCharacterPsdLayer(new Uint8ClampedArray(WIDTH * HEIGHT * 4), WIDTH, HEIGHT)).toBeNull();
  });

  it("프레임 밖 · 길이가 틀린 · 키가 다른 레이어를 거절한다", () => {
    const crop = cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT)!;
    expect(isCharacterPsdCroppedLayer(crop, WIDTH, HEIGHT)).toBe(true);
    expect(isCharacterPsdCroppedLayer({ ...crop, left: 5 }, WIDTH, HEIGHT)).toBe(false);
    expect(isCharacterPsdCroppedLayer({ ...crop, rgba: new Uint8ClampedArray(4) }, WIDTH, HEIGHT)).toBe(false);
    expect(isCharacterPsdCroppedLayer({ ...crop, extra: 1 }, WIDTH, HEIGHT)).toBe(false);
  });
});

describe("PSD 눈 하이라이트 — 작업자 프로토콜", () => {
  const request = (eyeHighlight: unknown, passes = [pass("beauty", OPAQUE.slice())]) => ({
    version: CHARACTER_PSD_WORKER_VERSION, kind: "assemble", requestId: 1, title: "눈", skipped: [], passes, eyeHighlight,
  });

  it("패스 상한은 그대로 두고 잘린 레이어를 따로 받으며, 저장소가 겹치면 거절한다", () => {
    const crop = cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT)!;
    expect(CHARACTER_PSD_MAX_PASSES).toBe(18);
    expect(isCharacterPsdWorkerRequest(request(crop))).toBe(true);
    const shared = OPAQUE.slice();
    const aliased = { left: 0, top: 0, width: WIDTH, height: HEIGHT, rgba: shared };
    expect(isCharacterPsdWorkerRequest(request(aliased, [pass("beauty", shared)]))).toBe(false);
    expect(isCharacterPsdWorkerRequest(request({ ...crop, top: HEIGHT }))).toBe(false);
  });

  it("잘린 레이어의 바이트도 같은 입력 예산에서 센다", () => {
    const crop = cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT)!;
    expect(() => validateCharacterPsdPasses([pass("beauty", OPAQUE.slice())], [], "눈", crop)).not.toThrow();
    expect(() => validateCharacterPsdPasses([pass("beauty", OPAQUE.slice())], [], "눈", { ...crop, width: 3 })).toThrow(TypeError);
    // 예산 식은 패스 상한과 같은 18장 × 2048² × 4 바이트 그대로다(잘린 레이어는 이 안에서 센다).
    expect(CHARACTER_PSD_MAX_INPUT_BYTES).toBe(CHARACTER_PSD_MAX_PASSES * 2048 * 2048 * 4);
  });
});

describe("PSD 눈 하이라이트 — 조립", () => {
  it("「캐릭터」 색 묶음 맨 위에 보통 혼합의 잘린 레이어로 넣고, 기존 레이어 순서는 그대로 둔다", async () => {
    const passes = [pass("beauty", OPAQUE.slice()), pass("flat", OPAQUE.slice()), pass("mask-face", OPAQUE.slice())];
    const crop = cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT)!;
    const without = buildCharacterSemanticPsd(passes, [], { title: "눈" });
    const withEye = buildCharacterSemanticPsd(passes, [], { title: "눈", eyeHighlight: crop });
    expect(withEye.receipt.layerNames.filter((name) => name !== CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME)).toEqual(without.receipt.layerNames);
    const parsed = readPsd(new Uint8Array(await withEye.blob.arrayBuffer()), { skipCompositeImageData: true, skipThumbnail: true, useImageData: true });
    const character = parsed.children?.find((layer) => layer.name === "캐릭터");
    const top = character?.children?.at(-1);
    expect(top?.name).toBe(CHARACTER_PSD_EYE_HIGHLIGHT_LAYER_NAME);
    expect(top?.blendMode).toBe("normal");
    expect([top?.left, top?.top, top?.right, top?.bottom]).toEqual([3, 1, 5, 2]);
    expect([...(top?.imageData?.data ?? [])]).toEqual([255, 255, 255, 255, 255, 255, 255, 128]);
  });
});

/** 캡처가 장면을 렌더할 때마다 오버레이가 보였는지와 다른 그리기가 홀드아웃이었는지 기록하는 가짜 렌더러. */
function captureScene(outline = false) {
  const face = new THREE.MeshStandardMaterial({ color: "#f0c8a8" });
  face.name = "Face_00_SKIN";
  const eye = new THREE.MeshStandardMaterial({ color: "#ffffff" });
  eye.name = "EyeWhite_00_EYE";
  const root = new THREE.Group();
  const faceMesh = new THREE.Mesh(new THREE.BoxGeometry(), face);
  faceMesh.name = "Face";
  const eyeMesh = new THREE.Mesh(new THREE.BoxGeometry(), eye);
  eyeMesh.name = "EyeWhite";
  const overlay = new THREE.Mesh(eyeMesh.geometry, new THREE.MeshBasicMaterial());
  overlay.name = "catchlight-overlay:0";
  overlay.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true;
  eyeMesh.add(overlay);
  root.add(faceMesh, eyeMesh);
  if (outline) {
    const material = Object.assign(new THREE.MeshStandardMaterial(), { isMToonMaterial: true, isOutline: true });
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  }
  const scene = new THREE.Scene();
  scene.add(root);
  return { root, scene, face, overlay };
}

describe("PSD 눈 하이라이트 — 캡처", () => {
  it("오버레이는 미리보기와 자기 패스·합성 기준에만 보이고, 자기 패스에서는 캐릭터의 다른 그리기가 모두 홀드아웃이다", async () => {
    const { root, scene, face, overlay } = captureScene();
    const calls: { pass: string; visible: boolean; heldOut: boolean }[] = [];
    let rendering = "";
    const result = await captureCharacterSemanticPasses(
      { capture: { gl: {} as THREE.WebGLRenderer, scene, camera: new THREE.PerspectiveCamera() }, vrm: { scene: root } as unknown as VRM, width: WIDTH, height: HEIGHT,
        onProgress: ({ pass, phase }) => { if (phase === "render") rendering = pass; } },
      { captureRgba: () => {
        const heldOut = face.blending === THREE.CustomBlending;
        calls.push({ pass: rendering, visible: overlay.visible, heldOut });
        return heldOut && overlay.visible ? HIGHLIGHT.slice() : overlay.visible ? eyeReference(OPAQUE) : OPAQUE.slice();
      } },
    );
    expect(calls[0]).toEqual({ pass: "beauty", visible: true, heldOut: false });
    const own = calls.filter((call) => call.visible && call.heldOut);
    expect(own).toHaveLength(1);
    expect(calls.slice(1).filter((call) => call.visible)).toEqual([
      { pass: "eye-highlight", visible: true, heldOut: true },
      { pass: "eye-reference", visible: true, heldOut: false },
    ]);
    expect(result.eyeHighlight).toMatchObject({ left: 3, top: 1, width: 2, height: 1 });
    expect(result.passes.some((entry) => ["eye-highlight", "eye-reference"].includes(entry.id))).toBe(false);
    expect(overlay.visible).toBe(true);
    expect(face.blending).toBe(THREE.NormalBlending);
  });

  it.each([false, true])("눈 하이라이트를 일반 음영에 굽지 않는다 (외곽선: %s)", async (outline) => {
    const { root, scene, overlay } = captureScene(outline);
    const cleanShading = OPAQUE.slice();
    cleanShading.set([220, 220, 220, 255], 0);
    const beauty = eyeReference(cleanShading);
    let rendering = "";
    const result = await captureCharacterSemanticPasses(
      { capture: { gl: {} as THREE.WebGLRenderer, scene, camera: new THREE.PerspectiveCamera() }, vrm: { scene: root } as unknown as VRM, width: WIDTH, height: HEIGHT,
        onProgress: ({ pass, phase }) => { if (phase === "render") rendering = pass; } },
      { captureRgba: () => {
        if (rendering === "beauty") return beauty.slice();
        if (rendering === "shading") {
          expect(overlay.visible).toBe(false);
          return cleanShading.slice();
        }
        if (rendering === "eye-highlight") return HIGHLIGHT.slice();
        if (rendering === "eye-reference") {
          expect(overlay.visible).toBe(true);
          return eyeReference(cleanShading);
        }
        return OPAQUE.slice();
      } },
    );
    const highlight = result.passes.find((entry) => entry.id === "highlight")!;
    expect(highlight.rgba[3]).toBe(255);
    expect(highlight.rgba[(WIDTH + 3) * 4 + 3]).toBe(0);
    expect(highlight.rgba[(WIDTH + 4) * 4 + 3]).toBe(0);
    expect(result.passes.find((entry) => entry.id === "beauty")?.rgba).toEqual(beauty);
    expect(result.eyeHighlight?.rgba).toEqual(cropCharacterPsdLayer(HIGHLIGHT, WIDTH, HEIGHT)?.rgba);
    expect(result.eyeHighlight?.rgba[7]).toBe(128);
    expect(overlay.visible).toBe(true);
  });

  it("오버레이가 없으면 렌더하지 않고, 보이지 않는 시점이면 레이어를 만들지 않는다", async () => {
    const { root, scene, overlay } = captureScene();
    const input = { capture: { gl: {} as THREE.WebGLRenderer, scene, camera: new THREE.PerspectiveCamera() }, vrm: { scene: root } as unknown as VRM, width: WIDTH, height: HEIGHT };
    let withOverlay = 0;
    const empty = await captureCharacterSemanticPasses(input, { captureRgba: () => { withOverlay += 1; return new Uint8ClampedArray(WIDTH * HEIGHT * 4); } });
    expect(empty.eyeHighlight).toBeUndefined();
    overlay.removeFromParent();
    let withoutOverlay = 0;
    const none = await captureCharacterSemanticPasses(input, { captureRgba: () => { withoutOverlay += 1; return OPAQUE.slice(); } });
    expect(none.eyeHighlight).toBeUndefined();
    // 선이 없는 모델에서 오버레이가 있으면 깨끗한 음영 기준과 전용 패스를 각각 렌더한다.
    expect(withOverlay - withoutOverlay).toBe(2);
  });
});
