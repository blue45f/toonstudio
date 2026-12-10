/**
 * 무드보드 재료 조합 · 구도(윤곽/깊이) 및 화풍 참조 강도 스티어링 · 출처 영수증(C2PA 호환) 컴파일러.
 *
 * - 외부 상용 서비스 코드·상표 의존 없는 100% 클린룸 순수 도메인 모듈.
 * - 결정론적 지시문 합성 및 SHA-256 기반 출처(Provenance) 매니페스트 JSON을 생성한다.
 */

import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { CreativeImageOperation, CreativeImageReference, CreativeImageResult } from "./creative-image-engine";

export type ConceptIngredientKind =
  | "structure"
  | "style"
  | "lighting"
  | "palette"
  | "subject"
  | "texture";

export interface ConceptBoardIngredient {
  readonly id: string;
  readonly kind: ConceptIngredientKind;
  readonly labelKo: string;
  readonly directiveEn: string;
  readonly weight: number;
}

export interface ConceptMoodboardPreset {
  readonly id: string;
  readonly titleKo: string;
  readonly summaryKo: string;
  readonly structureStrength: number;
  readonly styleStrength: number;
  readonly ingredients: readonly Omit<ConceptBoardIngredient, "id">[];
}

export interface ReferenceSteeringConfig {
  readonly structureStrength: number;
  readonly styleStrength: number;
  readonly preserveSubjectLikeness: boolean;
  readonly trainingOptOut: boolean;
  readonly ingredients: readonly ConceptBoardIngredient[];
}

export interface CompiledConceptDirection {
  readonly mergedPrompt: string;
  readonly steeringSummaryKo: string;
  readonly structureBand: "low" | "balanced" | "strict";
  readonly styleBand: "subtle" | "balanced" | "strong";
  readonly ingredientCount: number;
}

export interface ContentProvenanceReceipt {
  readonly schemaVersion: "toonstudio.content-provenance.1";
  readonly receiptId: string;
  readonly generatedAtIso: string;
  readonly resultId: string;
  readonly operation: CreativeImageOperation;
  readonly model: string;
  readonly dimensions: { readonly width: number; readonly height: number };
  readonly c2paClaimStatus: "manifest-ready";
  readonly synthIdPolicy: "preserve-upstream-watermark";
  readonly trainingOptOut: boolean;
  readonly steering: {
    readonly structureStrength: number;
    readonly styleStrength: number;
    readonly preserveSubjectLikeness: boolean;
    readonly referenceRoles: readonly CreativeImageReference["role"][];
    readonly ingredientLabelsKo: readonly string[];
  };
  readonly recipeSha256: string;
  readonly disclosureLabelKo: string;
}

export const CONCEPT_INGREDIENT_KIND_LABELS: Readonly<
  Record<ConceptIngredientKind, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  structure: { ko: "구도·깊이", en: "Structure & depth" },
  style: { ko: "화풍·필치", en: "Style & brushwork" },
  lighting: { ko: "광원·색온도", en: "Lighting & Kelvin" },
  palette: { ko: "색채 조화", en: "Color palette" },
  subject: { ko: "인물·소품 고정", en: "Subject lock" },
  texture: { ko: "질감·마감", en: "Surface texture" },
});

