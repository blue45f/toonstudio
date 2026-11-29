/**
 * AI execution preflight — a truthful, local-only description of what would
 * happen when the active assist tool runs.
 *
 * This module deliberately performs no provider lookup, network request,
 * credential access, or model execution. Keep it safe to call during render.
 */
import { STUDIO_AI_ASSIST_TOOLS, type StudioAiAssistToolId } from "./studio-ai-assist-ux";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5";

export const STUDIO_AI_EXECUTION_COST_CATEGORIES = [
  "클라우드 무료",
  "제공자 과금 가능",
  "공용 무료 쿼터",
] as const;

export type StudioAiExecutionCostCategory =
  (typeof STUDIO_AI_EXECUTION_COST_CATEGORIES)[number];

export type StudioAiExecutionTimeCategory = "짧음" | "보통" | "길 수 있음";

export interface StudioAiExecutionPreflightInput {
  activeTool: StudioAiAssistToolId;
  imageConfigured: boolean;
  /** 개인 이미지 키 없이 서버 무료 이미지 AI로 그릴 수 있는지. 무료 경로를 받는 도구에만 쓴다. */
  freeImageConfigured?: boolean;
  /** 서버 무료 이미지 AI가 참조 이미지까지 받는지(FLUX.2 klein). 참조가 필요한 도구(캐릭터)의 무료 경로에 쓴다. */
  freeReferenceImageConfigured?: boolean;
  textConfigured: boolean;
  connectionLabel: string;
  connectionOk: boolean;
}

export interface StudioAiExecutionPreflight {
  toolId: StudioAiAssistToolId;
  toolLabel: string;
  available: boolean;
  unavailableReason: string | null;
  processingRoute: string;
  externalTransfer: boolean;
  externalTransferLabel: string;
  costCategory: StudioAiExecutionCostCategory;
  estimatedTimeCategory: StudioAiExecutionTimeCategory;
  estimatedTimeLabel: string;
  outputCount: number;
  outputCountLabel: string;
  fallbackRetryPolicy: string;
  sourceNonDestructivePolicy: string;
  connectionLabel: string;
}

type RequiredConnection = "image" | "text";

/** 개인 이미지 키가 없을 때 대신 쓸 수 있는 서버 무료 이미지 경로와 그 경로의 실제 처리·전송 설명. */
interface StudioAiExecutionFreeImageRoute {
  /** "text": 프롬프트만 받는 1024×1024 생성. "references": 참조 이미지까지 받는 생성(FLUX.2 klein). */
  requires: "text" | "references";
  processingRoute: string;
  externalTransferLabel: string;
}

interface StudioAiExecutionToolSpec {
  requiredConnection: RequiredConnection;
  freeImageRoute?: StudioAiExecutionFreeImageRoute;
  processingRoute: string;
  externalTransferLabel: string;
  estimatedTimeCategory: StudioAiExecutionTimeCategory;
  estimatedTimeLabel: string;
  outputCount: number;
  outputCountLabel: string;
  sourceNonDestructivePolicy: string;
}

