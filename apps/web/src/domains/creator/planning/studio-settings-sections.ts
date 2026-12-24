/**
 * 설정 화면에서 제목을 눌러 펼치는 구역의 검색 낱말.
 *
 * 이름과 위치는 화면이 쓰는 구역 이름표에서 가져오고, 여기에는 작가가 그 안의 조작을 부르는 말만 적는다.
 * 글꼴·문단·선 보정·페이지 구역처럼 이미 제 항목이 있는 구역은 적지 않는다.
 */
import { inspectorSectionLabel } from "../studio-inspector-density";

import type { StudioInspectorFocusTarget } from "../studio-inspector-focus";
import type { StudioInspectorActionContext } from "../inspector/studio-inspector-actions";
import type { TerminologyAlias } from "@toonstudio/studio-command-registry";

/** 요소를 골라야 화면에 나오는 설정과, 그때 고를 것. */
const SELECTION_NEEDS = {
  cut: { types: ["frame"], ko: "컷을", en: "a cut" },
  "effect-lines": { types: ["focusLines", "speedLines"], ko: "집중선이나 속도선을", en: "focus or speed lines" },
  drawn: { types: ["draw"], ko: "그린 선이나 도형을", en: "a drawn line or shape" },
  balloon: { types: ["bubble"], ko: "말풍선을", en: "a speech balloon" },
  image: { types: ["image"], ko: "이미지를", en: "an image" },
  text: { types: ["text"], ko: "글자를", en: "text" },
  "image-or-text": { types: ["image", "text", "sticker"], ko: "이미지나 글자를", en: "an image or text" },
  placeable: { types: ["image", "bubble"], ko: "이미지나 말풍선, 컷 안에 든 요소를", en: "an image, a speech balloon, or something inside a cut" },
} as const satisfies Readonly<Record<string, { readonly types: readonly string[]; readonly ko: string; readonly en: string }>>;

export type StudioSelectionNeed = keyof typeof SELECTION_NEEDS;

export function isStudioSelectionNeedMet(need: StudioSelectionNeed, context: StudioInspectorActionContext): boolean {
  if (!context.hasSelection || context.selectedType === null) return false;
  if (need === "placeable" && context.insideCut === true) return true;
  return (SELECTION_NEEDS[need].types as readonly string[]).includes(context.selectedType);
}

/** 고를 것을 알려 주는 짧은 안내와 이유. `[한국어, 영어]` 짝이다. */
export function studioSelectionNeedCopy(need: StudioSelectionNeed) {
  const { ko, en } = SELECTION_NEEDS[need];
  return {
    hint: [`${ko} 먼저 선택하세요`, `Select ${en} first`],
    reason: [`이 설정은 ${ko} 골랐을 때만 나와요.`, `You'll see this setting after you select ${en}.`],
  } as const;
}

export const STUDIO_SELECTION_NEED_COPY = (Object.keys(SELECTION_NEEDS) as StudioSelectionNeed[])
  .flatMap((need) => Object.values(studioSelectionNeedCopy(need)));

export interface StudioSettingsSection {
  readonly section: StudioInspectorFocusTarget;
  readonly labelEn: string;
  readonly description: string;
  readonly words: readonly string[];
  readonly aliases?: readonly TerminologyAlias[];
  readonly needs?: StudioSelectionNeed;
}

/** 다른 앱 이름은 각 앱의 공식 설명서에서 확인한 것만 적는다. */
const inEnglish = (vendor: TerminologyAlias["vendor"], ...terms: string[]) =>
  terms.map((term): TerminologyAlias => ({ vendor, term, locale: "en" }));

