import { createHash } from "node:crypto";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "../bg3d/studio-bg3d-glb-validation";
import { createStudioBg3dImportedInstances, studioBg3dUniqueImportIndexes } from "../bg3d/studio-bg3d-import-placement";
import { STUDIO_BG3D_GLB_PREFLIGHT_PROFILE_BUDGETS } from "../bg3d/studio-bg3d-native-sidecar-batch-bridge";
import { createStudioBg3dModelSelection } from "../bg3d/studio-bg3d-model-selection";
import { offsetIncomingStageFigures } from "../bg3d/studio-stage-actor-spawner";
import { studioMannequinReferenceSignature } from "./perspective/studio-mannequin-reference-bundle";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { createStudioMannequinRestPose, type StudioMannequinPose } from "./studio-mannequin-poses";
import { createStudioMannequinSceneFigure } from "./studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette,
  createStudioMannequinToonGradientTexture,
  disposeStudioMannequinMaterialPalette,
} from "./studio-mannequin-scene-materials";
import { posedStageFigures } from "./studio-mannequin-stage-handoff";
import { captureDrawingFigure, readDrawingFigure } from "./studio-mannequin-stage-descriptor";
import { buildMannequinStageModel } from "./studio-mannequin-stage-model";

const mobileBudget = STUDIO_BG3D_GLB_PREFLIGHT_PROFILE_BUDGETS["mobile-hero"];

function sha256(bytes: ArrayBufferLike) {
  return createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
}

function createFigure(id: "lead" | "partner") {
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const selected = new THREE.MeshBasicMaterial({ color: 0xff00ff });
  const handle = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const handleGeometry = new THREE.SphereGeometry();
  const outline = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
  const figure = createStudioMannequinSceneFigure({
    id,
    spec: buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS),
    pose: createStudioMannequinRestPose(),
    materials: { palette: () => palette, selected, handle, handleGeometry, outline, outlineVisible: () => true },
  });
  const resources: { dispose(): void }[] = [figure, gradient, selected, handle, handleGeometry, outline];
  return {
    figure, palette, selected,
    async capture(includeHelpers = false) {
      figure.root.updateMatrixWorld(true);
      const expected = new THREE.Box3();
      for (const mesh of figure.bodyMeshes()) expected.expandByObject(mesh, true);
      const helpers: THREE.Mesh[] = [];
      if (includeHelpers) {
        figure.root.traverse((object) => {
          if (object instanceof THREE.Mesh && object.renderOrder !== 0) helpers.push(object);
        });
        expect(helpers.length).toBeGreaterThan(0);
      }
      const result = await buildMannequinStageModel([...figure.bodyMeshes(), ...helpers], palette, captureDrawingFigure(figure));
      const { scene } = await new GLTFLoader().parseAsync(result.bytes, "");
      expect(scene.children).toHaveLength(1);
      const mesh = scene.children[0];
      if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
        throw new Error("단일 재질의 데생 인형을 읽을 수 없습니다.");
      }
      const geometry: THREE.BufferGeometry = mesh.geometry;
      resources.push(geometry, mesh.material);
      const bounds = new THREE.Box3().setFromObject(scene, true);
      expect(bounds.min.toArray()).toEqual(geometry.boundingBox?.min.toArray());
      expect(bounds.max.toArray()).toEqual(geometry.boundingBox?.max.toArray());
      expect(bounds.getCenter(new THREE.Vector3()).setY(bounds.min.y).toArray()).toEqual([0, 0, 0]);
      expect(result.min).toEqual(expected.min.toArray().map(Math.fround));
      expect(result.max).toEqual(expected.max.toArray().map(Math.fround));
      const world = new THREE.Box3(new THREE.Vector3(...result.min), new THREE.Vector3(...result.max));
      const origin = world.getCenter(new THREE.Vector3()).setY(world.min.y);
      expect(mesh.userData).toMatchObject({ studioMannequinFigureId: id, studioMannequinPoseOrigin: origin.toArray() });
      bounds.translate(origin);
      expect(bounds.min.distanceTo(expected.min)).toBeLessThan(1e-6);
      expect(bounds.max.distanceTo(expected.max)).toBeLessThan(1e-6);
      return { ...result, geometry, origin, scene };
    },
    dispose() {
      for (const resource of resources) resource.dispose();
      disposeStudioMannequinMaterialPalette(palette);
    },
  };
}

