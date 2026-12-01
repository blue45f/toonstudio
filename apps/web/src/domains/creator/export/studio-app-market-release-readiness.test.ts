import { describe, expect, it } from "vitest";

import {
  APP_MARKET_STORE_FEES,
  googlePlayFeeRate,
  type AppMarketReleaseReadinessInput,
} from "./studio-app-market-release-readiness-types";
import {
  checkAppMarketReleaseReadiness,
  isAppMarketReleaseReady,
} from "./studio-app-market-release-readiness";

function makeReadyInput(
  overrides: Partial<AppMarketReleaseReadinessInput> = {},
): AppMarketReleaseReadinessInput {
  return {
    manifest: {
      name: "툰스튜디오 · ToonStudio",
      shortName: "툰스튜디오",
      startUrl: "/studio",
      display: "standalone",
      themeColor: "#f7f5ef",
      backgroundColor: "#f7f5ef",
      iconSizes: [192, 512],
      hasMaskableIcon: true,
      screenshotFormFactors: ["wide", "narrow"],
    },
    native: {
      androidVersionName: "0.1.0",
      androidVersionCode: 1,
      androidSigningConfigured: true,
      androidAppLinksConfigured: true,
      androidCustomSchemeConfigured: true,
      iosMarketingVersion: "0.1.0",
      iosBuildNumber: 1,
      iosCustomSchemeConfigured: true,
      iosAssociatedDomainsConfigured: true,
      iosSigningTeamConfigured: true,
    },
    policy: {
      privacyUrl: "https://www.toonstudio.cloud/privacy",
      termsUrl: "https://www.toonstudio.cloud/terms",
      googlePlayAgeRating: "ALL",
      appStoreAgeRating: "ALL",
      contentLocale: "ko-KR",
      contentViolenceLevel: 0,
      sellsDigitalGoods: true,
      usesStoreBillingForDigitalGoods: true,
      externalPaymentLinksForDigitalGoods: false,
    },
    push: {
      webPushConfigured: true,
      androidNativePushConfigured: true,
      iosNativePushConfigured: true,
    },
    version: {
      packageVersion: "0.1.0",
      releaseNotesKo: ["첫 스토어 제출용 빌드입니다."],
      releaseNotesEn: ["First store submission build."],
    },
    iconSourcePresent: true,
    splashSourcePresent: true,
    ...overrides,
  };
}

function findItem(
  report: ReturnType<typeof checkAppMarketReleaseReadiness>,
  id: string,
) {
  const item = report.items.find((entry) => entry.id === id);
  expect(item).toBeDefined();
  return item!;
}

