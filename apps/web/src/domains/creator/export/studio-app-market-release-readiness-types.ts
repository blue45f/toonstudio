/**
 * 앱 마켓 출시 준비 검사의 타입·상수·순수 도우미.
 *
 * 검사 로직은 `studio-app-market-release-readiness.ts`에 있고, 이 파일은
 * 두 파일이 함께 800줄 상한을 지키도록 타입과 상수를 분리한 것이다.
 */

import type { GlobalDistributionLocale } from "./studio-global-distribution-engine";

export type AppMarketStore = "google-play" | "app-store";

export type AppMarketReadinessStatus = "pass" | "fail" | "warn" | "manual";

export type AppMarketReadinessCategory =
  | "manifest"
  | "icons-splash"
  | "deep-links"
  | "signing"
  | "version"
  | "policy"
  | "age-rating"
  | "payments"
  | "push"
  | "listing";

export interface AppMarketManifestSummary {
  readonly name: string;
  readonly shortName: string;
  readonly startUrl: string;
  readonly display: string;
  readonly themeColor: string;
  readonly backgroundColor: string;
  /** 매니페스트 icons에 선언된 크기 목록 (예: [192, 512]) */
  readonly iconSizes: readonly number[];
  readonly hasMaskableIcon: boolean;
  /** 스크린샷 form_factor 목록 (예: ["wide", "narrow"]) */
  readonly screenshotFormFactors: readonly ("wide" | "narrow")[];
}

export interface AppMarketNativeSummary {
  readonly androidVersionName: string;
  readonly androidVersionCode: number;
  /** build.gradle에 출시 서명 설정이 있고 키스토어 파일이 준비됐는지 */
  readonly androidSigningConfigured: boolean;
  /** AndroidManifest에 App Links intent-filter가 있는지 */
  readonly androidAppLinksConfigured: boolean;
  /** AndroidManifest에 toonstudio:// 커스텀 스킴이 있는지 */
  readonly androidCustomSchemeConfigured: boolean;
  readonly iosMarketingVersion: string;
  readonly iosBuildNumber: number;
  /** Info.plist에 toonstudio:// 커스텀 스킴이 있는지 */
  readonly iosCustomSchemeConfigured: boolean;
  /** Associated Domains(applinks)가 설정됐는지 (Xcode·서버 파일 필요) */
  readonly iosAssociatedDomainsConfigured: boolean;
  /** Xcode 서명 팀이 설정됐는지 */
  readonly iosSigningTeamConfigured: boolean;
}

export interface AppMarketPolicySummary {
  readonly privacyUrl: string;
  readonly termsUrl: string;
  /** 스토어 콘솔에 등록한 연령 등급 (미지정이면 null) */
  readonly googlePlayAgeRating: string | null;
  readonly appStoreAgeRating: string | null;
  readonly contentLocale: GlobalDistributionLocale;
  /** 콘텐츠 수위 (0 전체 이용가 ~ 3 성인 대상) */
  readonly contentViolenceLevel: 0 | 1 | 2 | 3;
  /** 디지털 상품(크레딧·구독·유료 소재)을 파는지 */
  readonly sellsDigitalGoods: boolean;
  /** 디지털 상품 결제에 스토어 인앱결제를 쓰는지 */
  readonly usesStoreBillingForDigitalGoods: boolean;
  /** 디지털 상품 결제로 외부 결제 링크를 쓰는지 */
  readonly externalPaymentLinksForDigitalGoods: boolean;
}

export interface AppMarketPushSummary {
  /** VAPID 웹 푸시 구독·발송이 연결됐는지 */
  readonly webPushConfigured: boolean;
  /** google-services.json + 푸시 플러그인이 있는지 */
  readonly androidNativePushConfigured: boolean;
  /** APNs 설정이 있는지 */
  readonly iosNativePushConfigured: boolean;
}

export interface AppMarketVersionSummary {
  /** package.json 버전 (단일 기준) */
  readonly packageVersion: string;
  readonly releaseNotesKo: readonly string[];
  readonly releaseNotesEn: readonly string[];
}

