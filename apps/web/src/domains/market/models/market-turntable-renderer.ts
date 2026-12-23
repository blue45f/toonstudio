/** 소재 하나를 돌려 보는 three.js 무대. 화면 부품이 필요할 때만 불러온다. */
import {
  AmbientLight, Box3, BoxGeometry, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, DataTexture,
  DirectionalLight, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, MeshToonMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RedFormat, RingGeometry,
  PMREMGenerator, Scene, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer,
} from "three";

import shapes from "./market-scene-shapes.json";

import type { MarketTurntableLight, MarketTurntableSource, MarketTurntableView } from "./market-turntable-source";
import type { Material, Object3D, Texture } from "three";

type ShapeRow = readonly [string, string, ...number[]];

/** Studio의 기본 도형과 같은 크기. */
const GEOMETRY: Readonly<Record<string, () => BufferGeometry>> = {
  box: () => new BoxGeometry(1, 1, 1),
  cylinder: () => new CylinderGeometry(0.3, 0.3, 1, 16),
  plane: () => new PlaneGeometry(1, 1),
  sphere: () => new SphereGeometry(0.5, 24, 16),
  hemisphere: () => new SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  cone: () => new ConeGeometry(0.4, 1, 24),
  pyramid: () => new ConeGeometry(0.5, 1, 4),
  triangularPrism: () => new CylinderGeometry(0.5, 0.5, 1, 3),
  hexPrism: () => new CylinderGeometry(0.5, 0.5, 1, 6),
  torus: () => new TorusGeometry(0.4, 0.15, 12, 24),
  tube: () => new CylinderGeometry(0.4, 0.4, 1, 24, 1, true),
  ring: () => new RingGeometry(0.2, 0.5, 32),
  capsule: () => new CapsuleGeometry(0.3, 0.7, 8, 16),
};

const LIGHT_FROM: Readonly<Record<MarketTurntableLight, readonly [number, number, number]>> = {
  front: [0.45, 0.8, 0.75],
  rim: [-0.7, 0.65, -0.65],
  dramatic: [1, 0.35, 0.15],
};

/** 촘촘한 모델은 모서리 선을 뽑는 데 오래 걸려 면만 단순하게 보인다. */
const EDGE_TRIANGLE_LIMIT = 200_000;
const FIELD_OF_VIEW = 32;
const WIRE = 0x1f5f99;

interface StagePart {
  readonly mesh: Mesh;
  readonly original: Material | Material[];
  edges: LineSegments | null;
  /** 가장자리를 막은 벽·천장이면 바깥을 보는 방향. */
  readonly outward: Vector3 | null;
}

export interface MarketTurntable {
  readonly setView: (view: MarketTurntableView) => void;
  readonly resize: () => void;
  readonly dispose: () => void;
}

function shapeModel(recipeId: string): Group {
  const rows = (shapes as unknown as Readonly<Record<string, readonly ShapeRow[]>>)[recipeId];
  if (!rows?.length) throw new Error("돌려 볼 모양이 없어요.");
  const group = new Group();
  for (const [kind, color, ...n] of rows) {
    const build = GEOMETRY[kind];
    if (!build) throw new Error("알 수 없는 도형이에요.");
    const mesh = new Mesh(build(), new MeshStandardMaterial({ color, roughness: 0.78, side: DoubleSide }));
    mesh.position.set(n[0], n[1], n[2]);
    mesh.rotation.set(n[3], n[4], n[5], "XYZ");
    mesh.scale.set(n[6], n[7], n[8]);
    group.add(mesh);
  }
  return group;
}

async function glbModel(url: string, signal: AbortSignal): Promise<Object3D> {
  const [{ GLTFLoader }, response] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    fetch(url, { signal }),
  ]);
  if (!response.ok) throw new Error("모델을 받지 못했어요.");
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), "");
  return gltf.scene;
}

/** 얇고 넓으며 바깥 면에 붙은 조각(벽·천장·바닥 판)의 바깥 방향. */
function shellNormal(box: Box3, whole: Box3): Vector3 | null {
  const size = box.getSize(new Vector3()).toArray();
  const total = whole.getSize(new Vector3()).toArray();
  const thin = size.findIndex((value, axis) => value < total[axis] * 0.12
    && size.every((other, i) => i === axis || other > total[i] * 0.55));
  if (thin < 0) return null;
  const middle = whole.getCenter(new Vector3()).toArray()[thin];
  const at = box.getCenter(new Vector3()).toArray()[thin];
  if (Math.abs(at - middle) < total[thin] * 0.3) return null;
  return new Vector3().setComponent(thin, Math.sign(at - middle));
}

function disposeMaterial(material: Material | Material[]) {
  for (const item of Array.isArray(material) ? material : [material]) {
    for (const value of Object.values(item)) {
      if (value && typeof value === "object" && "isTexture" in value) (value as Texture).dispose();
    }
    item.dispose();
  }
}

