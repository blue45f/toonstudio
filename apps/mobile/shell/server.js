const studioUrl = (() => {
  if (typeof window.toonStudioMobileServerUrl !== "string") return null;

  try {
    const url = new URL(window.toonStudioMobileServerUrl);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash) {
      return url.href;
    }
  } catch {
    // 연결 설정이 손상된 경우에도 현재 환경에서 복구 안내를 표시한다.
  }

  return null;
})();

window.toonStudioMobileConnection = {
  studioUrl,
  missingConnection: "앱의 연결 설정을 불러오지 못했어요. 앱을 다시 열어 주세요.",
};
