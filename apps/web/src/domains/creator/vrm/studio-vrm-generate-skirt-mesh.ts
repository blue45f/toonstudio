/**
 * 생성 VRM **치마 메시** — 기본 하의 셸 대신 `Bottoms` 노드에 들어가는 A라인 치마.
 *
 * 허리·엉덩이 두 링은 기본 하의 셸과 같아 상의 밑단과의 겹침과 허리 실루엣이 그대로다. 엉덩이 아래 뿌리 링부터
 * 밑단까지는 마디 하나에 3행씩 퍼지며 내려간다. 천은 두께가 있는 닫힌 셸(바깥면·안쪽면·밑단 테·허리 테)이라
 * 양면 재질 없이 안쪽이 보이고, 재질은 기본 하의 재질을 그대로 쓴다. 치마 안에는 몸통에 붙는 짧은 안감을 둬서
 * 치마가 들려도 살 대신 하의 색이 보인다(안감은 몸통의 가랑이 막음면보다 천 두께만큼 아래에서 막는다).
 *
 * UV 는 섬마다 겹치지 않는 세로 띠를 쓴다(바깥 0~0.42 · 안쪽 0.44~0.86 · 밑단 테 0.88~0.91 · 허리 테
 * 0.92~0.94 · 안감 0.96~1). 테 정점은 겉·안 정점과 위치가 같아도 따로 만들어 제 띠를 갖는다.
 */

import { studioVrmBottomsShellProfiles, STUDIO_VRM_BOTTOMS_THICKNESS } from "./studio-vrm-humanoid-bottoms";
import {
  STUDIO_VRM_TORSO_SECTION_SHAPES,
  studioVrmBodyUnit,
  studioVrmTorsoAnchors,
  studioVrmTorsoSectionHeights,
  studioVrmTorsoSkin,
} from "./studio-vrm-humanoid-body-frame";
import {
  addLoft,
  meshLerp,
  SurfaceBuilder,
  verticalRing,
  type MeshSkinBinding,
  type MeshVec3,
} from "./studio-vrm-humanoid-mesh-geometry";
import {
  STUDIO_VRM_SKIRT_CLOTH,
  studioVrmSkirtOuterSection,
  studioVrmSkirtSectionPoint,
  studioVrmSkirtSkin,
  type StudioVrmSkirtRig,
  type StudioVrmSkirtSection,
} from "./studio-vrm-generate-skirt-rig";
import { STUDIO_VRM_SKIRT_BONES } from "./studio-vrm-generate-outfit";

import type { StudioVrmRig } from "./studio-vrm-humanoid-rig";

/** 둘레 분할 수. 체인 10개 사이를 각도로 나누므로 몸통(24)보다 촘촘하다. */
export const STUDIO_VRM_SKIRT_COLUMNS = 48;
/** 마디 하나에 놓는 행 수. */
const ROWS_PER_BONE = 3;

type SkirtRow = {
  readonly section: StudioVrmSkirtSection;
  /** 흔들리는 구간 파라미터. 뿌리 링 위(허리·엉덩이)는 `null` — 몸통 가중치를 쓴다. */
  readonly s: number | null;
};

/** 바깥면 행(위 → 아래): 허리·엉덩이 링, 그리고 뿌리 링에서 밑단까지 마디당 3행. */
export function studioVrmSkirtRows(rig: StudioVrmRig, skirt: StudioVrmSkirtRig): readonly SkirtRow[] {
  const unit = studioVrmBodyUnit(rig);
  const thickness = STUDIO_VRM_BOTTOMS_THICKNESS * unit;
  const upper: SkirtRow[] = studioVrmBottomsShellProfiles(rig).slice(0, 2).map(([y, rx, rz, exponent]) => ({
    section: { y, rx: rx * unit + thickness, rz: rz * unit + thickness, exponent },
    s: null,
  }));
  const count = STUDIO_VRM_SKIRT_BONES * ROWS_PER_BONE;
  const swinging = Array.from({ length: count + 1 }, (_unused, index): SkirtRow => {
    const s = index / count;
    return { section: studioVrmSkirtOuterSection(rig, skirt.plan, s), s };
  });
  return [...upper, ...swinging];
}

/** 정점 한 줄(둘레 + 이음매 복제 열). */
function ringVertices(
  builder: SurfaceBuilder,
  row: SkirtRow,
  inset: number,
  texV: number,
  skinAt: (angle: number) => MeshSkinBinding,
): number[] {
  const vertices: number[] = [];
  for (let column = 0; column <= STUDIO_VRM_SKIRT_COLUMNS; column += 1) {
    const angle = (column / STUDIO_VRM_SKIRT_COLUMNS) * Math.PI * 2;
    vertices.push(builder.vertex(studioVrmSkirtSectionPoint(row.section, angle, inset), [column / STUDIO_VRM_SKIRT_COLUMNS, texV], skinAt(angle)));
  }
  return vertices;
}

