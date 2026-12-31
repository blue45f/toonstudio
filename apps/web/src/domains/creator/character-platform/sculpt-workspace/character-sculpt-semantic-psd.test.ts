import { initializeCanvas, readPsd } from "ag-psd";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { CHARACTER_EYE_HIGHLIGHT_MARKER } from "../runtime/character-eye-highlight-surfaces";

import {
  CHARACTER_SEMANTIC_MASK_ORDER,
  boundCharacterSemanticCaptureSize,
  buildCharacterSemanticPsd,
  captureCharacterSemanticPasses,
  exportCharacterSemanticPsd,
} from "./character-sculpt-semantic-psd";

import type {
  CharacterSemanticPass,
  CharacterSemanticPassId,
} from "./character-sculpt-contract";
import type {
  CharacterSemanticCaptureDependencies,
  CharacterSemanticSkip,
} from "./character-sculpt-semantic-psd";
import type { VRM } from "@pixiv/three-vrm";

/**
 * `readPsd` decodes layer pixels through the DOM canvas even in `useImageData` mode. The shim
 * hands it a plain `ImageData` so the round trip can assert real bytes under `environment: node`.
 * It is module-local state inside ag-psd and Vitest isolates modules per file.
 */
initializeCanvas(
  (): HTMLCanvasElement => {
    throw new Error("PSD 검증에서는 캔버스를 만들지 않습니다.");
  },
  (width: number, height: number): ImageData => ({
    colorSpace: "srgb",
    data: new Uint8ClampedArray(width * height * 4),
    height,
    width,
  }),
);

const WIDTH = 4;
const HEIGHT = 1;
const PIXELS = WIDTH * HEIGHT;

type MToonLike = THREE.MeshStandardMaterial & {
  isMToonMaterial: boolean;
  shadeColorFactor: THREE.Color;
  shadingShiftFactor: number;
  shadingToonyFactor: number;
  isOutline?: boolean;
};

function mtoon(name: string, base: string, shade: string, outline = false): MToonLike {
  const material = new THREE.MeshStandardMaterial({ color: base }) as MToonLike;
  material.name = name;
  material.isMToonMaterial = true;
  material.shadeColorFactor = new THREE.Color(shade);
  material.shadingShiftFactor = -0.25;
  material.shadingToonyFactor = 0.9;
  if (outline) material.isOutline = true;
  return material;
}

function mesh(name: string, material: THREE.Material): THREE.Mesh {
  const object = new THREE.Mesh(new THREE.BoxGeometry(), material);
  object.name = name;
  return object;
}

function buildCharacterScene(options: { readonly outline?: boolean; readonly ink?: boolean; readonly hairOutline?: boolean } = {}) {
  const face = mtoon("FaceBase", "#f0c8a8", "#c89878");
  const hair = mtoon("Hair", "#3a2a24", "#241814");
  const skin = mtoon("Skin", "#f5c6a0", "#d29a76");
  const tops = mtoon("Tops", "#4a6ea8", "#2c4468");
  const bottoms = mtoon("Bottoms", "#2a2a34", "#161620");
  const shoes = mtoon("Shoes", "#6a4a3a", "#402c22");
  const outline = mtoon("FaceBase (Outline)", "#1b1714", "#1b1714", true);
  const prop = new THREE.MeshStandardMaterial({ color: "#f5c6a0" });
  prop.name = "CatEarsMaterial";

  const root = new THREE.Group();
  root.name = "VRMRoot";
  const meshes = {
    face: mesh("Face", face),
    hair: mesh("Hair_01", options.hairOutline ? [hair, mtoon("Hair (Outline)", "#1b1714", "#1b1714", true)] as unknown as THREE.Material : hair),
    skin: mesh("Body", skin),
    tops: mesh("Tops_Shirt", tops),
    bottoms: mesh("Bottoms_Skirt", bottoms),
    shoes: mesh("Shoes", shoes),
    outline: mesh("Face_Outline", outline),
    prop: mesh("ears_cone", prop),
  };
  const propRoot = new THREE.Group();
  propRoot.name = "prop:catEars";
  propRoot.add(meshes.prop);

  root.add(
    meshes.face,
    meshes.hair,
    meshes.skin,
    meshes.tops,
    meshes.bottoms,
    meshes.shoes,
    propRoot,
  );
  if (options.outline !== false) root.add(meshes.outline);
  // 3D 펜선 런타임처럼 VRM 루트 아래에 리본 그룹을 단다.
  const inkMaterial = new THREE.MeshBasicMaterial({ color: "#c83030" });
  inkMaterial.name = "SurfaceInk";
  const inkGroup = new THREE.Group();
  inkGroup.name = "surface-ink";
  inkGroup.userData.toonstudioSurfaceInk = true;
  const ribbon = mesh("surface-ink:Face:stroke-1", inkMaterial);
  ribbon.userData.toonstudioSurfaceInk = true;
  inkGroup.add(ribbon);
  if (options.ink) root.add(inkGroup);

  const scene = new THREE.Scene();
  scene.add(root);
  const vrm = { scene: root } as unknown as VRM;
  const capture = {
    gl: {} as THREE.WebGLRenderer,
    scene,
    camera: new THREE.PerspectiveCamera(),
  };
  return { vrm, capture, meshes, inkGroup, inkMaterial, materials: { face, hair, skin, tops, bottoms, shoes, outline } };
}

interface Observation {
  /** Meshes that would draw: their own flag and every ancestor's are on. */
  readonly visible: readonly string[];
  readonly shading: readonly string[];
  readonly muted: readonly string[];
  readonly maps: readonly string[];
  /** Materials whose own `visible` flag is off. */
  readonly hidden: readonly string[];
  /** Toon outline materials present in the scene. */
  readonly outlines: readonly string[];
  /**
   * Draws turned into holdouts, as `name:mode`: `clear` removes what is behind (opaque), `alpha`
   * removes the draw's alpha share (normal blending over the frame), `keep` leaves it.
   */
  readonly holdouts: readonly string[];
  /** Every material on a drawable mesh. */
  readonly materials: readonly string[];
}

