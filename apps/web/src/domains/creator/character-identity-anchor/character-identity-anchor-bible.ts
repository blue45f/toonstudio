/**
 * 정체성 앵커의 캐릭터 바이블 내보내기와 기존 구조 어댑터.
 *
 * 어댑터는 두 곳에서 앵커를 만든다.
 * - 캐릭터 시트 바이블(CharacterSheetBible): 실루엣·비대칭 요소·의상
 *   슬롯·공식 색 칩이 이미 있어 고정 토큰으로 옮기기 좋다.
 * - 이야기 바이블 캐릭터 카드(StudioStoryCharacter + 서술 시트):
 *   이름·기본 의상·외형 메모만 있어 빈 칸이 남는다. 빈 칸은 지어내지
 *   않고 그대로 비워, 패널의 완성도 표시에서 드러나게 한다.
 */

import {
  formatOklchCss,
  type CharacterSheetBible,
} from "../character-sheet-bible-studio/character-sheet-bible-engine";
import type { StudioStoryCharacter } from "../planning/story-bible";
import type { StudioStoryCharacterProfile } from "../planning/studio-character-profile";
import {
  ANGLE_OPTIONS,
  assembleIdentityPrompt,
  createIdentityAnchor,
  fixedTraitTokens,
  serializeIdentityAnchor,
  type CharacterIdentityAnchor,
  type IdentityPaletteColor,
} from "./character-identity-anchor";

/** "왼쪽 눈썹 흉터 · 은색 링" 같은 한 줄을 식별 요소 목록으로 나눈다. */
function splitMarks(text: string): readonly string[] {
  return text
    .split(/[·・/]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function chipColorText(bible: CharacterSheetBible, partPattern: RegExp): string {
  const chip = bible.colorChips.find(
    (entry) => entry.slotScope === "base" && partPattern.test(entry.partKo),
  );
  if (!chip) return "";
  const inParens = /\(([^)]+)\)/.exec(chip.partKo);
  return inParens ? inParens[1].trim() : chip.partKo;
}

/** 캐릭터 시트 바이블 한 장을 앵커로 옮긴다. 원본은 바꾸지 않는다. */
export function anchorFromCharacterSheetBible(
  bible: CharacterSheetBible,
): CharacterIdentityAnchor {
  const palette: IdentityPaletteColor[] = bible.colorChips
    .filter((chip) => chip.slotScope === "base")
    .map((chip) => ({ part: chip.partKo, code: formatOklchCss(chip.oklch) }));
  const defaultOutfit = bible.outfits[0];
  const outfitCore = defaultOutfit
    ? [defaultOutfit.silhouetteSummary, ...defaultOutfit.keyAccessories].join(", ")
    : "";
  return createIdentityAnchor({
    characterId: bible.id,
    name: bible.nameKo,
    handle: bible.nameEn,
    outfitVersions: bible.outfits.map((outfit) => outfit.labelKo),
    fixed: {
      hairStyle: bible.hairAndBuildNotes,
      hairColor: chipColorText(bible, /머리카락|헤어/),
      eyes: chipColorText(bible, /눈동자|홍채/),
      marks: splitMarks(bible.asymmetryPoints),
      outfitCore,
      palette,
      build: `${bible.silhouetteSignature} (키 ${bible.heightCm}cm, ${bible.headRatio}등신)`,
      prohibitions: bible.globalColoringProhibitions,
    },
  });
}

/**
 * 이야기 바이블 캐릭터 카드에서 앵커를 만든다.
 * 서술 시트의 외형 메모는 칸을 나눌 근거가 없어 고정 특징에 그대로 둔다.
 */
export function anchorFromStoryCharacter(
  character: StudioStoryCharacter,
  profile?: StudioStoryCharacterProfile | null,
): CharacterIdentityAnchor {
  return createIdentityAnchor({
    characterId: character.id,
    name: character.name,
    outfitVersions: character.defaultCostumeId ? [character.defaultCostumeId] : [],
    fixed: {
      outfitCore: character.defaultCostumeId ?? "",
      extra: profile?.appearanceNotes ? [profile.appearanceNotes] : [],
    },
  });
}

/**
 * 사람이 읽는 캐릭터 바이블 텍스트.
 * 고정 특징, 색상 코드, 각도별 재사용 지시문을 한 문서에 담는다.
 */
export function exportIdentityBibleText(anchor: CharacterIdentityAnchor): string {
  const tokens = fixedTraitTokens(anchor);
  const lines: string[] = [
    `# ${anchor.name} 캐릭터 바이블`,
    "",
    `호출명: ${anchor.handle}`,
    "",
    "## 고정 특징",
    "",
  ];
  if (tokens.length === 0) {
    lines.push("- 아직 입력된 고정 특징이 없어요.");
  } else {
    for (const token of tokens) lines.push(`- ${token.label}: ${token.value}`);
  }
  if (anchor.fixed.prohibitions.length > 0) {
    lines.push("", "## 하지 않기", "");
    for (const item of anchor.fixed.prohibitions) lines.push(`- ${item}`);
  }
  if (anchor.outfitVersions.length > 0) {
    lines.push("", "## 의상 버전", "");
    for (const version of anchor.outfitVersions) lines.push(`- ${version}`);
  }
  lines.push("", "## 재사용 지시문", "");
  lines.push("각도만 바꾼 예시다. 고정 특징 부분은 어느 각도에서도 같다.", "");
  for (const angle of ANGLE_OPTIONS.slice(0, 4)) {
    lines.push(`### ${angle.label}`, "", "```");
    lines.push(
      assembleIdentityPrompt(anchor, {
        angle: angle.fragment,
        expression: "",
        lighting: "",
        pose: "",
        outfitVersion: anchor.outfitVersions[0] ?? "",
      }),
    );
    lines.push("```", "");
  }
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * 기계가 읽는 바이블 JSON. 앵커 원본과 재사용 지시문을 함께 담아,
 * 다른 도구에 붙여 넣어도 고정 토큰이 떨어져 나가지 않게 한다.
 */
export function exportIdentityBibleJson(anchor: CharacterIdentityAnchor): string {
  const payload = {
    kind: "character-identity-bible",
    version: 1,
    anchor: JSON.parse(serializeIdentityAnchor(anchor)).anchor as unknown,
    fixedTokens: fixedTraitTokens(anchor),
    reusablePrompt: assembleIdentityPrompt(anchor),
  };
  return JSON.stringify(payload, null, 2);
}