describe("checkAppMarketReleaseReadiness", () => {
  it("모든 항목이 준비되면 제출 가능하고 manual 항목은 막지 않는다", () => {
    const report = checkAppMarketReleaseReadiness(makeReadyInput());
    expect(report.readyForSubmission).toBe(true);
    expect(isAppMarketReleaseReady(report)).toBe(true);
    expect(report.failCount).toBe(0);
    expect(report.manualCount).toBe(2);
    expect(report.items.length).toBeGreaterThan(20);
    expect(report.digestHash).toMatch(/^fnv1a-[0-9a-f]{8}$/);
  });

  it("같은 입력은 같은 해시를 만든다", () => {
    const first = checkAppMarketReleaseReadiness(makeReadyInput());
    const second = checkAppMarketReleaseReadiness(makeReadyInput());
    expect(first.digestHash).toBe(second.digestHash);
  });

  it("매니페스트 이름이 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: { ...makeReadyInput().manifest, name: "  " },
      }),
    );
    expect(findItem(report, "manifest-name").status).toBe("fail");
    expect(report.readyForSubmission).toBe(false);
  });

  it("매니페스트 아이콘 512가 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: { ...makeReadyInput().manifest, iconSizes: [192] },
      }),
    );
    expect(findItem(report, "manifest-icons").status).toBe("fail");
  });

  it("마스크 가능 아이콘이 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: { ...makeReadyInput().manifest, hasMaskableIcon: false },
      }),
    );
    expect(findItem(report, "manifest-maskable-icon").status).toBe("fail");
  });

  it("스크린샷이 narrow만 있으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: {
          ...makeReadyInput().manifest,
          screenshotFormFactors: ["narrow"],
        },
      }),
    );
    expect(findItem(report, "manifest-screenshots").status).toBe("fail");
  });

  it("display가 standalone이 아니면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: { ...makeReadyInput().manifest, display: "browser" },
      }),
    );
    expect(findItem(report, "manifest-launch").status).toBe("fail");
  });

  it("테마색이 없으면 warn이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        manifest: { ...makeReadyInput().manifest, themeColor: "" },
      }),
    );
    expect(findItem(report, "manifest-colors").status).toBe("warn");
    expect(report.readyForSubmission).toBe(true);
  });

  it("아이콘 원본이 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({ iconSourcePresent: false }),
    );
    expect(findItem(report, "icons-source").status).toBe("fail");
  });

  it("스플래시 원본이 없으면 fail이고 재생성 방법을 안내한다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({ splashSourcePresent: false }),
    );
    const item = findItem(report, "splash-source");
    expect(item.status).toBe("fail");
    expect(item.fixKo).toContain("generate-splash-source");
  });

  it("딥링크가 없으면 warn이고 제출을 막지 않는다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        native: {
          ...makeReadyInput().native,
          androidAppLinksConfigured: false,
          androidCustomSchemeConfigured: false,
          iosCustomSchemeConfigured: false,
        },
      }),
    );
    expect(findItem(report, "deeplink-android-applinks").status).toBe("warn");
    expect(findItem(report, "deeplink-android-scheme").status).toBe("warn");
    expect(findItem(report, "deeplink-ios-scheme").status).toBe("warn");
    expect(report.readyForSubmission).toBe(true);
  });

  it("iOS Associated Domains가 없으면 manual이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        native: {
          ...makeReadyInput().native,
          iosAssociatedDomainsConfigured: false,
        },
      }),
    );
    expect(
      findItem(report, "deeplink-ios-associated-domains").status,
    ).toBe("manual");
  });

  it("Android 출시 서명이 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        native: {
          ...makeReadyInput().native,
          androidSigningConfigured: false,
        },
      }),
    );
    const item = findItem(report, "signing-android");
    expect(item.status).toBe("fail");
    expect(item.fixKo).toContain("keystore");
  });

  it("버전이 세 곳에서 다르면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        native: { ...makeReadyInput().native, iosMarketingVersion: "0.2.0" },
      }),
    );
    expect(findItem(report, "version-consistent").status).toBe("fail");
  });

  it("한국어 릴리스 노트가 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        version: { ...makeReadyInput().version, releaseNotesKo: [] },
      }),
    );
    expect(findItem(report, "release-notes-ko").status).toBe("fail");
  });

  it("영어 릴리스 노트가 없으면 warn이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        version: { ...makeReadyInput().version, releaseNotesEn: [] },
      }),
    );
    expect(findItem(report, "release-notes-en").status).toBe("warn");
    expect(report.readyForSubmission).toBe(true);
  });

  it("개인정보처리방침이 없으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: { ...makeReadyInput().policy, privacyUrl: "" },
      }),
    );
    expect(findItem(report, "policy-privacy").status).toBe("fail");
  });

  it("이용약관이 http면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          termsUrl: "http://www.toonstudio.cloud/terms",
        },
      }),
    );
    expect(findItem(report, "policy-terms").status).toBe("fail");
  });

  it("연령 등급이 지정되지 않으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          googlePlayAgeRating: null,
          appStoreAgeRating: null,
        },
      }),
    );
    expect(findItem(report, "age-rating-google-play").status).toBe("fail");
    expect(findItem(report, "age-rating-app-store").status).toBe("fail");
  });

  it("연령 등급이 콘텐츠 기준보다 낮으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          contentViolenceLevel: 2,
          googlePlayAgeRating: "12+",
          appStoreAgeRating: "15+",
        },
      }),
    );
    expect(findItem(report, "age-rating-google-play").status).toBe("fail");
    expect(findItem(report, "age-rating-app-store").status).toBe("pass");
  });

  it("연령 등급이 콘텐츠보다 엄격하면 pass다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          googlePlayAgeRating: "12+",
          appStoreAgeRating: "12+",
        },
      }),
    );
    expect(findItem(report, "age-rating-google-play").status).toBe("pass");
  });

  it("디지털 상품을 팔면서 스토어 결제를 안 쓰면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          usesStoreBillingForDigitalGoods: false,
        },
      }),
    );
    expect(findItem(report, "payments-store-billing").status).toBe("fail");
  });

  it("디지털 상품 외부 결제 링크가 있으면 fail이다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          externalPaymentLinksForDigitalGoods: true,
        },
      }),
    );
    expect(findItem(report, "payments-external-links").status).toBe("fail");
  });

  it("디지털 상품을 안 팔면 결제 검사는 pass다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        policy: {
          ...makeReadyInput().policy,
          sellsDigitalGoods: false,
          usesStoreBillingForDigitalGoods: false,
        },
      }),
    );
    expect(findItem(report, "payments-digital-goods").status).toBe("pass");
  });

  it("네이티브 푸시가 없어도 warn이고 제출을 막지 않는다", () => {
    const report = checkAppMarketReleaseReadiness(
      makeReadyInput({
        push: {
          webPushConfigured: true,
          androidNativePushConfigured: false,
          iosNativePushConfigured: false,
        },
      }),
    );
    expect(findItem(report, "push-android-native").status).toBe("warn");
    expect(findItem(report, "push-ios-native").status).toBe("warn");
    expect(report.readyForSubmission).toBe(true);
  });
});

describe("googlePlayFeeRate", () => {
  it("연 매출 100만 달러까지는 15%다", () => {
    expect(googlePlayFeeRate(1_000_000)).toBe(0.15);
    expect(googlePlayFeeRate(0)).toBe(0.15);
  });

  it("연 매출 100만 달러를 넘으면 30%다", () => {
    expect(googlePlayFeeRate(1_000_001)).toBe(0.3);
  });

  it("수수료 기준 날짜와 안내가 있다", () => {
    expect(APP_MARKET_STORE_FEES.asOf).toBe("2026-12-01");
    expect(APP_MARKET_STORE_FEES.noteKo).toContain("다시 확인");
  });
});
