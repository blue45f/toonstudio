/**
 * 앱 마켓 출시 준비 검사 엔진 (Google Play · App Store).
 *
 * 웹을 감싼 Capacitor 앱을 스토어에 처음 올리기 전에, 코드와 설정만으로
 * 확인할 수 있는 필수 항목을 검사한다. 실제 스토어 제출(개발자 계정 등록,
 * 심사 제출, 스크린샷 업로드)은 사람이 직접 해야 하며, 코드로 확인할 수
 * 없는 항목은 `manual` 상태로 목록에 남긴다.
 *
 * 검사 범위:
 * 1) PWA 매니페스트·아이콘·스플래시 완성도
 * 2) 딥링크 선언 (App Links · 커스텀 스킴)
 * 3) 출시 서명 설정 (Android 키스토어 · iOS 서명 팀)
 * 4) 버전 일치와 릴리스 노트
 * 5) 스토어 정책 준수 (개인정보·약관, 연령 등급, 결제 정책)
 * 6) 푸시 알림 준비 (웹 푸시 · 네이티브 푸시)
 * 7) 스토어 등록 정보 (수동 확인 항목)
 *
 * 연령 등급의 기준값은 글로벌 배급 엔진의 권역별 연령 등급 매핑
 * (`mapRegionalAgeRating`)을 재사용한다.
 */


import { mapRegionalAgeRating } from "./studio-global-distribution-engine";
import {
  APP_MARKET_STORE_FEES,
  ageRatingStrictness,
  fnv1aHex,
  isAppUrl,
  pushItem,
  type AppMarketReadinessItem,
  type AppMarketReleaseReadinessInput,
  type AppMarketReleaseReadinessReport,
  APP_MARKET_MANUAL_LISTING_ITEMS,
  type AppMarketStore,
} from "./studio-app-market-release-readiness-types";

function checkManifest(input: AppMarketReleaseReadinessInput): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const manifest = input.manifest;
  const fail = (
    id: string,
    titleKo: string,
    detailKo: string,
    fixKo: string,
  ): void =>
    pushItem(items, {
      id,
      store: "common",
      category: "manifest",
      status: "fail",
      titleKo,
      detailKo,
      fixKo,
    });
  const warn = (
    id: string,
    titleKo: string,
    detailKo: string,
    fixKo: string,
  ): void =>
    pushItem(items, {
      id,
      store: "common",
      category: "manifest",
      status: "warn",
      titleKo,
      detailKo,
      fixKo,
    });
  const pass = (id: string, titleKo: string, detailKo: string): void =>
    pushItem(items, {
      id,
      store: "common",
      category: "manifest",
      status: "pass",
      titleKo,
      detailKo,
      fixKo: "",
    });

  if (manifest.name.trim()) {
    pass("manifest-name", "매니페스트 이름", `name: ${manifest.name}`);
  } else {
    fail(
      "manifest-name",
      "매니페스트 이름 없음",
      "manifest.webmanifest의 name이 비어 있습니다.",
      "앱 이름을 name에 적으세요.",
    );
  }
  if (manifest.shortName.trim()) {
    pass(
      "manifest-short-name",
      "매니페스트 짧은 이름",
      `short_name: ${manifest.shortName}`,
    );
  } else {
    fail(
      "manifest-short-name",
      "매니페스트 짧은 이름 없음",
      "홈 화면에 표시될 short_name이 비어 있습니다.",
      "짧은 앱 이름을 short_name에 적으세요.",
    );
  }
  if (manifest.iconSizes.includes(192) && manifest.iconSizes.includes(512)) {
    pass(
      "manifest-icons",
      "매니페스트 아이콘 192·512",
      `선언된 아이콘 크기: ${[...manifest.iconSizes].sort((a, b) => a - b).join(", ")}`,
    );
  } else {
    fail(
      "manifest-icons",
      "매니페스트 아이콘 192·512 누락",
      `선언된 아이콘 크기: ${manifest.iconSizes.join(", ") || "없음"}. 192와 512가 모두 필요합니다.`,
      "manifest.webmanifest icons에 192x192와 512x512 PNG를 추가하세요.",
    );
  }
  if (manifest.hasMaskableIcon) {
    pass("manifest-maskable-icon", "마스크 가능 아이콘", "maskable 아이콘이 있습니다.");
  } else {
    fail(
      "manifest-maskable-icon",
      "마스크 가능 아이콘 없음",
      "안드로이드 적응형 아이콘에 쓸 maskable 아이콘이 없습니다.",
      "배경까지 채워진 maskable 아이콘을 icons에 purpose maskable로 추가하세요.",
    );
  }
  if (
    manifest.screenshotFormFactors.includes("wide") &&
    manifest.screenshotFormFactors.includes("narrow")
  ) {
    pass(
      "manifest-screenshots",
      "매니페스트 스크린샷 wide·narrow",
      "데스크톱(wide)과 모바일(narrow) 스크린샷이 모두 있습니다.",
    );
  } else {
    fail(
      "manifest-screenshots",
      "매니페스트 스크린샷 부족",
      `선언된 스크린샷: ${manifest.screenshotFormFactors.join(", ") || "없음"}. wide와 narrow가 모두 필요합니다.`,
      "manifest.webmanifest screenshots에 wide와 narrow 이미지를 추가하세요.",
    );
  }
  if (manifest.startUrl.trim() && manifest.display === "standalone") {
    pass(
      "manifest-launch",
      "매니페스트 실행 설정",
      `start_url: ${manifest.startUrl}, display: standalone`,
    );
  } else {
    fail(
      "manifest-launch",
      "매니페스트 실행 설정 부족",
      `start_url: ${manifest.startUrl || "없음"}, display: ${manifest.display}.`,
      "start_url을 정하고 display를 standalone으로 두세요.",
    );
  }
  if (manifest.themeColor.trim() && manifest.backgroundColor.trim()) {
    pass(
      "manifest-colors",
      "매니페스트 테마·배경색",
      `theme: ${manifest.themeColor}, background: ${manifest.backgroundColor}`,
    );
  } else {
    warn(
      "manifest-colors",
      "매니페스트 테마·배경색 일부 누락",
      "theme_color나 background_color가 비어 있습니다.",
      "스플래시 배경과 어울리는 색을 두 항목에 모두 적으세요.",
    );
  }
  return items;
}

