/**
 * PSD 「3D 펜선」 레이어별 캡처(G03): 실제 펜선 그룹(레이어 그룹 userData)을 레이어마다 그 그룹만 보이게, 획 불투명도로
 * 그려 잘라 낸다. 다른 레이어는 홀드아웃이 아니라 숨김이고 찾은 값은 그대로 되돌린다. 레이어 그룹이 없으면 오늘의 합친
 * 한 장, 레이어를 모두 담으면 입력 예산을 넘을 때는 화면에 보이는 대로 합친 한 장으로 돌아간다.
 */
import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import {
  BufferGeometry, CustomBlending, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending,
  PerspectiveCamera, Scene,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { validateCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";
import { CHARACTER_EYE_HIGHLIGHT_MARKER } from "../runtime/character-eye-highlight-surfaces";
import {
  characterSurfaceObjectPath, characterSurfaceTopologyRevision, rebuildCharacterSurfaceInkGroup,
} from "../surface-ink/character-surface-ink-three-mesh";

import { captureCharacterInkLayers } from "./character-psd-ink-layer-capture";
import { CHARACTER_PSD_MAX_INK_LAYERS } from "./character-psd-ink-layers";
import { collectCharacterLineSources } from "./character-sculpt-line-scope";
import { CHARACTER_PSD_CHILD_NAMES, CHARACTER_PSD_GROUP_NAMES, buildCharacterSemanticPsd } from "./character-sculpt-psd-assembly";
import {
  CHARACTER_PSD_MAX_INPUT_BYTES, CHARACTER_PSD_MAX_PASSES, validateCharacterPsdPasses,
} from "./character-sculpt-psd-worker-protocol";
import { captureCharacterSemanticPasses, exportCharacterSemanticPsd } from "./character-sculpt-semantic-psd";

import type { CharacterSurfaceInkLayer, CharacterSurfaceInkStroke } from "../../contracts/character-document/character-surface-ink-schema";
import type { CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";
import type { CharacterSemanticPass, CharacterSemanticPassId } from "./character-sculpt-contract";
import type { VRM } from "@pixiv/three-vrm";
import type { Object3D, WebGLRenderer } from "three";

// The semantic capture calls the real ink capture; the spy only records what it was handed (the eye highlight's reserve).
vi.mock("./character-psd-ink-layer-capture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./character-psd-ink-layer-capture")>();
  return { ...actual, captureCharacterInkLayers: vi.fn(actual.captureCharacterInkLayers) };
});

initializeCanvas(
  (): HTMLCanvasElement => { throw new Error("PSD 검증에서는 캔버스를 만들지 않습니다."); },
  (width: number, height: number): ImageData => ({ colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4), height, width }),
);

const WIDTH = 4;
const HEIGHT = 2;
const INK_RGB = [200, 40, 40] as const;

function stroke(meshAssetId: string, topologyRevision: string, strokeId: string, opacity: number): CharacterSurfaceInkStroke {
  const anchor = {
    meshAssetId, topologyRevision, primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const,
    localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const,
    skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
  };
  return {
    strokeId, meshAssetId, topologyRevision, anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
    style: {
      color: "#c82828", widthMode: "surface", baseWidth: 0.02, opacity, taperStart: 0, taperEnd: 0, pressureWidth: 0,
      pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
    },
    status: "valid",
  };
}

function inkLayer(
  layerId: string, name: string, strokes: readonly CharacterSurfaceInkStroke[],
  patch: { readonly visible?: boolean; readonly opacity?: number } = {},
): CharacterSurfaceInkLayer {
  return { layerId, name, visible: patch.visible ?? true, locked: false, opacity: patch.opacity ?? 1, blendMode: "normal", strokes };
}

/**
 * 삼각형 얼굴 하나와 실제 펜선 그룹(문서 순서, 맨 아래 먼저): 「얼굴 선」(레이어 50%, 획 100%) · 빈 레이어 ·
 * 「숨긴 선」(숨김, 레이어 100%, 획 80%).
 */
