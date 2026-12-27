import { ADMIN_I18N_NAMESPACES,
  FALLBACK_CHAIN,
  getLang,
  getLocaleCandidates,
  markAuthoredI18nDictionaryLoaded,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
  useI18n } from "../../shared/lib/i18n";

import dictionaries from "./i18n/generated/i18n-admin-builtins.json";

export const adminI18nBuiltins = dictionaries;

export const paidOperationsI18n = {
  ko: {
    "admin.paidOperations.title": "유료 운영",
    "admin.paidOperations.desc":
      "관리자 콘솔에서 이 스위치를 켰을 때만 유료 서비스가 실행돼요. 끈 상태에서는 유료 호출을 거부하고, 무료 기능은 그대로 동작해요.",
    "admin.paidOperations.enabled": "유료 운영 중",
    "admin.paidOperations.disabled": "유료 운영 중단",
    "admin.paidOperations.toggleOn": "유료 운영 켜기",
    "admin.paidOperations.toggleOff": "유료 운영 끄기",
    "admin.paidOperations.saving": "저장하는 중…",
    "admin.paidOperations.loadFailed": "유료 운영 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
    "admin.paidOperations.saveFailed": "유료 운영 상태를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    "admin.paidOperations.retry": "다시 불러오기",
    "admin.paidOperations.freeNote": "무료 기능은 이 스위치와 관계없이 동작해요.",
  },
  en: {
    "admin.paidOperations.title": "Paid operations",
    "admin.paidOperations.desc":
      "Paid services run only while this switch is on. While it is off, paid calls are rejected and free features keep working.",
    "admin.paidOperations.enabled": "Paid operations on",
    "admin.paidOperations.disabled": "Paid operations off",
    "admin.paidOperations.toggleOn": "Turn paid operations on",
    "admin.paidOperations.toggleOff": "Turn paid operations off",
    "admin.paidOperations.saving": "Saving…",
    "admin.paidOperations.loadFailed": "Could not load the paid operations status.",
    "admin.paidOperations.saveFailed": "Could not save the paid operations status.",
    "admin.paidOperations.retry": "Reload",
    "admin.paidOperations.freeNote": "Free features work regardless of this switch.",
  },
} as const;

registerI18nLocaleEntries("ko", adminI18nBuiltins.ko);
registerI18nEnglishSourceEntries(adminI18nBuiltins.en);

registerI18nLocaleEntries("ko", paidOperationsI18n.ko);
registerI18nLocaleEntries("en", paidOperationsI18n.en);
registerI18nEnglishSourceEntries(paidOperationsI18n.en);

export const billingModeI18n = {
  ko: {
    "admin.ops.billingModeTitle": "구독 요금 모드",
    "admin.ops.billingModeDesc": "서비스 전체의 요금 모드를 정해요. 무료 모드에서는 요금·한도를 적용하지 않아요.",
    "admin.ops.billingModeFree": "무료 모드",
    "admin.ops.billingModePaid": "유료 모드",
    "admin.ops.billingModeSaving": "저장하는 중…",
    "admin.ops.billingModeSaveFailed": "요금 모드를 저장하지 못했어요.",
    "admin.ops.billingModeNote":
      "사업자 등록 전이라 실제 결제는 하지 않아요. 유료 모드에서는 요금제 한도(저장용량·좌석)가 적용되고 월 이용료는 장부로만 기록돼요.",
  },
  en: {
    "admin.ops.billingModeTitle": "Subscription billing mode",
    "admin.ops.billingModeDesc": "Set the billing mode for the whole service. Free mode applies no fees or limits.",
    "admin.ops.billingModeFree": "Free mode",
    "admin.ops.billingModePaid": "Paid mode",
    "admin.ops.billingModeSaving": "Saving…",
    "admin.ops.billingModeSaveFailed": "Could not save the billing mode.",
    "admin.ops.billingModeNote":
      "No real payments are collected before business registration. In paid mode, tier limits (storage and seats) apply and monthly fees are recorded in the ledger only.",
  },
} as const;

registerI18nLocaleEntries("ko", billingModeI18n.ko);
registerI18nLocaleEntries("en", billingModeI18n.en);
registerI18nEnglishSourceEntries(billingModeI18n.en);

