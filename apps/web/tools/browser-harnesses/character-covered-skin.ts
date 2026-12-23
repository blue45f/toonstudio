import * as THREE from "three";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 몸 살갗의 재질. VRoid 캐릭터는 `…_Body_00_SKIN`, 자체 제작 캐릭터는 `ts_skin_body`다. */
const BODY_SKIN = /body.*skin|skin.*body/iu;
/** 골반 뼈를 이만큼 따라 움직이는 살갗이 속옷이 덮는 자리다. 허벅지 바깥쪽은 들어가지 않는다. */
const ON_HIPS = 0.25;
/** 가려 둘 허벅지의 깊이. 고관절에서 무릎까지를 1로 본다. */
const UPPER_THIGH = 0.2;
const INNER_THIGH = 0.3;
/** 재는 그림의 한 변(px). 골반 둘레만 담으므로 한 점이 2mm쯤이고, 카드의 한 점보다 작다. */
const SIZE = 384;
/**
 * 드러나도 되는 점의 수. 카드의 한 점이 여기서는 열 점쯤이다. 바지는 살갗이 천을 뚫고 나와도 작은 얼룩으로 보일 뿐이라 조금 더 봐준다.
 */
const LIMITS = { skirt: { underwear: 0, upperThigh: 30 }, trousers: { underwear: 8, upperThigh: 100 } };
/** 서 있을 때 이만큼(점) 보여야 드러난 곳으로 친다. 비스듬히 스치듯 보이는 다리 사이는 드러난 곳이 아니다. */
const PLAINLY = 3;
/** 0과 255 사이로 적은 표식은 절반을 넘을 때 그렇다고 본다. */
const HALF = 127;

