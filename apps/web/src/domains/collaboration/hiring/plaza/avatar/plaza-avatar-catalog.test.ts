import { describe, expect, it } from "vitest";

import { PLAZA_COPY } from "../plaza-copy";
import { FLOOR_SIGN_BAND, defaultStart, floorWorld, zoneCenter } from "../floor/plaza-floor-world";
import type { FloorWorld } from "../floor/plaza-floor-world";
import { zoneSeats } from "../floor/plaza-floor-seats";
import { NOTE_SIGN_RESERVE_PX } from "../floor/plaza-floor-tokens";

import {
  LANDMARK_BOX_PX,
  PLAZA_AVATAR_ARCHETYPES,
  PLAZA_EMOTE_SPECS,
  PLAZA_REQUEST_TIP_KEYS,
  PLAZA_STAGE_THEMES,
  computeLandmarkWorldPositions,
  dropSeatsUnderLandmarks,
  landmarkScreenBoxes,
  resolveArchetypeForRole,
} from "./plaza-avatar-catalog";

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly what: string;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** 화면 px 상자: 사람·나 토큰(원 40 + 이름표 폭 96·높이 16), 칸 간판(PlazaFloorLayer와 같은 규칙). */
function tokenBox(px: number, py: number, what: string): Box {
  return { x0: px - 48, y0: py - 20, x1: px + 48, y1: py + 40, what };
}

function obstacles(world: FloorWorld, s: number): Box[] {
  const list: Box[] = [];
  for (const zone of world.zones) {
    const x = zone.rect.x * s;
    const y = zone.rect.y * s;
    list.push({ x0: x, y0: y, x1: x + Math.max(NOTE_SIGN_RESERVE_PX, zone.rect.w * s * 0.55), y1: y + Math.max(44, FLOOR_SIGN_BAND * s), what: `sign:${zone.id}` });
    // 쪽지 자리: 간판 띠 오른쪽 끝까지(띠 전체 폭을 막아 둔다).
    list.push({ x0: x, y0: y, x1: x + zone.rect.w * s, y1: y + Math.max(44, FLOOR_SIGN_BAND * s), what: `band:${zone.id}` });
    const c = zoneCenter(world, zone.id);
    list.push(tokenBox(c.x * s, c.y * s, `zone-start:${zone.id}`));
  }
  const start = defaultStart(world);
  list.push(tokenBox(start.x * s, start.y * s, "start"));
  // 머리 위 간판(최대 폭 144)을 단 '나'도 출발점에서 겹치지 않는다.
  list.push({ x0: start.x * s - 72, y0: start.y * s - 46, x1: start.x * s + 72, y1: start.y * s - 20, what: "start-sign" });
  return list;
}