function drawable(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function observe(scene: THREE.Object3D): Observation {
  const visible: string[] = [];
  const shading: string[] = [];
  const muted: string[] = [];
  const maps: string[] = [];
  const hidden: string[] = [];
  const outlines: string[] = [];
  const holdouts: string[] = [];
  const materials: string[] = [];
  const seen = new Set<THREE.Material>();
  scene.traverse((object) => {
    const candidate = object as THREE.Mesh;
    if (!candidate.isMesh) return;
    if (drawable(candidate)) visible.push(candidate.name);
    const list = Array.isArray(candidate.material) ? candidate.material : [candidate.material];
    for (const raw of list) {
      const material = raw as MToonLike & { map?: THREE.Texture | null };
      if (!material || seen.has(material)) continue;
      seen.add(material);
      if (drawable(candidate)) materials.push(material.name);
      if (material.shadeColorFactor) {
        shading.push(
          `${material.name}:#${material.shadeColorFactor.getHexString()}:${material.shadingShiftFactor}:${material.shadingToonyFactor}`,
        );
      }
      if (!material.colorWrite) muted.push(material.name);
      if (material.map) maps.push(`${material.name}:${material.map.name}`);
      if (!material.visible) hidden.push(material.name);
      if (material.isOutline) outlines.push(material.name);
      if (material.blending === THREE.CustomBlending && material.blendSrc === THREE.ZeroFactor) {
        const mode = material.blendDst === THREE.ZeroFactor ? "clear"
          : material.blendDst === THREE.OneMinusSrcAlphaFactor ? "alpha" : "keep";
        holdouts.push(`${material.name}:${mode}`);
      }
    }
  });
  return { visible, shading, muted, maps, hidden, outlines, holdouts, materials };
}

function heldOut(observation: Observation): string[] {
  return observation.holdouts.map((entry) => entry.slice(0, entry.lastIndexOf(":")));
}

/** Materials that put their own colour into the frame: drawable, not hidden, not a holdout. */
function drawn(observation: Observation): string[] {
  const held = heldOut(observation);
  return observation.materials.filter((name) => !observation.hidden.includes(name) && !held.includes(name)).sort();
}

type FrameKind = "beauty-or-mask" | "flat" | "shading" | "outline" | "line-hair" | "ink" | "mask" | "paint";

/** Which pass a render is, read from the scene state the capture set up for it. */
function frameKind(observation: Observation): FrameKind {
  if (observation.maps.length > 0) return "paint";
  if (observation.shading.some((entry) => entry.endsWith(":1:1") && !entry.includes("(Outline)"))) return "flat";
  const outlineHidden = observation.outlines.some((name) => observation.hidden.includes(name));
  if (observation.holdouts.length > 0) {
    // Something is drawn alone: the pen strokes, all or some of the outlines, or one part (a mask,
    // with every line draw hidden).
    if (observation.visible.some((name) => name.startsWith("surface-ink:"))) return "ink";
    const drawn = observation.outlines.filter((name) => !observation.hidden.includes(name) && !heldOut(observation).includes(name));
    if (drawn.length === 0) return "mask";
    return drawn.length < observation.outlines.length ? "line-hair" : "outline";
  }
  if (outlineHidden) return "shading";
  return "beauty-or-mask";
}

/** Two lit pixels (one shaded, one specular), one unchanged pixel, one transparent pixel. */
const BEAUTY = new Uint8ClampedArray([
  100, 100, 100, 255,
  255, 255, 255, 255,
  160, 160, 160, 255,
  0, 0, 0, 0,
]);
const FLAT = new Uint8ClampedArray([
  160, 160, 160, 255,
  160, 160, 160, 255,
  160, 160, 160, 255,
  0, 0, 0, 0,
]);
const COVERED = new Uint8ClampedArray(PIXELS * 4).fill(255);
const BLANK = new Uint8ClampedArray(PIXELS * 4);
/** Outline draws alone: one inked pixel over the body, one outside the flat silhouette. */
const OUTLINE = new Uint8ClampedArray([
  20, 20, 20, 255,
  0, 0, 0, 0,
  0, 0, 0, 0,
  20, 20, 20, 255,
]);
/** Pen strokes alone. */
const INK = new Uint8ClampedArray([
  0, 0, 0, 0,
  200, 40, 40, 255,
  0, 0, 0, 0,
  0, 0, 0, 0,
]);

interface FakeRenderer {
  readonly dependencies: CharacterSemanticCaptureDependencies;
  readonly observations: readonly Observation[];
}

function fakeRenderer(
  frame?: (observation: Observation, call: number) => Uint8ClampedArray | null,
): FakeRenderer {
  const observations: Observation[] = [];
  return {
    observations,
    dependencies: {
      captureRgba: (_gl, scene) => {
        const observation = observe(scene);
        observations.push(observation);
        const custom = frame?.(observation, observations.length - 1);
        if (custom) return custom;
        if (observations.length === 1) return BEAUTY.slice();
        const kind = frameKind(observation);
        if (kind === "flat") return FLAT.slice();
        // The clean frame the shading is measured against: beauty without its line draws.
        if (kind === "shading") return BEAUTY.slice();
        if (kind === "outline") return OUTLINE.slice();
        if (kind === "ink") return INK.slice();
        return COVERED.slice();
      },
    },
  };
}

function baseInput(scene: ReturnType<typeof buildCharacterScene>) {
  return { capture: scene.capture, vrm: scene.vrm, width: WIDTH, height: HEIGHT };
}

function reasonFor(skipped: readonly CharacterSemanticSkip[], pass: CharacterSemanticPassId): string {
  return skipped.find((entry) => entry.pass === pass)?.reason ?? "";
}

/**
 * VRoid 계열 머리 — 얼굴·눈이 한 메시 안에 재질 슬롯으로만 나뉜다. 메시 이름은 어느 쪽도
 * 가리키지 않으므로 슬롯 단위로 쪼개지 않으면 「눈」 레이어를 만들 수 없다.
 */
function buildMergedHeadScene() {
  const faceMaterial = mtoon("F00_000_00_FaceMouth_00_FACE", "#f0c8a8", "#c89878");
  const eyeMaterial = mtoon("F00_000_00_EyeIris_00_EYE", "#3a6ea8", "#24486a");
  const head = new THREE.Mesh(new THREE.BoxGeometry(), [faceMaterial, eyeMaterial]);
  head.name = "N00_000_00_HeadMesh";

  const root = new THREE.Group();
  root.name = "VRMRoot";
  root.add(head);
  const scene = new THREE.Scene();
  scene.add(root);
  return {
    head,
    faceMaterial,
    eyeMaterial,
    vrm: { scene: root } as unknown as VRM,
    capture: { gl: {} as THREE.WebGLRenderer, scene, camera: new THREE.PerspectiveCamera() },
  };
}

function pass(id: CharacterSemanticPassId, rgba: Uint8ClampedArray): CharacterSemanticPass {
  return { id, width: WIDTH, height: HEIGHT, rgba };
}

describe("character shaper semantic capture — budget", () => {
  it("caps a pass at 2048 on the long edge and keeps the aspect ratio", () => {
    expect(boundCharacterSemanticCaptureSize(1440, 900)).toEqual({ width: 1440, height: 900 });
    expect(boundCharacterSemanticCaptureSize(4096, 2048)).toEqual({ width: 2048, height: 1024 });
    expect(boundCharacterSemanticCaptureSize(1000, 5000)).toEqual({ width: 409, height: 2048 });
    expect(() => boundCharacterSemanticCaptureSize(0, 100)).toThrow(RangeError);
    expect(() => boundCharacterSemanticCaptureSize(100, Number.NaN)).toThrow(RangeError);
  });
});

describe("character shaper semantic capture — passes", () => {
  it("renders beauty with the model's own shading and flat with MToon shading neutralised", async () => {
    const scene = buildCharacterScene();
    const renderer = fakeRenderer();

    await captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies);

    const [beauty, flat] = renderer.observations;
    expect(beauty.shading).toContain("FaceBase:#c89878:-0.25:0.9");
    expect(beauty.shading).toContain("Tops:#2c4468:-0.25:0.9");
    // Flat pass: shade colour := base colour, ramp pushed fully to the lit side.
    expect(flat.shading).toContain("FaceBase:#f0c8a8:1:1");
    expect(flat.shading).toContain("Tops:#4a6ea8:1:1");
    // The outline draw keeps its own colour but is hidden: the flats carry no ink.
    expect(flat.shading).toContain("FaceBase (Outline):#1b1714:-0.25:0.9");
    expect(flat.hidden).toEqual(["FaceBase (Outline)"]);
    expect(beauty.hidden).toEqual([]);
  });

  it.each(["clean", "ink", "eye", "both"] as const)("keeps mixed outline references independent (%s)", async kind => {
    const scene = buildCharacterScene({ ink: kind === "ink" || kind === "both" });
    if (kind === "eye" || kind === "both") {
      const overlay = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      overlay.name = "eye-overlay"; overlay.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true;
      scene.meshes.face.add(overlay);
    }
    const before = observe(scene.capture.scene), fractional = OUTLINE.slice(); fractional.set([20, 20, 20, 128], 0);
    const resolved = BEAUTY.slice(); resolved.set([130, 130, 130, 255], 0);
    const renderer = fakeRenderer((observation, call) => {
      if (call === 0) return kind === "clean" ? resolved.slice() : new Uint8ClampedArray(PIXELS * 4).fill(255);
      if (frameKind(observation) === "outline") return fractional.slice();
      if (frameKind(observation) === "beauty-or-mask" && !observation.visible.includes("eye-overlay")
        && !observation.visible.some(name => name.startsWith("surface-ink:"))) return resolved.slice();
      return null;
    });
    const { passes } = await captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies);
    const inner = passes.find(pass => pass.id === "line-inner")!.rgba;
    expect(inner.slice(0, 4)).toEqual(new Uint8ClampedArray([160, 160, 160, 128]));
    expect(observe(scene.capture.scene)).toEqual(before);
  });

  it("captures the colour passes without any line draw and restores every flag it touched", async () => {
    const scene = buildCharacterScene({ ink: true });
    const before = observe(scene.capture.scene);
    const renderer = fakeRenderer();

    const { passes, skipped } = await captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies);

    const kinds = renderer.observations.map(frameKind);
    expect(kinds.slice(0, 6)).toEqual(["beauty-or-mask", "flat", "shading", "beauty-or-mask", "outline", "ink"]);
    const [beauty, flat, shading, reference, outline, ink] = renderer.observations;
    expect(reference.visible).not.toContain("surface-ink:Face:stroke-1");
    expect(reference.hidden).toEqual([]); expect(reference.holdouts).toEqual([]);
    // The viewport frame keeps everything; the colour frames drop both kinds of line draw.
    expect(beauty.visible).toContain("surface-ink:Face:stroke-1");
    for (const frame of [flat, shading]) {
      expect(frame.hidden).toEqual(["FaceBase (Outline)"]);
      expect(frame.visible).not.toContain("surface-ink:Face:stroke-1");
      expect(frame.muted).toEqual([]);
      expect(frame.holdouts).toEqual([]);
    }
    // Outline alone: every other draw is a holdout that clears what is behind it, so an outline
    // drawn before the surface in front of it is still removed; the pen strokes are hidden.
    expect(outline.hidden).toEqual([]);
    expect(outline.muted).toEqual([]);
    expect(outline.visible).not.toContain("surface-ink:Face:stroke-1");
    expect([...heldOut(outline)].sort())
      .toEqual(["Bottoms", "CatEarsMaterial", "FaceBase", "Hair", "Shoes", "Skin", "SurfaceInk", "Tops"]);
    // Pen strokes alone: the outline draws are holdouts too, as a contour in front of a stroke covers it.
    expect(ink.visible).toContain("surface-ink:Face:stroke-1");
    expect(ink.hidden).toEqual([]);
    expect(heldOut(ink)).not.toContain("SurfaceInk");
    expect(heldOut(ink)).toEqual(expect.arrayContaining(["FaceBase", "FaceBase (Outline)"]));

    const byId = new Map(passes.map((entry) => [entry.id, entry.rgba]));
    // Pixel 0 is inked over the body (inner), pixel 3 outside the flat silhouette (outer contour).
    expect([...byId.get("line-inner")!.slice(0, 4)]).toEqual([20, 20, 20, 255]);
    expect(byId.get("line-inner")![15]).toBe(0);
    expect([...byId.get("line-outer")!.slice(12, 16)]).toEqual([20, 20, 20, 255]);
    expect(byId.get("line-outer")![3]).toBe(0);
    expect(byId.get("line-ink")).toEqual(INK);
    expect(reasonFor(skipped, "line-ink")).toBe("");
    expect(observe(scene.capture.scene)).toEqual(before);
    expect(scene.inkGroup.visible).toBe(true);
    expect(scene.materials.outline.visible).toBe(true);
    expect(scene.inkMaterial.colorWrite).toBe(true);
  });

  it("renders the hair's outline alone when the PSD splits the hair, the other outlines holding out", async () => {
    const scene = buildCharacterScene({ hairOutline: true });
    const before = observe(scene.capture.scene);
    const renderer = fakeRenderer();
    const { passes } = await captureCharacterSemanticPasses({ ...baseInput(scene), createHairLayer: true }, renderer.dependencies);
    const hairFrame = renderer.observations.find((observation) => frameKind(observation) === "line-hair")!;
    expect(drawn(hairFrame)).toEqual(["Hair (Outline)"]);
    expect(heldOut(hairFrame)).toEqual(expect.arrayContaining(["FaceBase (Outline)", "FaceBase", "Hair"]));
    expect(passes.map((entry) => entry.id)).toContain("line-hair");
    expect(observe(scene.capture.scene)).toEqual(before);
    // Without a hair group there is nothing to route, so nothing extra is rendered.
    const plain = fakeRenderer();
    await captureCharacterSemanticPasses(baseInput(buildCharacterScene({ hairOutline: true })), plain.dependencies);
    expect(plain.observations.map(frameKind)).not.toContain("line-hair");
    // A hair without a toon outline is named, not faked.
    const bare = await captureCharacterSemanticPasses({ ...baseInput(buildCharacterScene()), createHairLayer: true },
      fakeRenderer().dependencies);
    expect(reasonFor(bare.skipped, "line-hair")).toContain("머리카락에 툰 외곽선이 없어");
  });

  it("holds each draw out by what it does to the frame in the viewport, and restores its blending", async () => {
    const scene = buildCharacterScene({ ink: true });
    // A translucent hair card lets that much of a line through; an additive glow hides nothing.
    scene.materials.hair.transparent = true;
    scene.materials.shoes.blending = THREE.AdditiveBlending;
    const blendState = (material: THREE.Material) => [material.blending, material.blendEquation, material.blendSrc,
      material.blendDst, material.blendEquationAlpha, material.blendSrcAlpha, material.blendDstAlpha];
    const before = [scene.materials.face, scene.materials.hair, scene.materials.shoes, scene.materials.outline].map(blendState);
    const renderer = fakeRenderer();

    await captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies);

    const outline = renderer.observations.find((observation) => frameKind(observation) === "outline")!;
    expect(outline.holdouts).toEqual(expect.arrayContaining(["FaceBase:clear", "Hair:alpha", "Shoes:keep"]));
    const ink = renderer.observations.find((observation) => frameKind(observation) === "ink")!;
    expect(ink.holdouts).toEqual(expect.arrayContaining(["FaceBase (Outline):clear", "Hair:alpha", "Shoes:keep"]));
    expect([scene.materials.face, scene.materials.hair, scene.materials.shoes, scene.materials.outline].map(blendState))
      .toEqual(before);
  });

  it.each(["shading", "outline", "ink"] as const)("restores every line flag when the %s render throws", async (failing) => {
    const scene = buildCharacterScene({ ink: true });
    const before = observe(scene.capture.scene);
    const renderer = fakeRenderer((observation, call) => {
      if (call > 0 && frameKind(observation) === failing) throw new Error(`${failing} 렌더 실패`);
      return null;
    });
    await expect(captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies)).rejects.toThrow(`${failing} 렌더 실패`);
    expect(observe(scene.capture.scene)).toEqual(before);
  });

  it("names the missing 3D pen strokes and skips the clean shading frame when nothing draws lines", async () => {
    const scene = buildCharacterScene({ outline: false });
    const renderer = fakeRenderer();
    const { skipped } = await captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies);
    expect(reasonFor(skipped, "line-ink")).toContain("3D 펜선이 없어");
    const kinds = renderer.observations.map(frameKind);
    expect(kinds).not.toContain("shading");
    expect(kinds).not.toContain("outline");
  });

  it("separates eyes from a merged head by muting the other material slots", async () => {
    const scene = buildMergedHeadScene();
    const renderer = fakeRenderer();

    const result = await captureCharacterSemanticPasses(
      { capture: scene.capture, vrm: scene.vrm, width: WIDTH, height: HEIGHT },
      renderer.dependencies,
    );

    // 눈과 얼굴 둘 다 레이어가 나와야 한다 — 한 메시 안에 있다는 이유로 포기하지 않는다.
    const ids = result.passes.map((pass) => pass.id);
    expect(ids).toContain("mask-eyes");
    expect(ids).toContain("mask-face");
    expect(reasonFor(result.skipped, "mask-eyes")).toBe("");

    // 눈 패스에서는 얼굴 재질만 홀드아웃이 된다(앞에 있으면 눈을 가린다). 메시는 계속 그려져야 눈이 남는다.
    const eyePass = renderer.observations.find((observation) => frameKind(observation) === "mask"
      && heldOut(observation).includes(scene.faceMaterial.name) && !heldOut(observation).includes(scene.eyeMaterial.name));
    expect(eyePass).toBeTruthy();
    expect(eyePass?.visible).toContain("N00_000_00_HeadMesh");

    const facePass = renderer.observations.find((observation) => frameKind(observation) === "mask"
      && heldOut(observation).includes(scene.eyeMaterial.name) && !heldOut(observation).includes(scene.faceMaterial.name));
    expect(facePass).toBeTruthy();

    // 캡처가 끝나면 두 재질의 혼합 설정이 원래대로 돌아온다.
    expect(scene.faceMaterial.blending).toBe(THREE.NormalBlending);
    expect(scene.eyeMaterial.blending).toBe(THREE.NormalBlending);
    expect(scene.faceMaterial.colorWrite).toBe(true);
  });

  it("leaves a single-purpose multi-material mesh classified as one whole mesh", async () => {
    // 슬롯이 전부 같은 부위를 가리키면 쪼갤 이유가 없다 — 메시 단위 분류가 그대로 맞다.
    const outer = mtoon("Tops_Outer", "#4a6ea8", "#2c4468");
    const inner = mtoon("Tops_Inner", "#3a5e98", "#1c3458");
    const shirt = new THREE.Mesh(new THREE.BoxGeometry(), [outer, inner]);
    shirt.name = "Cloth_01";
    const root = new THREE.Group();
    root.name = "VRMRoot";
    root.add(shirt);
    const scene = new THREE.Scene();
    scene.add(root);
    const renderer = fakeRenderer();

    await captureCharacterSemanticPasses(
      {
        capture: { gl: {} as THREE.WebGLRenderer, scene, camera: new THREE.PerspectiveCamera() },
        vrm: { scene: root } as unknown as VRM,
        width: WIDTH,
        height: HEIGHT,
      },
      renderer.dependencies,
    );

    // 시맨틱 마스크 렌더는 메시 통째다. 마지막 두 렌더는 G09 의상 부위 패스로, 원본 의상의 재질 영역을 하나씩 그린다.
    const semantic = renderer.observations.slice(0, -2);
    expect(semantic.every((observation) => observation.muted.length === 0 && observation.holdouts.length === 0)).toBe(true);
    expect(renderer.observations.slice(-2).every((observation) => observation.muted.length + observation.holdouts.length > 0)).toBe(true);
  });

  it.each([
    { reuse: "meshes", outcome: "success" },
    { reuse: "meshes", outcome: "render failure" },
    { reuse: "meshes", outcome: "cancel" },
    { reuse: "slots", outcome: "success" },
    { reuse: "slots", outcome: "render failure" },
    { reuse: "slots", outcome: "cancel" },
  ] as const)("restores shared material flags across $reuse after $outcome", async ({ reuse, outcome }) => {
    const scene = buildMergedHeadScene();
    if (reuse === "meshes") {
      const secondHead = scene.head.clone();
      secondHead.name = "N00_000_00_HeadMesh_Second";
      scene.vrm.scene.add(secondHead);
    } else {
      scene.head.material = [scene.faceMaterial, scene.faceMaterial, scene.eyeMaterial, scene.eyeMaterial];
    }
    // A restore must preserve intentionally disabled flags, not simply enable every material.
    scene.eyeMaterial.depthWrite = false;
    const hidden = mesh("Hair_Hidden", mtoon("Hair", "#123456", "#102030"));
    hidden.visible = false;
    scene.vrm.scene.add(hidden);
    const before = observe(scene.capture.scene);
    const controller = new AbortController();
    const renderer = fakeRenderer((observation, call) => {
      if (call === 2) {
        // The eye mask is the first pass that turns the shared face slots into holdouts.
        expect(heldOut(observation)).toContain(scene.faceMaterial.name);
        expect(heldOut(observation)).not.toContain(scene.eyeMaterial.name);
        expect(scene.faceMaterial.depthWrite).toBe(true);
        if (outcome === "render failure") throw new Error("mask render failed");
        if (outcome === "cancel") controller.abort();
      }
      if (call === 3) {
        expect(heldOut(observation)).toContain(scene.eyeMaterial.name);
        expect(heldOut(observation)).not.toContain(scene.faceMaterial.name);
      }
      return null;
    });
    const pending = captureCharacterSemanticPasses({
      capture: scene.capture, vrm: scene.vrm, width: WIDTH, height: HEIGHT, signal: controller.signal,
    }, renderer.dependencies);
    if (outcome === "success") {
      const result = await pending;
      expect(result.passes.map((entry) => entry.id)).toEqual(expect.arrayContaining(["mask-eyes", "mask-face"]));
    } else if (outcome === "render failure") {
      await expect(pending).rejects.toThrow("mask render failed");
    } else {
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    }
    expect(observe(scene.capture.scene)).toEqual(before);
    expect(scene.faceMaterial.colorWrite).toBe(true);
    expect(scene.faceMaterial.depthWrite).toBe(true);
    expect(scene.eyeMaterial.colorWrite).toBe(true);
    expect(scene.eyeMaterial.depthWrite).toBe(false);
    if (outcome !== "success") expect(renderer.observations).toHaveLength(3);
  });

  it("restores every material factor after the flat pass", async () => {
    const scene = buildCharacterScene();
    const before = Object.entries(scene.materials).map(([key, material]) =>
      `${key}:#${material.shadeColorFactor.getHexString()}:${material.shadingShiftFactor}:${material.shadingToonyFactor}`);

    await captureCharacterSemanticPasses(baseInput(scene), fakeRenderer().dependencies);

    const after = Object.entries(scene.materials).map(([key, material]) =>
      `${key}:#${material.shadeColorFactor.getHexString()}:${material.shadingShiftFactor}:${material.shadingToonyFactor}`);
    expect(after).toEqual(before);
  });

  it("restores material factors in finally when the flat render throws", async () => {
    const scene = buildCharacterScene();
    const renderer = fakeRenderer((_observation, call) => {
      if (call === 1) throw new Error("WebGL 컨텍스트를 잃었습니다.");
      return null;
    });

    await expect(captureCharacterSemanticPasses(baseInput(scene), renderer.dependencies))
      .rejects.toThrow(/WebGL/u);

    expect(`#${scene.materials.face.shadeColorFactor.getHexString()}`).toBe("#c89878");
    expect(scene.materials.face.shadingShiftFactor).toBe(-0.25);
    expect(scene.materials.face.shadingToonyFactor).toBe(0.9);
  });

  it("isolates one semantic group per mask and restores visibility, even when a render throws", async () => {
    const scene = buildCharacterScene();
    const renderer = fakeRenderer();

    const { passes } = await captureCharacterSemanticPasses(
      baseInput(scene),
      renderer.dependencies,
    );

    // Each mask draws one group's colour; everything else stays in place as a holdout, so a part in
    // front still covers it, and the line draws (the face outline) are hidden like in the flats.
    const masks = renderer.observations.filter((observation) => frameKind(observation) === "mask");
    expect(masks.map(drawn)).toEqual([["FaceBase"], ["Hair"], ["CatEarsMaterial"], ["Tops"], ["Bottoms"], ["Shoes"], ["Skin"]]);
    for (const mask of masks) {
      expect(mask.visible).toEqual(expect.arrayContaining(["Face", "Hair_01", "Body", "Tops_Shirt"]));
      expect(mask.hidden).toEqual(["FaceBase (Outline)"]);
    }
    expect(passes.map((entry) => entry.id)).toContain("mask-top");
    expect(Object.values(scene.meshes).every((node) => node.visible)).toBe(true);

    const failing = buildCharacterScene();
    const before = observe(failing.capture.scene);
    const thrower = fakeRenderer((observation) => {
      if (frameKind(observation) === "mask" && drawn(observation).join() === "Hair") {
        throw new Error("마스크 렌더 실패");
      }
      return null;
    });
    await expect(captureCharacterSemanticPasses(baseInput(failing), thrower.dependencies))
      .rejects.toThrow(/마스크 렌더 실패/u);
    expect(Object.values(failing.meshes).every((node) => node.visible)).toBe(true);
    expect(observe(failing.capture.scene)).toEqual(before);
  });

  it("derives shadow, highlight and line from the two lit passes", async () => {
    const scene = buildCharacterScene();

    const { passes } = await captureCharacterSemanticPasses(
      baseInput(scene),
      fakeRenderer().dependencies,
    );

    const byId = new Map(passes.map((entry) => [entry.id, entry]));
    const shadow = byId.get("shadow")!.rgba;
    const highlight = byId.get("highlight")!.rgba;
    const flat = byId.get("flat")!.rgba;
    // Apply the actual PSD blend modes independently. Difference pixels alone cannot reproduce
    // the beauty pass; normalized Multiply and Screen layers should match within RGBA8 rounding.
    for (let index = 0; index < flat.length; index += 4) {
      if (flat[index + 3] !== 255 || BEAUTY[index + 3] !== 255) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        const source = flat[index + channel];
        const shadowAlpha = shadow[index + 3] / 255;
        const dark = source * (1 - shadowAlpha + shadowAlpha * shadow[index + channel] / 255);
        const highlightAlpha = highlight[index + 3] / 255;
        const composite = dark + (255 - dark) * highlight[index + channel] / 255 * highlightAlpha;
        expect(Math.abs(Math.round(composite) - BEAUTY[index + channel])).toBeLessThanOrEqual(1);
      }
    }
    expect(shadow[3]).toBe(255);
    expect(shadow[7]).toBe(0);
    expect(highlight[7]).toBe(255);
    expect(byId.get("line-outer")).toBeDefined();
    expect(byId.get("line-inner")).toBeDefined();
    expect(byId.get("beauty")?.rgba).toEqual(BEAUTY);
  });

  it("keeps the interior of dark hair or clothes transparent in the line layers", async () => {
    const size = 9;
    const raster = new Uint8ClampedArray(size * size * 4);
    for (let y = 1; y < size - 1; y += 1) {
      for (let x = 1; x < size - 1; x += 1) {
        raster.set([12, 12, 12, 255], (y * size + x) * 4);
      }
    }
    const { passes } = await captureCharacterSemanticPasses(
      { ...baseInput(buildCharacterScene({ outline: false })), width: size, height: size },
      fakeRenderer(() => raster.slice()).dependencies,
    );
    // Without toon outlines the silhouette edge is the outer contour; a flat dark fill has no inner line.
    const outer = passes.find((pass) => pass.id === "line-outer")!.rgba;
    expect(passes.some((pass) => pass.id === "line-inner")).toBe(false);
    expect(outer[(4 * size + 4) * 4 + 3]).toBe(0);
    expect(outer[(4 * size + 1) * 4 + 3]).toBeGreaterThan(0);
  });

  it("does not duplicate a toon shadow boundary into the line layer", async () => {
    const size = 9;
    const flat = new Uint8ClampedArray(size * size * 4).fill(255);
    const beauty = flat.slice();
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        beauty.set([80, 80, 80, 255], (y * size + x) * 4);
      }
    }
    for (const outline of [false, true]) {
      const { passes } = await captureCharacterSemanticPasses(
        { ...baseInput(buildCharacterScene({ outline })), width: size, height: size },
        fakeRenderer((observation, call) => {
          const kind = frameKind(observation);
          if (kind === "outline") return new Uint8ClampedArray(size * size * 4);
          return (call === 0 || kind === "shading" ? beauty : flat).slice();
        }).dependencies,
      );
      expect(passes.some((pass) => pass.id === "shadow")).toBe(true);
      expect(passes.some((pass) => pass.id === "line-outer" || pass.id === "line-inner")).toBe(false);
    }
  });

  it("keeps the line pass inside the flat silhouette instead of haloing it", async () => {
    const size = 9;
    const raster = new Uint8ClampedArray(size * size * 4);
    for (let y = 1; y < size - 1; y += 1) {
      for (let x = 1; x < size - 1; x += 1) {
        raster.set([180, 170, 160, 255], (y * size + x) * 4);
      }
    }
    const { passes } = await captureCharacterSemanticPasses(
      { ...baseInput(buildCharacterScene({ outline: false })), width: size, height: size },
      fakeRenderer(() => raster.slice()).dependencies,
    );
    const flat = passes.find((pass) => pass.id === "flat")!.rgba;
    const line = passes.find((pass) => pass.id === "line-outer")!.rgba;
    // Ink only where the flat pass itself is visible — no halo on the transparent surround.
    for (let i = 0; i < flat.length; i += 4) {
      if (flat[i + 3] === 0) expect(line[i + 3]).toBe(0);
    }
    // The contour survives the gating: the inside edge of the square is still inked.
    expect(line[(4 * size + 1) * 4 + 3]).toBeGreaterThan(0);
  });

  it("names the passes a model cannot produce instead of faking them", async () => {
    const scene = buildCharacterScene();
    const renderer = fakeRenderer((observation) =>
      frameKind(observation) === "mask" && drawn(observation).join() === "Shoes" ? BLANK.slice() : null);

    const { passes, skipped } = await captureCharacterSemanticPasses(
      baseInput(scene),
      renderer.dependencies,
    );

    expect(passes.map((entry) => entry.id)).not.toContain("mask-eyes");
    expect(reasonFor(skipped, "mask-eyes")).toContain("얼굴과 한 재질로 합쳐진");
    expect(passes.map((entry) => entry.id)).not.toContain("mask-shoes");
    expect(reasonFor(skipped, "mask-shoes")).toContain("신발");
    expect(reasonFor(skipped, "surface-paint")).toContain("표면 드로잉");
  });

  it("skips the shadow pair with a specific reason when the model has no MToon material", async () => {
    const scene = buildCharacterScene();
    const plain = new THREE.MeshStandardMaterial({ color: "#cccccc" });
    plain.name = "Skin";
    const bare = new THREE.Group();
    bare.name = "VRMRoot";
    bare.add(mesh("Body", plain));
    const vrm = { scene: bare } as unknown as VRM;
    const host = new THREE.Scene();
    host.add(bare);
    const renderer = fakeRenderer(() => BEAUTY.slice());

    const { skipped } = await captureCharacterSemanticPasses(
      { capture: { ...scene.capture, scene: host }, vrm, width: WIDTH, height: HEIGHT },
      renderer.dependencies,
    );

    expect(reasonFor(skipped, "shadow")).toContain("MToon");
    expect(reasonFor(skipped, "highlight")).toContain("MToon");
  });

  it("renders the surface-paint pass only when the paint runtime hands over textures", async () => {
    const scene = buildCharacterScene();
    const texture = new THREE.Texture();
    texture.name = "paint-atlas";
    const renderer = fakeRenderer();

    const { passes, skipped } = await captureCharacterSemanticPasses(
      {
        ...baseInput(scene),
        paintTextureProvider: () => new Map([[scene.materials.face, texture]]),
      },
      renderer.dependencies,
    );

    expect(passes.map((entry) => entry.id)).toContain("surface-paint");
    expect(skipped.map((entry) => entry.pass)).not.toContain("surface-paint");
    const paintObservation = renderer.observations.find((observation) => frameKind(observation) === "paint")!;
    expect(paintObservation.maps).toEqual(["FaceBase:paint-atlas"]);
    expect(paintObservation.muted).toContain("Tops");
    expect(paintObservation.muted).not.toContain("FaceBase");
    // The strokes are captured unshaded — the light rig must not bake into the drawing layer.
    expect(paintObservation.shading).toContain("FaceBase:#ffffff:1:1");
    // Every binding is handed back.
    expect(scene.materials.face.map).toBeNull();
    expect(scene.materials.tops.colorWrite).toBe(true);
    expect(scene.materials.tops.depthWrite).toBe(true);
    expect(`#${scene.materials.face.color.getHexString()}`).toBe("#f0c8a8");
    expect(`#${scene.materials.face.shadeColorFactor.getHexString()}`).toBe("#c89878");
    expect(scene.materials.face.shadingShiftFactor).toBe(-0.25);
  });

  it("rejects a stale editing authority before the next pass and restores temporary shading", async () => {
    const scene = buildCharacterScene();
    const before = observe(scene.capture.scene);
    const renderer = fakeRenderer();
    let checks = 0;
    await expect(captureCharacterSemanticPasses({
      ...baseInput(scene),
      assertCurrent: () => {
        checks += 1;
        if (checks > 1) throw new Error("캐릭터가 바뀌었어요");
      },
    }, renderer.dependencies)).rejects.toThrow("캐릭터가 바뀌었어요");
    expect(renderer.observations).toHaveLength(1);
    expect(observe(scene.capture.scene)).toEqual(before);
  });

  it("aborts between passes and leaves the scene untouched", async () => {
    const scene = buildCharacterScene();
    const controller = new AbortController();
    const renderer = fakeRenderer((_observation, call) => {
      if (call === 0) controller.abort();
      return null;
    });

    await expect(captureCharacterSemanticPasses(
      { ...baseInput(scene), signal: controller.signal },
      renderer.dependencies,
    )).rejects.toMatchObject({ name: "AbortError" });

    expect(renderer.observations).toHaveLength(1);
    expect(`#${scene.materials.face.shadeColorFactor.getHexString()}`).toBe("#c89878");
    expect(Object.values(scene.meshes).every((node) => node.visible)).toBe(true);
  });

  it("restores every scene scope before onCaptured and keeps authority through asynchronous assembly", async () => {
    const scene = buildCharacterScene();
    const original = observe(scene.capture.scene);
    const calls: string[] = [];
    const assembled = buildCharacterSemanticPsd([pass("beauty", BEAUTY.slice())], [], { title: "test" });
    let finish!: (result: typeof assembled) => void;
    const pending = exportCharacterSemanticPsd({
      ...baseInput(scene), title: "test",
      onCaptured: () => { expect(observe(scene.capture.scene)).toEqual(original); calls.push("captured"); },
      assertCurrent: () => { calls.push("authority"); },
    }, {
      ...fakeRenderer().dependencies,
      assemblePsd: async (_passes, _skipped, options) => {
        expect(calls.at(-2)).toBe("captured");
        expect(options.ownership).toBe("copy");
        calls.push("assembly");
        return new Promise((resolve) => { finish = resolve; });
      },
    });
    await vi.waitFor(() => expect(calls).toContain("assembly"));
    finish(assembled);
    await expect(pending).resolves.toBe(assembled);
    expect(calls.at(-1)).toBe("authority");
  });

  it("tells the assembly whether the model drew its lines or they were extracted from the flats", async () => {
    for (const outline of [true, false]) {
      const scene = buildCharacterScene({ outline });
      const capture = await captureCharacterSemanticPasses(baseInput(scene), fakeRenderer().dependencies);
      expect(capture.lineSource).toBe(outline ? "outline" : "extracted");
      let extractedLines: boolean | undefined;
      await exportCharacterSemanticPsd({ ...baseInput(buildCharacterScene({ outline })), title: "선 출처" }, {
        ...fakeRenderer().dependencies,
        assemblePsd: async (passes, skipped, options) => {
          extractedLines = options.extractedLines;
          return buildCharacterSemanticPsd(passes, skipped, options);
        },
      });
      expect(extractedLines).toBe(!outline);
    }
  });

  it("does not start assembly after onCaptured cancels and does not publish an assembly after authority changes", async () => {
    const scene = buildCharacterScene();
    const abort = new AbortController();
    const assemblePsd = vi.fn();
    await expect(exportCharacterSemanticPsd({
      ...baseInput(scene), title: "test", signal: abort.signal, onCaptured: () => abort.abort(),
    }, { ...fakeRenderer().dependencies, assemblePsd })).rejects.toMatchObject({ name: "AbortError" });
    expect(assemblePsd).not.toHaveBeenCalled();

    let changed = false;
    await expect(exportCharacterSemanticPsd({
      ...baseInput(scene), title: "test", assertCurrent: () => { if (changed) throw new Error("stale"); },
    }, { ...fakeRenderer().dependencies, assemblePsd: async (passes, skipped, options) => {
      changed = true;
      return buildCharacterSemanticPsd(passes, skipped, options);
    } })).rejects.toThrow("stale");
  });
});

