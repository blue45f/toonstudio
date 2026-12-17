import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { SYNTHETIC_INK_STYLE } from "./character-ink-head.test-fixture";
import { createCharacterSurfaceInkBvhLoader, type CharacterSurfaceInkBvhRuntime } from "./character-surface-ink-bvh";
import {
  characterSurfaceInkEraseWorldRadius,
  createCharacterSurfaceInkEraseCache,
  startCharacterSurfaceInkErase,
  type CharacterSurfaceInkEraseSession,
  type CharacterSurfaceInkEraseStartOptions,
} from "./character-surface-ink-erase-hit";
import { characterSurfaceAnchorFromIntersection } from "./character-surface-ink-pointer";
import { reconcileCharacterSurfaceInkTopology } from "./character-surface-ink-three-mesh";

import type {
  CharacterSurfaceInkAnchor,
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkLayer,
  CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { Camera } from "three";

const MODEL = "model-a";
const VIEWPORT = Object.freeze({ left: 0, top: 0, width: 800, height: 800 });
/** 카메라(z = 5, 시야각 60°, 높이 800px)에서 깊이 5 의 8px 지우개 반지름. */
const RADIUS_AT_DEPTH_5 = (8 * 2 * 5 * Math.tan(Math.PI / 6)) / 800;
let runtime: CharacterSurfaceInkBvhRuntime;

beforeAll(async () => {
  runtime = await createCharacterSurfaceInkBvhLoader().load();
});

interface GridSpec {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly z?: number;
  readonly columns?: number;
  readonly rows?: number;
}

/** +z 를 보는 격자 평면(칸마다 삼각형 둘). */
function gridGeometry(spec: GridSpec): BufferGeometry {
  const columns = spec.columns ?? 20;
  const rows = spec.rows ?? 20;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      positions.push(spec.x0 + ((spec.x1 - spec.x0) * column) / columns, spec.y0 + ((spec.y1 - spec.y0) * row) / rows, spec.z ?? 0);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * (columns + 1) + column;
      const c = a + columns + 1;
      indices.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

function gridMesh(name: string, spec: GridSpec): Mesh {
  const mesh = new Mesh(gridGeometry(spec), new MeshBasicMaterial());
  mesh.name = name;
  return mesh;
}

/** x 가 `split` 보다 큰 정점은 오른쪽 본, 나머지는 왼쪽 본에 묶인 스킨 격자. */
function skinnedGrid(name: string, spec: GridSpec, split = 0): { mesh: SkinnedMesh; left: Bone; right: Bone } {
  const geometry = gridGeometry(spec);
  const position = geometry.getAttribute("position");
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    skinIndex.push(position.getX(vertex) > split ? 1 : 0, 0, 0, 0);
    skinWeight.push(1, 0, 0, 0);
  }
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.name = name;
  const left = new Bone();
  const right = new Bone();
  left.name = "LeftBone";
  right.name = "RightBone";
  mesh.add(left, right);
  mesh.bind(new Skeleton([left, right]));
  return { mesh, left, right };
}

interface Fixture {
  readonly scene: Scene;
  readonly root: Group;
  readonly camera: Camera;
}

function perspective(): PerspectiveCamera {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

function orthographic(zoom = 1): OrthographicCamera {
  const camera = new OrthographicCamera(-2, 2, 1.5, -1.5, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.zoom = zoom;
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

function fixture(...meshes: Mesh[]): Fixture {
  const scene = new Scene();
  const root = new Group();
  root.name = "VRM";
  scene.add(root);
  if (meshes.length > 0) root.add(...meshes);
  scene.updateMatrixWorld(true);
  return { scene, root, camera: perspective() };
}

function body(): Mesh {
  return gridMesh("Body", { x0: -1, x1: 1, y0: -1, y1: 1 });
}

/** 정면(+z)에서 내려 본 (x, y) 자리의 표면점(펜 포인터와 같은 규칙). */
function anchorAt(mesh: Mesh, x: number, y: number): CharacterSurfaceInkAnchor {
  mesh.updateWorldMatrix(true, false);
  const hit = new Raycaster(new Vector3(x, y, 10), new Vector3(0, 0, -1)).intersectObject(mesh, false)[0];
  if (!hit) throw new Error(`표면에 맞지 않았어요: ${x}, ${y}`);
  const anchor = characterSurfaceAnchorFromIntersection(hit, MODEL, 0.5);
  if (!anchor) throw new Error("표면점을 만들지 못했어요.");
  return anchor;
}

function line(from: readonly [number, number], to: readonly [number, number], count: number): (readonly [number, number])[] {
  return Array.from({ length: count }, (_, index) => {
    const t = index / (count - 1);
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as const;
  });
}

function strokeOn(
  mesh: Mesh,
  strokeId: string,
  points: readonly (readonly [number, number])[],
  patch: Partial<CharacterSurfaceInkStroke> = {},
): CharacterSurfaceInkStroke {
  const anchors = points.map(([x, y]) => anchorAt(mesh, x, y));
  const first = anchors[0];
  if (!first) throw new Error("표면점이 없어요.");
  return Object.freeze({
    strokeId,
    meshAssetId: first.meshAssetId,
    topologyRevision: first.topologyRevision,
    anchors: Object.freeze(anchors),
    style: SYNTHETIC_INK_STYLE,
    status: "valid",
    ...patch,
  });
}

function layer(layerId: string, strokes: readonly CharacterSurfaceInkStroke[], patch: Partial<CharacterSurfaceInkLayer> = {}): CharacterSurfaceInkLayer {
  return Object.freeze({ layerId, name: layerId, visible: true, locked: false, opacity: 1, blendMode: "normal", strokes, ...patch });
}

function documentOf(...layers: CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return Object.freeze({ version: 1, layers: Object.freeze(layers) });
}

/** 월드 점이 화면(VIEWPORT)에서 놓이는 포인터 좌표. */
function screenOf(camera: Camera, x: number, y: number, z = 0): { clientX: number; clientY: number } {
  const ndc = new Vector3(x, y, z).project(camera);
  return {
    clientX: VIEWPORT.left + ((ndc.x + 1) / 2) * VIEWPORT.width,
    clientY: VIEWPORT.top + ((1 - ndc.y) / 2) * VIEWPORT.height,
  };
}

function start(
  scene: Fixture,
  document: CharacterSurfaceInkDocument,
  patch: Partial<CharacterSurfaceInkEraseStartOptions> = {},
): CharacterSurfaceInkEraseSession {
  const session = startCharacterSurfaceInkErase({
    cache: createCharacterSurfaceInkEraseCache(runtime),
    scene: scene.scene,
    camera: scene.camera,
    modelRoot: scene.root,
    modelKey: MODEL,
    generation: 0,
    document,
    radiusPx: 8,
    ...patch,
  });
  if (!session) throw new Error("지우개 판정을 시작하지 못했어요.");
  return session;
}

function hitsOf(session: CharacterSurfaceInkEraseSession): Record<string, number[]> {
  return Object.fromEntries([...session.hits()].map(([strokeId, segments]) => [strokeId, [...segments].sort((a, b) => a - b)]));
}

describe("3D 펜선 지우개 판정(G03)", () => {
  it("화면 반지름(px)을 맞은 깊이의 월드 길이로 바꾼다 — 원근은 깊이에 비례하고, 직교는 깊이와 무관하다", () => {
    const camera = perspective();
    const tan = Math.tan(Math.PI / 6);
    expect(characterSurfaceInkEraseWorldRadius(camera, new Vector3(0, 0, 0), 20, 800)).toBeCloseTo((20 * 2 * 5 * tan) / 800, 8);
    // 화면 가운데에서 벗어나도 시야 깊이(10)만 본다.
    expect(characterSurfaceInkEraseWorldRadius(camera, new Vector3(0.7, -0.4, -5), 20, 800)).toBeCloseTo((20 * 2 * 10 * tan) / 800, 8);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    expect(characterSurfaceInkEraseWorldRadius(camera, new Vector3(0, 0, 0), 20, 800)).toBeCloseTo((20 * 5 * tan) / 800, 8);

    const flat = orthographic();
    expect(characterSurfaceInkEraseWorldRadius(flat, new Vector3(0, 0, 0), 20, 800)).toBeCloseTo((20 * 3) / 800, 8);
    expect(characterSurfaceInkEraseWorldRadius(flat, new Vector3(0.5, 0.2, -3), 20, 800)).toBeCloseTo((20 * 3) / 800, 8);
    expect(characterSurfaceInkEraseWorldRadius(orthographic(2), new Vector3(0, 0, 0), 20, 800)).toBeCloseTo((20 * 1.5) / 800, 8);

    for (const [radius, height] of [[0, 800], [20, 0], [Number.NaN, 800], [20, Number.POSITIVE_INFINITY]] as const) {
      expect(characterSurfaceInkEraseWorldRadius(flat, new Vector3(), radius, height)).toBe(0);
    }
  });

  it("BVH 광선으로 보이는 표면을 맞히고, 반지름 안을 지나는 구간(세그먼트)만 모은다", () => {
    const surface = body();
    const scene = fixture(surface);
    const across = strokeOn(surface, "across", line([-0.8, 0], [0.8, 0], 9));
    const session = start(scene, documentOf(layer("default", [across])));
    expect(session.meshCount).toBe(1);
    expect(session.strokeCount).toBe(1);

    // 표면점 4(x = 0)와 5(x = 0.2) 사이 가운데: 그 구간만.
    const first = session.sample(screenOf(scene.camera, 0.1, 0), VIEWPORT);
    expect(first.meshAssetId).toBe("VRM/Body");
    expect(first.point?.distanceTo(new Vector3(0.1, 0, 0))).toBeLessThan(1e-6);
    expect(first.worldRadius).toBeCloseTo(RADIUS_AT_DEPTH_5, 6);
    expect(first.added).toBe(1);
    expect(hitsOf(session)).toEqual({ across: [4] });

    // 표면점 4 위: 양쪽 구간. 이미 맞은 구간은 다시 세지 않는다.
    const second = session.sample(screenOf(scene.camera, 0, 0), VIEWPORT);
    expect(second.added).toBe(1);
    expect(hitsOf(session)).toEqual({ across: [3, 4] });

    // hits() 는 복사본이다.
    const returned = session.hits();
    const segments = returned.get("across");
    if (!(segments instanceof Set)) throw new Error("맞은 구간이 없어요.");
    segments.add(7);
    expect(hitsOf(session)).toEqual({ across: [3, 4] });

    session.dispose();
    expect(session.sample(screenOf(scene.camera, 0.5, 0), VIEWPORT)).toMatchObject({ point: null, added: 0 });
    expect(session.hits().size).toBe(0);
  });

  it("빠르게 끌어 표본 사이가 멀어도 화면에서 사이를 채워 가로지른 획을 놓치지 않는다", () => {
    const surface = body();
    const scene = fixture(surface);
    const upright = strokeOn(surface, "upright", line([0, -0.3], [0, 0.3], 5));
    const document = documentOf(layer("default", [upright]));

    const jump = start(scene, document);
    jump.sample(screenOf(scene.camera, 0.7, 0), VIEWPORT);
    expect(jump.hits().size).toBe(0);

    const drag = start(scene, document);
    expect(drag.sample(screenOf(scene.camera, -0.7, 0), VIEWPORT).added).toBe(0);
    const crossing = drag.sample(screenOf(scene.camera, 0.7, 0), VIEWPORT);
    expect(crossing.added).toBe(2);
    expect(crossing.point?.distanceTo(new Vector3(0.7, 0, 0))).toBeLessThan(1e-6);
    expect(hitsOf(drag)).toEqual({ upright: [1, 2] });
  });

  it("앞을 가린 메시(앞머리)가 광선을 먼저 받아 뒤 얼굴의 획을 지키고, 펜선 리본 · 저작 파생 메시는 가리지 않는다", () => {
    const surface = body();
    const bangs = gridMesh("Bangs", { x0: -0.5, x1: 0.5, y0: 0.2, y1: 1, z: 0.3, columns: 10, rows: 8 });
    const scene = fixture(surface, bangs);
    // 카메라에서 (0, 0.5, 0)으로 가는 광선은 z = 0.3 에서 y = 0.47 을 지난다.
    const face = strokeOn(surface, "face", line([-0.2, 0.5], [0.2, 0.5], 5));
    const fringe = strokeOn(bangs, "fringe", line([-0.2, 0.47], [0.2, 0.47], 5));
    const document = documentOf(layer("default", [face, fringe]));

    const covered = start(scene, document);
    expect(covered.meshCount).toBe(2);
    const blocked = covered.sample(screenOf(scene.camera, 0, 0.5), VIEWPORT);
    expect(blocked.meshAssetId).toBe("VRM/Bangs");
    expect(blocked.point?.z).toBeCloseTo(0.3, 6);
    expect(hitsOf(covered)).toEqual({ fringe: [1, 2] });

    const ribbon = gridMesh("InkRibbon", { x0: -1, x1: 1, y0: -1, y1: 1, z: 1 });
    ribbon.userData.toonstudioSurfaceInk = true;
    const preview = gridMesh("Preview", { x0: -1, x1: 1, y0: -1, y1: 1, z: 1.2 });
    preview.userData.characterAuthoringDerivative = "surface-ink";
    scene.root.add(ribbon, preview);
    bangs.visible = false;
    const uncovered = start(scene, document);
    expect(uncovered.meshCount).toBe(1);
    expect(uncovered.strokeCount).toBe(2);
    const reached = uncovered.sample(screenOf(scene.camera, 0, 0.5), VIEWPORT);
    expect(reached.meshAssetId).toBe("VRM/Body");
    expect(reached.point?.distanceTo(new Vector3(0, 0.5, 0))).toBeLessThan(1e-6);
    expect(hitsOf(uncovered)).toEqual({ face: [1, 2] });
  });

  it("포즈를 적용한 표면과 표면점으로 판정한다 — 본이 옮긴 획은 옮긴 자리에서만 맞는다", () => {
    const { mesh, right } = skinnedGrid("Skin", { x0: -1, x1: 1, y0: -1, y1: 1 });
    const scene = fixture(mesh);
    const moved = strokeOn(mesh, "moved", line([0.4, 0], [0.8, 0], 5));
    const still = strokeOn(mesh, "still", line([-0.8, 0], [-0.4, 0], 5));
    const document = documentOf(layer("default", [moved, still]));
    right.position.y = 0.4;

    // 바인드 자리(옮기기 전)에는 옮겨 온 표면이 있지만 획은 0.4 위로 갔다.
    const atBind = start(scene, document);
    const bindSample = atBind.sample(screenOf(scene.camera, 0.6, 0), VIEWPORT);
    expect(bindSample.meshAssetId).toBe("VRM/Skin");
    expect(bindSample.point?.distanceTo(new Vector3(0.6, 0, 0))).toBeLessThan(1e-5);
    expect(atBind.hits().size).toBe(0);

    const atPose = start(scene, document);
    const poseSample = atPose.sample(screenOf(scene.camera, 0.6, 0.4), VIEWPORT);
    expect(poseSample.point?.distanceTo(new Vector3(0.6, 0.4, 0))).toBeLessThan(1e-5);
    expect(hitsOf(atPose)).toEqual({ moved: [1, 2] });
  });

  it("리본 폭만큼 더 넓게 맞는다 — 굵은 획은 반지름 밖이어도 리본 가장자리가 닿으면 맞고, 메시 배율도 따른다", () => {
    const thick = { ...SYNTHETIC_INK_STYLE, baseWidth: 0.1 };
    const surface = body();
    const scene = fixture(surface);
    const points = line([-0.4, 0], [0.4, 0], 5);
    const document = documentOf(layer("default", [
      strokeOn(surface, "thin", points),
      strokeOn(surface, "thick", points, { style: thick }),
    ]));
    // 0.09 떨어진 자리: 반지름(0.0577)만으로는 닿지 않고, 굵은 획의 반폭(0.05)을 더하면 닿는다.
    const session = start(scene, document);
    session.sample(screenOf(scene.camera, 0, 0.09), VIEWPORT);
    expect(hitsOf(session)).toEqual({ thick: [1, 2] });

    // 2배로 키운 메시: 반폭도 월드에서 2배(0.1)라 0.15 떨어진 자리까지 닿는다.
    const big = body();
    big.scale.setScalar(2);
    const scaled = fixture(big);
    const bigDocument = documentOf(layer("default", [strokeOn(big, "thick", points, { style: thick })]));
    const far = start(scaled, bigDocument);
    far.sample(screenOf(scaled.camera, 0, 0.15), VIEWPORT);
    expect(hitsOf(far)).toEqual({ thick: [1, 2] });
    const beyond = start(scaled, bigDocument);
    beyond.sample(screenOf(scaled.camera, 0, 0.17), VIEWPORT);
    expect(beyond.hits().size).toBe(0);
  });

  it("경계 상자로 먼 획은 세그먼트를 살피기 전에 건너뛴다", () => {
    const surface = body();
    const scene = fixture(surface);
    const near = strokeOn(surface, "near", line([-0.2, 0], [0.2, 0], 5));
    const far = [0.8, -0.8].flatMap((y, row) =>
      [-0.6, 0, 0.6].map((x, column) => strokeOn(surface, `far-${row}-${column}`, line([x - 0.15, y], [x + 0.15, y], 4))));
    const session = start(scene, documentOf(layer("default", [near, ...far])));
    expect(session.strokeCount).toBe(7);
    const sample = session.sample(screenOf(scene.camera, 0, 0), VIEWPORT);
    expect(sample.testedStrokes).toBe(1);
    expect(hitsOf(session)).toEqual({ near: [1, 2] });
  });

  it("잠기거나 숨긴 레이어의 획, 그리지 않는 획(다시 놓아야 함)은 맞지 않는다 — 판정 규칙을 넘기면 그 규칙을 따른다", () => {
    const surface = body();
    const scene = fixture(surface);
    const points = line([-0.2, 0], [0.2, 0], 5);
    // 대칭 보류 획: 개정 앞에 'mirror-pending:' 이 붙어 지금 표면 개정과 절대 같지 않다.
    const pendingRevision = `mirror-pending:${anchorAt(surface, 0, 0).topologyRevision}`;
    const pending = strokeOn(surface, "pending", points, { status: "needs-reprojection", topologyRevision: pendingRevision });
    const document = documentOf(
      layer("default", [strokeOn(surface, "open", points), pending]),
      layer("locked", [strokeOn(surface, "locked", points)], { locked: true }),
      layer("hidden", [strokeOn(surface, "hidden", points)], { visible: false }),
    );
    const session = start(scene, document);
    expect(session.strokeCount).toBe(1);
    session.sample(screenOf(scene.camera, 0, 0), VIEWPORT);
    expect(Object.keys(hitsOf(session))).toEqual(["open"]);

    const everything = start(scene, document, { editableLayer: () => true });
    everything.sample(screenOf(scene.camera, 0, 0), VIEWPORT);
    expect(Object.keys(hitsOf(everything)).sort()).toEqual(["hidden", "locked", "open"]);
  });

  it("저장된 상태가 아니라 지금 그리는 상태로 판정한다 — 개정이 지금 표면과 다른 획은 'valid' 로 저장돼 있어도 맞지 않고, 개정이 맞는 획은 'needs-reprojection' 으로 저장돼 있어도 맞는다", () => {
    const surface = body();
    const scene = fixture(surface);
    const points = line([-0.2, 0], [0.2, 0], 5);
    // 외부 문서(프로젝트 저작 문서)는 런타임이 맞춘 상태를 되써 주지 않는다. 메시가 바뀐 뒤의 옛 획과, 모델이
    // 돌아와 다시 그려지는 획이 저장된 상태와 다르게 그려진다.
    const stale = strokeOn(surface, "stale", points, { topologyRevision: `${MODEL}:VRM/Body:geometry-v2:old` });
    const restored = strokeOn(surface, "restored", points, { status: "needs-reprojection" });
    const document = documentOf(layer("default", [stale, restored]));
    const drawn = reconcileCharacterSurfaceInkTopology(document, MODEL, scene.scene).layers
      .flatMap((item) => item.strokes)
      .filter((stroke) => stroke.status === "valid")
      .map((stroke) => stroke.strokeId);
    expect(drawn).toEqual(["restored"]);

    const session = start(scene, document);
    expect(session.strokeCount).toBe(1);
    session.sample(screenOf(scene.camera, 0, 0), VIEWPORT);
    expect(Object.keys(hitsOf(session))).toEqual(drawn);

    // 판정 규칙은 맞춘 사본이 아니라 넘겨준 레이어 그 객체를 받는다(활성 레이어를 객체로 견주어도 된다).
    const active = document.layers[0];
    const byIdentity = start(scene, document, { editableLayer: (item) => item === active });
    expect(byIdentity.strokeCount).toBe(1);
  });

  it("모델이 없거나 보이지 않거나 반지름이 올바르지 않으면 시작하지 않고, 모델 밖 표본은 아무것도 맞지 않는다", () => {
    const surface = body();
    const scene = fixture(surface);
    const document = documentOf(layer("default", [strokeOn(surface, "open", line([-0.2, 0], [0.2, 0], 5))]));
    const cache = createCharacterSurfaceInkEraseCache(runtime);
    const base: CharacterSurfaceInkEraseStartOptions = {
      cache, scene: scene.scene, camera: scene.camera, modelRoot: scene.root, modelKey: MODEL, generation: 0, document, radiusPx: 8,
    };
    expect(startCharacterSurfaceInkErase({ ...base, modelRoot: null })).toBeNull();
    expect(startCharacterSurfaceInkErase({ ...base, radiusPx: 0 })).toBeNull();
    expect(startCharacterSurfaceInkErase({ ...base, radiusPx: Number.NaN })).toBeNull();
    scene.root.visible = false;
    expect(startCharacterSurfaceInkErase(base)).toBeNull();
    scene.root.visible = true;
    scene.scene.remove(scene.root);
    expect(startCharacterSurfaceInkErase(base)).toBeNull();
    expect(cache.size).toBe(0);

    scene.scene.add(scene.root);
    const session = startCharacterSurfaceInkErase(base);
    if (!session) throw new Error("지우개 판정을 시작하지 못했어요.");
    expect(session.sample({ clientX: 5, clientY: 5 }, VIEWPORT)).toEqual({ point: null, meshAssetId: null, worldRadius: 0, added: 0, testedStrokes: 0 });
    expect(session.sample(screenOf(scene.camera, 0, 0), { ...VIEWPORT, width: 0 })).toMatchObject({ point: null, added: 0 });
    expect(session.hits().size).toBe(0);
  });

  it("사본 캐시: 같은 포즈면 다시 쓰고, 포즈만 바뀌면 refit, 표면 · 장면 세대가 바뀌면 다시 짓고, 빠진 메시와 dispose 는 버린다", () => {
    const counting: CharacterSurfaceInkBvhRuntime = {
      ...runtime,
      build: vi.fn(runtime.build),
      refit: vi.fn(runtime.refit),
      disposeBoundsTree: vi.fn(runtime.disposeBoundsTree),
      disposeGeometry: vi.fn(runtime.disposeGeometry),
    };
    const cache = createCharacterSurfaceInkEraseCache(counting);
    // 모든 정점이 왼쪽 본에 묶인 스킨 격자 + 앞머리.
    const { mesh: skin, left } = skinnedGrid("Skin", { x0: -1, x1: 1, y0: -1, y1: 1 }, 2);
    const bangs = gridMesh("Bangs", { x0: -0.5, x1: 0.5, y0: 0.2, y1: 1, z: 0.3, columns: 10, rows: 8 });
    const scene = fixture(skin, bangs);
    const document = documentOf(layer("default", []));
    const begin = (generation = 0): CharacterSurfaceInkEraseSession => start(scene, document, { cache, generation });

    begin();
    expect(counting.build).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(2);
    begin().dispose();
    expect(counting.build).toHaveBeenCalledTimes(2);
    expect(counting.refit).not.toHaveBeenCalled();
    expect(cache.size).toBe(2);

    // 포즈만 바뀜: 다시 짓지 않고 위치를 다시 구해 refit — 광선이 옮긴 표면을 맞힌다.
    left.position.z = 0.2;
    const posed = begin();
    expect(counting.build).toHaveBeenCalledTimes(2);
    expect(counting.refit).toHaveBeenCalledTimes(1);
    expect(posed.sample(screenOf(scene.camera, 0, -0.5), VIEWPORT).point?.z).toBeCloseTo(0.2, 6);

    // 표면(정점 위치)이 바뀜: 그 메시만 다시 짓고 옛 사본을 버린다.
    const position = bangs.geometry.getAttribute("position");
    for (let vertex = 0; vertex < position.count; vertex += 1) position.setZ(vertex, 0.35);
    position.needsUpdate = true;
    begin();
    expect(counting.build).toHaveBeenCalledTimes(3);
    expect(counting.disposeBoundsTree).toHaveBeenCalledTimes(1);
    expect(counting.refit).toHaveBeenCalledTimes(1);

    // 장면 세대가 바뀜: 모두 다시 짓는다.
    begin(1);
    expect(counting.build).toHaveBeenCalledTimes(5);
    expect(counting.disposeBoundsTree).toHaveBeenCalledTimes(3);

    // 장면에서 빠진 메시의 사본은 다음 판정을 시작할 때 버린다.
    scene.root.remove(bangs);
    begin(1);
    expect(cache.size).toBe(1);
    expect(counting.build).toHaveBeenCalledTimes(5);
    expect(counting.disposeBoundsTree).toHaveBeenCalledTimes(4);

    cache.dispose();
    expect(cache.size).toBe(0);
    expect(counting.disposeBoundsTree).toHaveBeenCalledTimes(5);
    expect(counting.disposeGeometry).toHaveBeenCalledTimes(5);
  });
});