export const CONCEPT_MOODBOARD_PRESETS: readonly ConceptMoodboardPreset[] = Object.freeze([
  {
    id: "sunset-lyric-webtoon",
    titleKo: "서정 황혼 웹툰 보드",
    summaryKo: "역광 림라이트와 부드러운 셀 음영으로 인물의 감정선을 강조해요.",
    structureStrength: 0.75,
    styleStrength: 0.8,
    ingredients: [
      {
        kind: "structure",
        labelKo: "삼분할 바스트업 + 시선 여백 확보",
        directiveEn: "Rule-of-thirds medium close-up with clean speech-balloon headroom",
        weight: 0.8,
      },
      {
        kind: "lighting",
        labelKo: "4200K 노을 역광 + 림라이트 분리",
        directiveEn: "4200K warm sunset backlight with crisp rim-light edge separation",
        weight: 0.85,
      },
      {
        kind: "style",
        labelKo: "깔끔한 한국 웹툰 펜선 + 2단 셀 채색",
        directiveEn: "Clean Korean webtoon ink linework with two-stop cel shading",
        weight: 0.8,
      },
    ],
  },
  {
    id: "noir-high-contrast-ink",
    titleKo: "느와르 고대비 잉크 보드",
    summaryKo: "강한 명암비와 젖은 아스팔트 반사광으로 스릴러 긴장감을 높여요.",
    structureStrength: 0.85,
    styleStrength: 0.75,
    ingredients: [
      {
        kind: "structure",
        labelKo: "로우앵글 대각선 소실점 구도",
        directiveEn: "Low-angle diagonal vanishing-point framing with strong depth cues",
        weight: 0.85,
      },
      {
        kind: "lighting",
        labelKo: "차가운 네온 키라이트 + 깊은 먹색 그림자",
        directiveEn: "Cool 6500K key light against deep solid black ink shadows",
        weight: 0.9,
      },
      {
        kind: "texture",
        labelKo: "거친 종이 그레인과 빗방울 반사",
        directiveEn: "Subtle cold-press paper grain with wet pavement specular highlights",
        weight: 0.7,
      },
    ],
  },
  {
    id: "rofan-watercolor-atelier",
    titleKo: "로판 수채 아틀리에 보드",
    summaryKo: "섬세한 금장 장식과 투명한 수채 번짐으로 회귀·로판 분위기를 맞춰요.",
    structureStrength: 0.7,
    styleStrength: 0.9,
    ingredients: [
      {
        kind: "style",
        labelKo: "수채 과슈 워시 + 세밀한 펜 잉크",
        directiveEn: "Delicate watercolor and gouache wash under refined dip-pen linework",
        weight: 0.9,
      },
      {
        kind: "palette",
        labelKo: "아이보리·샴페인 골드·로즈 뮤트 톤",
        directiveEn: "Warm ivory, champagne gold, and muted rose harmonic palette",
        weight: 0.85,
      },
      {
        kind: "lighting",
        labelKo: "실내 샹들리에 확산광 + 창가 바운스",
        directiveEn: "Soft chandelier diffused key light with window bounce fill",
        weight: 0.75,
      },
    ],
  },
  {
    id: "dynamic-action-impact",
    titleKo: "액션 타격 원근 보드",
    summaryKo: "전경 원근 과장과 속도선 여백으로 타격 순간의 박력을 살려요.",
    structureStrength: 0.9,
    styleStrength: 0.7,
    ingredients: [
      {
        kind: "structure",
        labelKo: "광각 22mm 전경 원근 강조 구도",
        directiveEn: "Wide 22mm dynamic foreshortening composition emphasizing foreground action",
        weight: 0.9,
      },
      {
        kind: "subject",
        labelKo: "인물 이목구비·의상 실루엣 고정",
        directiveEn: "Lock character facial proportions, hair silhouette, and outfit details",
        weight: 0.95,
      },
      {
        kind: "lighting",
        labelKo: "강렬한 역광 스파크 + 외곽선 대비",
        directiveEn: "High-contrast impact rim light separating foreground silhouette from background",
        weight: 0.8,
      },
    ],
  },
]);

function clampStrength(value: number): number {
  if (!Number.isFinite(value)) return 0.7;
  return Math.round(Math.min(1, Math.max(0.1, value)) * 100) / 100;
}

export function classifyStructureBand(strength: number): "low" | "balanced" | "strict" {
  const safe = clampStrength(strength);
  if (safe < 0.45) return "low";
  if (safe < 0.78) return "balanced";
  return "strict";
}

export function classifyStyleBand(strength: number): "subtle" | "balanced" | "strong" {
  const safe = clampStrength(strength);
  if (safe < 0.45) return "subtle";
  if (safe < 0.78) return "balanced";
  return "strong";
}

export function instantiateMoodboardPreset(presetId: string): {
  readonly preset: ConceptMoodboardPreset;
  readonly ingredients: readonly ConceptBoardIngredient[];
} {
  const preset =
    CONCEPT_MOODBOARD_PRESETS.find((item) => item.id === presetId) ??
    CONCEPT_MOODBOARD_PRESETS[0]!;
  const ingredients = preset.ingredients.map((item, idx) =>
    Object.freeze({
      id: `${preset.id}-ing-${idx + 1}`,
      kind: item.kind,
      labelKo: item.labelKo,
      directiveEn: item.directiveEn,
      weight: clampStrength(item.weight),
    }),
  );
  return { preset, ingredients };
}

/**
 * 사용자의 기본 프롬프트와 무드보드 재료·구도/화풍 강도를 4계층 구조화 지시문으로 합성한다.
 */
