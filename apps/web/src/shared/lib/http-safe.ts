import { getLang, resolveI18nValue } from "./i18n";
import { resolveJosa } from "./resolve-josa";
import {
  extractUserFacingServerMessage,
  isUnlocalizedMachineOrJsError,
} from "./server-error-message";

export { extractUserFacingServerMessage };

export async function safeParseJson<T = unknown>(response: Response): Promise<T | null> {
  try {
    const raw = await response.text();
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// 키는 apps/api가 보내는 원문과 정확히 같아야 한다. 웹과 API는 따로 배포되므로
// 해요체 원문과 이전 합니다체 원문을 함께 둔다.
const SERVER_ERROR_KEY_MAP: Record<string, string> = {
  "로그인이 필요해요.": "apiError.loginRequired",
  "로그인이 필요합니다.": "apiError.loginRequired",
  "관리자 권한을 확인할 수 없어요.": "apiError.adminRequired",
  "관리자 권한을 확인할 수 없습니다.": "apiError.adminRequired",
  "관리자 전용 페이지예요.": "apiError.adminOnlyPage",
  "관리자 전용 페이지입니다.": "apiError.adminOnlyPage",
  "지원하지 않는 콘텐츠 타입이에요.": "apiError.unsupportedType",
  "비활성 계정은 관리자 권한을 사용할 수 없어요.": "apiError.inactiveAccount",
  "비활성 계정은 관리자 권한을 사용할 수 없습니다.": "apiError.inactiveAccount",
  "정산 처리에 실패했어요.": "apiError.settlementFailed",
  "정산 처리에 실패했습니다.": "apiError.settlementFailed",
};

export function resolveApiError(payload: unknown, fallback: string): string {
  const extracted = extractUserFacingServerMessage(payload);
  const isKorean = getLang().split("-")[0] === "ko";
  const msgToTranslate =
    extracted && !(isKorean && isUnlocalizedMachineOrJsError(extracted))
      ? extracted
      : fallback;
  const key = SERVER_ERROR_KEY_MAP[msgToTranslate];
  if (key) {
    const translated = resolveI18nValue(getLang(), key);
    if (translated) return isKorean ? resolveJosa(translated) : translated;
  }

  return isKorean ? resolveJosa(msgToTranslate) : msgToTranslate;
}

export function ensureArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}
