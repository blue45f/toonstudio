/**
 * 다리를 들어 천이 접혀도 옷에 검은 덩어리가 보이지 않는지, 실제 캐릭터를 앞에서 보며 확인한다.
 * 화면처럼 카메라에 가장 가까운 면을 찾아, 천이 아니라 부푼 외곽선 껍질이 먼저 보이는 자리를 센다.
 */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { BackSide, Color, DoubleSide, FrontSide, MathUtils, Matrix4, SkinnedMesh, Vector3, type Material } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { prepareStudioVrmGarmentSides } from "./studio-vrm-garment-sides";
import { applyPoseToVrm, applyVrmCustomColors, applyVrmMaterialFx, DEFAULT_VRM_MATERIAL_FX } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const POSES = [...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
/** 앱의 카메라. 가까운 면과 먼 면이 깊이 한 단위의 크기를 정한다. */
const CAMERA = { fov: 28, near: 0.1, far: 20, distance: 3.4 };
/** 치마 앞을 덮는 칸들. 한 칸은 8mm다. 정상적인 외곽선은 2mm라 거의 걸리지 않고, 덩어리는 여러 칸에 걸린다. */
const STEP = 0.008;
const COLUMNS = 60;
const ROWS = 100;

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const isOutline = (material: Material) => "isOutline" in material && material.isOutline === true;
const parts = (prefix: string) => {
  const found: { mesh: SkinnedMesh; cloth: Material[]; outlines: Material[] }[] = [];
  vrm.scene.traverse((mesh) => {
    if (!(mesh instanceof SkinnedMesh) || !mesh.name.startsWith(prefix)) return;
    const materials: Material[] = [mesh.material].flat();
    found.push({ mesh, cloth: materials.filter((material) => !isOutline(material)), outlines: materials.filter(isOutline) });
  });
  return found;
};
const load = async (file: string) => {
  vrm = await loadBundledCharacter(file);
  prepareStudioVrmPortraitSurface(vrm.scene, { bundledUrl: `/vrm/${file}` });
};
/** 지금 자세로 놓인 정점과 바깥 방향. */
const posed = (mesh: SkinnedMesh) => {
  mesh.skeleton.update();
  const { attributes: { position, normal, skinIndex, skinWeight } } = mesh.geometry;
  const bone = new Matrix4();
  return Array.from({ length: position!.count }, (_, i) => {
    const out = new Vector3();
    for (let k = 0; k < 4; k += 1) {
      bone.fromArray(mesh.skeleton.boneMatrices!, skinIndex!.getComponent(i, k) * 16).multiply(mesh.bindMatrix);
      out.addScaledVector(new Vector3().fromBufferAttribute(normal!, i).transformDirection(bone), skinWeight!.getComponent(i, k));
    }
    return { at: mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld), out: out.transformDirection(mesh.matrixWorld) };
  });
};
/** 화면을 칸으로 나눠, 칸마다 그려지는 면까지의 거리를 가장 가까운 것으로 적는다. */
const nearest = (eye: Vector3, shapes: readonly { points: readonly Vector3[]; index: ArrayLike<number>; side: Material["side"]; push: number }[]) => {
  const cells = new Float32Array(COLUMNS * ROWS).fill(Infinity);
  for (const { points, index, side, push } of shapes) {
    const seen = points.map(({ x, y, z }) => ({ x: (x - eye.x) / (eye.z - z) * CAMERA.distance / STEP + COLUMNS / 2, y: (y - eye.y) / (eye.z - z) * CAMERA.distance / STEP + ROWS * 0.875, near: 1 / (eye.z - z) }));
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [seen[index[i]!]!, seen[index[i + 1]!]!, seen[index[i + 2]!]!];
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (!area || side !== DoubleSide && (area > 0) !== (side === FrontSide)) continue;
      for (let row = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))); row <= Math.min(ROWS - 1, Math.max(a.y, b.y, c.y)); row += 1) {
        for (let column = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))); column <= Math.min(COLUMNS - 1, Math.max(a.x, b.x, c.x)); column += 1) {
          const u = ((b.x - column) * (c.y - row) - (c.x - column) * (b.y - row)) / area;
          const v = ((c.x - column) * (a.y - row) - (a.x - column) * (c.y - row)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const distance = 1 / (a.near * u + b.near * v + c.near * (1 - u - v)) + push;
          const cell = row * COLUMNS + column;
          if (distance < cells[cell]!) cells[cell] = distance;
        }
      }
    }
  }
  return cells;
};
/** 앞에서 볼 때 치마의 천이 있는데도 부푼 외곽선 껍질이 먼저 보이는 칸의 수. */
const blackSpots = (id: string) => {
  const pose = POSES.find((preset) => preset.id === id)!;
  applyPoseToVrm(vrm, retargetStudioVrmPresetPose(vrm, pose.bones), 0);
  vrm.scene.updateMatrixWorld(true);
  const eye = vrm.humanoid.getRawBoneNode("hips")!.getWorldPosition(new Vector3());
  eye.z += CAMERA.distance;
  const swell = CAMERA.distance * Math.tan(MathUtils.degToRad(CAMERA.fov / 2));
  const unit = CAMERA.distance ** 2 * (1 / CAMERA.near - 1 / CAMERA.far) / 2 ** 24;
  const skirts = parts("TS_HeroGar_").filter(({ mesh }) => mesh.name.includes("skirt")).map(({ mesh, cloth: [cloth], outlines: [outline] }) => {
    const points = posed(mesh);
    const index = mesh.geometry.index!.array;
    const width = "outlineWidthFactor" in outline! ? Number(outline.outlineWidthFactor) * swell : Number.NaN;
    return {
      cloth: { points: points.map(({ at }) => at), index, side: cloth!.side, push: 0 },
      outline: { points: points.map(({ at, out }) => at.clone().addScaledVector(out, width)), index, side: outline!.side, push: outline!.polygonOffset ? outline!.polygonOffsetUnits * unit : 0 },
    };
  });
  const drawn = nearest(eye, skirts.map(({ cloth }) => cloth));
  const there = nearest(eye, skirts.map(({ cloth }) => ({ ...cloth, side: DoubleSide })));
  const outline = nearest(eye, skirts.map((skirt) => skirt.outline));
  return outline.reduce((count, distance, cell) => count + Number(Number.isFinite(there[cell]) && distance < drawn[cell]!), 0);
};