function expectPosedTorso(source: THREE.SkinnedMesh, target: THREE.BufferGeometry, origin: THREE.Vector3) {
  const position = source.geometry.getAttribute("position");
  const point = new THREE.Vector3();
  const rest = new THREE.Vector3();
  let index = -1;
  for (let i = 0; i < position.count; i++) {
    source.getVertexPosition(i, point);
    if (point.distanceTo(rest.fromBufferAttribute(position, i)) > 0.04) {
      index = i;
      break;
    }
  }
  expect(index).toBeGreaterThanOrEqual(0);
  point.applyMatrix4(source.matrixWorld);
  // 같은 뼈로 변형한 두 점의 차이에서 평행 이동을 제거해 법선 방향을 독립적으로 검산한다.
  const normal = new THREE.Vector3().fromBufferAttribute(source.geometry.getAttribute("normal"), index);
  source.applyBoneTransform(index, normal)
    .sub(source.applyBoneTransform(index, new THREE.Vector3()))
    .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(source.matrixWorld));
  const output = target.getAttribute("position");
  for (let i = 0; i < output.count; i++) {
    if (rest.fromBufferAttribute(output, i).add(origin).distanceTo(point) >= 1e-6) continue;
    expect(rest.fromBufferAttribute(target.getAttribute("normal"), i).distanceTo(normal)).toBeLessThan(1e-6);
    return;
  }
  throw new Error("구부린 몸통의 정점이 사라졌습니다.");
}