function inkScene() {
  const scene = new Scene();
  const root = new Group();
  root.name = "model";
  scene.add(root);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  const faceMaterial = new MeshStandardMaterial({ color: "#f0c8a8" });
  const face = new Mesh(geometry, faceMaterial);
  face.name = "Face";
  root.add(face);
  const meshAssetId = characterSurfaceObjectPath(face);
  const revision = characterSurfaceTopologyRevision("model-a", face);
  const document = validateCharacterSurfaceInkDocument({
    version: 1,
    layers: [
      inkLayer("lower", "얼굴 선", [stroke(meshAssetId, revision, "ink-lower", 1)], { opacity: 0.5 }),
      inkLayer("empty", "빈 레이어", []),
      inkLayer("upper", "숨긴 선", [stroke(meshAssetId, revision, "ink-upper", 0.8)], { visible: false }),
    ],
  });
  const ink = rebuildCharacterSurfaceInkGroup(scene, document, root);
  return { scene, root, face, faceMaterial, ink };
}

type InkScene = ReturnType<typeof inkScene>;

function layerGroup(ink: Object3D, layerId: string): Object3D {
  const group = ink.children.find((child) => child.userData.toonstudioSurfaceInkLayerId === layerId);
  if (!group) throw new Error(`레이어 그룹이 없습니다: ${layerId}`);
  return group;
}

function ribbonsOf(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((object) => { if (object instanceof Mesh && object.userData.toonstudioSurfaceInk === true) found.push(object); });
  return found;
}

function materialOf(mesh: Mesh): MeshBasicMaterial {
  if (!(mesh.material instanceof MeshBasicMaterial)) throw new Error("펜선 재질이 없습니다.");
  return mesh.material;
}

function strokeIdOf(mesh: Mesh): string {
  return String(mesh.userData.toonstudioSurfaceInkStrokeId);
}

function ribbonOf(ink: Object3D, strokeId: string): Mesh {
  const ribbon = ribbonsOf(ink).find((mesh) => strokeIdOf(mesh) === strokeId);
  if (!ribbon) throw new Error(`리본이 없습니다: ${strokeId}`);
  return ribbon;
}

function drawable(object: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function meshesOf(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((object) => { if (object instanceof Mesh) found.push(object); });
  return found;
}

/** 획마다 정해진 픽셀 하나: 「얼굴 선」 (1,0), 「숨긴 선」 (2,1), 그 밖의 리본 (3,0). */
function pixelOf(strokeId: string): number {
  return strokeId === "ink-lower" ? 1 : strokeId === "ink-upper" ? WIDTH + 2 : 3;
}

/** 지금 그려질 리본만, 재질 불투명도를 알파로 찍은 프레임. */
function inkFrame(ink: Object3D, width = WIDTH, height = HEIGHT, blank: ReadonlySet<string> = new Set()): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const ribbon of ribbonsOf(ink).filter(drawable)) {
    if (blank.has(strokeIdOf(ribbon))) continue;
    rgba.set([...INK_RGB, Math.round(materialOf(ribbon).opacity * 255)], pixelOf(strokeIdOf(ribbon)) * 4);
  }
  return rgba;
}

interface InkObservation {
  readonly strokes: readonly string[];
  readonly opacity: Readonly<Record<string, number>>;
  readonly bodyHeldOut: boolean;
  readonly inkHeldOut: boolean;
}

