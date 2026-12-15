import { describe, expect, it } from "vitest";

import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";

import {
  CHARACTER_FACE_RENDER_PROP_EARS,
  CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL,
  characterFaceRenderBaseState,
  characterFaceRenderHash,
  resolveCharacterFaceRenderPlan,
  type CharacterFaceRenderInputs,
  type CharacterFaceRenderRequest,
} from "./character-face-render-plan";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";

import type { CharacterCapabilityProfile, CharacterHostSnapshot, CharacterRecipe, CharacterSlotEntry } from "./character-sculpt-contract";

const PROFILE: CharacterCapabilityProfile = {
  ...EMPTY_CHARACTER_CAPABILITY_PROFILE,
  status: "ready",
  modelId: "sample",
  modelName: "샘플",
  humanoid: true,
  propsReady: true,
  irisTintable: true,
  expressions: ["happy", "aa", "ou", "oh", "ee", "blink"],
  semanticMorphs: {
    eyeSize: "adaptive-mesh",
    eyeSpacing: "adaptive-mesh",
    eyeTilt: "adaptive-mesh",
    irisSize: "adaptive-mesh",
    noseHeight: "adaptive-mesh",
    noseWidth: "adaptive-mesh",
    mouthWidth: "adaptive-mesh",
    lipFullness: "adaptive-mesh",
    earSize: "adaptive-mesh",
  },
};

const SNAPSHOT: CharacterHostSnapshot = {
  forgeFace: { ...DEFAULT_AVATAR_FORGE_STATE.face },
  semanticMorphs: {},
  hairStyle: "none",
  hairBangStyle: "full",
  hairReplaceOriginal: false,
  hairBaseColor: "#2b2320",
  hairTipColor: "#4a3b33",
  proportionPresetId: null,
  bodyPresetId: "balanced",
  wardrobe: {},
  propIds: [],
  activePoseId: null,
  activeExpressionId: null,
  expressionWeights: {},
  customColors: {},
  irisColor: null,
  handSide: "both",
  lastHandPoseType: null,
};

function entry(id: string): CharacterSlotEntry {
  const found = findCharacterSlotEntry(id);
  if (!found) throw new Error(`카탈로그 항목 없음: ${id}`);
  return found;
}

function inputs(overrides: {
  readonly snapshot?: Partial<CharacterHostSnapshot>;
  readonly recipe?: Partial<CharacterRecipe["slots"]>;
  readonly profile?: Partial<CharacterCapabilityProfile>;
  readonly modelKey?: string;
} = {}): CharacterFaceRenderInputs {
  const recipe = createEmptyCharacterRecipe();
  return {
    modelKey: overrides.modelKey ?? "sample#1#0",
    profile: { ...PROFILE, ...overrides.profile },
    snapshot: { ...SNAPSHOT, ...overrides.snapshot },
    recipe: { ...recipe, slots: { ...recipe.slots, ...overrides.recipe } },
  };
}

function request(id: string, source: CharacterFaceRenderInputs | null = inputs()): CharacterFaceRenderRequest {
  const plan = resolveCharacterFaceRenderPlan(entry(id), source);
  if (!plan.renderable) throw new Error(`렌더 계획 없음: ${id}`);
  return plan.request;
}

