import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { Box2, Mesh, Texture, Triangle, Vector2, Vector3, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { prepareStudioVrmUnderSkirt } from "./studio-vrm-under-skirt";

/** 텍스처 한 변. 자체 제작 캐릭터가 쓰는 크기다. 골반이 작게 펼쳐져 있어 한 점이 3mm쯤이다. */
const SIZE = 1024;

/** 칠한 자리만 기억하는 캔버스. 겹친 도형은 실제 캔버스처럼 도는 방향의 합으로 채우고, 선은 굵기만큼 두른다. */
class PaintedCanvas {
  readonly cells = new Map<number, string>();
  width = 0;
  height = 0;
  base: unknown = null;
  fillStyle = "";
  strokeStyle = "";
  lineWidth = 1;
  private paths: Vector2[][] = [];

  getContext() { return this; }
  drawImage(image: unknown) { this.base = image; }
  fillRect() { this.base = this.fillStyle; }
  beginPath() { this.paths = []; }
  moveTo(x: number, y: number) { this.paths.push([new Vector2(x, y)]); }
  lineTo(x: number, y: number) { this.paths.at(-1)!.push(new Vector2(x, y)); }
  closePath() {}

  private near(points: readonly Vector2[], margin: number, visit: (center: Vector2, cell: number) => void) {
    const { min, max } = new Box2().setFromPoints([...points]).expandByScalar(margin);
    for (let y = Math.max(0, Math.floor(min.y)); y < Math.min(this.height, max.y); y += 1) {
      for (let x = Math.max(0, Math.floor(min.x)); x < Math.min(this.width, max.x); x += 1) visit(new Vector2(x + 0.5, y + 0.5), y * this.width + x);
    }
  }

  fill() {
    const turns = new Map<number, number>();
    for (const path of this.paths) this.near(path, 0, ({ x, y }, cell) => {
      const turn = path.reduce((sum, from, i) => {
        const to = path[(i + 1) % path.length]!;
        const side = (to.x - from.x) * (y - from.y) - (x - from.x) * (to.y - from.y);
        if (from.y <= y) return sum + Number(to.y > y && side > 0);
        return sum - Number(to.y <= y && side < 0);
      }, 0);
      if (turn) turns.set(cell, (turns.get(cell) ?? 0) + turn);
    });
    for (const [cell, turn] of turns) if (turn) this.cells.set(cell, this.fillStyle);
  }

  stroke() {
    for (const path of this.paths) path.slice(1).forEach((to, i) => {
      const from = path[i]!;
      const line = to.clone().sub(from);
      this.near([from, to], this.lineWidth / 2, (center, cell) => {
        const along = line.lengthSq() ? center.clone().sub(from).dot(line) / line.lengthSq() : 0;
        if (along >= 0 && along <= 1 && center.distanceTo(from.clone().addScaledVector(line, along)) <= this.lineWidth / 2) this.cells.set(cell, this.strokeStyle);
      });
    });
  }

  at(u: number, v: number) { return this.cells.get(Math.floor(v * this.height) * this.width + Math.floor(u * this.width)); }
}

beforeEach(() => {
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("document", { createElement: () => new PaintedCanvas() });
});
afterEach(() => { vi.unstubAllGlobals(); });

const read = (file: string) => Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`));
const hashOf = (file: string) => `sha256:${createHash("sha256").update(read(file)).digest("hex")}`;

/** 같은 그림을 쓰는 텍스처는 브라우저에서처럼 그림 하나를 나눠 쓴다. */
function installTestPictures(loader: GLTFLoader) {
  loader.register((parser) => {
    const pictures = new Map<number, Texture>();
    return {
      name: "pictures",
      loadTexture: async (index: number) => {
        const { source = index } = parser.json.textures[index] as { source?: number };
        const texture = pictures.get(source) ?? new Texture({ width: SIZE, height: SIZE, close: vi.fn() });
        pictures.set(source, texture);
        return texture.clone();
      },
    };
  });
}

async function load(file: string, loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser))) {
  installTestPictures(loader);
  return (await loader.parseAsync(read(file).buffer, "")).scene;
}

type Painted = Material & Record<"map" | "shadeMultiplyTexture" | "matcapTexture" | "rimMultiplyTexture", Texture | null | undefined>;
function meshes(root: Object3D) {
  const found: { mesh: Mesh; materials: Painted[] }[] = [];
  root.traverse((object) => { if (object instanceof Mesh) found.push({ mesh: object, materials: [object.material].flat() as Painted[] }); });
  return found;
}
const skinOf = (root: Object3D, skin: string) => meshes(root).filter(({ materials }) => materials[0]!.name === skin);
function materialOf(root: Object3D, skin: string) {
  const material = skinOf(root, skin)[0]?.materials[0];
  if (!material?.map) throw new Error(`시험할 살갗을 찾지 못했습니다 (${skin}).`);
  return material as Painted & { map: Texture };
}
const canvasOf = (texture: Texture | null | undefined) => texture?.source.data as unknown as PaintedCanvas;

/** 살갗 위의 점을 고르게 뽑아, 원본 자세에서의 높이와 거기에 입힌 천을 견준다. 칠하는 코드와 따로 잰다. */
function sample(root: Object3D, skin: string, canvas: PaintedCanvas, visit: (height: number, reach: number, cloth: string | undefined) => void) {
  const [a, b, c, point] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (const { mesh: { geometry: { attributes: { position, uv }, index } } } of skinOf(root, skin)) {
    for (let i = 0; i < index!.count; i += 3) {
      const corners = [0, 1, 2].map((corner) => index!.getX(i + corner));
      [a, b, c].forEach((target, corner) => target.fromBufferAttribute(position!, corners[corner]!));
      if (new Triangle(a, b, c).getArea() < 1e-7) continue;
      for (const weights of [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) {
        const sum = weights.reduce((total, weight) => total + weight);
        const mix = (of: (vertex: number) => number) => corners.reduce((total, vertex, corner) => total + of(vertex) * weights[corner]! / sum, 0);
        point.set(mix((vertex) => position!.getX(vertex)), mix((vertex) => position!.getY(vertex)), 0);
        visit(point.y, Math.abs(point.x), canvas.at(mix((vertex) => uv!.getX(vertex)), mix((vertex) => uv!.getY(vertex))));
      }
    }
  }
}

describe("치마 속 속바지", () => {
  it.each([
    ["Sendagaya_Shibu.vrm", "F00_001_01_Body_00_SKIN", 0.87, 0.353, 0.3],
    ["Sendagaya_Shino.vrm", "F00_001_01_Body_00_SKIN", 0.87, 0.353, 0.3],
    ["Darkness_Shibu.vrm", "F00_002_02_Body_00_SKIN", 0.904, 0.353, 0.45],
    ["Vivi.vrm", "F00_002_02_Body_00_SKIN", 0.743, 0.298, 0.35],
    ["Victoria_Rubin.vrm", "F00_002_02_Body_00_SKIN", 0.97, 0.386, 0.4],
    ["toonstudio-hero-v1/academy-female-blazer.vrm", "ts_skin_body", 0.78, 0.361, 0.45],
    ["toonstudio-hero-v1/romance-female.vrm", "ts_skin_body", 0.843, 0.389, 0.45],
    ["toonstudio-hero-v1/rofan-empress.vrm", "ts_skin_body", 0.843, 0.389, 0.45],
  ])("%s는 속옷이 그려진 골반부터 허벅지 위쪽까지 빈틈없이 덮고, 그 밖의 살갗은 그대로 둔다", async (file, skin, groin, thigh, shown) => {
    const root = await load(file);
    const material = materialOf(root, skin);
    const picture = material.map.source.data as { close: () => void };
    const others = meshes(root).flatMap(({ materials: all }) => all).filter(({ name, map }) => !name.startsWith(skin) && map).map(({ map }) => ({ map: map!, data: map!.source.data as unknown }));

    expect(prepareStudioVrmUnderSkirt(root, { contentHash: hashOf(file) })).toBe(true);

    const canvas = canvasOf(material.map);
    expect(canvas).toBeInstanceOf(PaintedCanvas);
    expect(canvas.base).toBe(picture);
    expect(picture.close).toHaveBeenCalledOnce();
    expect(material.map.version).toBeGreaterThan(0);
    if (material.shadeMultiplyTexture) expect(canvasOf(material.shadeMultiplyTexture)).toBe(canvas);
    for (const { map, data } of others) expect(map.source.data).toBe(data);

    const cloths = new Set<string>();
    const [bare, spilled]: number[][] = [[], []];
    sample(root, skin, canvas, (height, reach, cloth) => {
      const depth = (groin - height) / thigh;
      if (cloth) cloths.add(cloth);
      // 속옷은 고관절에서 위아래로 허벅지 길이의 1/4 안에 그려져 있다.
      if (!cloth && reach < 0.3 && Math.abs(depth) < 0.25) bare!.push(depth);
      // 서 있을 때 치마 밑으로 보이기 시작하는 깊이에 닿으면 속바지가 삐져나온다.
      if (cloth && (reach > 0.3 || depth < -0.38 || depth > shown)) spilled!.push(depth);
    });
    expect(bare).toEqual([]);
    expect(spilled).toEqual([]);
    expect(cloths.size).toBe(1);
    // 어느 색이든 살갗이나 흰 속옷으로 보이지 않을 만큼 어둡다.
    for (const channel of [...cloths][0]!.match(/[0-9a-f]{2}/gu)!) expect(Number.parseInt(channel, 16)).toBeLessThan(128);
  });

  it("피부 광택은 속바지 자리에서만 꺼진다", async () => {
    const root = await load("Sendagaya_Shibu.vrm");
    expect(prepareStudioVrmUnderSkirt(root, { bundledUrl: "/vrm/Sendagaya_Shibu.vrm" })).toBe(true);
    const { map, matcapTexture, rimMultiplyTexture: matte } = materialOf(root, "F00_001_01_Body_00_SKIN");
    expect(matcapTexture).toBeInstanceOf(Texture);
    expect(canvasOf(matte).base).toBe("#fff");
    expect([matte?.flipY, matte?.wrapS, matte?.channel, matte?.colorSpace]).toEqual([map.flipY, map.wrapS, map.channel, map.colorSpace]);
    const [on, off] = [new Set<string | undefined>(), new Set<string | undefined>()];
    sample(root, "F00_001_01_Body_00_SKIN", canvasOf(matte), (height, reach, cloth) => {
      if (reach < 0.3 && height > 0.79 && height < 0.95) off.add(cloth);
      if (height < 0.75 || height > 1) on.add(cloth);
    });
    expect([...off]).toEqual(["#000"]);
    expect([...on]).toEqual([undefined]);
    for (const { materials } of meshes(root)) for (const { name, rimMultiplyTexture } of materials) if (!name.startsWith("F00_001_01_Body_00_SKIN")) expect(rimMultiplyTexture ?? null, name).toBeNull();
  });

  it("작업실과 배경 3D가 같은 속바지를 입힌다", async () => {
    const file = "toonstudio-hero-v1/romance-female.vrm";
    const [studio, stage] = [await load(file), await load(file, await createStudioBg3dGltfLoader({ verifiedSha256: hashOf(file) }))];
    prepareStudioVrmPortraitSurface(studio, { bundledUrl: `/vrm/${file}` });
    const cells = [studio, stage].map((root) => [...canvasOf(materialOf(root, "ts_skin_body").map).cells]);
    expect(cells[0]!.length).toBeGreaterThan(1000);
    expect(cells[1]).toEqual(cells[0]);
  });

  it("보관함의 blob 주소로 연 비비도 배포본과 같은 자리에 같은 색을 칠한다", async () => {
    const file = "Vivi.vrm";
    const skin = "F00_002_02_Body_00_SKIN";
    const original = await load(file);
    expect(prepareStudioVrmUnderSkirt(original, { bundledUrl: `/vrm/${file}` })).toBe(true);
    const expected = canvasOf(materialOf(original, skin).map);
    if (typeof ProgressEvent === "undefined") vi.stubGlobal("ProgressEvent", Event);
    const parse = GLTFLoader.prototype.parseAsync;
    const spy = vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementation(function (this: GLTFLoader, data, path) {
      installTestPictures(this);
      return parse.call(this, data, path);
    });
    const url = URL.createObjectURL(new Blob([read(file)]));
    try {
      const vrm = await loadStudioVrmAsset(url);
      try {
        const attached = canvasOf(materialOf(vrm.scene, skin).map);
        expect(attached).toBeInstanceOf(PaintedCanvas);
        expect(attached.cells).toEqual(expected.cells);
      } finally { disposeStudioVrmAsset(vrm); }
    } finally {
      URL.revokeObjectURL(url);
      spy.mockRestore();
    }
  });

  it("문서가 없는 작업자에서도 캔버스가 있으면 피부를 보정하고 없으면 그대로 둔다", async () => {
    const root = await load("Sendagaya_Shino.vrm");
    const source = { bundledUrl: "/vrm/Sendagaya_Shino.vrm" };
    const { map } = materialOf(root, "F00_001_01_Body_00_SKIN");
    const picture = map.source.data;
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(prepareStudioVrmUnderSkirt(root, source)).toBe(false);
    expect(map.source.data).toBe(picture);
    vi.stubGlobal("OffscreenCanvas", PaintedCanvas);
    expect(prepareStudioVrmUnderSkirt(root, source)).toBe(true);
    expect(canvasOf(map).cells.size).toBeGreaterThan(1000);
  });

  it.each(["sample.vrm", "Vita.vrm", "AliciaSolid.vrm"])("%s는 이미 어두운 반바지가 그려져 있어 손대지 않는다", async (file) => {
    const root = await load(file);
    const before = meshes(root).flatMap(({ materials }) => materials.map(({ map }) => map?.source.data as unknown));
    expect(prepareStudioVrmUnderSkirt(root, { bundledUrl: `/vrm/${file}` })).toBe(false);
    expect(meshes(root).flatMap(({ materials }) => materials.map(({ map }) => map?.source.data as unknown))).toEqual(before);
  });

  it("다른 파일이거나 그림을 읽지 못하면 원래 그림을 그대로 쓴다", async () => {
    const file = "Vivi.vrm";
    const root = await load(file);
    const skin = materialOf(root, "F00_002_02_Body_00_SKIN");
    const data = skin.map.source.data as unknown;
    for (const source of [{ bundledUrl: `https://example.org/vrm/${file}` }, { bundledUrl: "blob:my-character" }, { contentHash: `sha256:${"0".repeat(64)}` }]) {
      expect(prepareStudioVrmUnderSkirt(root, source)).toBe(false);
    }
    vi.stubGlobal("document", { createElement: () => Object.assign(new PaintedCanvas(), { getContext: () => null }) });
    expect(prepareStudioVrmUnderSkirt(root, { bundledUrl: `/vrm/${file}` })).toBe(false);
    expect(skin.map.source.data).toBe(data);
    expect(skin.rimMultiplyTexture ?? null).toBeNull();
    skin.map.source.data = null;
    expect(prepareStudioVrmUnderSkirt(root, { bundledUrl: `/vrm/${file}` })).toBe(false);
  });
});