/** 캡처가 준 범위를 실제 캡처처럼 렌더 앞뒤로 걸고 되돌린다(두 번 되돌려도 된다). */
function fakeInkRender(scene: InkScene, options: { readonly failAt?: number; readonly blank?: ReadonlySet<string> } = {}) {
  const observations: InkObservation[] = [];
  const render = async (scope: () => () => void): Promise<Uint8ClampedArray> => {
    const restore = scope();
    try {
      const ribbons = ribbonsOf(scene.ink);
      observations.push({
        strokes: ribbons.filter(drawable).map(strokeIdOf),
        opacity: Object.fromEntries(ribbons.map((ribbon) => [strokeIdOf(ribbon), materialOf(ribbon).opacity])),
        bodyHeldOut: scene.faceMaterial.blending === CustomBlending,
        inkHeldOut: ribbons.some((ribbon) => materialOf(ribbon).blending === CustomBlending),
      });
      if (observations.length === options.failAt) throw new Error("WebGL 컨텍스트를 잃었어요.");
      return inkFrame(scene.ink, WIDTH, HEIGHT, options.blank);
    } finally {
      restore();
      restore();
    }
  };
  return { observations, render };
}

function expectSceneAsFound(scene: InkScene): void {
  expect(["lower", "empty", "upper"].map((layerId) => layerGroup(scene.ink, layerId).visible)).toEqual([true, true, false]);
  expect(materialOf(ribbonOf(scene.ink, "ink-lower")).opacity).toBe(0.5);
  expect(materialOf(ribbonOf(scene.ink, "ink-lower")).transparent).toBe(true);
  expect(materialOf(ribbonOf(scene.ink, "ink-upper")).opacity).toBeCloseTo(0.8, 10);
  expect(scene.faceMaterial.blending).toBe(NormalBlending);
}

async function capture(scene: InkScene, render: (scope: () => () => void) => Promise<Uint8ClampedArray>,
  dimensions = { width: WIDTH, height: HEIGHT }, reservedBytes?: number) {
  const meshes = meshesOf(scene.root);
  return captureCharacterInkLayers(meshes, collectCharacterLineSources(meshes), dimensions, render, reservedBytes);
}

/** 문서 상한을 넘는 레이어 그룹을 손으로 붙인다(문서 검증은 33번째 레이어를 받지 않는다). 그룹마다 리본 하나. */
function addLayerGroups(scene: InkScene, count: number): void {
  for (let index = 0; index < count; index += 1) {
    const group = new Group();
    Object.assign(group.userData, {
      toonstudioSurfaceInk: true, toonstudioSurfaceInkLayerId: `extra-${index}`, toonstudioSurfaceInkLayerName: `추가 ${index}`,
      toonstudioSurfaceInkLayerOpacity: 1, toonstudioSurfaceInkLayerVisible: true,
    });
    const ribbon = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: "#c82828" }));
    Object.assign(ribbon.userData, { toonstudioSurfaceInk: true, toonstudioSurfaceInkStrokeId: `extra-${index}`, toonstudioSurfaceInkStrokeOpacity: 1 });
    group.add(ribbon);
    scene.ink.add(group);
  }
}

/** 눈 하이라이트 오버레이 하나를 얼굴에 붙인다(캡처는 미리보기와 자기 패스에서만 보이게 한다). */
function addEyeOverlay(scene: InkScene): Mesh {
  const overlay = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  overlay.name = "catchlight-overlay:0";
  overlay.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true;
  scene.face.add(overlay);
  return overlay;
}

function semanticInput(scene: InkScene) {
  return {
    capture: { gl: {} as WebGLRenderer, scene: scene.scene, camera: new PerspectiveCamera() },
    vrm: { scene: scene.root } as unknown as VRM,
    width: WIDTH,
    height: HEIGHT,
  };
}

