import { describe, expect, it } from "vitest";

import {
  applyStudioVrmHairSway,
  applyStudioVrmHairSwayPreset,
  countStudioVrmHairSwayScopes,
  hasStudioVrmHairSwayBones,
  inheritedStudioVrmHairSwayBones,
  keepStudioVrmHairSwayChains,
  matchStudioVrmHairSwayPreset,
  resetStudioVrmHairSwayScope,
  resolveStudioVrmHairSwayBones,
  resolveStudioVrmHairSwayHitRadiusScale,
  resolveStudioVrmHairSwayScope,
  resolveStudioVrmHairSwayScopeBones,
  sanitizeStudioVrmHairSwayAuthoring,
  setStudioVrmHairSwayBones,
  setStudioVrmHairSwayParam,
  STUDIO_VRM_HAIR_SWAY_BONES,
  STUDIO_VRM_HAIR_SWAY_MAX_CHAINS,
  STUDIO_VRM_HAIR_SWAY_PRESETS,
  studioVrmHairSwayChainScope,
  studioVrmHairSwayGroupForRole,
  studioVrmHairSwayPatchApplies,
} from "./studio-vrm-generate-hair-sway";
import { STUDIO_VRM_HAIR_AUTO_BONES, STUDIO_VRM_HAIR_RIG_MAX_BONES } from "./studio-vrm-hair-rig";

const CHAIN = { stiffness: 1.2, gravityPower: 0.1, dragForce: 0.6 };

describe("sanitizeStudioVrmHairSwayAuthoring", () => {
  it("drops neutral multipliers so untouched hair keeps the forge state key-free", () => {
    expect(sanitizeStudioVrmHairSwayAuthoring(undefined)).toBeUndefined();
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { stiffness: 1, gravity: 1, drag: 1 } })).toBeUndefined();
    expect(
      sanitizeStudioVrmHairSwayAuthoring({ global: { stiffness: 2.5 }, groups: { bang: { drag: 1 }, nope: { drag: 2 } } }),
    ).toEqual({ global: { stiffness: 2.5 } });
  });

  it("clamps every multiplier into its slider range", () => {
    expect(
      sanitizeStudioVrmHairSwayAuthoring({ global: { stiffness: 99, gravity: -4, drag: 0.1 } }),
    ).toEqual({ global: { stiffness: 3, gravity: 0, drag: 0.4 } });
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { hitRadius: 9 } })).toEqual({ global: { hitRadius: 2 } });
    expect(sanitizeStudioVrmHairSwayAuthoring({ groups: { bang: { hitRadius: -1 } } })).toEqual({
      groups: { bang: { hitRadius: 0 } },
    });
  });
});

describe("applyStudioVrmHairSway", () => {
  it("leaves the automatic tuning untouched when nothing was adjusted", () => {
    expect(applyStudioVrmHairSway(CHAIN, undefined, "bang")).toBe(CHAIN);
    expect(applyStudioVrmHairSway(CHAIN, { groups: { tail: { stiffness: 2 } } }, "bang")).toBe(CHAIN);
    // 충돌 반경은 움직임이 아니라 굵기라 흔들림 값은 그대로다.
    expect(applyStudioVrmHairSway(CHAIN, { global: { hitRadius: 1.5 } }, "bang")).toBe(CHAIN);
  });

  it("multiplies the collision radius across the global, group and strand scopes", () => {
    expect(resolveStudioVrmHairSwayHitRadiusScale(undefined, "bang")).toBe(1);
    const authoring = {
      global: { hitRadius: 1.5 },
      groups: { bang: { hitRadius: 0.5 } },
      chains: { "bang-blunt-1": { hitRadius: 2 } },
    };
    expect(resolveStudioVrmHairSwayHitRadiusScale(authoring, "side")).toBe(1.5);
    expect(resolveStudioVrmHairSwayHitRadiusScale(authoring, "bang", "bang-blunt-0")).toBeCloseTo(0.75, 12);
    expect(resolveStudioVrmHairSwayHitRadiusScale(authoring, "bang", "bang-blunt-1")).toBeCloseTo(1.5, 12);
  });

  it("multiplies the global and group multipliers and respects VRM ranges", () => {
    const authoring = { global: { stiffness: 2, drag: 1.6 }, groups: { tail: { stiffness: 1.5, gravity: 3 } } };
    const tuned = applyStudioVrmHairSway(CHAIN, authoring, "tail");
    expect(tuned.stiffness).toBeCloseTo(1.2 * 2 * 1.5, 9);
    expect(tuned.gravityPower).toBeCloseTo(0.3, 9);
    // dragForce 는 VRM 1.0 에서 0~1 이다.
    expect(tuned.dragForce).toBe(0.96);
    expect(applyStudioVrmHairSway({ ...CHAIN, dragForce: 0.9 }, authoring, "tail").dragForce).toBe(1);
  });

  it("maps hair part roles to sway groups, treating braid chains as tied hair", () => {
    expect(studioVrmHairSwayGroupForRole("bang")).toBe("bang");
    expect(studioVrmHairSwayGroupForRole("side")).toBe("side");
    expect(studioVrmHairSwayGroupForRole("back")).toBe("back");
    expect(studioVrmHairSwayGroupForRole("ahoge")).toBe("ahoge");
    expect(studioVrmHairSwayGroupForRole("tail")).toBe("tail");
    expect(studioVrmHairSwayGroupForRole("bun")).toBe("tail");
    expect(studioVrmHairSwayGroupForRole(undefined)).toBe("tail");
  });
});

