import { describe, expect, it } from "vitest";

import { CHARACTER_SHEET_PRESETS } from "../character-sheet-bible-studio/character-sheet-bible-engine";
import {
  anchorFromCharacterSheetBible,
  anchorFromStoryCharacter,
  exportIdentityBibleJson,
  exportIdentityBibleText,
} from "./character-identity-anchor-bible";
import { checkCutConsistency } from "./character-identity-anchor-check";
import {
  EMPTY_VARIABLE_ATTRIBUTES,
  assembleIdentityPrompt,
  createIdentityAnchor,
  fixedTraitTokens,
  identityAnchorCompleteness,
  normalizeIdentityHandle,
  normalizePaletteCode,
  parseIdentityAnchor,
  serializeIdentityAnchor,
  type CharacterIdentityAnchor,
} from "./character-identity-anchor";

function sampleAnchor(): CharacterIdentityAnchor {
  return createIdentityAnchor({
    characterId: "seoa",
    name: "윤서아",
    handle: "SeoA",
    outfitVersions: ["교복", "사복"],
    fixed: {
      hairStyle: "어깨 아래 긴 생머리, 앞머리 없음",
      hairColor: "흑청",
      eyes: "앰버 골드 눈동자",
      marks: ["왼쪽 눈썹 바깥쪽 흉터", "오른쪽 귀 금색 드롭 이어링"],
      outfitCore: "네이비 블레이저와 버건디 리본",
      palette: [
        { part: "머리카락", code: "#1b2432" },
        { part: "리본", code: "#7a1f2b" },
        { part: "잘못된 색", code: "빨강" },
      ],
      build: "166cm, 마른 체형",
      prohibitions: ["순흑 통채우기 금지"],
    },
  });
}

describe("createIdentityAnchor", () => {
  it("빈 칸과 중복을 정리하고 잘못된 색상 코드는 버린다", () => {
    const anchor = sampleAnchor();
    expect(anchor.handle).toBe("@seoa");
    expect(anchor.fixed.palette).toEqual([
      { part: "머리카락", code: "#1B2432" },
      { part: "리본", code: "#7A1F2B" },
    ]);
    const sparse = createIdentityAnchor({
      characterId: " x ",
      name: "  ",
      fixed: { marks: ["점", "점", " "] },
    });
    expect(sparse.characterId).toBe("x");
    expect(sparse.name).toBe("x");
    expect(sparse.fixed.marks).toEqual(["점"]);
    expect(sparse.handle).toBe("@x");
  });

  it("색상 코드와 호출명을 한 모양으로 맞춘다", () => {
    expect(normalizePaletteCode("#abc")).toBe("#AABBCC");
    expect(normalizePaletteCode("oklch(0.56 0.14 252)")).toBe("oklch(0.56 0.14 252)");
    expect(normalizePaletteCode("red")).toBeNull();
    expect(normalizeIdentityHandle("윤서아", "char-1")).toBe("@char-1");
    expect(normalizeIdentityHandle("@Seo A!", "char-1")).toBe("@seo-a");
  });

  it("고정 토큰과 완성도를 뽑는다", () => {
    const anchor = sampleAnchor();
    const tokens = fixedTraitTokens(anchor);
    expect(tokens.map((token) => token.category)).toContain("mark");
    expect(tokens.filter((token) => token.category === "palette")).toHaveLength(2);
    expect(identityAnchorCompleteness(anchor)).toMatchObject({ filled: 7, total: 7 });
    const empty = createIdentityAnchor({ characterId: "e", name: "빈 캐릭터" });
    expect(identityAnchorCompleteness(empty).missingLabels).toContain("머리 모양");
    expect(fixedTraitTokens(empty)).toEqual([]);
  });
});

describe("assembleIdentityPrompt", () => {
  it("가변 속성을 바꿔도 고정 부분은 글자까지 같다", () => {
    const anchor = sampleAnchor();
    const front = assembleIdentityPrompt(anchor, {
      ...EMPTY_VARIABLE_ATTRIBUTES,
      angle: "정면 각도",
      expression: "밝게 웃는 표정",
    });
    const back = assembleIdentityPrompt(anchor, {
      ...EMPTY_VARIABLE_ATTRIBUTES,
      angle: "뒷모습 각도",
      lighting: "노을빛",
      outfitVersion: "사복",
    });
    const fixedOf = (prompt: string) =>
      prompt.split("\n").find((line) => line.startsWith("[고정 특징]"));
    expect(fixedOf(front)).toBe(fixedOf(back));
    expect(front).toContain("왼쪽 눈썹 바깥쪽 흉터");
    expect(front).toContain("#1B2432");
    expect(back).toContain("의상: 사복");
    expect(back).toContain("[하지 않기] 순흑 통채우기 금지");
  });

  it("가변 속성이 없으면 이번 컷 줄을 넣지 않는다", () => {
    const prompt = assembleIdentityPrompt(sampleAnchor());
    expect(prompt).not.toContain("[이번 컷]");
    expect(prompt).toContain("윤서아 (@seoa)");
  });
});

