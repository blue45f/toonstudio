import { describe, expect, it } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { STUDIO_VRM_SKIRT_BONES, type StudioVrmSkirtAuthoring } from "./studio-vrm-generate-outfit";
import { buildStudioVrmBottomsShell, STUDIO_VRM_BOTTOMS_THICKNESS } from "./studio-vrm-humanoid-bottoms";
import {
  STUDIO_VRM_TORSO_SECTION_SHAPES,
  studioVrmBodyUnit,
  studioVrmLegStops,
  studioVrmTorsoAnchors,
  studioVrmTorsoSectionHeights,
  studioVrmTorsoSkin,
} from "./studio-vrm-humanoid-body-frame";
import { buildStudioVrmHumanoidMesh, STUDIO_VRM_HUMANOID_MATERIALS } from "./studio-vrm-humanoid-mesh";
import { loftRingPoint, verticalRing } from "./studio-vrm-humanoid-mesh-geometry";
import { STUDIO_VRM_RIG_BONES } from "./studio-vrm-humanoid-rig";
import { createStudioVrmProportions } from "./studio-vrm-proportion-core";
import { STUDIO_VRM_SKIRT_COLUMNS, studioVrmSkirtRows } from "./studio-vrm-generate-skirt-mesh";
import { STUDIO_VRM_SKIRT_CLOTH, studioVrmSkirtSectionPoint, type StudioVrmSkirtSection } from "./studio-vrm-generate-skirt-rig";

import type { StudioVrmExportPrimitive } from "./studio-vrm-export-plan";

const TURN = Math.PI * 2;
const RING = STUDIO_VRM_SKIRT_COLUMNS + 1;
const ROWS = 2 + STUDIO_VRM_SKIRT_BONES * 3 + 1;

const BODIES: readonly (readonly [string, Readonly<Record<string, unknown>>])[] = [
  ["neutral", {}],
  ["sd-chibi-3", { ...createStudioVrmProportions("sd-chibi-3") }],
  ["runway-9", { ...createStudioVrmProportions("runway-9") }],
  ["legLength 1.55", { legLength: 1.55 }],
  ["overallHeight 0.55", { overallHeight: 0.55 }],
  ["overallHeight 1.6", { overallHeight: 1.6 }],
  ["torso 1.3 · legs 0.7", { torsoLength: 1.3, legLength: 0.7 }],
];

const SKIRTS: readonly Omit<StudioVrmSkirtAuthoring, "style">[] = [{ length: 0 }, {}, { length: 1 }, { length: 1, flare: 1 }];

function bodyState(patch: Readonly<Record<string, unknown>>): AvatarForgeState {
  const base = createAvatarForgeState("natural-short");
  return sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
}

function skirted(patch: Readonly<Record<string, unknown>>, bottoms: Omit<StudioVrmSkirtAuthoring, "style"> = {}): AvatarForgeState {
  return withAvatarForgeVrmAuthoring(bodyState(patch), { outfit: { bottoms: { style: "skirt", ...bottoms } } });
}

/** 스킨드 프리미티브의 선택 필드를 모두 갖춘 모양으로 좁힌다(생성 메시는 언제나 채운다). */
function complete(primitive: StudioVrmExportPrimitive) {
  const { uvs, indices, joints, weights } = primitive;
  if (!uvs || !indices || !joints || !weights) throw new Error("expected a complete skinned primitive");
  return { ...primitive, uvs, indices, joints, weights };
}

function bottomsOf(state: AvatarForgeState) {
  const mesh = buildStudioVrmHumanoidMesh(state);
  const part = mesh.parts.find((entry) => entry.nodeName === "Bottoms");
  if (!part || part.primitives.length !== 1) throw new Error("expected one Bottoms primitive");
  return { mesh, primitive: complete(part.primitives[0]!) };
}

function point(primitive: StudioVrmExportPrimitive, vertex: number): [number, number, number] {
  return [primitive.positions[vertex * 3]!, primitive.positions[vertex * 3 + 1]!, primitive.positions[vertex * 3 + 2]!];
}

/** 원점 둘레 극각 φ 방향으로 단면 경계까지의 거리. 초타원을 촘촘히 훑어 가장 가까운 각의 반경을 쓴다. */
function boundaryRadius(section: StudioVrmSkirtSection, inset: number, phi: number): number {
  let best = Number.POSITIVE_INFINITY;
  let radius = 0;
  for (let step = 0; step < 2880; step += 1) {
    const [x, , z] = studioVrmSkirtSectionPoint(section, (step / 2880) * TURN, inset);
    const delta = Math.abs(((Math.atan2(z, x) - phi + 3 * Math.PI) % TURN) - Math.PI);
    if (delta < best) {
      best = delta;
      radius = Math.hypot(x, z);
    }
  }
  return radius;
}