/**
 * 두 정점 줄 사이를 사각형으로 잇고, 첫 삼각형의 법선이 `facing` 쪽을 보도록 감김을 맞춘다. 셸이 닫혀 있어
 * 바깥면·안쪽면·테가 서로 반대쪽을 봐야 한다(어긋나면 MToon 이 뒷면을 걸러 천에 구멍이 보인다).
 */
function stitch(builder: SurfaceBuilder, top: readonly number[], bottom: readonly number[], facing: (point: MeshVec3) => MeshVec3): void {
  const start = builder.indexCursor;
  for (let column = 0; column < STUDIO_VRM_SKIRT_COLUMNS; column += 1) {
    builder.quad(top[column]!, top[column + 1]!, bottom[column + 1]!, bottom[column]!);
  }
  const a = builder.positionAt(top[0]!);
  const b = builder.positionAt(top[1]!);
  const c = builder.positionAt(bottom[1]!);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const want = facing(a);
  if (normal[0] * want[0] + normal[1] * want[1] + normal[2] * want[2] < 0) builder.flipWindingFrom(start);
}

/**
 * 치마 메시. `jointBase` 는 스킨 조인트 목록에서 치마 조인트가 시작하는 자리(휴머노이드 본 + 헤어 조인트 뒤)다.
 */
export function buildStudioVrmSkirtMesh(rig: StudioVrmRig, skirt: StudioVrmSkirtRig, jointBase: number): SurfaceBuilder {
  const builder = new SurfaceBuilder();
  const { h } = studioVrmTorsoAnchors(rig);
  const unit = studioVrmBodyUnit(rig);
  const cloth = STUDIO_VRM_SKIRT_CLOTH * unit;
  const rows = studioVrmSkirtRows(rig, skirt);
  const skinOf = (row: SkirtRow) => (angle: number): MeshSkinBinding =>
    row.s === null ? studioVrmTorsoSkin(rig, row.section.y, h) : studioVrmSkirtSkin(skirt, rig, jointBase, angle, row.s);
  const outward = (point: MeshVec3): MeshVec3 => [point[0], 0, point[2]];
  const inward = (point: MeshVec3): MeshVec3 => [-point[0], 0, -point[2]];
  const last = rows.length - 1;

  // 바깥면·안쪽면 — 행마다 v 를 섬 안에서 위 → 아래로 내린다.
  const outer = rows.map((row, index) => ringVertices(builder, row, 0, meshLerp(0, 0.42, index / last), skinOf(row)));
  const inner = rows.map((row, index) => ringVertices(builder, row, cloth, meshLerp(0.44, 0.86, index / last), skinOf(row)));
  for (let index = 0; index < last; index += 1) {
    stitch(builder, outer[index]!, outer[index + 1]!, outward);
    stitch(builder, inner[index]!, inner[index + 1]!, inward);
  }

  // 밑단 테(아래를 본다)와 허리 테(위를 본다) — 겉·안 정점과 같은 자리에 따로 정점을 둔다.
  const hem = rows[last]!;
  stitch(builder, ringVertices(builder, hem, 0, 0.88, skinOf(hem)), ringVertices(builder, hem, cloth, 0.91, skinOf(hem)), () => [0, -1, 0]);
  const waist = rows[0]!;
  stitch(builder, ringVertices(builder, waist, cloth, 0.92, skinOf(waist)), ringVertices(builder, waist, 0, 0.94, skinOf(waist)), () => [0, 1, 0]);

  // 안감 — 몸통 단면보다 천 두께만큼 바깥, 엉덩이에서 가랑이 아래까지. 몸통 메시도 가랑이(crotchY)에서 막히므로
  // 같은 평면에서 막으면 두 막음면이 번갈아 비친다(z-fighting). 안감은 천 두께만큼 더 내려가 막아, 아래에서 보면
  // 살 대신 하의 색이 보인다. 밑단은 가랑이보다 0.043h 이상 아래라 막음면이 치마 밖으로 나가지 않는다.
  const heights = studioVrmTorsoSectionHeights(rig);
  const lining = [2, 1, 0].map((section, index, list) => {
    const [rx, rz, exponent] = STUDIO_VRM_TORSO_SECTION_SHAPES[section]!;
    const y = section === 0 ? heights[0]! - cloth : heights[section]!;
    return verticalRing([0, y, 0], rx * unit + cloth, rz * unit + cloth, studioVrmTorsoSkin(rig, y, h), meshLerp(0.96, 1, index / (list.length - 1)), exponent);
  });
  addLoft(builder, lining, { segments: STUDIO_VRM_SKIRT_COLUMNS, uvRect: [0, 0, 1, 1], capEnd: true });
  return builder;
}