const webVitalsDeviceI18n = {
  ko: {
    "adminWebVitals.device.label": "기기",
    "adminWebVitals.device.filter": "성능 실측 기기",
    "adminWebVitals.device.all": "전체 기기",
    "adminWebVitals.device.mobile": "모바일",
    "adminWebVitals.device.desktop": "PC",
    "adminWebVitals.device.tablet": "태블릿",
    "adminWebVitals.device.unverified": "기기 조건을 확인할 수 없어요. 새로고침 후 다시 확인해 주세요.",
    "adminWebVitals.device.samples": "지표별 유효 표본 30건부터 판정해요. 표본 수는 고유 방문자 수와 달라요.",
  },
  en: {
    "adminWebVitals.device.label": "Device",
    "adminWebVitals.device.filter": "Performance measurement device",
    "adminWebVitals.device.all": "All devices",
    "adminWebVitals.device.mobile": "Mobile",
    "adminWebVitals.device.desktop": "Desktop",
    "adminWebVitals.device.tablet": "Tablet",
    "adminWebVitals.device.unverified": "The device filter could not be verified. Refresh and try again.",
    "adminWebVitals.device.samples": "Each metric needs 30 valid samples. Sample counts are not unique visitor counts.",
  },
} as const;

registerI18nLocaleEntries("ko", webVitalsDeviceI18n.ko);
registerI18nLocaleEntries("en", webVitalsDeviceI18n.en);
registerI18nEnglishSourceEntries(webVitalsDeviceI18n.en);

registerI18nLocaleEntries("ko", {
  "admin.productionChanges.title": "제작 변경·충돌·검증",
  "admin.productionChanges.description": "제작 변경 요청의 승인, 로컬·원격 충돌 해결, 적용 기록과 사후 검증 증빙을 관리해요. 코드 수정, 외부 배포, 운영 데이터 변경은 하지 않아요.",
  "admin.productionChanges.open": "제작 변경 보드 열기",
  "admin.workspace.title": "사업계획·운영 통합 작업실",
  "admin.workspace.description": "사업계획, 클라우드, NestJS, 의존성·CI, AI 운영 자료의 근거와 문서 버전을 함께 관리해요. 제출 전 점검과 승인 대기 항목을 확인하세요.",
  "admin.workspace.open": "통합 작업실 열기",
  "admin.evidenceCoordination.title": "증빙·승인 조정",
  "admin.finalSubmission.title": "1R 최종 제출",
  "admin.finalSubmission.description": "개인별 점검 기록에서 최신 파일 후보와 실제 제출 근거를 비교하고 남은 보완사항을 관리해요.",
  "admin.finalSubmission.open": "최종 제출 점검 열기",
  "admin.businessPlan.title": "사업계획서·제출 준비",
  "admin.businessPlan.description": "보완 작업, 주장별 근거, 문서 버전, 멘토 요청과 제출 전 점검을 관리자 전용 보드에서 관리해요.",
  "admin.businessPlan.open": "사업계획서 보드 열기",
  "admin.ciQuality.title": "CI·QA 검증",
  "admin.ciQuality.description": "CI 결과, 외부 QA 참고 자료와 근거의 최신성을 기록해요. 무료 수동 기록 보드이며 코드 수정·배포·계정 설정은 실행하지 않아요.",
  "admin.ciQuality.open": "검증 보드 열기",
  "admin.webVitals.title": "웹 바이탈 실사용 성능",
  "adminRest.status.integrations.loadFailed": "연동 운영 상태를 불러오지 못했어요.",
  "adminRest.status.webVitals.loading": "성능 실측 불러오는 중",
  "adminRest.status.webVitals.retry": "다시 불러오기",
});

