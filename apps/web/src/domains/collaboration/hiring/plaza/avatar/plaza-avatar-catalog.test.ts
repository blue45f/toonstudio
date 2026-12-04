import { describe, expect, it } from "vitest";

import { floorWorld } from "../floor/plaza-floor-world";

import {
  PLAZA_AVATAR_ARCHETYPES,
  PLAZA_EMOTE_SPECS,
  PLAZA_STAGE_THEMES,
  computeLandmarkWorldPositions,
  resolveArchetypeForRole,
} from "./plaza-avatar-catalog";

describe("plaza-avatar-catalog", () => {
  it("8종 아바타 프리셋·6종 배경 테마·6종 감정 표현을 빠짐없이 정의한다", () => {
    expect(PLAZA_AVATAR_ARCHETYPES).toHaveLength(8);
    expect(PLAZA_STAGE_THEMES).toHaveLength(6);
    expect(PLAZA_EMOTE_SPECS).toHaveLength(6);
    for (const theme of PLAZA_STAGE_THEMES) {
      expect(theme.assetUrl.startsWith("/assets/virtual-studio/")).toBe(true);
      expect(theme.assetUrl.endsWith(".webp")).toBe(true);
    }
  });

  it("직군 코드별로 어울리는 전신 캐릭터 프리셋을 매핑하고 명시적 선택을 우선한다", () => {
    expect(resolveArchetypeForRole("001.003")).toBe("line-artist");
    expect(resolveArchetypeForRole("001.021")).toBe("cgi-director");
    expect(resolveArchetypeForRole("001.005")).toBe("colorist");
    expect(resolveArchetypeForRole("001.001")).toBe("story-writer");
    expect(resolveArchetypeForRole("001.012")).toBe("sound-letterer");
    expect(resolveArchetypeForRole("001.016")).toBe("chief-pd");
    expect(resolveArchetypeForRole("001.003", "cat-mascot")).toBe("cat-mascot");
  });

  it("가로형·세로형 광장 모두에서 4대 명소를 월드 내부 안전 좌표에 배치한다", () => {
    for (const layout of ["landscape", "portrait"] as const) {
      const world = floorWorld(layout);
      const landmarks = computeLandmarkWorldPositions(world);
      expect(landmarks).toHaveLength(4);
      for (const item of landmarks) {
        expect(item.x).toBeGreaterThanOrEqual(40);
        expect(item.x).toBeLessThanOrEqual(world.width - 40);
        expect(item.y).toBeGreaterThanOrEqual(40);
        expect(item.y).toBeLessThanOrEqual(world.height - 40);
      }
    }
  });
});
