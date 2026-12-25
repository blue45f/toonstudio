/**
 * 뷰포트·크롬 상태 문구 사전 5 (frozen5) — 진입 그래프 코어.
 *
 * Studio 첫 청크 그래프에 정적으로 닿는 소비 파일이 쓰는 키와 해석 헬퍼(`frozenStatus5Text`)만
 * 등록한다. 지연 표면 전용 키는 본문 모듈(`studio-viewport-chrome-status-i18n`)이 등록하며
 * 본문이 이 코어를 함께 불러오므로 지연 소비 파일의 import는 그대로 유지된다.
 */
import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";
import { formatJosaTemplate } from "@/shared/lib/resolve-josa";

registerI18nLocaleEntries("ko", {
  "studio.frozenStatus5.lazy.referenceLoadingLabel": "레퍼런스 캔버스 불러오는 중",
  "studio.frozenStatus5.lazy.referenceLoadingText": "자유 보드와 저장된 배치를 준비하고 있어요…",
  "studio.frozenStatus5.lazy.loading": "불러오는 중…",
  "studio.frozenStatus5.cuttoon.accountChecking": "계정 설치 확인 중…",
  "studio.frozenStatus5.cuttoon.sharedDocOpenFailed": "공동 문서를 열지 못했어요",
  "studio.frozenStatus5.cuttoon.sharedDocCheckingPermission": "공동 문서 권한을 확인하고 있어요",
  "studio.frozenStatus5.cuttoon.syncingOperations": "동시 편집 연산 동기화 중",
});

registerI18nLocaleEntries("en", {
  "studio.frozenStatus5.lazy.referenceLoadingLabel": "Loading reference canvas",
  "studio.frozenStatus5.lazy.referenceLoadingText": "Preparing the free board and saved layout…",
  "studio.frozenStatus5.lazy.loading": "Loading…",
  "studio.frozenStatus5.cuttoon.accountChecking": "Checking account installation…",
  "studio.frozenStatus5.cuttoon.sharedDocOpenFailed": "Could not open the shared document",
  "studio.frozenStatus5.cuttoon.sharedDocCheckingPermission": "Checking shared document permissions",
  "studio.frozenStatus5.cuttoon.syncingOperations": "Syncing simultaneous editing operations",
});

export function frozenStatus5Text(key: string, koFallback: string): string;
export function frozenStatus5Text(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function frozenStatus5Text(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return formatJosaTemplate(text, /\{([A-Za-z0-9_]+)\}/gu, (token) =>
    Object.hasOwn(params, token) ? params[token] : undefined,
  );
}

