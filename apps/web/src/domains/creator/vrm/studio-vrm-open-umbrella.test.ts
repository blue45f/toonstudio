import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { buildPropObject, parseVrmProps, propDefById } from "./studio-vrm-props";

function umbrella(color: string) {
  const def = propDefById("umbrella")!;
  const group = buildPropObject(THREE as unknown as Parameters<typeof buildPropObject>[0], def, color) as THREE.Group;
  const part = (name: string) => {
    const object = group.getObjectByName(`umbrella-${name}`);
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) {
      throw new Error(`우산의 ${name} 메시를 찾을 수 없습니다.`);
    }
    return object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  };
  return { group, part, def };
}

describe("원고용 펼친 우산", () => {
  it("원래 크기 안에서 8폭의 천을 양면으로 렌더하고 소품 색상을 보존한다", () => {
    const { group, part } = umbrella("#ab386b");
    const bounds = new THREE.Box3().setFromObject(group, true);
    expect(bounds.min.x).toBeCloseTo(-0.30, 3);
    expect(bounds.max.z).toBeCloseTo(0.30, 3);
    expect(bounds.min.y).toBeCloseTo(-0.388, 4);
    expect(bounds.max.y).toBeCloseTo(0.425, 4);
    const cloth = part("canopy");
    expect(cloth.material.color.getHexString()).toBe("ab386b");
    expect(cloth.material.side).toBe(THREE.DoubleSide);
    // 윗면 가운데가 높고, 외곽에서는 여덟 개 살 끝 사이가 부드럽게 솟는다.
    const cast = (angle: number, radius: number) => new THREE.Raycaster(
      new THREE.Vector3(radius * Math.cos(angle), 0.5, radius * Math.sin(angle)), new THREE.Vector3(0, -1, 0),
    ).intersectObject(cloth, false)[0]?.point.y;
    expect(cast(0, 0.02)).toBeGreaterThan(0.40);
    for (let i = 0; i < 8; i++) {
      expect(cast(i * Math.PI / 4, 0.29)).toBeLessThan(0.30);
      expect(cast((i + 0.5) * Math.PI / 4, 0.29)).toBeUndefined();
    }
    expect(group.children).toHaveLength(4);
    const triangles = [cloth, part("frame"), part("binding"), part("handle")]
      .reduce((sum, mesh) => sum + mesh.geometry.getIndex()!.count / 3, 0);
    expect(triangles).toBeLessThan(2500);
  });

  it("기존 좌우 손 저장값을 유지하고 양손 접점에 실제 손잡이와 축 표면이 닿는다", () => {
    const { def, part } = umbrella("#386b6c");
    const items = (["leftHand", "rightHand"] as const).map(bone => ({
      uid: bone, propId: "umbrella", bone, color: "#386b6c", scale: 1.18,
      position: [0.03, 0.05, 0.02], rotationDeg: [4, -7, 10],
    }));
    expect(parseVrmProps({ version: 1, items }).items).toMatchObject(items);
    for (const [role, partName] of [["primary", "handle"], ["secondary", "frame"]] as const) {
      const anchor = def.anchors.find(item => item.role === role)!;
      for (const sign of [-1, 1]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(...anchor.position), new THREE.Vector3(0, 0, sign));
        const hit = ray.intersectObject(part(partName), false)[0];
        expect(hit?.distance).toBeCloseTo(anchor.gripRadius!, 3);
      }
    }
  });
});