export function compileConceptBoardDirection(
  basePrompt: string,
  config: ReferenceSteeringConfig,
): CompiledConceptDirection {
  const structureStrength = clampStrength(config.structureStrength);
  const styleStrength = clampStrength(config.styleStrength);
  const structureBand = classifyStructureBand(structureStrength);
  const styleBand = classifyStyleBand(styleStrength);
  const activeIngredients = config.ingredients.slice(0, 6);

  const structureClause =
    structureBand === "strict"
      ? `Structure reference adherence ${Math.round(structureStrength * 100)}% (strict outline, depth, and camera framing lock)`
      : structureBand === "balanced"
        ? `Structure reference adherence ${Math.round(structureStrength * 100)}% (balanced layout and depth alignment)`
        : `Structure reference adherence ${Math.round(structureStrength * 100)}% (loose compositional inspiration)`;

  const styleClause =
    styleBand === "strong"
      ? `Style reference adherence ${Math.round(styleStrength * 100)}% (match line weight, shading stops, and palette closely)`
      : styleBand === "balanced"
        ? `Style reference adherence ${Math.round(styleStrength * 100)}% (harmonize brushwork and tonal mood)`
        : `Style reference adherence ${Math.round(styleStrength * 100)}% (light stylistic accent)`;

  const likenessClause = config.preserveSubjectLikeness
    ? "Subject lock: keep character facial features, outfit silhouette, and proportions consistent."
    : "";

  const ingredientLines = activeIngredients.map(
    (ing) =>
      `- [${CONCEPT_INGREDIENT_KIND_LABELS[ing.kind].en} · ${Math.round(clampStrength(ing.weight) * 100)}%] ${ing.labelKo} (${ing.directiveEn})`,
  );

  const trimmedBase = basePrompt.trim();
  const blocks = [
    trimmedBase || "웹툰 핵심 장면 연출",
    `[Steering] ${structureClause}; ${styleClause}.${likenessClause ? " " + likenessClause : ""}`,
    ingredientLines.length > 0 ? `[Concept Board Ingredients]\n${ingredientLines.join("\n")}` : "",
  ].filter(Boolean);

  const mergedPrompt = blocks.join("\n\n").slice(0, 4000);
  const steeringSummaryKo = `구도 유지 ${Math.round(structureStrength * 100)}% · 화풍 반영 ${Math.round(styleStrength * 100)}% · 보드 재료 ${activeIngredients.length}개${config.preserveSubjectLikeness ? " · 인물 외형 고정" : ""}`;

  return Object.freeze({
    mergedPrompt,
    steeringSummaryKo,
    structureBand,
    styleBand,
    ingredientCount: activeIngredients.length,
  });
}

/**
 * 생성·편집된 이미지 후보에 대한 결정론적 출처 영수증(C2PA 클레임 준비·SynthID 보존·학습 제외 정책)을 발급한다.
 */
export function buildContentProvenanceReceipt(input: {
  readonly result: CreativeImageResult;
  readonly references: readonly CreativeImageReference[];
  readonly steering: ReferenceSteeringConfig;
  readonly generatedAtIso?: string;
}): ContentProvenanceReceipt {
  const structureStrength = clampStrength(input.steering.structureStrength);
  const styleStrength = clampStrength(input.steering.styleStrength);
  const generatedAtIso =
    input.generatedAtIso ?? new Date(input.result.createdAt).toISOString();
  const roles = input.references.map((ref) => ref.role);
  const ingredientLabelsKo = input.steering.ingredients.slice(0, 6).map((item) => item.labelKo);

  const canonicalPayload = JSON.stringify({
    resultId: input.result.id,
    operation: input.result.operation,
    model: input.result.model,
    width: input.result.width,
    height: input.result.height,
    prompt: input.result.prompt,
    structureStrength,
    styleStrength,
    preserveSubjectLikeness: input.steering.preserveSubjectLikeness,
    trainingOptOut: input.steering.trainingOptOut,
    roles,
    ingredientLabelsKo,
  });
  const recipeSha256 = sha256HexPortable(new TextEncoder().encode(canonicalPayload));

  return Object.freeze({
    schemaVersion: "toonstudio.content-provenance.1",
    receiptId: `prov-${recipeSha256.slice(0, 16)}`,
    generatedAtIso,
    resultId: input.result.id,
    operation: input.result.operation,
    model: input.result.model,
    dimensions: { width: input.result.width, height: input.result.height },
    c2paClaimStatus: "manifest-ready",
    synthIdPolicy: "preserve-upstream-watermark",
    trainingOptOut: input.steering.trainingOptOut,
    steering: {
      structureStrength,
      styleStrength,
      preserveSubjectLikeness: input.steering.preserveSubjectLikeness,
      referenceRoles: roles,
      ingredientLabelsKo,
    },
    recipeSha256,
    disclosureLabelKo: `AI 보조 생성물 · 모델 ${input.result.model} · C2PA 출처 매니페스트 준비됨 · ${input.steering.trainingOptOut ? "AI 학습 미사용(No-Training)" : "공급자 기본 정책"}`,
  });
}