function checkIconsSplash(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  if (input.iconSourcePresent) {
    pushItem(items, {
      id: "icons-source",
      store: "common",
      category: "icons-splash",
      status: "pass",
      titleKo: "아이콘 원본",
      detailKo: "resources/icon.png(1024x1024)가 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "icons-source",
      store: "common",
      category: "icons-splash",
      status: "fail",
      titleKo: "아이콘 원본 없음",
      detailKo: "resources/icon.png이 없어 앱 아이콘을 재생성할 수 없습니다.",
      fixKo: "1024x1024 아이콘을 resources/icon.png으로 두세요.",
    });
  }
  if (input.splashSourcePresent) {
    pushItem(items, {
      id: "splash-source",
      store: "common",
      category: "icons-splash",
      status: "pass",
      titleKo: "스플래시 원본",
      detailKo: "resources/splash.png(2732x2732)가 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "splash-source",
      store: "common",
      category: "icons-splash",
      status: "fail",
      titleKo: "스플래시 원본 없음",
      detailKo:
        "resources/splash.png이 없어 스플래시를 재생성할 수 없습니다. `pnpm mobile:assets`가 실패합니다.",
      fixKo: "python3 scripts/generate-splash-source.py로 스플래시 원본을 만드세요.",
    });
  }
  return items;
}