/** 정점은 함께 쓰고 삼각형만 고른 메시. 잴 때만 보인다. */
function pick(source: THREE.SkinnedMesh, groups: readonly { triangles: number[]; material: number }[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.attributes = source.geometry.attributes;
  geometry.morphAttributes = source.geometry.morphAttributes;
  geometry.morphTargetsRelative = source.geometry.morphTargetsRelative;
  geometry.setIndex(groups.flatMap(({ triangles }) => triangles));
  let start = 0;
  for (const { triangles, material } of groups) {
    geometry.addGroup(start, triangles.length, material);
    start += triangles.length;
  }
  const mesh = source.clone(false);
  mesh.geometry = geometry;
  mesh.visible = false;
  source.parent?.add(mesh);
  return mesh;
}

/**
 * 서 있을 때 옷에 가려지는 살갗이 어느 방향에서 드러나는지 알려 주는 도구. 만들 때 캐릭터를 기본 자세로 되돌린다.
 *
 * 그 살갗만 표식으로 칠한 그림과 검게 칠한 그림을 견주어 달라진 점을 센다. 옷은 원래 재질로 그리므로 무늬로 뚫린 곳도 카드에 찍히는
 * 그대로다. 몸에 그린 옷처럼 서 있어도 보이는 곳은 표식을 지워 세지 않는다.
 */
export function createCoveredSkinProbe(vrm: VRM, renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  // 팔을 벌린 기본 자세에서 골라야 골반 높이로 내린 손이 섞이지 않는다. 옷감의 투명한 곳은 `update`를 한 번 불러야 적용된다.
  vrm.humanoid.resetNormalizedPose();
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  const at = (name: VRMHumanBoneName) => vrm.humanoid.getRawBoneNode(name)!.getWorldPosition(new THREE.Vector3());
  const thigh = at("leftUpperLeg").distanceTo(at("leftLowerLeg"));
  const [middle, waist, groin] = [at("hips").x, at("hips").y + thigh * 0.2, at("leftUpperLeg")];
  const paint = new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true });
  const sources: THREE.SkinnedMesh[] = [];
  vrm.scene.traverseVisible((object) => { if (object instanceof THREE.SkinnedMesh) sources.push(object); });
  let painted = 0;
  const swaps = sources.flatMap((source) => {
    const materials = [source.material].flat() as (THREE.Material & { isOutline?: boolean })[];
    if (!materials.some(({ name }) => BODY_SKIN.test(name))) return [];
    source.skeleton.update();
    const { index, groups, attributes: { position, skinIndex, skinWeight } } = source.geometry;
    const hips = source.skeleton.bones.indexOf(vrm.humanoid.getRawBoneNode("hips") as THREE.Bone);
    const point = new THREE.Vector3();
    /** 골반 뼈를 따르는 비중(0~255), 허벅지 위쪽인지, 허벅지 안쪽인지. 뒤의 둘은 절반을 넘으면 그렇다는 뜻이다. */
    const mark = (vertex: number) => {
      const { x, y } = source.localToWorld(source.getVertexPosition(vertex, point));
      if (y >= waist) return [0, 0, 0];
      const share = [0, 1, 2, 3].reduce((sum, slot) => sum + (skinIndex!.getComponent(vertex, slot) === hips ? skinWeight!.getComponent(vertex, slot) : 0), 0);
      const depth = (groin.y - y) / thigh;
      const inner = depth < INNER_THIGH && Math.abs(x - middle) < Math.abs(groin.x - middle);
      // 깊이는 정점 사이에서도 이어지게 적어, 경계가 삼각형 크기만큼 흔들리지 않게 한다.
      return [Math.round(share * 255), Math.round(THREE.MathUtils.clamp(0.5 + (UPPER_THIGH - depth) * 2, 0, 1) * 255), inner ? 255 : 0];
    };
    const covered: number[] = [];
    const whole = [{ start: 0, count: index?.count ?? position!.count, materialIndex: 0 }];
    const rest = (groups.length ? groups : whole).flatMap(({ start, count, materialIndex = 0 }) => {
      const material = materials[materialIndex]!;
      if (material.isOutline) return [];
      const triangles: number[] = [];
      for (let i = start; i < start + count; i += 3) {
        const triangle = [0, 1, 2].map((corner) => index?.getX(i + corner) ?? i + corner);
        const isCovered = BODY_SKIN.test(material.name) && triangle.some((vertex) => {
          const [share, upper, inner] = mark(vertex);
          return share! >= ON_HIPS * 255 || upper! > HALF || inner! > HALF;
        });
        (isCovered ? covered : triangles).push(...triangle);
      }
      return [{ triangles, material: materialIndex }];
    });
    const skin = pick(source, [{ triangles: covered, material: 0 }]);
    const flat = skin.geometry.toNonIndexed();
    skin.geometry.dispose();
    skin.geometry = flat;
    skin.material = paint;
    const color = (of: (vertex: number, corner: number) => number[]) => new THREE.BufferAttribute(new Uint8Array(covered.flatMap(of)), 3, true);
    const first = painted;
    painted += covered.length / 3;
    return [{
      source, rest: pick(source, rest), skin, first,
      colors: {
        marks: color(mark),
        numbers: color((_, corner) => [(first + Math.floor(corner / 3)) & 255, (first + Math.floor(corner / 3)) >> 8, 255]),
        black: color(() => [0, 0, 0]),
      },
    }];
  });
  if (!painted) throw new Error("몸 살갗을 찾지 못해, 가려 둘 곳이 보이는지 확인할 수 없어요.");

  const target = new THREE.WebGLRenderTarget(SIZE, SIZE);
  const [one, other] = [new Uint8Array(SIZE * SIZE * 4), new Uint8Array(SIZE * SIZE * 4)];
  const camera = new THREE.OrthographicCamera(-thigh, thigh, thigh, -thigh, 0.01, 20);
  /** 가려 둘 살갗이 보이는 점마다, 거기에 칠한 값을 알려 준다. */
  const look = (direction: THREE.Vector3, name: "marks" | "numbers", visit: (red: number, green: number, blue: number) => void) => {
    const hips = at("hips");
    // 외곽선은 카메라가 멀수록 굵어진다. 카드보다 가까이에서 재어, 굵은 선에 가려 놓치는 살갗이 없게 한다.
    camera.position.copy(hips).addScaledVector(direction, 3);
    camera.lookAt(hips);
    const previous = renderer.getRenderTarget();
    for (const { source, rest, skin } of swaps) [source.visible, rest.visible, skin.visible] = [false, true, true];
    try {
      renderer.setRenderTarget(target);
      for (const [pixels, color] of [[one, name], [other, "black"]] as const) {
        for (const { skin, colors } of swaps) skin.geometry.setAttribute("color", colors[color]);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
      }
    } finally {
      renderer.setRenderTarget(previous);
      for (const { source, rest, skin } of swaps) [source.visible, rest.visible, skin.visible] = [true, false, false];
    }
    for (let i = 0; i < one.length; i += 4) {
      const [red, green, blue] = [one[i]! - other[i]!, one[i + 1]! - other[i + 1]!, one[i + 2]! - other[i + 2]!];
      if (red || green || blue) visit(red, green, blue);
    }
  };

  const shown = new Set<number>();
  for (let turn = 0; turn < 16; turn += 1) {
    const points = new Map<number, number>();
    look(new THREE.Vector3(Math.sin(turn * Math.PI / 8), 0, Math.cos(turn * Math.PI / 8)), "numbers", (low, high, clear) => {
      if (clear === 255) points.set(low + high * 256, (points.get(low + high * 256) ?? 0) + 1);
    });
    for (const [triangle, count] of points) if (count >= PLAINLY) shown.add(triangle);
  }
  for (const { colors: { marks }, first } of swaps) {
    for (let corner = 0; corner < marks.count; corner += 1) if (shown.has(first + Math.floor(corner / 3))) marks.setXYZ(corner, 0, 0, 0);
  }
  const count = (direction: THREE.Vector3) => {
    const points = { underwear: 0, upperThigh: 0, innerThigh: 0 };
    look(direction, "marks", (share, upper, inner) => {
      if (share >= ON_HIPS * 255) {
        points.underwear += 1;
        return;
      }
      if (upper > HALF) points.upperThigh += 1;
      if (inner > HALF) points.innerThigh += 1;
    });
    return points;
  };
  // 바지는 다리를 다 감싸므로 서 있을 때 아래에서 올려다봐도 허벅지가 보이지 않는다. 표식을 지운 그린 옷도 그렇다. 통 넓은 반바지는 치마처럼
  // 다룬다.
  const below = count(new THREE.Vector3(0, -1, 0.05).normalize());
  const clothes = below.upperThigh || below.innerThigh ? "skirt" : "trousers";
  return {
    /**
     * 지금 자세를 `direction` 쪽에서 찍어도 옷에 가려질 살갗이 드러나지 않는가. 허벅지 안쪽은 옆에서 보면 자연스럽지만 앞에서 다리 사이로
     * 보이면 속옷처럼 보이므로, 정면에 가까운 방향(`front`)은 거기까지 가려져야 한다.
     */
    hides(direction: THREE.Vector3, front: boolean): boolean {
      const { underwear, upperThigh, innerThigh } = count(direction);
      if (clothes === "skirt" && front && innerThigh) return false;
      return underwear <= LIMITS[clothes].underwear && upperThigh <= LIMITS[clothes].upperThigh;
    },
    dispose() {
      for (const { rest, skin } of swaps) {
        for (const mesh of [rest, skin]) {
          mesh.removeFromParent();
          mesh.geometry.dispose();
        }
      }
      paint.dispose();
      target.dispose();
    },
  };
}
