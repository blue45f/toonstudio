import { Bone, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { admitStudioMannequinImportedRig, resolveStudioImportedRigBone, StudioImportedRigError } from "./studio-mannequin-imported-rig-map";
import { importedRigSkinFixture } from "./studio-mannequin-imported-rig-test-fixture";

const dispose: (() => void)[] = [];
function fixture(options: Parameters<typeof importedRigSkinFixture>[0] = {}) {
  const value = importedRigSkinFixture(options); dispose.push(value.dispose); return value;
}
afterEach(() => { for (const cleanup of dispose.splice(0)) cleanup(); });

describe("검증된 자산의 실제 스킨·휴머노이드 관절 admission", () => {
  it.each([true, false])("필수 17관절과 선택 쇄골(%s)을 실제 skeleton에 연결하고 안정 경로로 다시 찾는다", (shoulders) => {
    const s = fixture({ shoulders });
    const rig = admitStudioMannequinImportedRig(s.root, s.mapping);
    expect(rig.bones.size).toBe(shoulders ? 19 : 17);
    expect(rig.meshes).toEqual([s.mesh]);
    for (const [bone, path] of rig.bonePaths) expect(resolveStudioImportedRigBone(s.root, path)).toBe(bone);
    for (const path of ["", "../0", "-1", "00", "0/999", "1.1", "9007199254740992"]) expect(resolveStudioImportedRigBone(s.root, path)).toBeNull();
  });

  it("같은 이름의 외부 Bone, 중복 매핑, 빠진 필수 관절을 거절한다", () => {
    const s = fixture();
    const foreign = new Bone(); foreign.name = "head";
    const invalid = new Map(s.mapping); invalid.set("head", foreign);
    expect(() => admitStudioMannequinImportedRig(s.root, invalid)).toThrowError(new StudioImportedRigError("unbound-joint", "head"));
    const left = s.mapping.get("leftHand"); if (!left) throw new Error("Missing hand");
    invalid.set("head", s.bones.get("head") ?? foreign); invalid.set("rightHand", left);
    expect(() => admitStudioMannequinImportedRig(s.root, invalid)).toThrowError(new StudioImportedRigError("duplicate-joint", "rightHand"));
    invalid.delete("head");
    expect(() => admitStudioMannequinImportedRig(s.root, invalid)).toThrowError(new StudioImportedRigError("missing-joint", "head"));
  });

  it("좌우 체인 교환·영 길이·비균일 배율을 적용 전 거절한다", () => {
    const s = fixture();
    const left = s.mapping.get("leftLowerArm"), right = s.mapping.get("rightLowerArm");
    if (!left || !right) throw new Error("Missing arms");
    const swapped = new Map(s.mapping); swapped.set("leftLowerArm", right); swapped.set("rightLowerArm", left);
    expect(() => admitStudioMannequinImportedRig(s.root, swapped)).toThrowError(/invalid-hierarchy/u);
    const position = left.position.clone(); left.position.set(0, 0, 0);
    expect(() => admitStudioMannequinImportedRig(s.root, s.mapping)).toThrowError(/degenerate-rest/u);
    left.position.copy(position); s.root.scale.set(1, 2, 1);
    expect(() => admitStudioMannequinImportedRig(s.root, s.mapping)).toThrowError(/unsupported-transform/u);
  });

  it("스킨이 없거나 포즈와 분리된 정적 메시가 있는 파일을 성공으로 처리하지 않는다", () => {
    const s = fixture();
    s.mesh.removeFromParent();
    expect(() => admitStudioMannequinImportedRig(s.root, s.mapping)).toThrowError(/missing-skin/u);
    s.root.add(s.mesh);
    const geometry = new PlaneGeometry(), material = new MeshBasicMaterial(), staticMesh = new Mesh(geometry, material);
    dispose.push(() => { geometry.dispose(); material.dispose(); });
    s.root.add(staticMesh);
    expect(() => admitStudioMannequinImportedRig(s.root, s.mapping)).toThrowError(/unbound-joint/u);
    const head = s.bones.get("head"); if (!head) throw new Error("Missing head");
    head.add(staticMesh);
    expect(admitStudioMannequinImportedRig(s.root, s.mapping).meshes).toHaveLength(1);
  });

  it("잘못된 자식 그래프는 Three의 재귀 행렬 갱신 전에 차단한다", () => {
    const s = fixture();
    s.root.children.push(s.root);
    expect(() => admitStudioMannequinImportedRig(s.root, s.mapping)).toThrowError(/invalid-tree/u);
    s.root.children.pop();
  });
});