function checkDeepLinks(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const native = input.native;
  if (native.androidAppLinksConfigured) {
    pushItem(items, {
      id: "deeplink-android-applinks",
      store: "google-play",
      category: "deep-links",
      status: "pass",
      titleKo: "Android App Links",
      detailKo: "toonstudio.cloud https 링크가 앱으로 열리도록 선언돼 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "deeplink-android-applinks",
      store: "google-play",
      category: "deep-links",
      status: "warn",
      titleKo: "Android App Links 없음",
      detailKo: "웹 링크가 앱으로 열리지 않고 브라우저로 열립니다.",
      fixKo:
        "AndroidManifest에 autoVerify App Links intent-filter를 추가하고, 서버에 .well-known/assetlinks.json을 게시하세요.",
    });
  }
  if (native.androidCustomSchemeConfigured) {
    pushItem(items, {
      id: "deeplink-android-scheme",
      store: "google-play",
      category: "deep-links",
      status: "pass",
      titleKo: "Android 커스텀 스킴",
      detailKo: "toonstudio:// 링크가 앱으로 열립니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "deeplink-android-scheme",
      store: "google-play",
      category: "deep-links",
      status: "warn",
      titleKo: "Android 커스텀 스킴 없음",
      detailKo: "toonstudio:// 링크가 앱으로 열리지 않습니다.",
      fixKo: "AndroidManifest에 toonstudio 스킴 intent-filter를 추가하세요.",
    });
  }
  if (native.iosCustomSchemeConfigured) {
    pushItem(items, {
      id: "deeplink-ios-scheme",
      store: "app-store",
      category: "deep-links",
      status: "pass",
      titleKo: "iOS 커스텀 스킴",
      detailKo: "toonstudio:// 링크가 앱으로 열립니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "deeplink-ios-scheme",
      store: "app-store",
      category: "deep-links",
      status: "warn",
      titleKo: "iOS 커스텀 스킴 없음",
      detailKo: "toonstudio:// 링크가 앱으로 열리지 않습니다.",
      fixKo: "Info.plist에 CFBundleURLTypes로 toonstudio 스킴을 추가하세요.",
    });
  }
  if (native.iosAssociatedDomainsConfigured) {
    pushItem(items, {
      id: "deeplink-ios-associated-domains",
      store: "app-store",
      category: "deep-links",
      status: "pass",
      titleKo: "iOS Associated Domains",
      detailKo: "applinks:toonstudio.cloud가 설정돼 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "deeplink-ios-associated-domains",
      store: "app-store",
      category: "deep-links",
      status: "manual",
      titleKo: "iOS Associated Domains (수동 확인)",
      detailKo:
        "Universal Links에는 Xcode Associated Domains와 서버의 apple-app-site-association 파일이 모두 필요합니다.",
      fixKo:
        "Apple Developer 계정에서 Associated Domains를 켜고, 서버에 .well-known/apple-app-site-association을 게시하세요.",
    });
  }
  return items;
}

function checkSigning(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  if (input.native.androidSigningConfigured) {
    pushItem(items, {
      id: "signing-android",
      store: "google-play",
      category: "signing",
      status: "pass",
      titleKo: "Android 출시 서명",
      detailKo: "출시 키스토어 서명 설정이 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "signing-android",
      store: "google-play",
      category: "signing",
      status: "fail",
      titleKo: "Android 출시 서명 없음",
      detailKo:
        "출시 서명 없이는 Play Console에 올릴 서명된 앱 번들을 만들 수 없습니다.",
      fixKo:
        "keytool로 출시 키스토어를 만들고 keystore.properties를 둔 뒤, build.gradle의 출시 서명 설정을 확인하세요. 키스토어와 비밀번호는 절대 커밋하지 마세요.",
    });
  }
  if (input.native.iosSigningTeamConfigured) {
    pushItem(items, {
      id: "signing-ios",
      store: "app-store",
      category: "signing",
      status: "pass",
      titleKo: "iOS 서명 팀",
      detailKo: "Xcode 서명 팀이 설정돼 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "signing-ios",
      store: "app-store",
      category: "signing",
      status: "manual",
      titleKo: "iOS 서명 팀 (수동 확인)",
      detailKo: "서명 팀은 Xcode 프로젝트 설정에 있어 코드만으로는 확인할 수 없습니다.",
      fixKo:
        "Apple Developer 계정으로 Xcode에서 Signing & Capabilities에 팀을 고르고, App Store Connect에 올릴 때 같은 팀인지 확인하세요.",
    });
  }
  return items;
}

