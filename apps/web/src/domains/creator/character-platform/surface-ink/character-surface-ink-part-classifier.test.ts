import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import {
  classifyCharacterInkMeshPart,
  classifyCharacterSurfaceInkStroke,
  classifyCharacterSurfaceInkStrokeInScene,
  createCharacterInkPartContext,
} from "./character-surface-ink-part-classifier";
import { HEAD_A, createSyntheticInkHead, leftCreasePoints, syntheticInkStroke } from "./character-ink-head.test-fixture";

function named(name: string, material = "", parent?: Group): Mesh {
  const mesh = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial({ name: material }));
  mesh.name = name;
  parent?.add(mesh);
  return mesh;
}

describe("펜선 파츠 범위 판정 — 메시", () => {
  it("의상 · 소품 루트 이름, 헤어 표식, 재질 이름 순서로 메시를 가른다", () => {
    const wardrobe = new Group();
    wardrobe.name = "wardrobe:outer:blazer";
    const prop = new Group();
    prop.name = "prop:round-glasses";
    expect(classifyCharacterInkMeshPart(named("Sleeve", "", wardrobe))).toEqual({ kind: "garment", slot: "top" });
    expect(classifyCharacterInkMeshPart(named("Lens", "", prop))).toEqual({ kind: "accessory", instanceId: "prop:round-glasses" });
    const forgeHair = named("ForgeStrands");
    forgeHair.userData.toonstudioComponent = "hair";
    expect(classifyCharacterInkMeshPart(forgeHair)).toEqual({ kind: "hair" });
    expect(classifyCharacterInkMeshPart(named("Hair001", "N00_000_Hair_00_HAIR"))).toEqual({ kind: "hair" });
    expect(classifyCharacterInkMeshPart(named("Bottoms", "N00_002_01_Bottoms_01_CLOTH"))).toEqual({ kind: "garment", slot: "bottom" });
    expect(classifyCharacterInkMeshPart(named("Shoes", "N00_003_Shoes_01_CLOTH"))).toEqual({ kind: "garment", slot: "shoes" });
    expect(classifyCharacterInkMeshPart(named("Face", "N00_000_00_Face_00_SKIN"))).toEqual({ kind: "head" });
    expect(classifyCharacterInkMeshPart(named("Body", "N00_000_00_Body_00_SKIN"))).toEqual({ kind: "skin" });
    expect(classifyCharacterInkMeshPart(named("Thing", "Material.001"))).toEqual({ kind: "unknown" });
  });

  it("한 메시에 재질로 나눈 얼굴(VRoid 형)은 삼각형마다 재질 이름으로 가른다", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(new Array(18).fill(0).map((_, index) => index * 0.01), 3));
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    geometry.addGroup(0, 3, 0);
    geometry.addGroup(3, 3, 1);
    const mesh = new Mesh(geometry, [new MeshBasicMaterial({ name: "N00_000_00_Face_00_SKIN" }), new MeshBasicMaterial({ name: "N00_000_00_FaceBrow_00_FACE" })]);
    mesh.name = "Face";
    expect(classifyCharacterInkMeshPart(mesh, 0)).toEqual({ kind: "head" });
    expect(classifyCharacterInkMeshPart(mesh, 1)).toEqual({ kind: "head", hint: "brows" });
    // 몸 메시의 옷 재질 삼각형은 의상이다.
    const body = new Mesh(geometry, [new MeshBasicMaterial({ name: "N00_000_00_Body_00_SKIN" }), new MeshBasicMaterial({ name: "N00_001_01_Tops_01_CLOTH" })]);
    body.name = "Body";
    expect(classifyCharacterInkMeshPart(body, 0)).toEqual({ kind: "skin" });
    expect(classifyCharacterInkMeshPart(body, 1)).toEqual({ kind: "garment", slot: "top" });
  });
});

describe("펜선 파츠 범위 판정 — 획", () => {
  const head = createSyntheticInkHead(HEAD_A);
  const context = createCharacterInkPartContext(head.vrm);

  it("합성 두상에서 눈 흰자 메시로 얼굴 기준점을 잡는다", () => {
    expect(context.frame?.source).toBe("mesh");
    expect(context.frame?.eyes.left.center[0]).toBeCloseTo(HEAD_A.eyeX, 3);
    expect(context.frame?.unit).toBeCloseTo(HEAD_A.eyeX * 2, 3);
  });

  it("눈 위 쌍꺼풀 선은 「눈가 주름 · 왼쪽」, 눈썹 메시의 선은 「눈썹」, 입 아래는 「입」이다", () => {
    const crease = syntheticInkStroke(head, "crease", leftCreasePoints(HEAD_A), "model-a");
    expect(classifyCharacterSurfaceInkStroke(crease, head.face, context)).toEqual({ kind: "face", region: "eye-creases", side: "left" });
    const browY = HEAD_A.eyeY + HEAD_A.eyeHalfHeight * 4;
    const brow = syntheticInkStroke(head, "brow", [[-0.04, browY], [-0.032, browY], [-0.024, browY]], "model-a", "FaceBrow");
    const browMesh = head.root.getObjectByName("FaceBrow");
    if (!(browMesh instanceof Mesh)) throw new Error("눈썹 메시 없음");
    expect(classifyCharacterSurfaceInkStroke(brow, browMesh, context)).toEqual({ kind: "face", region: "brows", side: "right" });
    const mouth = syntheticInkStroke(head, "mouth", [[-0.01, HEAD_A.mouthY - 0.004], [0, HEAD_A.mouthY - 0.005], [0.01, HEAD_A.mouthY - 0.004]], "model-a");
    expect(classifyCharacterSurfaceInkStroke(mouth, head.face, context)).toEqual({ kind: "face", region: "mouth" });
  });

  it("정중선을 가로지른 선은 좌우를 적지 않고, 장면에서 찾지 못하면 범위 없음이다", () => {
    const bridge = syntheticInkStroke(head, "bridge", [[-0.06, 1.465], [-0.045, 1.465], [0.045, 1.465], [0.06, 1.465]], "model-a");
    const scope = classifyCharacterSurfaceInkStroke(bridge, head.face, context);
    expect(scope).toEqual({ kind: "face", region: "cheeks" });
    expect(classifyCharacterSurfaceInkStrokeInScene({ ...bridge, meshAssetId: "Missing/Face" }, head.scene, head.vrm)).toBeUndefined();
    expect(classifyCharacterSurfaceInkStrokeInScene(bridge, head.scene, head.vrm)).toEqual(scope);
  });
});