const TOOL_SPECS: Readonly<Record<StudioAiAssistToolId, StudioAiExecutionToolSpec>> = {
  background: {
    requiredConnection: "image",
    freeImageRoute: {
      requires: "text",
      processingRoute: "프롬프트 → ToonStudio 서버 → 무료 이미지 AI(Cloudflare Workers AI) → 새 배경 이미지 요소(1024×1024)",
      externalTransferLabel: "실행 시 배경 프롬프트를 ToonStudio 서버를 거쳐 Cloudflare Workers AI에 전송 · 한국어 프롬프트는 먼저 텍스트 AI로 영어 번역",
    },
    processingRoute: "프롬프트 → 연결된 외부 이미지 모델 → 새 배경 이미지 요소",
    externalTransferLabel: "실행 시 배경 프롬프트를 연결된 이미지 제공자에 전송",
    estimatedTimeCategory: "보통",
    estimatedTimeLabel: "이미지 생성",
    outputCount: 1,
    outputCountLabel: "배경 이미지 1개",
    sourceNonDestructivePolicy: "원본 캔버스를 덮어쓰지 않고 새 이미지 요소로 추가",
  },
  character: {
    requiredConnection: "image",
    freeImageRoute: {
      requires: "references",
      processingRoute: "상황 설명·기준 캐릭터 이미지 → ToonStudio 서버 → 무료 이미지 AI(Cloudflare Workers AI) → 새 캐릭터 이미지 요소(1024×1024)",
      externalTransferLabel: "실행 시 상황 설명과 기준 캐릭터 이미지를 ToonStudio 서버를 거쳐 Cloudflare Workers AI에 전송 · 한국어 설명은 먼저 텍스트 AI로 영어 번역",
    },
    processingRoute: "프롬프트·선택 참고 이미지 → 연결된 외부 이미지 모델 → 새 캐릭터 이미지 요소",
    externalTransferLabel: "실행 시 프롬프트와 선택한 참고 이미지를 이미지 제공자에 전송",
    estimatedTimeCategory: "보통",
    estimatedTimeLabel: "참고 이미지 기반 생성",
    outputCount: 1,
    outputCountLabel: "캐릭터 이미지 1개",
    sourceNonDestructivePolicy: "참고 이미지와 원본 캔버스를 바꾸지 않고 새 이미지 요소로 추가",
  },
  composition: {
    requiredConnection: "text",
    processingRoute: "콘티 문장 → 연결된 외부 텍스트 모델 → 구도 제안",
    externalTransferLabel: "실행 시 입력한 콘티 문장을 연결된 텍스트 제공자에 전송",
    estimatedTimeCategory: "짧음",
    estimatedTimeLabel: "텍스트 제안",
    outputCount: 1,
    outputCountLabel: "구도 제안 1세트",
    sourceNonDestructivePolicy: "캔버스를 자동 변경하지 않고 적용 전 검토할 제안만 제공",
  },
  dialogue: {
    requiredConnection: "text",
    processingRoute: "상황 설명 → 연결된 외부 텍스트 모델 → 대사 제안",
    externalTransferLabel: "실행 시 입력한 상황 설명을 연결된 텍스트 제공자에 전송",
    estimatedTimeCategory: "짧음",
    estimatedTimeLabel: "텍스트 제안",
    outputCount: 1,
    outputCountLabel: "대사 제안 1세트",
    sourceNonDestructivePolicy: "기존 대사를 자동 변경하지 않고 적용 전 검토할 제안만 제공",
  },
  palette: {
    requiredConnection: "text",
    processingRoute: "분위기 문장 → 연결된 외부 텍스트 모델 → 팔레트 제안",
    externalTransferLabel: "실행 시 입력한 분위기 문장을 연결된 텍스트 제공자에 전송",
    estimatedTimeCategory: "짧음",
    estimatedTimeLabel: "색 조합 제안",
    outputCount: 1,
    outputCountLabel: "팔레트 제안 1세트",
    sourceNonDestructivePolicy: "작품 색상을 자동 변경하지 않고 적용 전 검토할 팔레트만 제공",
  },
};

const TEXT_FALLBACK_RETRY_POLICY =
  "무료 한도·요청 제한으로 추론 전에 거절된 경우에만 다음 무료 경로로 자동 전환 · 네트워크 오류·타임아웃·5xx 자동 재시도 없음";

const IMAGE_FALLBACK_RETRY_POLICY =
  "자동 fallback·자동 재시도 없음 · 실패 내용을 확인한 뒤 수동 재시도";

// unavailableReason 문구는 모듈 상수로 고정하면 로케일이 얼어붙으므로,
// 계획 함수 안에서 aiErrorText로 호출 시점 로케일로 해석한다 (T4).

function normalizeConnectionLabel(connectionLabel: string): string {
  const normalized = connectionLabel.replace(/\s+/g, " ").trim().slice(0, 120);
  return normalized || "연결 상태 미확인";
}