export interface AppMarketReleaseReadinessInput {
  readonly manifest: AppMarketManifestSummary;
  readonly native: AppMarketNativeSummary;
  readonly policy: AppMarketPolicySummary;
  readonly push: AppMarketPushSummary;
  readonly version: AppMarketVersionSummary;
  /** resources/icon.png(1024x1024)가 있는지 */
  readonly iconSourcePresent: boolean;
  /** resources/splash.png(2732x2732)가 있는지 */
  readonly splashSourcePresent: boolean;
}

export interface AppMarketReadinessItem {
  readonly id: string;
  readonly store: "common" | AppMarketStore;
  readonly category: AppMarketReadinessCategory;
  readonly status: AppMarketReadinessStatus;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly fixKo: string;
}

export interface AppMarketReleaseReadinessReport {
  /** fail 항목이 하나도 없으면 제출 준비 완료 (manual 항목은 별도 확인) */
  readonly readyForSubmission: boolean;
  readonly passCount: number;
  readonly failCount: number;
  readonly warnCount: number;
  readonly manualCount: number;
  readonly items: readonly AppMarketReadinessItem[];
  readonly digestHash: string;
}

/**
 * 스토어 수수료 안내 (2026-12-01 기준 공개 정책).
 * 수수료율은 스토어 정책에 따라 바뀌므로 제출 시점에 반드시 다시 확인한다.
 * Google Play: 연 매출 100만 달러까지 15%, 이후 30%.
 * App Store: Small Business Program 15%, 그 외 30%.
 */
export const APP_MARKET_STORE_FEES = {
  asOf: "2026-12-01",
  noteKo:
    "수수료율은 스토어 정책에 따라 바뀝니다. 제출 시점에 스토어 정책을 다시 확인하세요.",
  googlePlay: {
    standardRate: 0.3,
    firstMillionUsdRate: 0.15,
    firstMillionUsdThreshold: 1_000_000,
  },
  appStore: {
    standardRate: 0.3,
    smallBusinessRate: 0.15,
  },
} as const;

/** 연 매출에 적용되는 Google Play 수수료율 (100만 달러 기준). */
export function googlePlayFeeRate(annualRevenueUsd: number): number {
  if (annualRevenueUsd < 0) return APP_MARKET_STORE_FEES.googlePlay.standardRate;
  return annualRevenueUsd <=
    APP_MARKET_STORE_FEES.googlePlay.firstMillionUsdThreshold
    ? APP_MARKET_STORE_FEES.googlePlay.firstMillionUsdRate
    : APP_MARKET_STORE_FEES.googlePlay.standardRate;
}

const AGE_RATING_ORDER = ["ALL", "12+", "15+", "18+"] as const;
export type AppMarketAgeRating = (typeof AGE_RATING_ORDER)[number];

export function ageRatingStrictness(rating: string): number {
  const index = AGE_RATING_ORDER.indexOf(rating as AppMarketAgeRating);
  return index === -1 ? -1 : index;
}

export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function isAppUrl(value: string): boolean {
  return value.startsWith("https://") || value.startsWith("/");
}

export function pushItem(
  items: AppMarketReadinessItem[],
  item: AppMarketReadinessItem,
): void {
  items.push(item);
}

/** 스토어 콘솔에서만 채울 수 있는 등록 정보 항목 (수동 확인, 제출을 막지 않음). */
export const APP_MARKET_MANUAL_LISTING_ITEMS: readonly AppMarketReadinessItem[] = [
    {
      id: "listing-google-play",
      store: "google-play",
      category: "listing",
      status: "manual",
      titleKo: "Google Play 등록 정보 (수동 확인)",
      detailKo:
        "스토어 소개글, 카테고리, 스크린샷, 콘텐츠 등급 설문, 데이터 보안 양식을 Play Console에서 채워야 합니다.",
      fixKo:
        "Play Console에서 앱 등록 정보를 모두 채우고, 개인정보처리방침 URL이 앱 안의 페이지와 같은지 확인하세요.",
    },
    {
      id: "listing-app-store",
      store: "app-store",
      category: "listing",
      status: "manual",
      titleKo: "App Store 등록 정보 (수동 확인)",
      detailKo:
        "앱 소개글, 카테고리, 스크린샷, 연령 등급, 개인정보 처리방침 URL을 App Store Connect에서 채워야 합니다.",
      fixKo:
        "App Store Connect에서 앱 정보를 모두 채우고, 개인정보 수집 항목이 실제 수집 항목과 같은지 확인하세요.",
    },
  ];