describe("직접 만든 캐릭터의 옷", () => {
  it.each([
    ["toonstudio-hero-v1/romance-female.vrm", ["xp_kick", "xp_propose_kneel", "xp_balance"]],
    ["toonstudio-hero-v1/rofan-empress.vrm", ["xp_kick", "xp_jump_joy", "xp_meditate"]],
  ] as const)("%s의 치마는 다리를 들어도 검은 덩어리가 보이지 않는다", async (file, poses) => {
    await load(file);
    // 정상적인 윤곽선은 많아야 50칸쯤 걸린다. 한쪽 면만 그리면 서연은 86~237칸, 아리아는 900칸이 넘는다.
    for (const id of ["ni_calm_front", ...poses]) expect(blackSpots(id), id).toBeLessThan(60);
  });

  it.each([
    "toonstudio-hero-v1/romance-female.vrm", "toonstudio-hero-v1/rofan-empress.vrm",
    "toonstudio-hero-v1/academy-female-blazer.vrm", "toonstudio-hero-v1/romance-male.vrm",
  ])("%s의 천은 양면으로 그리고, 외곽선 · 살갗 · 머리카락은 그대로 둔다", async (file) => {
    await load(file);
    const garments = parts("TS_HeroGar_");
    expect(garments.length).toBeGreaterThan(5);
    for (const { mesh, cloth, outlines } of garments) {
      expect(cloth.map(({ side }) => side), mesh.name).toEqual(cloth.map(() => DoubleSide));
      // 그림자는 한쪽 면일 때와 같게 뒷면으로 찍는다.
      expect(cloth.map(({ shadowSide }) => shadowSide), mesh.name).toEqual(cloth.map(() => BackSide));
      expect(outlines.map(({ side }) => side), mesh.name).toEqual(outlines.map(() => BackSide));
      expect(outlines.map(({ polygonOffset }) => polygonOffset), mesh.name).toEqual(outlines.map(() => mesh.name.includes("skirt")));
    }
    for (const { mesh, cloth, outlines } of [...parts("TS_Body"), ...parts("TS_Head"), ...parts("TS_HeroHair")]) {
      expect(cloth.map(({ side }) => side), mesh.name).toEqual(cloth.map(() => FrontSide));
      expect(outlines.map(({ polygonOffset }) => polygonOffset), mesh.name).toEqual(outlines.map(() => false));
    }
  });
});