function isPersonalProviderConnection(connectionLabel: string): boolean {
  // 소유 표식(내·개인·직접)과 API/키 사이에 수식어("무료", 제공자명 등)가 들어갈 수 있다.
  return /(?:내|개인|직접|BYOK)[^·|]{0,12}(?:API|키)|BYOK/i.test(connectionLabel);
}

function isPersonalFreeConnection(connectionLabel: string): boolean {
  return (
    isPersonalProviderConnection(connectionLabel) &&
    connectionLabel.includes("무료") &&
    connectionLabel.includes("연결됨")
  );
}

function costCategoryFor(
  requiredConnection: RequiredConnection,
  connectionLabel: string
): StudioAiExecutionCostCategory {
  if (requiredConnection === "image") {
    return "제공자 과금 가능";
  }
  // 개인 무료 키는 사용자 본인의 무료 쿼터를 쓰며 공용 쿼터가 아니다.
  if (isPersonalFreeConnection(connectionLabel)) {
    return "클라우드 무료";
  }
  return isPersonalProviderConnection(connectionLabel)
    ? "제공자 과금 가능"
    : "공용 무료 쿼터";
}

export function planStudioAiExecutionPreflight(
  input: StudioAiExecutionPreflightInput
): StudioAiExecutionPreflight {
  const spec = TOOL_SPECS[input.activeTool];
  const toolLabel =
    STUDIO_AI_ASSIST_TOOLS.find((tool) => tool.id === input.activeTool)?.label ??
    input.activeTool;
  const connectionLabel = normalizeConnectionLabel(input.connectionLabel);
  const freeRoute = spec.requiredConnection === "image" && !input.imageConfigured ? spec.freeImageRoute : undefined;
  const usesFreeImage = freeRoute !== undefined && (
    freeRoute.requires === "references"
      ? input.freeImageConfigured === true && input.freeReferenceImageConfigured === true
      : input.freeImageConfigured === true
  );
  const requiredConfigured =
    spec.requiredConnection === "image"
      ? input.imageConfigured || usesFreeImage
      : input.textConfigured;

  let unavailableReason: string | null = null;
  if (!requiredConfigured) {
    unavailableReason =
      spec.requiredConnection === "image"
        ? aiErrorText("studio.aiError.preflight.imageUnavailable", "이미지 API가 연결되지 않아 실행할 수 없습니다. AI 어시스트 설정에서 키를 등록해 주세요.")
        : aiErrorText("studio.aiError.preflight.textUnavailable", "텍스트 AI가 연결되지 않아 실행할 수 없습니다. 로그인하면 자동 무료 AI를 먼저 사용하며, 무료 경로를 사용할 수 없으면 통합 AI 설정에서 개인 클라우드 API 키와 모델을 연결하세요.");
  } else if (!input.connectionOk && !usesFreeImage) {
    unavailableReason = aiErrorText("studio.aiError.preflight.connectionUnverified", { connectionLabel }, "연결 상태가 정상으로 확인되지 않았습니다 ({connectionLabel}). AI 어시스트 설정에서 다시 확인해 주세요.");
  }

  return {
    toolId: input.activeTool,
    toolLabel,
    available: unavailableReason === null,
    unavailableReason,
    processingRoute: usesFreeImage && freeRoute ? freeRoute.processingRoute : spec.processingRoute,
    externalTransfer: true,
    externalTransferLabel: usesFreeImage && freeRoute ? freeRoute.externalTransferLabel : spec.externalTransferLabel,
    costCategory: usesFreeImage ? "공용 무료 쿼터" : costCategoryFor(spec.requiredConnection, connectionLabel),
    estimatedTimeCategory: spec.estimatedTimeCategory,
    estimatedTimeLabel: spec.estimatedTimeLabel,
    outputCount: spec.outputCount,
    outputCountLabel: spec.outputCountLabel,
    fallbackRetryPolicy: spec.requiredConnection === "text"
      ? TEXT_FALLBACK_RETRY_POLICY
      : IMAGE_FALLBACK_RETRY_POLICY,
    sourceNonDestructivePolicy: spec.sourceNonDestructivePolicy,
    connectionLabel,
  };
}
