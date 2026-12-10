/**
 * 사람 자리 배치: 칸 사이 길 위의 명소와 겹치는 자리에는 사람을 앉히지 않는다(모든 배율·두 배치).
 * 사람 수는 그대로 보존된다(앉은 사람 + 무리 토큰 수 = 사람 수).
 */
import { describe, expect, it } from "vitest";

import { landmarkScreenBoxes } from "../avatar/plaza-avatar-catalog";
import { fakePerson } from "../plaza-shell.test-fixtures";
import type { PlazaPerson, PlazaZoneId } from "../plaza-types";

import { layoutSeats } from "./plaza-floor-seats";
import { floorWorld } from "./plaza-floor-world";

const ZONES: readonly PlazaZoneId[] = ["story-directing", "character-art", "coloring-vfx", "bg3d-rigging", "lettering-global", "production-ip"];
/** 칸마다 40명 — 모든 자리를 채워 가장자리 자리까지 쓰게 한다. */
const CROWD: readonly PlazaPerson[] = ZONES.flatMap((zone, z) => Array.from({ length: 40 }, (_, i) => fakePerson({ id: `p-${z}-${String(i).padStart(2, "0")}`, name: `작가${z}-${i}`, zone })));
/** 토큰 화면 상자(카탈로그의 자리 판정과 같은 크기: 가로 ±48, 위 20, 아래 40). */
const tokenBox = (x: number, y: number) => ({ x0: x - 48, x1: x + 48, y0: y - 20, y1: y + 40 });

describe("사람 자리와 명소", () => {
  // 실제로 나오는 배율: 가로형은 무대 폭 600px 이상(×0.5~), 세로형은 폰 폭부터(×0.43~).
  const SCALES = { landscape: [0.5, 0.6, 0.716, 0.85, 1.2], portrait: [0.43, 0.6, 0.85, 1.2] } as const;
  for (const layout of ["landscape", "portrait"] as const) {
    for (const s of SCALES[layout]) {
      it(`${layout} ×${s}: 앉은 사람 토큰이 명소 상자와 겹치지 않고, 사람 수가 보존된다`, () => {
        const world = floorWorld(layout);
        const result = layoutSeats(world, CROWD, s);
        const boxes = landmarkScreenBoxes(world, s);
        for (const entry of result.seated) {
          const t = tokenBox(entry.x * s, entry.y * s);
          for (const b of boxes) {
            const hit = t.x0 < b.x1 && b.x0 < t.x1 && t.y0 < b.y1 && b.y0 < t.y1;
            expect(hit, `${entry.person.id} × ${b.id}`).toBe(false);
          }
        }
        const total = result.seated.length + result.crowds.reduce((sum, crowd) => sum + crowd.count, 0);
        expect(total).toBe(CROWD.length);
      });
    }
  }
});