describe("데생 인형의 장면용 고정 모델", () => {
  it("두 팔을 굽혀도 실제 키·골반의 수평 중심·회전·손가락과 표정을 GLB에서 읽는다", async () => {
    const fixture = createFigure("partner");
    try {
      const { figure } = fixture;
      const pose: StudioMannequinPose = {
        pelvisOffset: [0.18, -0.1, -0.27],
        joints: { leftUpperArm: [0, 0, 0.6], head: [0.13, 0.24, 0.18] },
      };
      figure.applyPose(pose);
      figure.setPlacement([0.62, 0.25, -0.44], Math.PI / 2);
      figure.setEcorcheState({
        expression: "smile", leftSplayDeg: { middle: -8, little: 10 }, rightSplayDeg: { ring: 4 },
        fingerPose: { left: { index: [14, 21, 38] }, right: { little: [62, 49, 37] } },
      }, pose);
      const { scene, origin } = await fixture.capture();
      scene.scale.setScalar(0.5);
      const drawing = readDrawingFigure(scene);
      if (!drawing) throw new Error("직접 저장한 인형의 자세를 찾지 못했습니다.");
      expect(drawing).toMatchObject({
        id: "partner", expression: "smile", heightM: figure.spec().heightM,
        hands: { leftSplayDeg: { middle: -8, little: 10 }, rightSplayDeg: { ring: 4 },
          fingerPose: { left: { index: [14, 21, 38] }, right: { little: [62, 49, 37] } } },
      });
      expect(drawing.pose).toEqual(figure.readPose());
      expect(drawing.yawRad).toBeCloseTo(Math.PI / 2, 5);
      expect(drawing.floor[0] + origin.x).toBeCloseTo(0.62 - 0.27, 6);
      expect(drawing.floor[2] + origin.z).toBeCloseTo(-0.44 - 0.18, 6);
      expect(drawing.floor[1]).toBe(0);
      figure.applyPose(createStudioMannequinRestPose());
      expect(readDrawingFigure(scene)).toEqual(drawing);
    } finally {
      fixture.dispose();
    }
  });

  it("자세와 모양이 일치하지 않는 일반 GLB에는 인형 도구를 열지 않는다", async () => {
    const fixture = createFigure("lead");
    try {
      const { scene } = await fixture.capture();
      const [node] = scene.children;
      const drawing = readDrawingFigure(scene);
      if (!drawing) throw new Error("인형 원본을 읽지 못했습니다.");
      const { id, ...pose } = drawing;
      const copy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      copy.userData = { ...node.userData };
      try {
        expect(readDrawingFigure(new THREE.Group().add(copy))).toBeNull();
      } finally {
        copy.geometry.dispose();
        copy.material.dispose();
      }
      for (const override of [
        { heightM: -1 }, { yawRad: Number.NaN }, { expression: "unknown" },
        { floor: [0, 3, 0] }, { floor: [90, 0, 1] }, { pose: { ...pose.pose, joints: { neck: [0, 6, 0] } } },
        { pose: { ...pose.pose, joints: { other: [0, 0, 1] } } },
        { hands: {} }, { hands: { ...pose.hands, leftSplayDeg: { thumb: -110 } } },
      ]) {
        node.userData.studioDrawingPose = { ...pose, ...override };
        expect(readDrawingFigure(scene)).toBeNull();
      }
      node.userData.studioDrawingPose = pose;
      node.userData.studioMannequinFigureId = "invalid";
      expect(readDrawingFigure(scene)).toBeNull();
      node.userData.studioMannequinFigureId = id;
      expect(readDrawingFigure(scene)).toEqual(drawing);
      const stage = new THREE.Scene().add(scene);
      const selection = createStudioBg3dModelSelection(stage, scene, "drawing");
      try {
        selection.sync(false);
        const line = stage.getObjectByProperty("isLineSegments", true);
        if (!(line instanceof THREE.LineSegments)) throw new Error("인형을 선택할 수 없습니다.");
        const points = line.geometry.getAttribute("position");
        expect(points.count).toBe(8 * 3 * 2);
        for (let n = 0; n < points.count; n += 2) {
          const a = new THREE.Vector3().fromBufferAttribute(points, n);
          const b = new THREE.Vector3().fromBufferAttribute(points, n + 1);
          expect(a.distanceTo(b)).toBeLessThan(0.15);
        }
      } finally {
        selection.dispose();
      }
      scene.add(new THREE.Group());
      expect(readDrawingFigure(scene)).toBeNull();
    } finally {
      fixture.dispose();
    }
  });

  it("똑같은 두 배역을 따로 보관하고, 자리를 옮겨도 카메라와 각자의 회전축을 유지한다", async () => {
    const lead = createFigure("lead");
    const partner = createFigure("partner");
    try {
      const view = {
        position: [1, 2, 4], target: [0.34, 1, 0], fovDegrees: 35,
        sourceFrame: { projection: "perspective", aspect: 1.5, zoom: 1.2, nearClip: 0.01, up: [0, 1, 0] },
      } as const;
      lead.figure.setPlacement([0, 0.25, 0], 0);
      partner.figure.setPlacement([0, 0.25, 0], 0);
      const first = await lead.capture();
      const twin = await partner.capture();
      expect(sha256(first.geometry.getAttribute("position").array.buffer))
        .toBe(sha256(twin.geometry.getAttribute("position").array.buffer));
      const files = posedStageFigures([first, twin], view).figures.map(figure => figure.file);
      const records = [twin, first].map(({ bytes }) => ({ contentHash: "sha256:" + sha256(bytes) }));
      expect(records[0].contentHash).not.toBe(records[1].contentHash);
      await expect(studioBg3dUniqueImportIndexes(files, records, [], new AbortController().signal)).resolves.toEqual([1, 0]);
      await expect(buildMannequinStageModel(
        [...lead.figure.bodyMeshes(), ...partner.figure.bodyMeshes()], lead.palette, captureDrawingFigure(lead.figure),
      )).rejects.toThrow("한 명");

      partner.figure.setPlacement([0.68, 0.37, -0.25], 0);
      const moved = await partner.capture();
      const stage = posedStageFigures([first, moved], view);
      const floor = first.min[1];
      expect(stage.view).toEqual({ ...view, position: [1, 2 - floor, 4], target: [0.34, 1 - floor, 0] });
      const customModels = [first, moved].map(({ scene, origin }, index) => {
        const { center, height } = stage.figures[index];
        expect(center).toEqual([origin.x, origin.y - floor, origin.z]);
        scene.scale.setScalar(0.5);
        const [placed] = createStudioBg3dImportedInstances(
          files[index].name, index, [1, 1, 1], { root: scene, joints: [], normalizationScale: 0.5 }, undefined,
          { classification: "character", heightMeters: height, position: center },
        );
        expect(placed.position).toEqual(center);
        expect(placed.scale[0] * scene.scale.x).toBeCloseTo(1, 6);
        return placed;
      });
      const delta = new THREE.Vector3(...customModels[1].position).sub(new THREE.Vector3(...customModels[0].position));
      expect(delta.x).toBeCloseTo(0.68, 6);
      expect(delta.y).toBeCloseTo(0.12, 6);
      expect(delta.z).toBeCloseTo(-0.25, 6);
      const genericModelClassifications = new Map(customModels.map(model => [model.modelId, "character"]));
      expect(offsetIncomingStageFigures({ customModels, genericModelClassifications }, [[0, 0, 0]])).toBe(-0.68);
    } finally {
      lead.dispose();
      partner.dispose();
    }
  });

  it("고개를 돌려도 표정의 모든 정점을 실제 원목 색과 월드 좌표로 GLB에 고정한다", async () => {
    const fixture = createFigure("lead");
    try {
      const { figure, palette } = fixture;
      const pose: StudioMannequinPose = { pelvisOffset: [0, 0, 0], joints: { head: [0.1, 0.31, -0.1] } };
      figure.applyPose(pose);
      figure.setSelection("head");
      const camera = new THREE.PerspectiveCamera();
      const signature = () => studioMannequinReferenceSignature([figure], camera, "lead");
      const before = signature();
      const face = figure.bodyMeshes().find(mesh => mesh.name === "studio-mannequin-face");
      if (!face || !(palette.eye instanceof THREE.MeshStandardMaterial)) throw new Error("얼굴을 읽을 수 없습니다.");
      expect(face.material).toBe(palette.eye);
      expect(figure.setEcorcheState({ expression: "smile" }, pose)).toBe(false);
      expect(signature()).not.toBe(before);
      const { geometry, origin } = await fixture.capture();
      const source = face.geometry.getAttribute("position");
      const output = geometry.getAttribute("position");
      const eyeColor = palette.eye.color.getHex();
      const color = new THREE.Color();
      const point = new THREE.Vector3();
      const expected = new Set<string>();
      for (let i = 0; i < source.count; i++) {
        point.fromBufferAttribute(source, i).applyMatrix4(face.matrixWorld);
        expected.add(point.toArray().map((v, axis) => Math.fround(Math.fround(v) - origin.getComponent(axis))).join(","));
      }
      expect(expected.size).toBe(source.count);
      for (let i = 0; i < output.count; i++) {
        if (color.fromBufferAttribute(geometry.getAttribute("color"), i).getHex() !== eyeColor) continue;
        expected.delete(point.fromBufferAttribute(output, i).toArray().join(","));
      }
      expect(expected.size).toBe(0);
    } finally {
      fixture.dispose();
    }
  });

  it("기본 인형의 원래 색과 눈을 살리고 선택색·핸들·외곽선을 제외해 모바일에서 한 번에 그린다", async () => {
    const fixture = createFigure("lead");
    try {
      const { figure, selected, palette } = fixture;
      figure.setSelection("chest");
      figure.setHandlesVisible(true);
      const { bytes, geometry } = await fixture.capture(true);
      expect(figure.bodyMeshes().some(mesh => mesh.material === selected)).toBe(true);
      const verified = await validateStudioBg3dGlb(bytes, {
        profile: "mobile",
        budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
        declared: { byteSize: bytes.byteLength, sha256: sha256(bytes) },
        cumulative: { usedBytes: 0, maximumBytes: mobileBudget.maxFileBytes },
      });
      if (!verified.ok) throw new Error(verified.code);
      expect(verified.metrics).toMatchObject({ drawCalls: 1, materials: 1, textures: 0, skins: 0 });
      expect(verified.metrics.triangles).toBeLessThanOrEqual(mobileBudget.maxTriangles);
      expect(geometry.index?.array).toBeInstanceOf(Uint16Array);
      const color = new THREE.Color();
      const colors = new Set<number>();
      const direction = new THREE.Vector3();
      let maxError = 0;
      for (let i = 0; i < geometry.getAttribute("position").count; i++) {
        colors.add(color.fromBufferAttribute(geometry.getAttribute("color"), i).getHex());
        direction.fromBufferAttribute(geometry.getAttribute("normal"), i);
        maxError = Math.max(maxError, Math.abs(1 - direction.length()));
      }
      expect(maxError).toBeLessThan(1e-6);
      const expected = new Set([palette.body, palette.joint, palette.landmark, palette.eye].map(material => {
        if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error("목재 색상을 읽을 수 없습니다.");
        return material.color.getHex();
      }));
      expect(colors).toEqual(expected);
      await expect(buildMannequinStageModel([], palette, captureDrawingFigure(fixture.figure))).rejects.toThrow();
    } finally {
      fixture.dispose();
    }
  });

  it("큰 체형의 상대 인형도 원래 월드 좌표에 두고 몸통, 손가락 벌림과 굽힘을 각각 반영한다", async () => {
    const fixture = createFigure("partner");
    try {
      const { figure } = fixture;
      const pose: StudioMannequinPose = {
        pelvisOffset: [0, 0, 0],
        joints: { spine: [0.25, -0.08, 0.04], chest: [-0.14, 0.12, -0.07], leftUpperArm: [0, 0, 0.2] },
      };
      figure.rebuild(buildStudioMannequinSpec({
        ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
        heightCm: 200, headCount: 9, armLength: 1.2, legLength: 1.2, handScale: 1.3,
        faceWidth: 1.3, shoulderWidth: 1.3, build: 3, limbThickness: 1.35,
      }), pose);
      figure.setPlacement([0.31, 0.16, -1.25], 0.67);
      const initial = await fixture.capture();
      const torso = figure.bodyMeshes().find(mesh => mesh instanceof THREE.SkinnedMesh);
      if (!(torso instanceof THREE.SkinnedMesh)) throw new Error("몸통의 스키닝이 없습니다.");
      expectPosedTorso(torso, initial.geometry, initial.origin);
      const index = initial.geometry.index;
      if (!index) throw new Error("인형의 삼각형 인덱스가 없습니다.");
      expect(index.array).toBeInstanceOf(Uint32Array);
      expect(initial.bytes.byteLength).toBeLessThanOrEqual(mobileBudget.maxFileBytes);
      expect(index.count / 3).toBeLessThanOrEqual(mobileBudget.maxTriangles);
      figure.setEcorcheState({ leftSplayDeg: { index: 24, little: -20 } }, pose);
      const spread = await fixture.capture();
      expect(spread.min[2]).toBeLessThan(initial.min[2] - 0.02);
      figure.setEcorcheState({ fingerPose: { left: { index: [70, 64, 36] } } }, pose);
      const curled = await fixture.capture();
      expect(curled.max[0]).toBeGreaterThan(spread.max[0] + 0.01);
    } finally {
      fixture.dispose();
    }
  });
});