describe("PSD 3D 펜선 레이어별 캡처", () => {
  it("레이어마다 그 레이어 그룹만 보이게, 획 불투명도로 그려 잘라 내고(위가 먼저), 이름 · 숨김 · 불투명도는 userData 에서 읽는다", async () => {
    const scene = inkScene();
    const { observations, render } = fakeInkRender(scene);
    const result = await capture(scene, render);
    expect(result.passes).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.layers.map(({ name, hidden, opacity, left, top, width, height }) => ({ name, hidden, opacity, left, top, width, height })))
      .toEqual([
        { name: "숨긴 선", hidden: true, opacity: 1, left: 2, top: 1, width: 1, height: 1 },
        { name: "얼굴 선", hidden: false, opacity: 0.5, left: 1, top: 0, width: 1, height: 1 },
      ]);
    // 레이어 불투명도는 픽셀에 굽지 않는다(PSD 레이어 불투명도로 간다): 50% 레이어의 획도 알파 255 로 담긴다.
    expect(result.layers.map((entry) => [...entry.rgba])).toEqual([[...INK_RGB, 204], [...INK_RGB, 255]]);
    // 빈 레이어는 그리지 않고, 문서 순서(맨 아래 먼저)로 한 레이어씩 그린다. 숨긴 레이어도 그릴 때만 잠시 보인다.
    expect(observations.map((entry) => entry.strokes)).toEqual([["ink-lower"], ["ink-upper"]]);
    expect(observations.map((entry) => entry.opacity)).toEqual([
      { "ink-lower": 1, "ink-upper": materialOf(ribbonOf(scene.ink, "ink-upper")).opacity },
      { "ink-lower": 0.5, "ink-upper": materialOf(ribbonOf(scene.ink, "ink-upper")).opacity },
    ]);
    // 몸은 화면처럼 펜선을 가리는 홀드아웃이고, 다른 레이어의 펜선은 홀드아웃이 아니라 숨김이다.
    expect(observations.every((entry) => entry.bodyHeldOut && !entry.inkHeldOut)).toBe(true);
    expectSceneAsFound(scene);
  });

  it("렌더가 실패해도 레이어 그룹 표시와 재질 불투명도를 찾은 그대로 되돌린다", async () => {
    const scene = inkScene();
    const { render } = fakeInkRender(scene, { failAt: 2 });
    await expect(capture(scene, render)).rejects.toThrow("WebGL");
    expectSceneAsFound(scene);
  });

  it("레이어 그룹이 없는 펜선은 오늘처럼 합친 한 장으로 그린다", async () => {
    const scene = inkScene();
    for (const group of [...scene.ink.children]) group.removeFromParent();
    const legacy = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: "#c82828" }));
    legacy.userData.toonstudioSurfaceInk = true;
    legacy.userData.toonstudioSurfaceInkStrokeId = "ink-lower";
    scene.ink.add(legacy);
    const { observations, render } = fakeInkRender(scene);
    const result = await capture(scene, render);
    expect(observations).toHaveLength(1);
    expect(result.layers).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.passes.map((entry) => entry.id)).toEqual(["line-ink"]);
    expect([...(result.passes[0]?.rgba.slice(4, 8) ?? [])]).toEqual([...INK_RGB, 255]);
  });

  it("레이어 그룹 밖에 걸린 리본이 있으면 나누지 않고 화면 그대로 합친 한 장으로 그린다", async () => {
    const scene = inkScene();
    const stray = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: "#c82828" }));
    stray.userData.toonstudioSurfaceInk = true;
    stray.userData.toonstudioSurfaceInkStrokeId = "ink-stray";
    scene.ink.add(stray);
    const { observations, render } = fakeInkRender(scene);
    const result = await capture(scene, render);
    expect(observations.map((entry) => entry.strokes)).toEqual([["ink-lower", "ink-stray"]]);
    expect(result.layers).toEqual([]);
    expect(result.passes.map((entry) => entry.id)).toEqual(["line-ink"]);
    expectSceneAsFound(scene);
  });

  it("그린 펜선이 없으면 렌더하지 않고 건너뛴 이유를 남긴다", async () => {
    const scene = inkScene();
    scene.ink.removeFromParent();
    const { observations, render } = fakeInkRender(scene);
    const result = await capture(scene, render);
    expect(observations).toHaveLength(0);
    expect(result.passes).toEqual([]);
    expect(result.layers).toEqual([]);
    expect(result.skipped).toEqual([{ pass: "line-ink", reason: expect.stringContaining("3D 펜선이 없어") }]);
  });

  it("지금 시점에서 보이는 획이 없는 레이어는 넣지 않고 그 수를 알리며, 하나도 없으면 보이지 않는다고 남긴다", async () => {
    const partly = inkScene();
    const some = await capture(partly, fakeInkRender(partly, { blank: new Set(["ink-upper"]) }).render);
    expect(some.layers.map((entry) => entry.name)).toEqual(["얼굴 선"]);
    expect(some.skipped).toEqual([{ pass: "line-ink", reason: expect.stringContaining("1개") }]);

    const none = inkScene();
    const empty = await capture(none, fakeInkRender(none, { blank: new Set(["ink-lower", "ink-upper"]) }).render);
    expect(empty.layers).toEqual([]);
    expect(empty.passes).toEqual([]);
    expect(empty.skipped).toEqual([{ pass: "line-ink", reason: expect.stringContaining("보이지 않아요") }]);
  });

  it("레이어를 모두 담으면 입력 예산을 넘을 때는 화면에 보이는 대로 합친 한 장으로 돌아간다", async () => {
    // 2048² 에서 펜선 레이어 몫은 합친 펜선 패스 한 장(16 MiB)이다. 화면을 다 덮는 레이어 둘은 그 몫을 넘는다.
    const edge = 2048;
    const scene = inkScene();
    const drawn: string[][] = [];
    const result = await capture(scene, async (scope) => {
      const restore = scope();
      try {
        drawn.push(ribbonsOf(scene.ink).filter(drawable).map(strokeIdOf));
        return new Uint8ClampedArray(edge * edge * 4).fill(255);
      } finally {
        restore();
      }
    }, { width: edge, height: edge });
    expect(drawn).toEqual([["ink-lower"], ["ink-upper"], ["ink-lower"]]);
    expect(result.layers).toEqual([]);
    expect(result.passes.map((entry) => [entry.id, entry.width, entry.height])).toEqual([["line-ink", edge, edge]]);
    // 합친 한 장은 화면 그대로라 숨긴 레이어가 빠진다는 것까지 알린다.
    expect(result.skipped).toEqual([{ pass: "line-ink", reason: expect.stringMatching(/한 장으로 합쳤어요\. 숨긴 펜선 레이어는 들어가지 않았어요\.$/u) }]);
    expectSceneAsFound(scene);
  });

  it("다른 패스가 모두 프레임 크기여도 눈 하이라이트가 가진 바이트만큼 펜선 몫을 줄여 PSD 입력 예산을 넘기지 않는다", async () => {
    // 2048×2047: 다른 17 패스가 모두 프레임 크기일 때 펜선 몫은 프레임 한 장 + 18줄이다. 「얼굴 선」은 화면을 다 덮고
    // 「숨긴 선」은 맨 위 18줄을 덮어, 두 레이어가 그 몫을 꼭 채운다.
    const width = 2048;
    const height = 2047;
    const frameBytes = width * height * 4;
    const share = CHARACTER_PSD_MAX_INPUT_BYTES - (CHARACTER_PSD_MAX_PASSES - 1) * frameBytes;
    const bandBytes = share - frameBytes;
    expect(bandBytes % (width * 4)).toBe(0);
    const bandRender = (scene: InkScene) => async (scope: () => () => void): Promise<Uint8ClampedArray> => {
      const restore = scope();
      try {
        const strokes = ribbonsOf(scene.ink).filter(drawable).map(strokeIdOf);
        const rgba = new Uint8ClampedArray(frameBytes);
        if (strokes.includes("ink-lower")) rgba.fill(255);
        else if (strokes.includes("ink-upper")) rgba.fill(255, 0, bandBytes);
        return rgba;
      } finally {
        restore();
      }
    };
    const storage = new Uint8ClampedArray(frameBytes);
    const otherIds: readonly CharacterSemanticPassId[] = [
      "beauty", "flat", "shadow", "highlight", "line-outer", "line-inner", "line-hair", "surface-paint", "mask-face", "mask-eyes",
      "mask-hair", "mask-skin", "mask-top", "mask-bottom", "mask-shoes", "mask-accessory", "garment-regions",
    ];
    // 예산 검사는 저장소 겹침을 보지 않으므로 17 패스가 한 저장소를 함께 가리킨다: 바이트만 센다.
    const others: CharacterSemanticPass[] = otherIds.map((id) => ({ id, width, height, rgba: storage }));
    expect(others).toHaveLength(CHARACTER_PSD_MAX_PASSES - 1);
    const eye: CharacterPsdCroppedLayer = { left: 0, top: 0, width: 2, height: 1, rgba: new Uint8ClampedArray(8).fill(255) };

    const exact = inkScene();
    const fits = await capture(exact, bandRender(exact), { width, height });
    expect(fits.layers.map((entry) => entry.rgba.byteLength)).toEqual([bandBytes, frameBytes]);
    expect(() => validateCharacterPsdPasses(others, fits.skipped, "예산", undefined, fits.layers)).not.toThrow();
    // 같은 레이어에 눈 하이라이트가 더해지면 넘친다: 눈 하이라이트의 바이트는 펜선 몫에서 미리 빼야 한다.
    expect(() => validateCharacterPsdPasses(others, fits.skipped, "예산", eye, fits.layers)).toThrow(RangeError);

    const reserved = inkScene();
    const merged = await capture(reserved, bandRender(reserved), { width, height }, eye.rgba.byteLength);
    expect(merged.layers).toEqual([]);
    expect(merged.passes.map((entry) => entry.id)).toEqual(["line-ink"]);
    expect(merged.skipped).toEqual([{ pass: "line-ink", reason: expect.stringContaining("메모리 한도를 넘어") }]);
    expect(() => validateCharacterPsdPasses([...others, ...merged.passes], merged.skipped, "예산", eye)).not.toThrow();
    expectSceneAsFound(reserved);
  });

  it(`그린 레이어가 ${CHARACTER_PSD_MAX_INK_LAYERS}개를 넘으면 레이어마다 그리지 않고 화면에 보이는 대로 합친 한 장으로 그린다`, async () => {
    const scene = inkScene();
    addLayerGroups(scene, CHARACTER_PSD_MAX_INK_LAYERS - 1);
    const { observations, render } = fakeInkRender(scene);
    const result = await capture(scene, render);
    // 「얼굴 선」 · 추가 31개: 33개. 숨긴 「숨긴 선」은 화면처럼 빠진다.
    expect(observations).toHaveLength(1);
    expect(observations[0]?.strokes).toHaveLength(CHARACTER_PSD_MAX_INK_LAYERS);
    expect(observations[0]?.strokes).not.toContain("ink-upper");
    expect(result.layers).toEqual([]);
    expect(result.passes.map((entry) => entry.id)).toEqual(["line-ink"]);
    expect(result.skipped).toEqual([{
      pass: "line-ink",
      reason: `펜선 레이어가 ${CHARACTER_PSD_MAX_INK_LAYERS}개를 넘어, 화면에 보이는 대로 한 장으로 합쳤어요. 숨긴 펜선 레이어는 들어가지 않았어요.`,
    }]);
    expectSceneAsFound(scene);
  });

  it("타일마다 범위를 다시 걸어도 타일마다 같은 레이어만 보이고, 타일 사이에는 찾은 그대로다", async () => {
    const scene = inkScene();
    const tiles: string[][] = [];
    const row = WIDTH * 4;
    const result = await capture(scene, async (scope) => {
      const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
      for (let tile = 0; tile < HEIGHT; tile += 1) {
        const restore = scope();
        try {
          tiles.push(ribbonsOf(scene.ink).filter(drawable).map(strokeIdOf));
          rgba.set(inkFrame(scene.ink).subarray(tile * row, (tile + 1) * row), tile * row);
        } finally {
          restore();
        }
        expectSceneAsFound(scene);
      }
      return rgba;
    });
    expect(tiles).toEqual([["ink-lower"], ["ink-lower"], ["ink-upper"], ["ink-upper"]]);
    // 「얼굴 선」은 첫 줄, 「숨긴 선」은 둘째 줄 타일에서 그려진다.
    expect(result.layers.map(({ name, left, top }) => ({ name, left, top }))).toEqual([
      { name: "숨긴 선", left: 2, top: 1 }, { name: "얼굴 선", left: 1, top: 0 },
    ]);
    expect(result.layers.map((entry) => [...entry.rgba])).toEqual([[...INK_RGB, 204], [...INK_RGB, 255]]);
  });
});