describe("skirt mesh: layout", () => {
  it("replaces the fitted shell only when the skirt is picked and keeps the bottoms material", () => {
    const plain = bodyState({});
    const shell = buildStudioVrmBottomsShell(buildStudioVrmHumanoidMesh(plain).rig).build();
    const { primitive: fitted, mesh: fittedMesh } = bottomsOf(plain);
    expect(fitted.positions).toEqual(shell.positions);
    expect(fitted.indices).toEqual(shell.indices);
    expect(fittedMesh.skirtRig).toBeNull();
    const { primitive, mesh } = bottomsOf(skirted({}));
    expect(primitive.material).toBe(STUDIO_VRM_HUMANOID_MATERIALS.bottoms);
    expect(mesh.parts.map((part) => part.nodeName)).toEqual(fittedMesh.parts.map((part) => part.nodeName));
    // 바깥면·안쪽면 12행 + 밑단 테·허리 테 두 줄씩 + 안감 3링과 막음 중심.
    expect(primitive.positions.length / 3).toBe(2 * ROWS * RING + 4 * RING + 3 * RING + 1);
  });

  it("starts from the fitted shell's waist, hip, and root rings", () => {
    for (const [label, patch] of BODIES) {
      const { primitive, mesh } = bottomsOf(skirted(patch, { length: 1, flare: 1 }));
      const shell = buildStudioVrmBottomsShell(mesh.rig).build();
      const shellRing = shell.positions.length / 3 / 4;
      const outer = new Set<string>();
      const key = (x: number, y: number, z: number) => `${x.toFixed(9)},${y.toFixed(9)},${z.toFixed(9)}`;
      for (let vertex = 0; vertex < 3 * RING; vertex += 1) outer.add(key(...point(primitive, vertex)));
      for (let vertex = 0; vertex < 3 * shellRing; vertex += 1) {
        const [x, y, z] = [shell.positions[vertex * 3]!, shell.positions[vertex * 3 + 1]!, shell.positions[vertex * 3 + 2]!];
        expect(outer.has(key(x, y, z)), `${label} shell vertex ${vertex}`).toBe(true);
      }
    }
  });

  it("flares outward and never narrows as it falls, with the inner face one cloth width inside", () => {
    for (const [label, patch] of BODIES) {
      for (const bottoms of SKIRTS) {
        const state = skirted(patch, bottoms);
        const { primitive, mesh } = bottomsOf(state);
        const rows = studioVrmSkirtRows(mesh.rig, mesh.skirtRig!);
        const cloth = STUDIO_VRM_SKIRT_CLOTH * studioVrmBodyUnit(mesh.rig);
        rows.forEach((row, index) => {
          if (index > 0) {
            expect(row.section.y, label).toBeLessThan(rows[index - 1]!.section.y);
            if (index > 2) {
              expect(row.section.rx, label).toBeGreaterThanOrEqual(rows[index - 1]!.section.rx);
              expect(row.section.rz, label).toBeGreaterThanOrEqual(rows[index - 1]!.section.rz);
            }
          }
          for (let column = 0; column < RING; column += 1) {
            const angle = (column / STUDIO_VRM_SKIRT_COLUMNS) * TURN;
            const outer = point(primitive, index * RING + column);
            const inner = point(primitive, (ROWS + index) * RING + column);
            const expectedOuter = studioVrmSkirtSectionPoint(row.section, angle);
            const expectedInner = studioVrmSkirtSectionPoint(row.section, angle, cloth);
            for (let axis = 0; axis < 3; axis += 1) {
              expect(outer[axis], `${label} row ${index}`).toBeCloseTo(expectedOuter[axis]!, 9);
              expect(inner[axis], `${label} row ${index}`).toBeCloseTo(expectedInner[axis]!, 9);
            }
          }
        });
      }
    }
  });
});