describe("얼굴 파츠 카드 렌더 계획(G11)", () => {
  it("카드는 커밋된 얼굴에서 그 슬롯만 바꾼 상태를 그린다(다른 슬롯은 유지)", () => {
    const source = inputs({
      snapshot: {
        forgeFace: { headWidth: 1.06, headHeight: 0.97, headDepth: 1.02, cheekVolume: 0.62, chinLength: 0.95 },
        semanticMorphs: { eyeSize: 0.7, noseHeight: 0.6, mouthWidth: 0.4 },
        irisColor: "#3B6FB6",
      },
      recipe: { mouth: "mouth:natural-smile" },
    });
    const sharp = request("eyes:sharp", source);
    expect(sharp.kind).toBe("eyes");
    // 눈 슬롯 값은 카드 값으로 바뀌고 코 · 입은 커밋된 값 그대로다.
    expect(sharp.state.semanticMorphs).toEqual({ eyeSize: -0.3, eyeSpacing: -0.15, eyeTilt: 0.45, noseHeight: 0.6, mouthWidth: 0.4 });
    expect(sharp.state.face).toEqual(source.snapshot.forgeFace);
    expect(sharp.state.irisColor).toBe("#3b6fb6");
    // 커밋된 입 카드의 표정 하한도 입의 일부라 유지한다.
    expect(sharp.state.expressionWeights).toEqual({ happy: 0.2 });

    const shape = request("face-shape:long", source);
    expect(shape.base.face).toEqual(DEFAULT_AVATAR_FORGE_STATE.face);
    expect(shape.state.face).toEqual({ headWidth: 0.95, headHeight: 1.12, headDepth: 1, cheekVolume: 0.28, chinLength: 1.12 });
    expect(shape.state.semanticMorphs).toEqual({ eyeSize: 0.7, noseHeight: 0.6, mouthWidth: 0.4 });

    const grin = request("mouth:wide-grin", source);
    // 입 카드는 커밋된 입 하한 대신 자기 하한을 쓴다.
    expect(grin.base.expressionWeights).toEqual({});
    expect(grin.state.expressionWeights).toEqual({ happy: 0.45, aa: 0.15 });
    expect(grin.state.semanticMorphs).toEqual({ eyeSize: 0.7, noseHeight: 0.6, mouthWidth: 0.4, lipFullness: 0.05 });

    const blue = request("irises:green", source);
    expect(blue.base.irisColor).toBeNull();
    expect(blue.state.irisColor).toBe("#3f8f5a");
    expect(request("irises:large", source).state.irisColor).toBeNull();
  });

  it("캐시 키: 값이 같으면 같은 키, 다른 슬롯 선택이 바뀌면 다른 키, 같은 슬롯의 커밋 값은 키에 들어가지 않는다", () => {
    const base = request("eyes:cat").key;
    expect(request("eyes:cat").key).toBe(base);
    // 키 순서 · 부동소수 잔차가 달라도 같은 값이면 같은 키다.
    expect(request("eyes:cat", inputs({ snapshot: { semanticMorphs: { noseWidth: 0.1, noseHeight: 0.2 } } })).key)
      .toBe(request("eyes:cat", inputs({ snapshot: { semanticMorphs: { noseHeight: 0.2 + 1e-9, noseWidth: 0.1 } } })).key);
    // 다른 슬롯(코 · 얼굴형 · 홍채 색 · 입)의 선택이 바뀌면 다른 키다.
    expect(request("eyes:cat", inputs({ snapshot: { semanticMorphs: { noseHeight: 0.6 } } })).key).not.toBe(base);
    expect(request("eyes:cat", inputs({ snapshot: { forgeFace: { ...SNAPSHOT.forgeFace, headWidth: 1.08 } } })).key).not.toBe(base);
    expect(request("eyes:cat", inputs({ snapshot: { irisColor: "#b83a3a" } })).key).not.toBe(base);
    expect(request("eyes:cat", inputs({ recipe: { mouth: "mouth:wide-grin" } })).key).not.toBe(base);
    // 같은 슬롯(눈)의 커밋 값은 카드가 덮으므로 키가 그대로다(다시 그리지 않는다).
    expect(request("eyes:cat", inputs({ snapshot: { semanticMorphs: { eyeSize: 0.55, eyeTilt: -0.4 } } })).key).toBe(base);
    // 카드 · 모델이 다르면 다른 키다.
    expect(request("eyes:sharp").key).not.toBe(base);
    expect(request("eyes:cat", inputs({ modelKey: "sample#2#0" })).key).not.toBe(base);
    expect(characterFaceRenderHash({ a: 1, b: [2, 3] })).toBe(characterFaceRenderHash({ b: [2, 3], a: 1 }));
  });

  it("기준 상태는 카드 슬롯만 중립으로 비운다", () => {
    const source = inputs({ snapshot: { semanticMorphs: { eyeSize: 0.5, irisSize: 0.4, earSize: -0.3 }, irisColor: "#123456" } });
    expect(characterFaceRenderBaseState("eyes", source).semanticMorphs).toEqual({ irisSize: 0.4, earSize: -0.3 });
    expect(characterFaceRenderBaseState("irises", source)).toMatchObject({ semanticMorphs: { eyeSize: 0.5, earSize: -0.3 }, irisColor: null });
    expect(characterFaceRenderBaseState("ears", source).semanticMorphs).toEqual({ eyeSize: 0.5, irisSize: 0.4 });
    expect(characterFaceRenderBaseState("nose", source).irisColor).toBe("#123456");
  });

  it("지원하지 않는 모델 · 불가 카드 · 소품 귀는 렌더하지 않고 도해(와 사유)로 폴백한다", () => {
    const noMorph = inputs({ profile: { semanticMorphs: EMPTY_CHARACTER_CAPABILITY_PROFILE.semanticMorphs } });
    for (const id of ["eyes:cat", "face-shape:oval", "irises:blue", "mouth:pout"]) {
      expect(resolveCharacterFaceRenderPlan(entry(id), noMorph)).toEqual({ renderable: false, reason: CHARACTER_FACE_RENDER_UNSUPPORTED_MODEL });
    }
    // 모델을 불러오는 중이면 사유 없이 도해다.
    expect(resolveCharacterFaceRenderPlan(entry("eyes:cat"), inputs({ profile: { status: "loading" } })))
      .toEqual({ renderable: false, reason: null });
    // 셰이퍼가 없으면(저장소 비어 있음) 렌더하지 않는다.
    expect(resolveCharacterFaceRenderPlan(entry("eyes:cat"), null)).toEqual({ renderable: false, reason: null });
    // 이 모델에서 불가한 카드(홍채 틴트 없음)는 기존 불가 배지가 사유를 보여 주고 도해를 유지한다.
    expect(resolveCharacterFaceRenderPlan(entry("irises:blue"), inputs({ profile: { irisTintable: false } })))
      .toEqual({ renderable: false, reason: null });
    expect(resolveCharacterFaceRenderPlan(entry("irises:large"), inputs({ profile: { irisTintable: false } })).renderable).toBe(true);
    expect(resolveCharacterFaceRenderPlan(entry("ears:elf"), inputs())).toEqual({ renderable: false, reason: CHARACTER_FACE_RENDER_PROP_EARS });
    expect(resolveCharacterFaceRenderPlan(entry("ears:large"), inputs()).renderable).toBe(true);
    // 얼굴 카드가 아니면 렌더 계획이 없다.
    const hair = listHairEntry();
    expect(resolveCharacterFaceRenderPlan(hair, inputs())).toEqual({ renderable: false, reason: null });
  });

  it("부분 지원 카드는 모델이 받는 값만 그린다(확정 계획과 같다)", () => {
    const partial = inputs({ profile: { semanticMorphs: { ...PROFILE.semanticMorphs, eyeTilt: null, lipFullness: null } } });
    expect(request("eyes:cat", partial).state.semanticMorphs).toEqual({ eyeSize: 0.1 });
    expect(request("mouth:thin", partial).state.semanticMorphs).toEqual({ mouthWidth: 0.1 });
    // 모델이 받는 값이 하나도 없는 카드는 불가(기존 사유)라 도해로 남는다.
    expect(resolveCharacterFaceRenderPlan(entry("mouth:plump"), partial)).toEqual({ renderable: false, reason: null });
    // 모델에 없는 표정은 하한에서 빠진다.
    expect(request("mouth:teeth-smile", inputs({ profile: { expressions: ["happy"] } })).state.expressionWeights).toEqual({ happy: 0.5 });
  });
});

function listHairEntry(): CharacterSlotEntry {
  const found = findCharacterSlotEntry("hair:bob") ?? findCharacterSlotEntry("hair:short");
  if (!found) throw new Error("헤어 카드 없음");
  return found;
}