export const STUDIO_SETTINGS_SECTIONS: readonly StudioSettingsSection[] = [
  {
    section: "tool.rulers",
    labelEn: "Rulers and guides",
    description: "원근자와 아이소메트릭 격자를 켜고, 곡선자·평행선자·동심원자·방사선자·어안자를 놓아 선을 맞춰요.",
    words: ["고급 자", "특수 자", "곡선 자", "평행선 자", "동심원 자", "방사선 자", "어안 자", "아이소메트릭 격자", "등각 격자", "육각 격자", "isometric grid", "ruler"],
    aliases: [
      ...inEnglish("csp", "Special ruler", "Parallel line", "Radial line", "Concentric circle"),
      ...inEnglish("krita", "Parallel Ruler", "Concentric Ellipse", "Fish Eye Point"),
    ],
  },
  {
    section: "tool.symmetry",
    labelEn: "Symmetry ruler",
    description: "세로, 가로, 방사, 만화경, 간격 대칭을 고르고 갈래 수와 중심을 정해요.",
    words: ["방사 대칭", "만화경", "만다라", "대칭축", "갈래 수", "symmetry", "mandala", "kaleidoscope"],
  },
  {
    section: "element.shape-style",
    labelEn: "Shape style",
    description: "그린 선이나 도형의 선 색과 굵기, 채우기, 선 모양을 바꾸고 경로를 다듬어요.",
    words: ["선 색", "선 굵기", "채우기 색상", "그라데이션 채우기", "패턴 채우기", "선 스타일", "점 편집", "stroke", "fill", "path"],
    needs: "drawn",
  },
  {
    section: "element.bubble",
    labelEn: "Speech balloon style",
    description: "말풍선의 색과 테두리, 모양, 꼬리 방향과 길이, 꼬리가 가리킬 대상을 정해요.",
    words: ["말풍선 꼬리", "꼬리 방향", "말풍선 모양", "말풍선 색", "balloon tail", "balloon shape"],
    needs: "balloon",
  },
  {
    section: "element.constraints",
    labelEn: "Placement limits",
    description: "컷 안에 가두기, 비율 잠금, 컷이나 캔버스에 꽉 채우기를 정해요.",
    words: ["비율 잠금", "종횡비", "꽉 채우기", "패널 안에 가두기", "lock aspect ratio", "fit to panel"],
    needs: "placeable",
  },
  {
    section: "element.blend-extended",
    labelEn: "Extended blend",
    description: "고른 이미지와 바로 아래 이미지를 비비드 라이트, 하드 믹스 같은 확장 혼합 방식으로 합쳐요.",
    words: ["블렌드 병합", "선형 닷지", "비비드 라이트", "하드 믹스", "linear dodge", "vivid light", "hard mix"],
    needs: "image",
  },
  {
    section: "element.layout",
    labelEn: "Slant",
    description: "이미지나 글자를 가로·세로로 비스듬히 기울여요.",
    words: ["비스듬히", "스큐", "skew", "shear"],
    needs: "image-or-text",
  },
  {
    section: "element.effect-lines",
    labelEn: "Focus and speed lines",
    description: "집중선과 속도선의 프리셋, 선 개수와 굵기를 바꿔요.",
    words: ["집중선 설정", "속도선 설정", "효과선", "선 개수", "focus lines", "speed lines"],
    needs: "effect-lines",
  },
  {
    section: "element.typography-appearance",
    labelEn: "Text outline and shadow",
    description: "글자 외곽선과 그림자를 켜고 색과 굵기를 정해요.",
    words: ["글자 외곽선", "글자 테두리", "글자 그림자", "text outline", "text shadow"],
    needs: "text",
  },
  {
    section: "element.typography-advanced",
    labelEn: "Advanced typesetting",
    description: "글자 효과를 고르고, 곡선이나 원을 따라 글자를 놓아요.",
    words: ["곡선 텍스트", "원형 텍스트", "글자 효과", "text on a path", "circular text"],
    needs: "text",
  },
];

/** 구역을 찾아가는 길. 그리기 구역은 «도구 속성» 팔레트 안에, 나머지는 «선택 항목» 탭 안에 있다. */
export function studioSettingsSectionPlace(section: StudioInspectorFocusTarget): string {
  const parent = section.startsWith("tool.") ? "그리기 팔레트 › 도구 속성" : "설정 › 선택 항목";
  return `${parent} › ${inspectorSectionLabel(section) ?? section}`;
}