describe("skirt mesh: surfaces", () => {
  it("keeps five UV islands apart and faces each one the way it is seen", () => {
    for (const [label, patch] of BODIES) {
      for (const bottoms of SKIRTS) {
        const { primitive } = bottomsOf(skirted(patch, bottoms));
        const islands = [
          { name: "outer", min: 0, max: 0.42, count: ROWS * RING },
          { name: "inner", min: 0.44, max: 0.86, count: ROWS * RING },
          { name: "hem band", min: 0.88, max: 0.91, count: 2 * RING },
          { name: "waist band", min: 0.92, max: 0.94, count: 2 * RING },
          { name: "lining", min: 0.96, max: 1, count: 3 * RING + 1 },
        ];
        const islandOf = (vertex: number) => {
          const v = primitive.uvs[vertex * 2 + 1]!;
          return islands.findIndex((island) => v >= island.min - 1e-9 && v <= island.max + 1e-9);
        };
        const counts = islands.map(() => 0);
        const vertexCount = primitive.positions.length / 3;
        for (let vertex = 0; vertex < vertexCount; vertex += 1) {
          const island = islandOf(vertex);
          expect(island, `${label} vertex ${vertex}`).toBeGreaterThanOrEqual(0);
          counts[island] += 1;
          const u = primitive.uvs[vertex * 2]!;
          expect(u).toBeGreaterThanOrEqual(0);
          expect(u).toBeLessThanOrEqual(1);
        }
        expect(counts, label).toEqual(islands.map((island) => island.count));

        for (let offset = 0; offset < primitive.indices.length; offset += 3) {
          const [a, b, c] = [primitive.indices[offset]!, primitive.indices[offset + 1]!, primitive.indices[offset + 2]!];
          const island = islandOf(a);
          expect([islandOf(b), islandOf(c)], `${label} triangle ${offset / 3}`).toEqual([island, island]);
          const [pa, pb, pc] = [point(primitive, a), point(primitive, b), point(primitive, c)];
          const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
          const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
          const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          const length = Math.hypot(normal[0]!, normal[1]!, normal[2]!);
          expect(length, `${label} triangle ${offset / 3} is degenerate`).toBeGreaterThan(0);
          const centroid = [(pa[0] + pb[0] + pc[0]) / 3, (pa[2] + pb[2] + pc[2]) / 3];
          const radial = (normal[0]! * centroid[0]! + normal[2]! * centroid[1]!) / (length * Math.hypot(centroid[0]!, centroid[1]!));
          const up = normal[1]! / length;
          const name = islands[island]!.name;
          if (name === "outer") expect(radial, `${label} ${name}`).toBeGreaterThan(0.5);
          else if (name === "inner") expect(radial, `${label} ${name}`).toBeLessThan(-0.5);
          else if (name === "hem band") expect(up, `${label} ${name}`).toBeLessThan(-0.99);
          else if (name === "waist band") expect(up, `${label} ${name}`).toBeGreaterThan(0.99);
          else if (Math.abs(up) > 0.9) expect(up, `${label} lining cap`).toBeLessThan(0);
          else expect(radial, `${label} ${name}`).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it("lines the hips one cloth width outside the torso and inside the skirt", () => {
    for (const [label, patch] of BODIES) {
      const { primitive, mesh } = bottomsOf(skirted(patch));
      const rig = mesh.rig;
      const unit = studioVrmBodyUnit(rig);
      const cloth = STUDIO_VRM_SKIRT_CLOTH * unit;
      const heights = studioVrmTorsoSectionHeights(rig);
      const rows = studioVrmSkirtRows(rig, mesh.skirtRig!);
      const liningStart = (2 * ROWS + 4) * RING;
      [2, 1, 0].forEach((section, ring) => {
        const [rx, rz, exponent] = STUDIO_VRM_TORSO_SECTION_SHAPES[section]!;
        // 마지막 링은 몸통의 가랑이 막음면보다 천 두께만큼 아래다.
        const y = section === 0 ? heights[0]! - cloth : heights[section]!;
        const expected = verticalRing([0, y, 0], rx * unit + cloth, rz * unit + cloth, [], 0, exponent);
        // 같은 높이의 치마 안쪽면(행 사이를 높이로 보간).
        const below = rows.findIndex((row) => row.section.y <= y);
        const upper = rows[Math.max(0, below - 1)]!.section;
        const lower = rows[below]!.section;
        const t = upper.y === lower.y ? 0 : (upper.y - y) / (upper.y - lower.y);
        const skirtSection = {
          y,
          rx: upper.rx + (lower.rx - upper.rx) * t,
          rz: upper.rz + (lower.rz - upper.rz) * t,
          exponent: upper.exponent + (lower.exponent - upper.exponent) * t,
        };
        for (let column = 0; column < RING; column += 1) {
          const vertex = point(primitive, liningStart + ring * RING + column);
          const want = loftRingPoint(expected, (column / STUDIO_VRM_SKIRT_COLUMNS) * TURN);
          for (let axis = 0; axis < 3; axis += 1) expect(vertex[axis], `${label} lining ${ring}`).toBeCloseTo(want[axis]!, 9);
          const phi = Math.atan2(vertex[2], vertex[0]);
          expect(boundaryRadius(skirtSection, cloth, phi) - Math.hypot(vertex[0], vertex[2]), `${label} lining ${ring}`).toBeGreaterThan(0.002 * unit);
        }
      });
    }
  });

  it("closes the lining below the torso's crotch cap so the two caps never share a plane", () => {
    for (const [label, patch] of BODIES) {
      const { primitive, mesh } = bottomsOf(skirted(patch));
      const rig = mesh.rig;
      const cloth = STUDIO_VRM_SKIRT_CLOTH * studioVrmBodyUnit(rig);
      const { crotchY } = studioVrmTorsoAnchors(rig);
      // 몸통 메시는 가랑이에서 아래를 보고 막힌다.
      const body = mesh.parts.find((part) => part.nodeName === "Body")!.primitives[0]!;
      const bodyIndices = body.indices ?? [];
      let bodyCap = 0;
      for (let offset = 0; offset < bodyIndices.length; offset += 3) {
        const ys = [0, 1, 2].map((corner) => body.positions[bodyIndices[offset + corner]! * 3 + 1]!);
        if (ys.every((y) => Math.abs(y - crotchY) < 1e-9)) bodyCap += 1;
      }
      expect(bodyCap, label).toBeGreaterThan(0);
      // 하의 메시에는 그 평면 위의 삼각형이 없고, 안감 막음면은 천 두께만큼 아래에 있다.
      let liningCap = 0;
      for (let offset = 0; offset < primitive.indices.length; offset += 3) {
        const ys = [0, 1, 2].map((corner) => point(primitive, primitive.indices[offset + corner]!)[1]);
        expect(ys.every((y) => Math.abs(y - crotchY) < 1e-6), `${label} triangle ${offset / 3}`).toBe(false);
        if (ys.every((y) => Math.abs(y - (crotchY - cloth)) < 1e-9)) liningCap += 1;
      }
      expect(liningCap, label).toBe(STUDIO_VRM_SKIRT_COLUMNS);
    }
  });

  it("clears both thighs at rest by more than the cloth and shell thickness", () => {
    for (const [label, patch] of BODIES) {
      for (const bottoms of SKIRTS) {
        const { mesh } = bottomsOf(skirted(patch, bottoms));
        const rig = mesh.rig;
        const unit = studioVrmBodyUnit(rig);
        const cloth = STUDIO_VRM_SKIRT_CLOTH * unit;
        const { crotchY } = studioVrmTorsoAnchors(rig);
        const rows = studioVrmSkirtRows(rig, mesh.skirtRig!);
        const stops = studioVrmLegStops(rig, 1);
        const hipX = rig.worldRest.leftUpperLeg[0];
        let checked = 0;
        for (const row of rows) {
          if (row.section.y > crotchY) continue;
          const stop = stops.findIndex((entry, index) => index + 1 < stops.length && entry[0] >= row.section.y && stops[index + 1]![0] <= row.section.y);
          if (stop < 0) continue;
          const [y0, rx0, rz0] = stops[stop]!;
          const [y1, rx1, rz1] = stops[stop + 1]!;
          const t = y0 === y1 ? 0 : (y0 - row.section.y) / (y0 - y1);
          const thigh = verticalRing([hipX, row.section.y, 0], (rx0 + (rx1 - rx0) * t) * unit, (rz0 + (rz1 - rz0) * t) * unit, [], 0, 2.1);
          for (let step = 0; step < 64; step += 1) {
            const [x, , z] = loftRingPoint(thigh, (step / 64) * TURN);
            const gap = boundaryRadius(row.section, cloth, Math.atan2(z, x)) - Math.hypot(x, z);
            expect(gap, `${label} ${JSON.stringify(bottoms)} y=${row.section.y.toFixed(3)}`).toBeGreaterThan((STUDIO_VRM_BOTTOMS_THICKNESS + 0.004) * unit);
            checked += 1;
          }
        }
        expect(checked, label).toBeGreaterThan(0);
      }
    }
  });

  it("binds the two rows above the root ring like the torso", () => {
    const { primitive, mesh } = bottomsOf(skirted({}, { length: 1 }));
    const rig = mesh.rig;
    const { h } = studioVrmTorsoAnchors(rig);
    const rows = studioVrmSkirtRows(rig, mesh.skirtRig!);
    for (const offset of [0, ROWS]) {
      for (let index = 0; index < 2; index += 1) {
        const want = new Map(studioVrmTorsoSkin(rig, rows[index]!.section.y, h));
        for (let column = 0; column < RING; column += 1) {
          const vertex = (offset + index) * RING + column;
          const got = new Map<number, number>();
          for (let slot = 0; slot < 4; slot += 1) {
            const weight = primitive.weights[vertex * 4 + slot]!;
            if (weight > 0) got.set(primitive.joints[vertex * 4 + slot]!, weight);
          }
          expect([...got.keys()].sort()).toEqual([...want.keys()].sort());
          for (const [joint, weight] of want) expect(got.get(joint)).toBeCloseTo(weight, 6);
          for (const joint of got.keys()) expect(joint).toBeLessThan(STUDIO_VRM_RIG_BONES.length);
        }
      }
    }
  });
});
