import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { readTechnologyDatasetSync } from "./engineering-technology-loader";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("engineering-story-content", ko, en);

export type EngineeringLocale = string;

export interface LocalizedText {
  readonly ko: string;
  readonly en: string;
}

export type EngineeringStatus =
  | "live"
  | "configured"
  | "experimental"
  | "documented"
  | "planned"
  | "retired"
  | "reference-only";

export type EngineeringEvidenceKind = "code" | "test" | "workflow" | "document";

export interface EngineeringEvidence {
  readonly kind: EngineeringEvidenceKind;
  readonly label: LocalizedText;
  readonly path: string;
}

export interface EngineeringChapter {
  readonly id: string;
  readonly order: number;
  readonly status: EngineeringStatus;
  readonly eyebrow: string;
  readonly title: LocalizedText;
  readonly thesis: LocalizedText;
  readonly problem: LocalizedText;
  readonly decision: LocalizedText;
  readonly userValue: LocalizedText;
  readonly tradeoff: LocalizedText;
  readonly technologies: readonly string[];
  readonly evidence: readonly EngineeringEvidence[];
  readonly reuseSteps: readonly LocalizedText[];
}

export interface EngineeringGuide {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
  readonly summary: LocalizedText;
  readonly outcome: LocalizedText;
  readonly steps: readonly LocalizedText[];
  readonly checklist: readonly LocalizedText[];
  readonly code?: string;
}

export interface EngineeringLicenseGroup {
  readonly id: string;
  readonly title: LocalizedText;
  readonly examples: readonly string[];
  readonly obligation: LocalizedText;
  readonly caution: LocalizedText;
}

export interface EngineeringVideoFormat {
  readonly id: string;
  readonly duration: string;
  readonly title: LocalizedText;
  readonly purpose: LocalizedText;
  readonly composition: string;
}

export const ENGINEERING_STATUS_META: Record<
  EngineeringStatus,
  { readonly label: LocalizedText; readonly description: LocalizedText }
> = {
  live: {
    label: { ko: "운영 경로", en: "Live path" },
    description: {
      ko: "현재 제품 또는 검증 파이프라인에서 실행되는 경로입니다.",
      en: "Runs in the product or its verified delivery pipeline.",
    },
  },
  configured: {
    label: { ko: "설정 필요", en: "Setup required" },
    description: {
      ko: "코드와 운영 계약이 있으며 공급자 등록이나 환경 설정이 필요합니다.",
      en: "Code and operating contracts exist, with provider or environment setup still required.",
    },
  },
  experimental: {
    label: { ko: "실험 기능", en: "Experimental" },
    description: {
      ko: "품질과 호환성을 검증 중이며 기본 경로를 바꾸지 않습니다.",
      en: "Quality and compatibility are still being validated, and the default path is left unchanged.",
    },
  },
  documented: {
    label: { ko: "문서화", en: "Documented" },
    description: {
      ko: "정책과 의사결정이 공개 문서로 관리됩니다.",
      en: "Policy and decisions are maintained as public documentation.",
    },
  },
  planned: {
    label: { ko: "설계 단계", en: "Planned" },
    description: {
      ko: "구현 계약과 검증 기준을 먼저 정의한 단계입니다.",
      en: "Implementation contracts and verification criteria are defined first.",
    },
  },
  retired: {
    label: { ko: "제외", en: "Retired" },
    description: {
      ko: "현재 제품 범위에서 제외된 경로입니다.",
      en: "Excluded from the current product scope.",
    },
  },
  "reference-only": {
    label: { ko: "참고 연동", en: "Reference integration" },
    description: {
      ko: "외부 도구를 선택적으로 연결할 수 있으나 품질 게이트의 정본은 아닙니다.",
      en: "May be connected optionally, but is not the source of truth for quality gates.",
    },
  },
};

const STORY_DATA = readTechnologyDatasetSync("story");

export const ENGINEERING_CHAPTERS: readonly EngineeringChapter[] = STORY_DATA?.chapters ?? [];
export const ENGINEERING_GUIDES: readonly EngineeringGuide[] = STORY_DATA?.guides ?? [];
export const ENGINEERING_LICENSE_GROUPS: readonly EngineeringLicenseGroup[] =
  STORY_DATA?.licenseGroups ?? [];

export const ALL_ENGINEERING_CHAPTERS: readonly EngineeringChapter[] = [
  ...ENGINEERING_CHAPTERS,
  ...(STORY_DATA?.deepDiveChapters ?? []),
];

export const ALL_ENGINEERING_GUIDES: readonly EngineeringGuide[] = [
  ...ENGINEERING_GUIDES,
  ...(STORY_DATA?.deepDiveGuides ?? []),
];

export const ENGINEERING_VIDEO_FORMATS: readonly EngineeringVideoFormat[] =
  STORY_DATA?.videoFormats ?? [];

export const localize = <T extends LocalizedText>(copy: T, _locale: string): string =>
  bi(copy.ko, copy.en);