describe("제복 안쪽과 운동화의 깊이", () => {
  it.each(["academy-male", "rofan-duke"])("%s 원본의 피부·셔츠 몸판과 운동화 선만 뒤로 보낸다", async id => {
    const file = "toonstudio-hero-v1/" + id + ".vrm";
    vrm = await loadBundledCharacter(file);
    const original = parts("TS_").map(({ mesh, cloth, outlines }) => ({ mesh, material: mesh.material, cloth, outlines }));
    const colors = original.flatMap(({ cloth }) => cloth.flatMap(mat =>
      "color" in mat && mat.color instanceof Color ? [{ color: mat.color, initial: mat.color.clone() }] : [],
    ));
    const source = { bundledUrl: "/vrm/" + file };
    prepareStudioVrmGarmentSides(vrm.scene, source);
    const verify = () => {
      const affected: string[] = [];
      for (const { mesh, material, cloth, outlines } of original) {
        expect(mesh.material, mesh.name).toBe(material);
        const inner = ["TS_Body", "TS_HeroGar_dress-shirt_main"].includes(mesh.name);
        const shoe = ["TS_HeroGar_sneakers_sole", "TS_HeroGar_sneakers_main"].includes(mesh.name);
        for (const mat of [...cloth, ...outlines]) {
          const shouldOffset = inner || (shoe && isOutline(mat));
          expect(mat.polygonOffset, mesh.name).toBe(shouldOffset);
          expect(mat.polygonOffsetFactor, mesh.name).toBe(inner ? 0.75 : shouldOffset ? 1.5 : 0);
          expect(mat.polygonOffsetUnits, mesh.name).toBe(0);
          if (shouldOffset) affected.push(mesh.name);
        }
        if (mesh.name === "TS_Body" || mesh.name.startsWith("TS_HeroHair") || mesh.name.startsWith("TS_Eye")) {
          for (const mat of cloth) expect(mat.side).toBe(FrontSide);
        }
      }
      expect(affected).toHaveLength(id === "academy-male" ? 6 : 4);
    };
    verify();
    applyVrmCustomColors(vrm, { body: "#cf9477", tops: "#229977", hair: "#332211" });
    expect(colors.some(({ color, initial }) => !color.equals(initial))).toBe(true);
    applyVrmMaterialFx(vrm, { ...DEFAULT_VRM_MATERIAL_FX, outlineColor: "#122233" });
    verify();
    applyVrmCustomColors(vrm, {});
    applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
    for (const { color, initial } of colors) expect(color.equals(initial)).toBe(true);
    verify();
    prepareStudioVrmGarmentSides(vrm.scene, source);
    verify();
  });

  it("사용자 첨부·다른 캐릭터·공유 재질과 직접 설정한 깊이는 유지한다", async () => {
    const file = "toonstudio-hero-v1/academy-male.vrm";
    vrm = await loadBundledCharacter(file);
    const [body] = parts("TS_Body"), [lining] = parts("TS_HeroGar_dress-shirt_main"), [eye] = parts("TS_Eye");
    if (!body || !lining || !eye) throw new Error("바디·셔츠·눈이 필요합니다.");
    for (const bundledUrl of ["blob:made-by-user", "/vrm/toonstudio-hero-v1/romance-male.vrm"]) {
      prepareStudioVrmGarmentSides(vrm.scene, { bundledUrl });
      expect([...body.cloth, ...body.outlines, ...lining.cloth, ...lining.outlines].some(m => m.polygonOffset)).toBe(false);
    }
    const original = eye.mesh.material;
    eye.mesh.material = body.mesh.material;
    for (const mat of lining.cloth) {
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -0.25;
      mat.polygonOffsetUnits = 7;
    }
    try {
      prepareStudioVrmGarmentSides(vrm.scene, { bundledUrl: "/vrm/" + file });
      for (const mat of [...body.cloth, ...body.outlines]) expect(mat.polygonOffset).toBe(false);
      for (const mat of lining.cloth) {
        expect(mat.polygonOffsetFactor).toBe(-0.25);
        expect(mat.polygonOffsetUnits).toBe(7);
      }
    } finally {
      eye.mesh.material = original;
    }
  });
});