describe("serialize / parse", () => {
  it("왕복해도 앵커가 같다", () => {
    const anchor = sampleAnchor();
    expect(parseIdentityAnchor(serializeIdentityAnchor(anchor))).toEqual(anchor);
  });

  it("깨진 입력은 null, 부분적으로 깨진 칸은 비워서 살린다", () => {
    expect(parseIdentityAnchor("not json")).toBeNull();
    expect(parseIdentityAnchor(JSON.stringify({ version: 2, anchor: {} }))).toBeNull();
    const partial = parseIdentityAnchor(
      JSON.stringify({
        version: 1,
        anchor: { characterId: "a", name: "가", fixed: { hairColor: 3, marks: ["점", 1] } },
      }),
    );
    expect(partial?.fixed.hairColor).toBe("");
    expect(partial?.fixed.marks).toEqual(["점"]);
  });
});

describe("checkCutConsistency", () => {
  const anchor = sampleAnchor();

  it("고정 특징과 맞는 설명은 통과한다", () => {
    const result = checkCutConsistency(anchor, {
      description: "정면 얼굴 클로즈업, 검은 머리, 왼쪽 눈썹 흉터와 금색 드롭 이어링 보임",
      tags: ["#1B2432"],
    });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.score).toBe(100);
  });

  it("머리 색과 눈 색이 다르면 충돌로 잡는다", () => {
    const result = checkCutConsistency(anchor, {
      description: "금발 머리, 파란 눈동자",
    });
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.id)).toEqual(
      expect.arrayContaining(["hair-color-conflict", "eyes-color-conflict"]),
    );
  });

  it("다른 부위 색은 머리 색 충돌로 잡지 않는다", () => {
    const result = checkCutConsistency(anchor, {
      description: "머리는 묶었고 빨간 리본을 달았다",
    });
    expect(result.issues.filter((issue) => issue.id === "hair-color-conflict")).toEqual([]);
  });

  it("식별 요소 좌우 뒤집힘과 삭제를 잡는다", () => {
    const flipped = checkCutConsistency(anchor, {
      description: "오른쪽 눈썹 흉터가 보인다",
    });
    expect(flipped.issues.some((issue) => issue.id.startsWith("mark-side-flip"))).toBe(true);
    const removed = checkCutConsistency(anchor, { description: "흉터 없음, 깨끗한 얼굴" });
    expect(removed.issues.some((issue) => issue.id.startsWith("mark-removed"))).toBe(true);
  });

  it("얼굴 컷에서 식별 요소가 빠지면 주의, 팔레트 밖 코드는 주의", () => {
    const result = checkCutConsistency(anchor, {
      description: "얼굴 클로즈업, 배경은 #00FF00",
    });
    expect(result.warnCount).toBeGreaterThanOrEqual(3);
    expect(result.ok).toBe(true);
    expect(result.score).toBeLessThan(100);
  });

  it("금지 항목과 빈 설명을 처리한다", () => {
    const banned = checkCutConsistency(anchor, { description: "순흑 통채우기 그림자" });
    expect(banned.conflictCount).toBe(1);
    expect(checkCutConsistency(anchor, {}).issues).toEqual([]);
  });
});

describe("어댑터와 바이블 내보내기", () => {
  it("캐릭터 시트 바이블에서 앵커를 만든다", () => {
    const anchor = anchorFromCharacterSheetBible(CHARACTER_SHEET_PRESETS[0]);
    expect(anchor.name).toBe("강태현");
    expect(anchor.handle).toBe("@kang-taehyun");
    expect(anchor.fixed.marks.length).toBeGreaterThanOrEqual(2);
    expect(anchor.fixed.palette.length).toBeGreaterThan(0);
    expect(anchor.fixed.palette[0].code).toMatch(/^oklch\(/);
    expect(anchor.outfitVersions.length).toBe(5);
    expect(anchor.fixed.prohibitions.length).toBeGreaterThan(0);
  });

  it("이야기 바이블 카드에서는 빈 칸을 지어내지 않는다", () => {
    const anchor = anchorFromStoryCharacter(
      {
        id: "char-1",
        name: "서하진",
        aliases: [],
        defaultCostumeId: "동복 교복",
        defaultAppearanceId: null,
      },
      {
        characterId: "char-1",
        personality: "",
        speechStyle: "",
        background: "",
        motivation: "",
        signatureLines: [],
        appearanceNotes: "왼뺨 점 하나",
      },
    );
    expect(anchor.fixed.outfitCore).toBe("동복 교복");
    expect(anchor.fixed.extra).toEqual(["왼뺨 점 하나"]);
    expect(anchor.fixed.hairColor).toBe("");
  });

  it("바이블 텍스트와 JSON에 고정 특징과 재사용 지시문이 들어간다", () => {
    const anchor = sampleAnchor();
    const text = exportIdentityBibleText(anchor);
    expect(text).toContain("# 윤서아 캐릭터 바이블");
    expect(text).toContain("#7A1F2B");
    expect(text).toContain("## 재사용 지시문");
    expect(text.match(/\[고정 특징\]/g)).toHaveLength(4);
    const json = JSON.parse(exportIdentityBibleJson(anchor)) as {
      kind: string;
      reusablePrompt: string;
      fixedTokens: unknown[];
    };
    expect(json.kind).toBe("character-identity-bible");
    expect(json.reusablePrompt).toContain("왼쪽 눈썹 바깥쪽 흉터");
    expect(json.fixedTokens.length).toBeGreaterThan(0);
  });
});