registerI18nLocaleEntries("en", {
  "admin.productionChanges.title": "Production changes & verification",
  "admin.productionChanges.description": "Manage production change approvals, local and remote conflicts, application records and verification evidence. This board does not modify code, deploy or change production data.",
  "admin.productionChanges.open": "Open production change board",
  "admin.workspace.title": "Business and operations workspace",
  "admin.workspace.description": "Manage evidence and document versions for business planning, cloud, NestJS, dependencies and CI, and AI operations. Review submission checks and pending approvals.",
  "admin.workspace.open": "Open integrated workspace",
  "admin.evidenceCoordination.title": "Evidence and approval review",
  "admin.finalSubmission.title": "1R final submission",
  "admin.finalSubmission.description": "Compare file candidates with observed submission evidence and track remaining checks in your private board.",
  "admin.finalSubmission.open": "Open final submission checks",
  "admin.businessPlan.title": "Business plan & submission",
  "admin.businessPlan.description": "Manage revisions, claim evidence, document versions, mentor requests and submission checks in the administrator board.",
  "admin.businessPlan.open": "Open business plan board",
  "admin.ciQuality.title": "CI & QA verification",
  "admin.ciQuality.description": "Record CI results, external QA references and evidence freshness. This free manual board does not modify code, deploy or change account settings.",
  "admin.ciQuality.open": "Open verification board",
  "admin.webVitals.title": "Real-user Web Vitals",
  "adminRest.status.integrations.loadFailed": "Could not load integration operations status.",
  "adminRest.status.webVitals.loading": "Loading performance measurements",
  "adminRest.status.webVitals.retry": "Reload",
});

export function adminRestStatusText(key: string, koFallback: string): string;
export function adminRestStatusText(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function adminRestStatusText(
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

const ADMIN_I18N_FETCH_TIMEOUT_MS = 10_000;
const pendingLoads = new Map<string, Promise<void>>();

async function fetchAdminI18nDictionary(url: string): Promise<Record<string, string> | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(new DOMException("다국어 사전 응답 시간이 초과됐어요.", "TimeoutError")),
    ADMIN_I18N_FETCH_TIMEOUT_MS,
  );
  try {
    const response = await fetch(url, {
      cache: "force-cache",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!response?.ok) return null;
    const dictionary: unknown = await response.clone().json();
    return isStringDictionary(dictionary) ? dictionary : null;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function isStringDictionary(data: unknown): data is Record<string, string> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const values = Object.values(data);
  return values.length > 0 && values.every((value) => typeof value === "string");
}

export function adminI18nAssetUrl(
  locale: string,
  baseUrl = "/",
  namespace = "dashboard",
): string {
  const normBaseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${normBaseUrl}i18n/admin/${namespace}/${locale}.json`;
}

export async function loadAdminI18nLocale(
  locale: string,
  baseUrl = "/",
): Promise<void> {
  const candidates = getLocaleCandidates(locale);
  const normalized = candidates[0] || "en";
  const rootLocale = normalized.split("-")[0] || "en";
  if (rootLocale === "ko" || rootLocale === "en") return;

  const assetLocale = candidates.includes("zh-hant") ? "zh-hant" : rootLocale;
  const existing = pendingLoads.get(assetLocale);
  if (existing) return existing;

  const normBaseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const registerAdminEntries = (entries: Record<string, string>): void => {
    // 화면을 그린 뒤 도착한 사전이면 번역기 참조를 바꿔 기억해 둔 대체 문구를 다시 계산하게 한다.
    if (registerI18nLocaleEntries(assetLocale, entries)) markAuthoredI18nDictionaryLoaded(assetLocale);
    if (normalized !== assetLocale && registerI18nLocaleEntries(normalized, entries)) {
      markAuthoredI18nDictionaryLoaded(normalized);
    }
    useI18n.setState((state) => ({
      translationBundleRevision: state.translationBundleRevision + 1,
    }));
  };

  const job = (async () => {
    // 단일 로케일 번들을 우선 1회 요청하고, 404 또는 실패 시 기존 네임스페이스 병렬 요청으로 폴백한다.
    const bundled = await fetchAdminI18nDictionary(`${normBaseUrl}i18n/admin/${assetLocale}.json`);
    if (bundled) {
      registerAdminEntries(bundled);
      return;
    }

    const dictionaries = await Promise.all(
      ADMIN_I18N_NAMESPACES.map((namespace) =>
        fetchAdminI18nDictionary(adminI18nAssetUrl(assetLocale, baseUrl, namespace)),
      ),
    );
    const merged: Record<string, string> = {};
    for (const dictionary of dictionaries) {
      if (dictionary) Object.assign(merged, dictionary);
    }
    if (Object.keys(merged).length > 0) {
      registerAdminEntries(merged);
      return;
    }
    pendingLoads.delete(assetLocale);
  })().catch(() => {
    pendingLoads.delete(assetLocale);
  });

  pendingLoads.set(assetLocale, job);
  await job;
}
