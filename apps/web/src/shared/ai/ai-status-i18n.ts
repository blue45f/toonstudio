/**
 * shared/ai 표면 로딩·실패 상태 문구 사전 (A4 잔여 3라운드 c11).
 *
 * `registerI18nLocaleEntries`로 ko/en 키를 등록한다. 소비 파일은 모듈 직접
 * import가 정본이며, 컴포넌트는 `t(key, fallback)`, 모듈 레벨 맵·콜백은
 * 비컴포넌트 생산자용 생산 시점 해석 헬퍼 `aiSharedStatusText(key, fallback)`
 * (creator의 panelStatusText 선례)로 호출한다. 키가 사전에 없으면
 * koFallback을 그대로 돌려준다.
 * 기능 상태판·복구 안내·OpenRouter 빠른 키 등록·연결 마법사·고급 설정에서 사용한다.
 */
import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "shared.aiStatus.settings.threeDMemory": "3D 개인 키는 현재 화면의 메모리에서만 사용해요. 화면을 새로 열거나 로그아웃하면 지워져요. 캔버스에서는 AI 3D 탭에서 바로 입력하세요.",
  "shared.aiStatus.settings.modelPhotoAccess": "VARCO Studio 또는 NC OpenAPI에서 발급한 키를 입력하고, AI 3D에서 발급처를 선택하세요. MCP로 만든 모델은 키 없이 GLB 파일로 가져올 수 있어요.",
  "shared.aiStatus.settings.tripoCreditChannel": "Tripo API는 개발자 잔액을 사용해요. Studio 구독 크레딧은 Tripo Studio MCP에서 사용하세요. Meshy Agent 전용 크레딧은 Meshy Agent나 Desktop에서 사용하고, 완성된 GLB를 가져오세요.",
  "shared.aiStatus.privacy.connectionSaved": "연결 정보를 저장했어요. 데이터 처리 확인이 필요해요.",
  "shared.aiStatus.privacy.keySaved": "키 저장 완료",
  "shared.aiStatus.privacy.invalidEndpoint": "OpenRouter 공식 지역 API 주소를 확인해 주세요.",
  "shared.aiStatus.privacy.setupRequired": "고급 설정에서 이 OpenRouter 키의 데이터 처리 조건과 허용 제공자를 확인해 주세요. 확인 전에는 전송하지 않아요.",
  "shared.aiStatus.privacy.regionChanged": "OpenRouter 처리 지역이 바뀌었어요. 이 주소에 적용할 데이터 처리 조건을 다시 확인해 주세요.",
  "shared.aiStatus.privacy.textOnly": "이 OpenRouter 연결은 검토한 텍스트 대화만 전송해요. 파일·이미지·도구 요청은 차단했어요.",
  "shared.aiStatus.privacy.blocked": "데이터 처리 조건이나 본문 검증을 통과하지 못했어요. 개인정보·인증정보·검색·도구를 제거하고 이번 요청의 분류와 동의를 확인해 주세요.",
  "shared.aiStatus.privacy.reviewCancelled": "이번 OpenRouter 전송을 승인하지 않아 요청을 중단했어요. 다른 AI로 자동 전송하지 않았어요.",
  "shared.aiStatus.privacy.noFallback": "선택한 OpenRouter 경로의 요청을 완료하지 못했어요. 다른 AI로 자동 재전송하지 않았어요. 설정과 사용량을 확인한 뒤 다시 요청해 주세요.",
  "shared.aiStatus.capability.ready": "사용 가능",
  "shared.aiStatus.capability.setupRequired": "연결 필요",
  "shared.aiStatus.capability.unavailable": "현재 비활성",
  "shared.aiStatus.capability.checking": "확인 중",
  "shared.aiStatus.capability.local": "기기에서 사용",
  "shared.aiStatus.recovery.loginRequired": "로그인하면 자동 무료 AI를 바로 사용할 수 있어요",
  "shared.aiStatus.recovery.freeExhausted": "현재 사용할 수 있는 무료 AI 경로가 모두 찼어요",
  "shared.aiStatus.recovery.notConfigured": "AI 연결을 준비해 주세요",
  "shared.aiStatus.recovery.invalidInput": "입력 내용을 확인해 주세요",
  "shared.aiStatus.recovery.networkError": "AI 연결이 잠시 끊겼어요",
  "shared.aiStatus.recovery.httpError": "AI 요청을 완료하지 못했어요",
  "shared.aiStatus.recovery.parseError": "AI 응답을 안전하게 읽지 못했어요",
  "shared.aiStatus.recovery.retry": "다시 시도",
  "shared.aiStatus.settings.processFailed": "설정을 처리하지 못했어요.",
  "shared.aiStatus.settings.legacyEmpty": "가져올 기존 Studio 클라우드 키 설정이 없어요.",
  "shared.aiStatus.settings.openRouterTransfer": "프롬프트와 선택한 작업물이 OpenRouter로 전송돼요.",
  "shared.aiStatus.settings.openRouterFreeConfirmation": "OpenRouter 계정에서 이 키의 추가 과금이 차단되고 조직이 강제하는 유료 플러그인이 모두 꺼져 있는지 확인했어요.",
  "shared.aiStatus.settings.openRouterFreeSetupRequired": "고급 설정에서 이 키의 무료 계정 조건을 확인해 주세요.",
  "shared.aiStatus.settings.openRouterFreeCheckRequired": "OpenRouter에서 이 키의 추가 과금 차단과 유료 플러그인 설정을 확인해 주세요.",
  "shared.aiStatus.settings.openRouterPaidConnection": "사용자 결제 BYOK로 저장된 OpenRouter 키예요. 고급 설정에서 이 연결의 비용 정책을 선택해 주세요.",
  "shared.aiStatus.settings.openRouterFreeModelRequired": "OpenRouter 무료 모델을 선택해 주세요.",
});