describe("character shaper semantic PSD", () => {
  const passes: CharacterSemanticPass[] = [
    pass("beauty", BEAUTY.slice()),
    pass("flat", FLAT.slice()),
    pass("shadow", new Uint8ClampedArray(PIXELS * 4).fill(60)),
    pass("highlight", new Uint8ClampedArray(PIXELS * 4).fill(95)),
    pass("line-outer", new Uint8ClampedArray(PIXELS * 4).fill(200)),
    pass("line-inner", new Uint8ClampedArray(PIXELS * 4).fill(120)),
    pass("mask-face", COVERED.slice()),
    pass("mask-hair", COVERED.slice()),
    pass("mask-skin", COVERED.slice()),
    pass("mask-top", COVERED.slice()),
    pass("mask-bottom", BLANK.slice()),
  ];
  const skipped: CharacterSemanticSkip[] = [
    { pass: "surface-paint", reason: "모델 위에 칠한 획이 없어 드로잉 레이어를 만들지 않았어요." },
    { pass: "mask-eyes", reason: "눈 메시를 따로 찾지 못했습니다." },
  ];

  it("writes the groups bottom first, so the panel reads top to bottom as a colourist expects", async () => {
    const { blob, receipt } = buildCharacterSemanticPsd(passes, skipped, { title: "새 캐릭터" });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parsed = readPsd(bytes, {
      skipLayerImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });

    expect(blob.type).toBe("image/vnd.adobe.photoshop");
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("8BPS");
    // ag-psd lists children bottom first: the first layer record is the bottom of the stack.
    expect(parsed.children?.map((layer) => layer.name)).toEqual([
      "미리보기 (Beauty)",
      "캐릭터",
      "선화",
    ]);
    // The flats carry no ink, so the line art is on top by default and can be switched off on its own.
    const lines = parsed.children?.at(-1);
    expect(lines?.hidden).toBeFalsy();
    expect(lines?.children?.map((layer) => layer.name)).toEqual(["외곽선", "내부선"]);
    const character = parsed.children?.[1];
    expect(character?.blendMode).toBe("normal");
    expect(character?.mask).toBeDefined();
    expect(character?.children?.map((layer) => layer.name)).toEqual(["밑색", "음영", "하이라이트"]);
    expect(character?.children?.map((layer) => layer.blendMode)).toEqual(["normal", "multiply", "screen"]);
    expect(parsed.children?.[0]?.hidden).toBe(true);
    expect(receipt.width).toBe(WIDTH);
    expect(receipt.height).toBe(HEIGHT);
    expect(receipt.byteLength).toBe(bytes.byteLength);
  });

  it("splits 밑색 into one layer per non-empty mask, in the documented stacking order", async () => {
    const { blob, receipt } = buildCharacterSemanticPsd(passes, skipped, { title: "새 캐릭터" });
    const parsed = readPsd(new Uint8Array(await blob.arrayBuffer()), {
      skipLayerImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });

    const flats = parsed.children?.find((layer) => layer.name === "캐릭터")?.children?.find((layer) => layer.name === "밑색");
    expect(flats?.children?.map((layer) => layer.name)).toEqual(["피부", "상의", "머리", "얼굴"]);
    // The receipt lists the layers the way the panel shows them, top first.
    expect(receipt.layerNames).toEqual([
      "선화",
      "내부선",
      "외곽선",
      "캐릭터",
      "하이라이트",
      "밝은 면",
      "음영",
      "어두운 면",
      "밑색",
      "얼굴",
      "머리",
      "상의",
      "피부",
      "미리보기 (Beauty)",
    ]);
    expect(CHARACTER_SEMANTIC_MASK_ORDER.indexOf("mask-skin"))
      .toBe(CHARACTER_SEMANTIC_MASK_ORDER.length - 1);
  });

  it("fills the 밑색 layers with the flat pass gated by the mask", async () => {
    const half = new Uint8ClampedArray(PIXELS * 4);
    half.set([255, 255, 255, 255], 0);
    const { blob } = buildCharacterSemanticPsd(
      [pass("flat", FLAT.slice()), pass("mask-skin", half)],
      [],
      { title: "마스크" },
    );
    const parsed = readPsd(new Uint8Array(await blob.arrayBuffer()), {
      useImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });

    const flats = parsed.children?.find((layer) => layer.name === "캐릭터")?.children?.find((layer) => layer.name === "밑색");
    // ag-psd lists children bottom first: the unclassified remainder lies under the skin layer.
    expect(flats?.children?.map((layer) => layer.name)).toEqual(["미분류 영역", "피부"]);
    const skin = flats?.children?.at(-1);
    expect(skin?.name).toBe("피부");
    // Coverage is gated by the mask; the flat colour itself is carried through untouched.
    expect([...(skin?.imageData?.data ?? []).slice(0, 8)])
      .toEqual([160, 160, 160, 255, 160, 160, 160, 0]);
  });

  it("carries every skip reason into the receipt and adds one for an empty mask", () => {
    const { receipt } = buildCharacterSemanticPsd(passes, skipped, { title: "새 캐릭터" });

    expect(reasonFor(receipt.skipped, "surface-paint")).toContain("칠한 획이 없어");
    expect(reasonFor(receipt.skipped, "mask-eyes")).toContain("눈 메시");
    expect(reasonFor(receipt.skipped, "mask-bottom")).toContain("비어 있어");
    expect(receipt.layerNames).not.toContain("하의");
  });

  it("keeps 밑색 as one layer, and says so, when no mask separated", () => {
    const { receipt } = buildCharacterSemanticPsd(
      [pass("beauty", BEAUTY.slice()), pass("flat", FLAT.slice())],
      [],
      { title: "마스크 없음" },
    );

    expect(receipt.layerNames).toContain("밑색 (전체)");
    expect(reasonFor(receipt.skipped, "flat")).toContain("한 장으로");
  });

  it("refuses to write a document with no passes, or with passes of different sizes", () => {
    expect(() => buildCharacterSemanticPsd([], [], { title: "빈 문서" }))
      .toThrow(/렌더 패스가 없어요/u);
    expect(() => buildCharacterSemanticPsd(
      [
        pass("flat", FLAT.slice()),
        { id: "mask-skin", width: 4, height: 2, rgba: new Uint8ClampedArray(32).fill(255) },
      ],
      [],
      { title: "크기 불일치" },
    )).toThrow(/크기가 서로 달라/u);
  });
});

describe("character shaper semantic PSD — end to end", () => {
  it("captures and assembles in one call, listing at least eight layers", async () => {
    const scene = buildCharacterScene();

    const { blob, receipt } = await exportCharacterSemanticPsd(
      { ...baseInput(scene), title: "3D 캐릭터 작업실" },
      { ...fakeRenderer().dependencies, assemblePsd: async (passes, skipped, options) => buildCharacterSemanticPsd(passes, skipped, options) },
    );

    expect(blob.size).toBeGreaterThan(0);
    expect(receipt.layerNames.length).toBeGreaterThanOrEqual(8);
    expect(receipt.layerNames).toContain("선화");
    expect(receipt.layerNames).toContain("외곽선");
    expect(receipt.layerNames).toContain("액세서리");
    expect(receipt.skipped.map((entry) => entry.pass)).toContain("mask-eyes");
    expect(Object.values(scene.meshes).every((node) => node.visible)).toBe(true);
  });
});