describe("plaza-avatar-catalog", () => {
  it("캐릭터 8종·바탕 무늬 6종·반응 6종·요청 팁 4개를 정의하고, 문구가 모두 있다", () => {
    expect(PLAZA_AVATAR_ARCHETYPES).toHaveLength(8);
    expect(PLAZA_STAGE_THEMES).toHaveLength(6);
    expect(PLAZA_EMOTE_SPECS).toHaveLength(6);
    expect(PLAZA_REQUEST_TIP_KEYS).toHaveLength(4);
    for (const key of PLAZA_REQUEST_TIP_KEYS) expect(PLAZA_COPY[key]).toBeDefined();
  });

  it("생성 그림을 쓰지 않고, 캐릭터 색은 테마 토큰만 쓴다(raw oklch·hex 0)", () => {
    for (const theme of PLAZA_STAGE_THEMES) {
      expect(theme).not.toHaveProperty("assetUrl");
      expect(["halftone", "grid", "speed", "hatch", "cross", "gradient"]).toContain(theme.pattern);
    }
    for (const spec of PLAZA_AVATAR_ARCHETYPES) {
      for (const fill of [spec.coatFill, spec.hairFill, spec.accentFill, spec.skinFill]) expect(fill, spec.id).toMatch(/^var\(--color-[a-z0-9-]+\)$/);
    }
  });

  it("요청 팁은 결과를 약속하지 않는다(배수·운세 낱말 0)", () => {
    for (const key of PLAZA_REQUEST_TIP_KEYS) {
      expect(PLAZA_COPY[key].ko).not.toMatch(/두 배|배 빨라|한 번에 통과|행운|궁합|빛나요/);
      expect(PLAZA_COPY[key].en).not.toMatch(/double|lucky|shine|first try/i);
    }
  });

  it("직군 코드별 캐릭터 프리셋을 고르고 명시적 선택을 우선한다", () => {
    expect(resolveArchetypeForRole("001.003")).toBe("line-artist");
    expect(resolveArchetypeForRole("001.021")).toBe("cgi-director");
    expect(resolveArchetypeForRole("001.005")).toBe("colorist");
    expect(resolveArchetypeForRole("001.001")).toBe("story-writer");
    expect(resolveArchetypeForRole("001.012")).toBe("sound-letterer");
    expect(resolveArchetypeForRole("001.016")).toBe("chief-pd");
    expect(resolveArchetypeForRole("001.003", "cat-mascot")).toBe("cat-mascot");
  });

  const cases: readonly { layout: "landscape" | "portrait"; scales: readonly number[] }[] = [
    // 1024 두 칸(≈0.5) · 1280 · 1440(≈0.73) · 넓은 화면
    { layout: "landscape", scales: [0.5, 0.6, 0.73, 0.85, 1, 1.2] },
    // 폰 따라가기(375 ≈ 0.43) · 큰 폰 · 세로 태블릿
    { layout: "portrait", scales: [0.43, 0.5, 0.6, 0.9] },
  ];
  for (const { layout, scales } of cases) {
    for (const s of scales) {
      it(`${layout} ×${s}: 명소 넷이 서로·출발점(가운데·칸 가운데)·칸 간판·쪽지 띠·사람 자리와 겹치지 않고 세계 안에 있다`, () => {
        const world = floorWorld(layout);
        const box = LANDMARK_BOX_PX[layout];
        const landmarks = computeLandmarkWorldPositions(world, s);
        expect(landmarks.map((l) => l.id)).toEqual(["inspiration-fountain", "campfire-coffee", "fortune-capsule", "interview-conservatory"]);
        const boxes: Box[] = landmarks.map((l) => ({ x0: l.x * s - box.w / 2, y0: l.y * s - box.h / 2, x1: l.x * s + box.w / 2, y1: l.y * s + box.h / 2, what: l.id }));
        for (const b of boxes) {
          expect(b.x0, b.what).toBeGreaterThanOrEqual(0);
          expect(b.y0, b.what).toBeGreaterThanOrEqual(0);
          expect(b.x1, b.what).toBeLessThanOrEqual(world.width * s);
          expect(b.y1, b.what).toBeLessThanOrEqual(world.height * s);
        }
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) expect(overlaps(boxes[i], boxes[j]), `${boxes[i].what} × ${boxes[j].what}`).toBe(false);
        }
        for (const b of boxes) {
          for (const o of obstacles(world, s)) expect(overlaps(b, o), `${b.what} × ${o.what}`).toBe(false);
        }
        // 사람 자리: 명소 밑으로 들어가는 자리만 빼면 남은 자리와는 겹치지 않고, 칸마다 자리가 남는다.
        for (const zone of world.zones) {
          const seats = dropSeatsUnderLandmarks(world, s, zoneSeats(world, zone.id, s));
          expect(seats.length, `seats left in ${zone.id}`).toBeGreaterThan(0);
          for (const seat of seats) {
            const t = tokenBox(seat.x * s, seat.y * s, `seat:${zone.id}`);
            for (const b of boxes) expect(overlaps(b, t), `${b.what} × ${t.what}@${Math.round(seat.x)},${Math.round(seat.y)}`).toBe(false);
          }
        }
        expect(landmarkScreenBoxes(world, s).map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }))).toEqual(boxes.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })));
      });
    }
  }
});