registerI18nLocaleEntries("en", {
  "shared.aiStatus.settings.threeDMemory": "3D keys stay in memory on this page. Reloading or signing out clears them. On the canvas, enter your key in the AI 3D tab.",
  "shared.aiStatus.settings.modelPhotoAccess": "Enter a key issued by VARCO Studio or NC OpenAPI and select its issuer in AI 3D. To use a model made with MCP, import the GLB file without a key.",
  "shared.aiStatus.settings.tripoCreditChannel": "Tripo API uses the Developer balance; Studio subscription credits work in Tripo Studio MCP. Use Meshy Agent credits in Meshy Agent or Desktop, then import the completed GLB.",
  "shared.aiStatus.privacy.connectionSaved": "Connection saved. Data handling settings still need review.",
  "shared.aiStatus.privacy.keySaved": "key saved",
  "shared.aiStatus.privacy.invalidEndpoint": "Check the official OpenRouter regional API URL.",
  "shared.aiStatus.privacy.setupRequired": "Review this OpenRouter key's data handling settings and allowed providers in advanced settings. No content is sent before you confirm.",
  "shared.aiStatus.privacy.regionChanged": "The OpenRouter processing region changed. Review the data handling settings for this URL again.",
  "shared.aiStatus.privacy.textOnly": "This OpenRouter connection only sends reviewed text conversations. File, image and tool requests are blocked.",
  "shared.aiStatus.privacy.blocked": "The request did not pass data handling or content checks. Remove personal data, credentials, search and tools, then review the content classification and consent for this request.",
  "shared.aiStatus.privacy.reviewCancelled": "This OpenRouter transfer was not approved, so the request stopped. It was not sent automatically to another AI.",
  "shared.aiStatus.privacy.noFallback": "The selected OpenRouter request could not be completed. It was not automatically resent to another AI. Check your settings and usage before requesting again.",
  "shared.aiStatus.capability.ready": "Available",
  "shared.aiStatus.capability.setupRequired": "Setup required",
  "shared.aiStatus.capability.unavailable": "Currently inactive",
  "shared.aiStatus.capability.checking": "Checking",
  "shared.aiStatus.capability.local": "On-device",
  "shared.aiStatus.recovery.loginRequired": "Sign in to use automatic free AI right away",
  "shared.aiStatus.recovery.freeExhausted": "All free AI routes are currently full",
  "shared.aiStatus.recovery.notConfigured": "Set up your AI connection",
  "shared.aiStatus.recovery.invalidInput": "Check your input",
  "shared.aiStatus.recovery.networkError": "The AI connection dropped briefly",
  "shared.aiStatus.recovery.httpError": "Could not complete the AI request",
  "shared.aiStatus.recovery.parseError": "Could not read the AI response safely",
  "shared.aiStatus.recovery.retry": "Try again",
  "shared.aiStatus.settings.processFailed": "Could not process the settings.",
  "shared.aiStatus.settings.legacyEmpty": "No existing Studio cloud key settings to import.",
  "shared.aiStatus.settings.openRouterTransfer": "Your prompt and selected work will be sent to OpenRouter.",
  "shared.aiStatus.settings.openRouterFreeConfirmation": "I verified in OpenRouter that additional charges are blocked for this key and that my organization enforces no paid plugins.",
  "shared.aiStatus.settings.openRouterFreeSetupRequired": "Confirm the free account settings for this key in advanced settings.",
  "shared.aiStatus.settings.openRouterFreeCheckRequired": "Check that additional charges and paid plugins are blocked for this key in OpenRouter.",
  "shared.aiStatus.settings.openRouterPaidConnection": "This OpenRouter key has a user-funded BYOK connection. Choose its billing policy in advanced settings.",
  "shared.aiStatus.settings.openRouterFreeModelRequired": "Choose a free OpenRouter model.",
});

/**
 * 비컴포넌트 생산자용 생산 시점 로케일 해석 헬퍼 (creator의 panelStatusText
 * 선례). 키가 사전에 없으면 koFallback을 그대로 돌려준다.
 * `{token}` 보간은 useT 리졸버와 같은 규약으로 한 번만 치환한다.
 */
export function aiSharedStatusText(key: string, koFallback: string): string;
export function aiSharedStatusText(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function aiSharedStatusText(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return text.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
    Object.hasOwn(params, token) ? String(params[token]) : placeholder,
  );
}
