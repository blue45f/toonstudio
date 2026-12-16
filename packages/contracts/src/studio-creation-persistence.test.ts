import { describe, expect, it } from "vitest";

import {
  CharacterIdentityAnchorBibleDocumentSchema,
  StudioCandidateDecisionDocumentSchema,
} from "./studio-creation-persistence";

describe("후보 결정 문서 계약", () => {
  it("묶음마다 채택 하나와 보류·재생성 결정을 받는다", () => {
    const parsed = StudioCandidateDecisionDocumentSchema.safeParse({
      version: 1,
      groups: [
        {
          groupId: "job-1",
          decisions: { "cand-1": "adopt", "cand-2": "hold", "cand-3": "regenerate" },
        },
        { groupId: "job-2", decisions: { "cand-4": "adopt" } },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("한 묶음에 채택이 둘이거나 묶음이 중복되면 거절한다", () => {
    const twoAdopted = StudioCandidateDecisionDocumentSchema.safeParse({
      version: 1,
      groups: [
        { groupId: "job-1", decisions: { "cand-1": "adopt", "cand-2": "adopt" } },
      ],
    });
    expect(twoAdopted.success).toBe(false);

    const duplicateGroup = StudioCandidateDecisionDocumentSchema.safeParse({
      version: 1,
      groups: [
        { groupId: "job-1", decisions: {} },
        { groupId: "job-1", decisions: {} },
      ],
    });
    expect(duplicateGroup.success).toBe(false);
  });
});

function anchor(overrides: Record<string, unknown> = {}) {
  return {
    characterId: "char-seoa",
    name: "서아",
    handle: "@seoa",
    fixed: {
      hairStyle: "긴 생머리",
      hairColor: "검은색",
      eyes: "갈색 눈",
      marks: ["왼쪽 눈썹 흉터"],
      outfitCore: "붉은 머플러",
      palette: [{ part: "머플러", code: "#C0392B" }],
      build: "마른 체형",
      extra: [],
      prohibitions: ["머리 색을 바꾸지 않는다"],
    },
    outfitVersions: ["교복", "사복"],
    ...overrides,
  };
}

describe("정체성 앵커 바이블 문서 계약", () => {
  it("고정 특징과 팔레트, 의상 버전을 받는다", () => {
    const parsed = CharacterIdentityAnchorBibleDocumentSchema.safeParse({
      version: 1,
      anchors: [
        anchor(),
        anchor({
          characterId: "char-minjun",
          name: "민준",
          handle: "@minjun",
          fixed: {
            hairStyle: "짧은 머리",
            hairColor: "갈색",
            eyes: "검은 눈",
            marks: [],
            outfitCore: "후드",
            palette: [{ part: "후드", code: "oklch(0.6 0.1 250)" }],
            build: "",
            extra: [],
            prohibitions: [],
          },
          outfitVersions: [],
        }),
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("호출명 중복, 잘못된 호출명, 잘못된 색상 코드를 거절한다", () => {
    const duplicateHandle = CharacterIdentityAnchorBibleDocumentSchema.safeParse({
      version: 1,
      anchors: [anchor(), anchor({ characterId: "char-other" })],
    });
    expect(duplicateHandle.success).toBe(false);

    const badHandle = CharacterIdentityAnchorBibleDocumentSchema.safeParse({
      version: 1,
      anchors: [anchor({ handle: "서아" })],
    });
    expect(badHandle.success).toBe(false);

    const badPalette = CharacterIdentityAnchorBibleDocumentSchema.safeParse({
      version: 1,
      anchors: [
        anchor({
          fixed: {
            ...anchor().fixed,
            palette: [{ part: "머플러", code: "빨강" }],
          },
        }),
      ],
    });
    expect(badPalette.success).toBe(false);
  });
});