function checkVersion(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const native = input.native;
  const version = input.version;
  const versionsMatch =
    native.androidVersionName === native.iosMarketingVersion &&
    native.androidVersionName === version.packageVersion;
  if (versionsMatch) {
    pushItem(items, {
      id: "version-consistent",
      store: "common",
      category: "version",
      status: "pass",
      titleKo: "버전 일치",
      detailKo: `Android ${native.androidVersionName} · iOS ${native.iosMarketingVersion} · 패키지 ${version.packageVersion}가 같습니다.`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "version-consistent",
      store: "common",
      category: "version",
      status: "fail",
      titleKo: "버전 불일치",
      detailKo: `Android ${native.androidVersionName} · iOS ${native.iosMarketingVersion} · 패키지 ${version.packageVersion}가 다릅니다.`,
      fixKo:
        "세 곳의 버전을 같게 맞추세요. 기준은 package.json 버전입니다.",
    });
  }
  if (native.androidVersionCode >= 1 && native.iosBuildNumber >= 1) {
    pushItem(items, {
      id: "version-code",
      store: "common",
      category: "version",
      status: "pass",
      titleKo: "빌드 번호",
      detailKo: `Android versionCode ${native.androidVersionCode} · iOS 빌드 ${native.iosBuildNumber}`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "version-code",
      store: "common",
      category: "version",
      status: "fail",
      titleKo: "빌드 번호 누락",
      detailKo: "versionCode나 iOS 빌드 번호가 1보다 작습니다.",
      fixKo: "새 빌드마다 versionCode와 iOS 빌드 번호를 1씩 올리세요.",
    });
  }
  if (version.releaseNotesKo.length > 0) {
    pushItem(items, {
      id: "release-notes-ko",
      store: "common",
      category: "version",
      status: "pass",
      titleKo: "릴리스 노트 (한국어)",
      detailKo: `${version.releaseNotesKo.length}개 항목이 있습니다.`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "release-notes-ko",
      store: "common",
      category: "version",
      status: "fail",
      titleKo: "릴리스 노트 (한국어) 없음",
      detailKo: "이번 버전의 변경 내용이 없습니다. 스토어 제출 시 '새로운 기능'이 비게 됩니다.",
      fixKo: "release-notes.json에 이번 버전의 한국어 변경 내용을 적으세요.",
    });
  }
  if (version.releaseNotesEn.length > 0) {
    pushItem(items, {
      id: "release-notes-en",
      store: "common",
      category: "version",
      status: "pass",
      titleKo: "릴리스 노트 (영어)",
      detailKo: `${version.releaseNotesEn.length}개 항목이 있습니다.`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "release-notes-en",
      store: "common",
      category: "version",
      status: "warn",
      titleKo: "릴리스 노트 (영어) 없음",
      detailKo: "해외 스토어에는 한국어 노트만 보입니다.",
      fixKo: "release-notes.json에 영어 변경 내용도 적으세요.",
    });
  }
  return items;
}

function checkPolicy(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const policy = input.policy;
  if (policy.privacyUrl.trim() && isAppUrl(policy.privacyUrl)) {
    pushItem(items, {
      id: "policy-privacy",
      store: "common",
      category: "policy",
      status: "pass",
      titleKo: "개인정보처리방침 연결",
      detailKo: `개인정보처리방침: ${policy.privacyUrl}`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "policy-privacy",
      store: "common",
      category: "policy",
      status: "fail",
      titleKo: "개인정보처리방침 연결 없음",
      detailKo:
        "두 스토어 모두 개인정보처리방침 URL을 요구합니다. 없으면 심사에서 거절됩니다.",
      fixKo: "앱 안에서 여는 개인정보처리방침 페이지 URL을 연결하세요.",
    });
  }
  if (policy.termsUrl.trim() && isAppUrl(policy.termsUrl)) {
    pushItem(items, {
      id: "policy-terms",
      store: "common",
      category: "policy",
      status: "pass",
      titleKo: "이용약관 연결",
      detailKo: `이용약관: ${policy.termsUrl}`,
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "policy-terms",
      store: "common",
      category: "policy",
      status: "fail",
      titleKo: "이용약관 연결 없음",
      detailKo: "이용약관 URL이 없어 사용자가 약관을 확인할 수 없습니다.",
      fixKo: "앱 안에서 여는 이용약관 페이지 URL을 연결하세요.",
    });
  }
  return items;
}

