import type { CapacitorConfig } from "@capacitor/cli";

const productionServerUrl = new URL("https://www.toonstudio.cloud/studio");
const configuredServerUrl = process.env.TOONSTUDIO_MOBILE_SERVER_URL?.trim();
const productionHosts = [productionServerUrl.hostname, "toonstudio.cloud"];

function parseServerUrl(value: string): URL {
  try {
    const url = new URL(value);
    if (/^https:\/\//i.test(value) && !url.username && !url.password && !/[?#]/.test(value)
      && !url.hostname.endsWith(".") && url.origin !== "https://localhost"
      && !(productionHosts.includes(url.hostname) && url.port)) {
      return url;
    }
  } catch {
    // 설정에 포함된 민감한 정보가 빌드 로그에 출력되지 않도록 한다.
  }
  throw new Error("TOONSTUDIO_MOBILE_SERVER_URL을 사용할 수 없습니다. README의 스테이징과 로컬 개발 설정을 확인해 주세요.");
}

const serverUrl = configuredServerUrl === undefined ? productionServerUrl : parseServerUrl(configuredServerUrl);
const allowNavigation = productionHosts.includes(serverUrl.hostname)
  ? productionHosts
  : [serverUrl.hostname];

const config: CapacitorConfig = {
  appId: "cloud.toonstudio.app",
  appName: "툰스튜디오",
  webDir: "shell",
  backgroundColor: "#10182d",
  appendUserAgent: " ToonStudioMobile/0.1.0",
  loggingBehavior: process.env.NODE_ENV === "production" ? "none" : "debug",
  zoomEnabled: false,
  initialFocus: true,
  server: {
    url: serverUrl.href,
    cleartext: false,
    allowNavigation,
    errorPath: "offline.html",
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#10182d",
    allowMixedContent: false,
    zoomEnabled: false,
  },
  ios: {
    backgroundColor: "#10182d",
    contentInset: "automatic",
    zoomEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: "#10182d",
      showSpinner: false,
      androidScaleType: "CENTER_CROP",
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: "LIGHT",
      backgroundColor: "#10182d",
      overlaysWebView: false,
    },
    Keyboard: {
      resize: "native",
      style: "DARK",
      resizeOnFullScreen: true,
    },
  },
};

export default config;
