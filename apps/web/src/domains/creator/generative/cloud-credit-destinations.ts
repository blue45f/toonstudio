import type { BilingualCopy } from "../ai/ai-creative-director";
import type { InferenceKind } from "./media-inference-client";

/** 수동 전달 대상만 정의한다. 한 공급자에 대한 확인을 다른 서비스와 공유하지 않는다. */
export interface CreditDestination {
  readonly id: "google-flow-veo" | "google-ai-studio" | "cloudflare-flux" | "canva" | "meshy-credit-3d";
  readonly name: string;
  readonly url: string;
  readonly label: BilingualCopy;
  readonly notice: BilingualCopy;
}

export interface CreditHandoffApproval {
  readonly provider: CreditDestination["id"];
  readonly privacyAccepted: boolean;
  readonly freeBalanceConfirmed: boolean;
}

const destinations: Record<InferenceKind, readonly [CreditDestination, ...CreditDestination[]]> = {
  "image-to-video": [{
    id: "google-flow-veo",
    name: "Google Flow",
    url: "https://flow.google.com",
    label: { ko: "flow.google.com 열기", en: "Open flow.google.com" },
    notice: {
      ko: "Google Flow에서 키프레임과 영상의 보관·활용 설정을 확인하세요.",
      en: "Check how Google Flow stores and uses keyframes and video.",
    },
  }],
  "render-to-2d": [
    {
      id: "google-ai-studio",
      name: "Google AI Studio",
      url: "https://aistudio.google.com",
      label: { ko: "Google AI Studio 열기", en: "Open Google AI Studio" },
      notice: {
        ko: "Google AI Studio 무료 등급에서는 입력이 제품 개선에 사용될 수 있어요.",
        en: "Google AI Studio may use free-tier inputs for product improvement.",
      },
    },
    {
      id: "cloudflare-flux",
      name: "Cloudflare Workers AI",
      url: "https://dash.cloudflare.com",
      label: { ko: "Cloudflare 열기", en: "Open Cloudflare" },
      notice: {
        ko: "Cloudflare Workers AI 계정의 요청 로그와 일일 무료 할당량을 확인하세요.",
        en: "Check request logging and the daily free allowance for your Cloudflare Workers AI account.",
      },
    },
    {
      id: "canva",
      name: "Canva",
      url: "https://www.canva.com",
      label: { ko: "Canva 열기", en: "Open Canva" },
      notice: {
        ko: "Canva 팀의 디자인 공유 범위와 AI 데이터 설정을 확인하세요.",
        en: "Check Canva team sharing and AI data settings.",
      },
    },
  ],
  "image-to-3d": [{
    id: "meshy-credit-3d",
    name: "Meshy",
    url: "https://www.meshy.ai",
    label: { ko: "Meshy 열기", en: "Open Meshy" },
    notice: {
      ko: "Meshy 작업의 공개 범위와 모델 내보내기 비용을 확인하세요.",
      en: "Check Meshy project visibility and model export costs.",
    },
  }],
};

export function creditDestinations(kind: InferenceKind): readonly [CreditDestination, ...CreditDestination[]] {
  return destinations[kind];
}