export async function createMarketTurntable(
  canvas: HTMLCanvasElement, source: MarketTurntableSource, signal: AbortSignal,
): Promise<MarketTurntable> {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  let model: Object3D;
  try {
    model = source.kind === "shapes" ? shapeModel(source.recipeId) : await glbModel(source.url, signal);
    signal.throwIfAborted();
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new Scene();
  scene.add(model);
  let surroundings: Texture | null = null;
  if (source.kind === "glb") {
    // 금속·유리 재질은 비칠 것이 있어야 제 색이 난다.
    const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
    const room = new RoomEnvironment();
    const baker = new PMREMGenerator(renderer);
    surroundings = baker.fromScene(room, 0.04).texture;
    scene.environment = surroundings;
    baker.dispose();
    room.dispose();
  }
  model.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model);
  const center = bounds.getCenter(new Vector3());
  const radius = Math.max(bounds.getSize(new Vector3()).length() / 2, 1e-4);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, radius / 50, radius * 40);
  const ambient = new AmbientLight(0xffffff);
  const key = new DirectionalLight(0xffffff);
  key.target.position.copy(center);
  scene.add(ambient, key, key.target);

  const ramp = new DataTexture(new Uint8Array([120, 255]), 2, 1, RedFormat);
  ramp.minFilter = NearestFilter;
  ramp.magFilter = NearestFilter;
  ramp.needsUpdate = true;
  // 먹선은 밝은 화면이든 어두운 화면이든 흰 원고 위의 검은 선이다.
  const ink = new LineBasicMaterial({ color: 0x16181d });
  const wire = new LineBasicMaterial({ color: WIRE });
  const paper = new MeshToonMaterial({ color: 0xffffff, gradientMap: ramp, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const ghost = new MeshBasicMaterial({ color: WIRE, transparent: true, opacity: 0.07, side: DoubleSide, depthWrite: false });
  const mesh = new MeshBasicMaterial({ color: WIRE, wireframe: true });

  const parts: StagePart[] = [];
  let triangles = 0;
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = object.geometry as BufferGeometry;
    triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    parts.push({
      mesh: object, original: object.material as Material | Material[], edges: null,
      outward: source.kind === "shapes" ? shellNormal(new Box3().setFromObject(object), bounds) : null,
    });
  });
  const drawEdges = triangles <= EDGE_TRIANGLE_LIMIT;

  function edgesOf(part: StagePart): LineSegments {
    if (!part.edges) {
      part.edges = new LineSegments(new EdgesGeometry(part.mesh.geometry as BufferGeometry, 28), ink);
      part.mesh.add(part.edges);
    }
    return part.edges;
  }

  const halfSize = bounds.getSize(new Vector3()).multiplyScalar(0.5);
  const fits = new Map<string, number>();
  /** 한 바퀴를 돌려도 모서리가 잘리지 않는 가장 가까운 거리. */
  function fitDistance(pitch: number): number {
    const cached = fits.get(`${pitch}:${camera.aspect}`);
    if (cached) return cached;
    const tanY = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    const tanX = tanY * camera.aspect;
    let distance = 0;
    for (let step = 0; step < 24; step += 1) {
      const turn = (step * Math.PI) / 12;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * halfSize.x * Math.cos(turn) - sz * halfSize.z * Math.sin(turn);
        const deep = sx * halfSize.x * Math.sin(turn) + sz * halfSize.z * Math.cos(turn);
        const y = sy * halfSize.y * Math.cos(pitch) - deep * Math.sin(pitch);
        const z = sy * halfSize.y * Math.sin(pitch) + deep * Math.cos(pitch);
        distance = Math.max(distance, z + Math.abs(x) / tanX, z + Math.abs(y) / tanY);
      }
    }
    fits.set(`${pitch}:${camera.aspect}`, distance);
    return distance;
  }

  let frame = 0;
  let view: MarketTurntableView | null = null;

  function draw() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!view) return;
    const yaw = (view.yaw * Math.PI) / 180;
    const pitch = (view.pitch * Math.PI) / 180;
    const toCamera = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const distance = fitDistance(pitch) * (106 / view.zoom);
    camera.position.copy(center).addScaledVector(toCamera, distance);
    camera.lookAt(center);

    // 빛은 카메라를 따라 돌아, 어느 쪽에서 보아도 고른 느낌이 이어진다.
    const [x, y, z] = LIGHT_FROM[view.light];
    key.position.set(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), yaw).multiplyScalar(radius * 4).add(center);
    const base = surroundings ? 0.35 : 1;
    ambient.intensity = (view.light === "front" ? 2.1 : 0.9) * base;
    key.intensity = (view.light === "front" ? 3.2 : 4.6) * (surroundings ? 0.7 : 1);
    scene.environmentIntensity = view.light === "front" ? 0.9 : 0.4;


    for (const part of parts) {
      part.mesh.visible = !(view.cutaway && part.outward && part.outward.dot(toCamera) > 0.12);
      const lined = view.mode !== "solid" && drawEdges;
      if (lined) edgesOf(part).material = view.mode === "wireframe" ? wire : ink;
      if (part.edges) part.edges.visible = lined;
      part.mesh.material = view.mode === "solid" ? part.original
        : view.mode === "toon-line" ? paper : drawEdges ? ghost : mesh;
    }
    renderer.render(scene, camera);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // 크기를 바꾸면 그림이 지워지므로 같은 순간에 다시 그린다.
    draw();
  }

  resize();
  return {
    setView(next) { view = next; schedule(); },
    resize,
    dispose() {
      if (frame) cancelAnimationFrame(frame);
      for (const part of parts) {
        (part.mesh.geometry as BufferGeometry).dispose();
        part.edges?.geometry.dispose();
        disposeMaterial(part.original);
      }
      for (const item of [ramp, ink, wire, paper, ghost, mesh]) item.dispose();
      surroundings?.dispose();
      renderer.dispose();
    },
  };
}