function checkAgeRating(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const policy = input.policy;
  const expected = mapRegionalAgeRating(
    policy.contentLocale,
    policy.contentViolenceLevel,
  ).ratingCode;
  const expectedStrictness = ageRatingStrictness(expected);
  const checkStore = (
    store: AppMarketStore,
    declared: string | null,
    storeKo: string,
  ): void => {
    const id = `age-rating-${store}`;
    if (declared === null || declared.trim() === "") {
      pushItem(items, {
        id,
        store,
        category: "age-rating",
        status: "fail",
        titleKo: `${storeKo} 연령 등급 미지정`,
        detailKo: `콘텐츠 기준 등급은 ${expected}입니다. 스토어 콘솔에 등급을 등록하지 않으면 출시할 수 없습니다.`,
        fixKo: `${storeKo} 콘솔에서 콘텐츠 등급 설문(연령 등급)을 마치고 등급을 등록하세요.`,
      });
      return;
    }
    const declaredStrictness = ageRatingStrictness(declared);
    if (declaredStrictness === -1) {
      pushItem(items, {
        id,
        store,
        category: "age-rating",
        status: "fail",
        titleKo: `${storeKo} 연령 등급 형식 오류`,
        detailKo: `알 수 없는 등급입니다: ${declared}. ALL·12+·15+·18+ 중 하나여야 합니다.`,
        fixKo: "스토어 콘솔의 등급과 같은 값을 등록하세요.",
      });
      return;
    }
    if (declaredStrictness < expectedStrictness) {
      pushItem(items, {
        id,
        store,
        category: "age-rating",
        status: "fail",
        titleKo: `${storeKo} 연령 등급이 콘텐츠보다 낮음`,
        detailKo: `콘텐츠 기준 등급은 ${expected}인데 스토어에는 ${declared}로 등록돼 있습니다.`,
        fixKo: `${storeKo} 콘솔에서 등급을 ${expected} 이상으로 올리세요.`,
      });
      return;
    }
    pushItem(items, {
      id,
      store,
      category: "age-rating",
      status: "pass",
      titleKo: `${storeKo} 연령 등급`,
      detailKo: `콘텐츠 기준 ${expected}에 맞는 ${declared} 등급이 등록돼 있습니다.`,
      fixKo: "",
    });
  };
  checkStore("google-play", policy.googlePlayAgeRating, "Google Play");
  checkStore("app-store", policy.appStoreAgeRating, "App Store");
  return items;
}

function checkPayments(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  const policy = input.policy;
  if (!policy.sellsDigitalGoods) {
    pushItem(items, {
      id: "payments-digital-goods",
      store: "common",
      category: "payments",
      status: "pass",
      titleKo: "디지털 상품 판매 없음",
      detailKo: "인앱결제 정책이 적용될 디지털 상품이 없습니다.",
      fixKo: "",
    });
    return items;
  }
  if (!policy.usesStoreBillingForDigitalGoods) {
    pushItem(items, {
      id: "payments-store-billing",
      store: "common",
      category: "payments",
      status: "fail",
      titleKo: "디지털 상품 스토어 결제 미사용",
      detailKo:
        "디지털 상품(크레딧·구독·유료 소재)은 스토어 인앱결제로만 팔아야 합니다. 외부 결제를 쓰면 심사에서 거절됩니다.",
      fixKo:
        "디지털 상품 결제를 Google Play Billing과 StoreKit 인앱결제로 바꾸세요.",
    });
  } else {
    pushItem(items, {
      id: "payments-store-billing",
      store: "common",
      category: "payments",
      status: "pass",
      titleKo: "디지털 상품 스토어 결제 사용",
      detailKo: `스토어 인앱결제를 씁니다. 수수료 안내(${APP_MARKET_STORE_FEES.asOf} 기준): Google Play ${Math.round(APP_MARKET_STORE_FEES.googlePlay.firstMillionUsdRate * 100)}%~${Math.round(APP_MARKET_STORE_FEES.googlePlay.standardRate * 100)}%, App Store ${Math.round(APP_MARKET_STORE_FEES.appStore.smallBusinessRate * 100)}%~${Math.round(APP_MARKET_STORE_FEES.appStore.standardRate * 100)}%. ${APP_MARKET_STORE_FEES.noteKo}`,
      fixKo: "",
    });
  }
  if (policy.externalPaymentLinksForDigitalGoods) {
    pushItem(items, {
      id: "payments-external-links",
      store: "common",
      category: "payments",
      status: "fail",
      titleKo: "디지털 상품 외부 결제 링크 있음",
      detailKo:
        "앱 안에서 디지털 상품 결제로 외부 결제 페이지로 보내는 링크가 있습니다. 심사 거절 사유입니다.",
      fixKo: "디지털 상품 결제 화면에서 외부 결제 링크를 빼세요.",
    });
  } else {
    pushItem(items, {
      id: "payments-external-links",
      store: "common",
      category: "payments",
      status: "pass",
      titleKo: "디지털 상품 외부 결제 링크 없음",
      detailKo: "디지털 상품 결제에 외부 결제 링크를 쓰지 않습니다.",
      fixKo: "",
    });
  }
  return items;
}

