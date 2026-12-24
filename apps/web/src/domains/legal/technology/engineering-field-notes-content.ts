import type {
  EngineeringEvidence,
  EngineeringStatus,
  LocalizedText,
} from "./engineering-story-content";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

export type EngineeringFieldCategory =
  | "workers-pwa"
  | "ai-cost"
  | "three-d-dcc"
  | "open-data"
  | "reliability";

export type EngineeringReferenceRole =
  | "applied-pattern"
  | "specialist"
  | "reference-only"
  | "not-adopted"
  | "planned-evaluation";

export interface EngineeringExternalReference {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly kind: "official-doc" | "standard" | "open-api" | "product";
  readonly note: LocalizedText;
  readonly reviewedAt: string;
}

export interface EngineeringFieldNote {
  readonly id: string;
  readonly category: EngineeringFieldCategory;
  readonly status: EngineeringStatus;
  readonly eyebrow: string;
  readonly title: LocalizedText;
  readonly summary: LocalizedText;
  readonly problem: LocalizedText;
  readonly pattern: LocalizedText;
  readonly boundary: LocalizedText;
  readonly technologies: readonly string[];
  readonly evidence: readonly EngineeringEvidence[];
  readonly reuseSteps: readonly LocalizedText[];
  readonly references: readonly EngineeringExternalReference[];
}

export interface EngineeringOpenApiNote {
  readonly id: string;
  readonly provider: string;
  readonly status: EngineeringStatus;
  readonly purpose: LocalizedText;
  readonly access: LocalizedText;
  readonly rightsGate: LocalizedText;
  readonly resilience: LocalizedText;
  readonly evidence: readonly EngineeringEvidence[];
  readonly officialUrl: string;
}

export interface EngineeringTroubleshootingCase {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
  readonly symptom: LocalizedText;
  readonly rootCause: LocalizedText;
  readonly fix: LocalizedText;
  readonly prevention: LocalizedText;
  readonly evidence: readonly EngineeringEvidence[];
}

export interface EngineeringReferenceProduct {
  readonly id: string;
  readonly name: string;
  readonly role: EngineeringReferenceRole;
  readonly lesson: LocalizedText;
  readonly applied: LocalizedText;
  readonly boundary: LocalizedText;
  readonly url: string;
}

export interface EngineeringImplementationInventory {
  readonly reviewedAt: string;
  readonly workerEntries: number;
  readonly workerClients: number;
  readonly serviceWorkerRuntimeFiles: number;
  readonly localInferenceRuntimes: readonly string[];
  readonly blenderMcpCommands: number;
  readonly openApiProviders: number;
}

export const ENGINEERING_FIELD_CATEGORY_META: Record<
  EngineeringFieldCategory,
  { readonly label: LocalizedText; readonly description: LocalizedText }
> = {
  "workers-pwa": {
    label: { ko: "Worker · PWA", en: "Workers · PWA" },
    description: {
      ko: "무거운 계산을 UI에서 분리하고 설치, 오프라인, 업데이트를 안전하게 운영하는 브라우저 구조",
      en: "Browser patterns for isolating heavy work and operating install, offline and update flows safely",
    },
  },
  "ai-cost": {
    label: { ko: "무료 AI · 인프라", en: "Free-first AI · infrastructure" },
    description: {
      ko: "무료 한도를 품질 저하나 자동 과금으로 바꾸지 않는 공급자, 예산, 배포 계약",
      en: "Provider, budget and deployment contracts that never turn free limits into silent quality loss or billing",
    },
  },
  "three-d-dcc": {
    label: { ko: "Blender · 3D", en: "Blender · 3D" },
    description: {
      ko: "브라우저 실시간 편집과 DCC 제작 파이프라인을 하나의 문서 권위 아래 연결하는 구조",
      en: "Connecting realtime browser editing and DCC authoring under one document authority",
    },
  },
  "open-data": {
    label: { ko: "Open API · 출처", en: "Open APIs · provenance" },
    description: {
      ko: "외부 데이터를 스키마, 권리, 출처, 실패 계약 뒤에서 안전하게 사용하는 방법",
      en: "Using external data behind schema, rights, provenance and visible-failure contracts",
    },
  },
  reliability: {
    label: { ko: "복구 · 트러블슈팅", en: "Recovery · troubleshooting" },
    description: {
      ko: "실제 실패를 숨기지 않고 복구 가능 상태와 재발 방지 테스트로 바꾸는 방법",
      en: "Turning real failures into recoverable states and regression-proof contracts",
    },
  },
};

export const ENGINEERING_REFERENCE_ROLE_META: Record<
  EngineeringReferenceRole,
  { readonly label: LocalizedText; readonly description: LocalizedText }
> = {
  "applied-pattern": {
    label: { ko: "패턴 적용", en: "Pattern applied" },
    description: {
      ko: "공개된 작업 흐름이나 품질 기준을 제품 계약으로 재해석했습니다.",
      en: "Public workflow or quality patterns were translated into product contracts.",
    },
  },
  specialist: {
    label: { ko: "전문 도구", en: "Specialist tool" },
    description: {
      ko: "제품 정본을 소유하지 않는 제한된 제작 단계에서 사용합니다.",
      en: "Used in a bounded production stage without owning product authority.",
    },
  },
  "reference-only": {
    label: { ko: "참고 기준", en: "Reference only" },
    description: {
      ko: "품질, UX, 아키텍처 비교 기준이며 제품에 포함하지 않습니다.",
      en: "A quality, UX or architecture benchmark not embedded in the product.",
    },
  },
  "not-adopted": {
    label: { ko: "채택하지 않음", en: "Not adopted" },
    description: {
      ko: "중복 권위, 비용, 호환성 때문에 현재 구조에서 제외했습니다.",
      en: "Excluded because of duplicated authority, cost or compatibility.",
    },
  },
  "planned-evaluation": {
    label: { ko: "평가 예정", en: "Planned evaluation" },
    description: {
      ko: "명확한 gate를 통과하기 전에는 운영 기능으로 표시하지 않습니다.",
      en: "Not presented as live until explicit gates pass.",
    },
  },
};

const FIELD_DATA = readTechnologyDatasetSync("field-notes");

export const ENGINEERING_FIELD_NOTES: readonly EngineeringFieldNote[] =
  FIELD_DATA?.fieldNotes ?? [];

export const ENGINEERING_OPEN_APIS: readonly EngineeringOpenApiNote[] =
  FIELD_DATA?.openApis ?? [];

export const ENGINEERING_TROUBLESHOOTING_CASES: readonly EngineeringTroubleshootingCase[] =
  FIELD_DATA?.troubleshootingCases ?? [];

export const ENGINEERING_REFERENCE_PRODUCTS: readonly EngineeringReferenceProduct[] =
  FIELD_DATA?.referenceProducts ?? [];

export const ENGINEERING_IMPLEMENTATION_INVENTORY: EngineeringImplementationInventory =
  FIELD_DATA?.implementationInventory ?? {
    reviewedAt: "2026-12-23",
    workerEntries: 86,
    workerClients: 71,
    serviceWorkerRuntimeFiles: 9,
    localInferenceRuntimes: Object.freeze(["ONNX Runtime Web", "MediaPipe Tasks Vision"]),
    blenderMcpCommands: 8,
    openApiProviders: 0,
  };