describe("hair sway editing helpers", () => {
  it("applies presets globally while keeping group adjustments", () => {
    const grouped = setStudioVrmHairSwayParam(undefined, "bang", "stiffness", 2);
    const still = applyStudioVrmHairSwayPreset(grouped, "still");
    expect(matchStudioVrmHairSwayPreset(still)).toBe("still");
    expect(still?.groups?.bang).toEqual({ stiffness: 2 });
    expect(countStudioVrmHairSwayScopes(still)).toBe(2);
    expect(matchStudioVrmHairSwayPreset(applyStudioVrmHairSwayPreset(still, "auto"))).toBe("auto");
  });

  it("keeps the collision radius when a preset changes the motion", () => {
    // 프리셋은 움직임의 성격만 정한다. 작가가 키운 충돌 반경까지 지우면 프리셋을 고를 때마다
    // 머리카락이 다시 몸을 파고든다.
    const wide = setStudioVrmHairSwayParam(undefined, "global", "hitRadius", 1.5);
    expect(matchStudioVrmHairSwayPreset(wide)).toBe("auto");
    const bouncy = applyStudioVrmHairSwayPreset(wide, "bouncy");
    expect(matchStudioVrmHairSwayPreset(bouncy)).toBe("bouncy");
    expect(resolveStudioVrmHairSwayScope(bouncy, "global").hitRadius).toBe(1.5);
    expect(resolveStudioVrmHairSwayScope(applyStudioVrmHairSwayPreset(bouncy, "auto"), "global")).toEqual({
      stiffness: 1,
      gravity: 1,
      drag: 1,
      hitRadius: 1.5,
    });
    // 범위 되돌리기는 그 범위의 모든 배율을 자동으로 돌린다.
    expect(resetStudioVrmHairSwayScope(bouncy, "global")).toBeUndefined();
  });

  it("reports manual global edits as no preset and resets scopes back to automatic", () => {
    const manual = setStudioVrmHairSwayParam(undefined, "global", "gravity", 1.75);
    expect(matchStudioVrmHairSwayPreset(manual)).toBeNull();
    expect(resolveStudioVrmHairSwayScope(manual, "global")).toEqual({
      stiffness: 1,
      gravity: 1.75,
      drag: 1,
      hitRadius: 1,
    });
    expect(resetStudioVrmHairSwayScope(manual, "global")).toBeUndefined();
    const grouped = setStudioVrmHairSwayParam(manual, "side", "drag", 0.5);
    expect(resetStudioVrmHairSwayScope(grouped, "side")).toEqual({ global: { gravity: 1.75 } });
  });

  it("tunes one strand on top of the global and group multipliers", () => {
    const strand = studioVrmHairSwayChainScope("bang-blunt-1");
    let authoring = setStudioVrmHairSwayParam(undefined, "global", "stiffness", 2);
    authoring = setStudioVrmHairSwayParam(authoring, "bang", "stiffness", 1.5);
    authoring = setStudioVrmHairSwayParam(authoring, strand, "stiffness", 0.5);
    expect(authoring?.chains).toEqual({ "bang-blunt-1": { stiffness: 0.5 } });
    expect(resolveStudioVrmHairSwayScope(authoring, strand)).toEqual({
      stiffness: 0.5,
      gravity: 1,
      drag: 1,
      hitRadius: 1,
    });
    expect(countStudioVrmHairSwayScopes(authoring)).toBe(3);

    // 같은 묶음의 다른 가닥은 전체 × 묶음만, 고른 가닥은 전체 × 묶음 × 가닥 배율을 받는다.
    expect(applyStudioVrmHairSway(CHAIN, authoring, "bang", "bang-blunt-0").stiffness).toBeCloseTo(1.2 * 2 * 1.5, 9);
    expect(applyStudioVrmHairSway(CHAIN, authoring, "bang", "bang-blunt-1").stiffness).toBeCloseTo(1.2 * 2 * 1.5 * 0.5, 9);

    // 프리셋은 가닥 조정을 남기고, 가닥 되돌리기는 그 가닥만 지운다.
    expect(applyStudioVrmHairSwayPreset(authoring, "calm")?.chains).toEqual(authoring?.chains);
    expect(resetStudioVrmHairSwayScope(authoring, strand)?.chains).toBeUndefined();
  });

  it("keeps only well-formed strand ids, in a stable order, up to the cap", () => {
    const raw = {
      chains: {
        "side-right": { drag: 0.5 },
        "Bang-Upper": { drag: 0.5 },
        "../escape": { drag: 0.5 },
        "back-0": { gravity: 1 },
        "side-left": { stiffness: 2 },
      },
    };
    const sanitized = sanitizeStudioVrmHairSwayAuthoring(raw);
    expect(Object.keys(sanitized?.chains ?? {})).toEqual(["side-left", "side-right"]);

    const many = Object.fromEntries(
      Array.from({ length: STUDIO_VRM_HAIR_SWAY_MAX_CHAINS + 5 }, (_unused, index) => [`bang-${index}`, { stiffness: 2 }]),
    );
    expect(Object.keys(sanitizeStudioVrmHairSwayAuthoring({ chains: many })?.chains ?? {}))
      .toHaveLength(STUDIO_VRM_HAIR_SWAY_MAX_CHAINS);
  });

  it("drops strand tweaks of a previous hairstyle and counts only what the current hair has", () => {
    // 이전 헤어(울프컷)의 가닥 조정이 지금 헤어(히메컷)의 조정과 함께 남은 상태.
    const authoring = {
      groups: { bang: { stiffness: 2 }, tail: { drag: 0.5 } },
      chains: { "wolf-nape-left": { gravity: 2 }, "hime-lock-left": { stiffness: 0.5 } },
    };
    const present = [
      { id: "hime-lock-left", group: "side" as const },
      { id: "bang-blunt-0", group: "bang" as const },
    ];
    expect(keepStudioVrmHairSwayChains(authoring, present.map((chain) => chain.id))).toEqual({
      groups: authoring.groups,
      chains: { "hime-lock-left": { stiffness: 0.5 } },
    });
    // 걷어 낼 것이 없으면 같은 객체, 가닥 조정이 모두 사라지면 키도 지운다.
    const kept = { chains: { "hime-lock-left": { stiffness: 0.5 } } };
    expect(keepStudioVrmHairSwayChains(kept, ["hime-lock-left"])).toBe(kept);
    expect(keepStudioVrmHairSwayChains({ chains: { "wolf-nape-left": { gravity: 2 } } }, [])).toBeUndefined();

    // 묶은 머리(tail) 묶음과 울프컷 가닥은 지금 헤어에 없어 세지 않는다.
    expect(countStudioVrmHairSwayScopes(authoring)).toBe(4);
    expect(countStudioVrmHairSwayScopes(authoring, present)).toBe(2);
  });

  it("ships presets whose values stay inside the slider limits", () => {
    for (const preset of STUDIO_VRM_HAIR_SWAY_PRESETS) {
      const sanitized = sanitizeStudioVrmHairSwayAuthoring({ global: preset.params });
      expect(resolveStudioVrmHairSwayScope(sanitized, "global")).toEqual({ ...preset.params, hitRadius: 1 });
    }
  });
});