/** A coherent byte-space colour frame: visible strokes over an opaque 100-gray body. */
function inkColourFrame(scene: InkScene): Uint8ClampedArray {
  const rgba = inkFrame(scene.ink);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    for (let c = 0; c < 3; c++) rgba[i + c] = rgba[i + c] * a + 100 * (1 - a);
    rgba[i + 3] = 255;
  }
  return rgba;
}

function walk(layers: readonly Layer[] | undefined): Layer[] {
  return (layers ?? []).flatMap((layer) => [layer, ...walk(layer.children)]);
}

function named(layers: readonly Layer[] | undefined, name: string): Layer | undefined {
  return (layers ?? []).find((layer) => layer.name === name);
}

describe("PSD 3D 펜선 레이어별 내보내기", () => {
  it("숨긴 레이어와 50% 레이어가 「3D 펜선」 묶음의 이름 붙은 두 자식이 되고, 합친 펜선 래스터는 들어가지 않는다", async () => {
    const scene = inkScene();
    const assembled: CharacterSemanticPassId[][] = [];
    const result = await exportCharacterSemanticPsd({
      capture: { gl: {} as WebGLRenderer, scene: scene.scene, camera: new PerspectiveCamera() },
      vrm: { scene: scene.root } as unknown as VRM,
      width: WIDTH,
      height: HEIGHT,
      title: "펜선 레이어",
    }, {
      // 몸이 홀드아웃이고 펜선이 보이면 펜선 프레임, 그 밖에는 화면을 덮는 색 프레임.
      captureRgba: () => scene.faceMaterial.blending === CustomBlending && ribbonsOf(scene.ink).some(drawable)
        ? inkFrame(scene.ink) : inkColourFrame(scene),
      assemblePsd: async (passes, skipped, options) => {
        assembled.push(passes.map((entry) => entry.id));
        return buildCharacterSemanticPsd(passes, skipped, options);
      },
    });
    expect(assembled).toHaveLength(1);
    expect(assembled[0]).not.toContain("line-ink");
    // 영수증은 패널 순서(위가 먼저)다.
    expect(result.receipt.layerNames.filter((name) => name === "얼굴 선" || name === "숨긴 선")).toEqual(["숨긴 선", "얼굴 선"]);
    expect(result.receipt.skipped.map((entry) => entry.pass)).not.toContain("line-ink");

    const parsed = readPsd(new Uint8Array(await result.blob.arrayBuffer()), { skipCompositeImageData: true, skipThumbnail: true, useImageData: true });
    const ink = named(named(parsed.children, CHARACTER_PSD_GROUP_NAMES.line)?.children, CHARACTER_PSD_CHILD_NAMES.lineInk);
    expect(ink?.imageData).toBeUndefined();
    // ag-psd 는 children[0] 이 맨 아래다: 문서의 위 레이어(숨긴 선)가 패널 맨 위다.
    expect(ink?.children?.map((layer) => layer.name)).toEqual(["얼굴 선", "숨긴 선"]);
    const face = named(ink?.children, "얼굴 선");
    expect(face?.hidden ?? false).toBe(false);
    expect(face?.opacity).toBeCloseTo(0.5, 2);
    expect([...(face?.imageData?.data ?? [])]).toEqual([...INK_RGB, 255]);
    const hidden = named(ink?.children, "숨긴 선");
    expect(hidden?.hidden).toBe(true);
    expect(hidden?.opacity).toBeCloseTo(1, 5);
    expect(walk(parsed.children).filter((layer) => layer.name === CHARACTER_PSD_CHILD_NAMES.lineInk)).toHaveLength(1);
    expectSceneAsFound(scene);
  });

  it("눈 하이라이트를 펜선 레이어보다 먼저 그려, 그 잘린 레이어의 바이트를 펜선 레이어 몫에서 뺀다", async () => {
    const scene = inkScene();
    const overlay = addEyeOverlay(scene);
    const kinds: string[] = [];
    const eyeFrame = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    eyeFrame.set([255, 255, 255, 255, 255, 255, 255, 128], 0);
    const inkCapture = vi.mocked(captureCharacterInkLayers);
    inkCapture.mockClear();
    const result = await captureCharacterSemanticPasses(semanticInput(scene), {
      captureRgba: () => {
        const heldOut = scene.faceMaterial.blending === CustomBlending;
        if (heldOut && drawable(overlay)) { kinds.push("eye"); return eyeFrame.slice(); }
        if (heldOut && ribbonsOf(scene.ink).some(drawable)) { kinds.push("ink"); return inkFrame(scene.ink); }
        kinds.push("other");
        return new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
      },
    });
    expect(result.eyeHighlight).toMatchObject({ left: 0, top: 0, width: 2, height: 1 });
    expect(kinds.filter((kind) => kind !== "other")).toEqual(["eye", "ink", "ink"]);
    expect(inkCapture).toHaveBeenCalledTimes(1);
    expect(inkCapture.mock.calls[0]?.[4]).toBe(result.eyeHighlight?.rgba.byteLength);
    expect(result.inkLayers?.map((entry) => entry.name)).toEqual(["숨긴 선", "얼굴 선"]);
    expect(overlay.visible).toBe(true);
    expectSceneAsFound(scene);
  });

  it("협력 캡처는 펜선 레이어마다 타일마다 그 레이어만 보이게 다시 걸고, 타일 사이에는 찾은 그대로다", async () => {
    const scene = inkScene();
    const inkTiles: string[][] = [];
    const row = WIDTH * 4;
    const result = await captureCharacterSemanticPasses(semanticInput(scene), {
      captureRgba: () => { throw new Error("동기 캡처로 돌아가면 안 돼요."); },
      captureRgbaCooperatively: async (_renderer, _scene, _camera, dimensions, options) => {
        const rgba = new Uint8ClampedArray(dimensions.width * dimensions.height * 4);
        for (let tile = 0; tile < dimensions.height; tile += 1) {
          const restore = options.prepareTile?.();
          try {
            const ink = scene.faceMaterial.blending === CustomBlending && ribbonsOf(scene.ink).some(drawable);
            if (ink) inkTiles.push(ribbonsOf(scene.ink).filter(drawable).map(strokeIdOf));
            const frame = ink ? inkFrame(scene.ink) : inkColourFrame(scene);
            rgba.set(frame.subarray(tile * row, (tile + 1) * row), tile * row);
          } finally {
            restore?.();
          }
          expectSceneAsFound(scene);
        }
        return rgba;
      },
    });
    expect(inkTiles).toEqual([["ink-lower"], ["ink-lower"], ["ink-upper"], ["ink-upper"]]);
    expect(result.passes.map((entry) => entry.id)).not.toContain("line-ink");
    expect(result.inkLayers?.map(({ name, hidden, opacity }) => ({ name, hidden, opacity }))).toEqual([
      { name: "숨긴 선", hidden: true, opacity: 1 }, { name: "얼굴 선", hidden: false, opacity: 0.5 },
    ]);
    expect(result.inkLayers?.map((entry) => [...entry.rgba])).toEqual([[...INK_RGB, 204], [...INK_RGB, 255]]);
    expectSceneAsFound(scene);
  });
});