function checkPush(
  input: AppMarketReleaseReadinessInput,
): AppMarketReadinessItem[] {
  const items: AppMarketReadinessItem[] = [];
  if (input.push.webPushConfigured) {
    pushItem(items, {
      id: "push-web",
      store: "common",
      category: "push",
      status: "pass",
      titleKo: "웹 푸시 연결",
      detailKo: "VAPID 웹 푸시 구독·발송이 연결돼 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "push-web",
      store: "common",
      category: "push",
      status: "warn",
      titleKo: "웹 푸시 미연결",
      detailKo: "웹 푸시가 연결되지 않아 브라우저 알림을 보낼 수 없습니다.",
      fixKo: "VAPID 키를 두고 웹 푸시 구독·발송을 연결하세요.",
    });
  }
  if (input.push.androidNativePushConfigured) {
    pushItem(items, {
      id: "push-android-native",
      store: "google-play",
      category: "push",
      status: "pass",
      titleKo: "Android 네이티브 푸시",
      detailKo: "푸시 플러그인과 google-services.json이 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "push-android-native",
      store: "google-play",
      category: "push",
      status: "warn",
      titleKo: "Android 네이티브 푸시 미연결",
      detailKo:
        "앱이 꺼져 있을 때 알림을 받으려면 네이티브 푸시가 필요합니다. 웹 푸시만으로는 앱 알림이 가지 않습니다.",
      fixKo:
        "Firebase 프로젝트에 앱을 등록해 google-services.json을 두고 푸시 플러그인을 추가하세요.",
    });
  }
  if (input.push.iosNativePushConfigured) {
    pushItem(items, {
      id: "push-ios-native",
      store: "app-store",
      category: "push",
      status: "pass",
      titleKo: "iOS 네이티브 푸시",
      detailKo: "APNs 설정이 있습니다.",
      fixKo: "",
    });
  } else {
    pushItem(items, {
      id: "push-ios-native",
      store: "app-store",
      category: "push",
      status: "warn",
      titleKo: "iOS 네이티브 푸시 미연결",
      detailKo: "앱이 꺼져 있을 때 알림을 받으려면 APNs 연동이 필요합니다.",
      fixKo:
        "Apple Developer 계정에서 푸시 알림 capability와 APNs 키를 설정하세요.",
    });
  }
  return items;
}

/** 앱 마켓 출시 준비 검사를 실행한다. */
export function checkAppMarketReleaseReadiness(
  input: AppMarketReleaseReadinessInput,
): AppMarketReleaseReadinessReport {
  const items: AppMarketReadinessItem[] = [
    ...checkManifest(input),
    ...checkIconsSplash(input),
    ...checkDeepLinks(input),
    ...checkSigning(input),
    ...checkVersion(input),
    ...checkPolicy(input),
    ...checkAgeRating(input),
    ...checkPayments(input),
    ...checkPush(input),
    ...APP_MARKET_MANUAL_LISTING_ITEMS,
  ];
  const passCount = items.filter((item) => item.status === "pass").length;
  const failCount = items.filter((item) => item.status === "fail").length;
  const warnCount = items.filter((item) => item.status === "warn").length;
  const manualCount = items.filter((item) => item.status === "manual").length;
  const digestHash = fnv1aHex(
    JSON.stringify(items.map((item) => `${item.id}:${item.status}`)),
  );
  return {
    readyForSubmission: failCount === 0,
    passCount,
    failCount,
    warnCount,
    manualCount,
    items,
    digestHash,
  };
}

/** 제출 준비가 됐는지 (fail 항목 없음) 확인한다. */
export function isAppMarketReleaseReady(
  report: AppMarketReleaseReadinessReport,
): boolean {
  return report.readyForSubmission;
}