describe("hair sway bone count", () => {
  const strand = studioVrmHairSwayChainScope("bang-blunt-1");

  it("matches the rig's automatic layout and stays inside what the rig accepts", () => {
    expect(STUDIO_VRM_HAIR_SWAY_BONES.auto).toBe(STUDIO_VRM_HAIR_AUTO_BONES);
    expect(STUDIO_VRM_HAIR_SWAY_BONES.min).toBeGreaterThanOrEqual(1);
    expect(STUDIO_VRM_HAIR_SWAY_BONES.max).toBeLessThanOrEqual(STUDIO_VRM_HAIR_RIG_MAX_BONES);
  });

  it("rounds into 2~8, drops non-numbers and the global automatic value, but keeps a narrower scope's 3", () => {
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 0 } })).toEqual({ global: { bones: 2 } });
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 1 } })).toEqual({ global: { bones: 2 } });
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 5.4 } })).toEqual({ global: { bones: 5 } });
    // VRoid Studio 의 최대 입력(16)도 상한으로 자른다.
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 16 } })).toEqual({ global: { bones: 8 } });
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: "5" } })).toBeUndefined();
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: Number.NaN } })).toBeUndefined();
    // 전체의 자동값은 덮어쓸 것이 없어 키가 남지 않는다. 배율과 섞여도 본 수만 빠진다.
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 3 } })).toBeUndefined();
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 3, stiffness: 2 } })).toEqual({ global: { stiffness: 2 } });
    // 묶음·가닥의 3 은 위 범위(전체 5)를 덮어쓰는 값이라 남는다.
    expect(sanitizeStudioVrmHairSwayAuthoring({ global: { bones: 5 }, groups: { bang: { bones: 3 } }, chains: { "bang-blunt-1": { bones: 3 } } }))
      .toEqual({ global: { bones: 5 }, groups: { bang: { bones: 3 } }, chains: { "bang-blunt-1": { bones: 3 } } });
  });

  it("uses the nearest scope's value without multiplying: strand > group > global > automatic", () => {
    expect(resolveStudioVrmHairSwayBones(undefined, "bang", "bang-blunt-1")).toBe(3);
    const authoring = { global: { bones: 6 }, groups: { bang: { bones: 4 } }, chains: { "bang-blunt-1": { bones: 2 } } };
    expect(resolveStudioVrmHairSwayBones(authoring, "bang", "bang-blunt-1")).toBe(2);
    expect(resolveStudioVrmHairSwayBones(authoring, "bang", "bang-blunt-0")).toBe(4);
    expect(resolveStudioVrmHairSwayBones(authoring, "side", "side-left")).toBe(6);
    expect(resolveStudioVrmHairSwayScopeBones(authoring, "global")).toBe(6);
    expect(inheritedStudioVrmHairSwayBones(authoring, "global")).toBe(3);
    expect(inheritedStudioVrmHairSwayBones(authoring, "bang")).toBe(6);
    expect(inheritedStudioVrmHairSwayBones(authoring, strand, "bang")).toBe(4);
    // 배율 범위의 해석은 본 수를 섞지 않는다.
    expect(resolveStudioVrmHairSwayScope(authoring, strand)).toEqual({ stiffness: 1, gravity: 1, drag: 1, hitRadius: 1 });
  });

  it("stores a scope's value only while it differs from what the scope inherits", () => {
    let authoring = setStudioVrmHairSwayBones(undefined, "global", 5);
    expect(authoring).toEqual({ global: { bones: 5 } });
    authoring = setStudioVrmHairSwayBones(authoring, "bang", 3);
    expect(authoring?.groups).toEqual({ bang: { bones: 3 } });
    // 물려받는 값(전체 5)과 같아지면 그 범위의 값을 지워, 나중에 전체를 바꿀 때 따라가게 한다.
    expect(setStudioVrmHairSwayBones(authoring, "bang", 5)?.groups).toBeUndefined();
    authoring = setStudioVrmHairSwayBones(authoring, strand, 3, "bang");
    expect(authoring?.chains).toBeUndefined();
    authoring = setStudioVrmHairSwayBones(authoring, strand, 7, "bang");
    expect(authoring?.chains).toEqual({ "bang-blunt-1": { bones: 7 } });
    expect(setStudioVrmHairSwayBones(undefined, "global", 3)).toBeUndefined();
    // 배율을 바꿔도 그 범위의 본 수는 남는다.
    expect(setStudioVrmHairSwayParam(authoring, "bang", "drag", 1.2)?.groups).toEqual({ bang: { bones: 3, drag: 1.2 } });
  });

  it("is untouched by presets, ignored by preset matching and cleared with its scope", () => {
    const authoring = { global: { bones: 6, hitRadius: 1.5 }, groups: { tail: { bones: 2 } }, chains: { "bang-blunt-1": { bones: 4 } } };
    expect(matchStudioVrmHairSwayPreset(authoring)).toBe("auto");
    const calm = applyStudioVrmHairSwayPreset(authoring, "calm");
    expect(matchStudioVrmHairSwayPreset(calm)).toBe("calm");
    expect(calm?.global?.bones).toBe(6);
    expect(calm?.groups).toEqual(authoring.groups);
    expect(resetStudioVrmHairSwayScope(authoring, "global")?.global).toBeUndefined();
    expect(resetStudioVrmHairSwayScope(authoring, strand)?.chains).toBeUndefined();
    // 본 수만 정한 범위도 정리·집계 대상이다.
    expect(keepStudioVrmHairSwayChains(authoring, ["bang-blunt-1"])).toBe(authoring);
    expect(keepStudioVrmHairSwayChains(authoring, [])?.chains).toBeUndefined();
    expect(countStudioVrmHairSwayScopes(authoring)).toBe(3);
    // 움직임 배율은 그대로라 조율 값은 같은 객체다.
    expect(applyStudioVrmHairSway(CHAIN, authoring, "bang", "bang-blunt-1")).toBe(CHAIN);
  });

  it("does not count a bone count on a scope whose chains are all braids", () => {
    // 묶은 머리에서 묶음 본 수를 정한 뒤 땋은 머리로 바꾸면, 그 값은 효과도 표시도 없다.
    const present = [
      { id: "braid", group: "tail" as const, kind: "braid" as const },
      { id: "bang-split-left", group: "bang" as const, kind: "strand" as const },
    ];
    expect(countStudioVrmHairSwayScopes({ groups: { tail: { bones: 6 } } }, present)).toBe(0);
    expect(countStudioVrmHairSwayScopes({ groups: { tail: { bones: 6, drag: 1.2 } } }, present)).toBe(1);
    expect(countStudioVrmHairSwayScopes({ groups: { bang: { bones: 6 } } }, present)).toBe(1);
    expect(countStudioVrmHairSwayScopes({ chains: { braid: { bones: 6 } } }, present)).toBe(0);
    // 종류를 모르는 목록은 본 수를 받는 가닥으로 본다.
    expect(countStudioVrmHairSwayScopes({ groups: { tail: { bones: 6 } } }, [{ id: "tail-0", group: "tail" }])).toBe(1);
    expect(studioVrmHairSwayPatchApplies(undefined, true)).toBe(false);
    expect(studioVrmHairSwayPatchApplies({ bones: 6 }, false)).toBe(false);
    expect(studioVrmHairSwayPatchApplies({ bones: 6 }, true)).toBe(true);
    expect(studioVrmHairSwayPatchApplies({ bones: 6, stiffness: 2 }, false)).toBe(true);
  });

  it("tells whether any scope set a bone count", () => {
    expect(hasStudioVrmHairSwayBones(undefined)).toBe(false);
    expect(hasStudioVrmHairSwayBones({ global: { stiffness: 2 }, groups: { bang: { drag: 1.2 } } })).toBe(false);
    expect(hasStudioVrmHairSwayBones({ global: { bones: 5 } })).toBe(true);
    expect(hasStudioVrmHairSwayBones({ groups: { side: { bones: 3 } } })).toBe(true);
    expect(hasStudioVrmHairSwayBones({ chains: { "bang-blunt-1": { bones: 2 } } })).toBe(true);
  });
});
