import type {
  EngineeringChapter,
  EngineeringEvidence,
  EngineeringGuide,
  EngineeringStatus,
  LocalizedText,
} from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

export type EngineeringReferenceRelation = "used" | "evaluated" | "inspired" | "alternative";

export interface EngineeringReference {
  readonly id: string;
  readonly relation: EngineeringReferenceRelation;
  readonly status: EngineeringStatus;
  readonly category: LocalizedText;
  readonly title: string;
  readonly linkNames?: readonly string[];
  readonly summary: LocalizedText;
  readonly applied: LocalizedText;
  readonly caution: LocalizedText;
  readonly evidence: readonly EngineeringEvidence[];
}

export interface EngineeringTroubleshootingCase {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly area: LocalizedText;
  readonly title: LocalizedText;
  readonly symptom: LocalizedText;
  readonly wrongTurn: LocalizedText;
  readonly rootCause: LocalizedText;
  readonly resolution: LocalizedText;
  readonly regression: LocalizedText;
  readonly lesson: LocalizedText;
  readonly evidence: readonly EngineeringEvidence[];
}

export const ENGINEERING_REFERENCE_RELATION_META: Record<
  EngineeringReferenceRelation,
  { readonly label: LocalizedText; readonly description: LocalizedText }
> = {
  used: {
    label: { ko: "실제 사용", en: "Used" },
    description: { ko: "제품 코드·검증 workflow에서 확인됩니다.", en: "Present in product code or verified workflows." },
  },
  evaluated: {
    label: { ko: "평가·실험", en: "Evaluated" },
    description: { ko: "도입 가능성을 검토했거나 제한된 경로에서 실험합니다.", en: "Assessed for adoption or exercised in a bounded experiment." },
  },
  inspired: {
    label: { ko: "제품·UX 참고", en: "Product inspiration" },
    description: { ko: "문제와 사용자 경험을 참고했으며 구현 복제를 뜻하지 않습니다.", en: "Informed product or UX thinking without implying implementation parity." },
  },
  alternative: {
    label: { ko: "대안", en: "Alternative" },
    description: { ko: "현재 기본 선택은 아니지만 교체·확장 후보로 비교합니다.", en: "Compared as a replacement or expansion option, not the default choice." },
  },
};

const STORY_DATA = readTechnologyDatasetSync("story");

export const ENGINEERING_DEEP_DIVE_CHAPTERS: readonly EngineeringChapter[] =
  STORY_DATA?.deepDiveChapters ?? [];

export const ENGINEERING_DEEP_DIVE_GUIDES: readonly EngineeringGuide[] =
  STORY_DATA?.deepDiveGuides ?? [];

export const ENGINEERING_REFERENCES: readonly EngineeringReference[] =
  STORY_DATA?.references ?? [];

export const ENGINEERING_TROUBLESHOOTING_CASES: readonly EngineeringTroubleshootingCase[] =
  STORY_DATA?.troubleshootingCases ?? [];
