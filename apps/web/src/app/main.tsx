import { ensureBrowserPolyfills } from "../platform/browser/polyfills"; // 최상단 브라우저 API 폴리필 보완
import { ensureLegacyStorageMigrated } from "../platform/browser/storage-migrate"; // 스토어 hydrate 전에 레거시 키 이관
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { getAuthSession, getLastUnauthorizedDropHadSession } from "../domains/auth/public/session/auth-session-state";
import { registerUnauthorizedSessionProbe } from "../platform/api-error";
import { installStaticCatalog } from "../shared/catalog/catalog-static";
import { getExperimentalFeatureSettingsSnapshot } from "../shared/lib/experimental-feature-settings";
import { installSpeculationRules, runWhenDocumentActivated, STUDIO_PRERENDER_URLS } from "../shared/lib/speculation-rules";
import { initializeCreatorContinuity } from "../shared/lib/creator-continuity-store";
import { initializePwaInstallCapture } from "../shared/lib/pwa-install-store";
import { watchPublicOpening } from "../shared/lib/public-opening-guard";
import { ensureProgrammaticReloadHmr } from "../shared/lib/programmatic-reload-hmr";

import App from "./App";
import { ensureSerifWebFontForRoute } from "./serif-webfont";
import "./styles/globals.css";
import "./styles/studio-overlay-stacking.css";
import "./styles/design-themes.css";
import "./styles/sitewide-visual-ux.css";
import "./styles/mobile-first-shell.css";
import "./styles/unified-theme-contract.css";
import "./styles/product-journey-readability.css";
import "./styles/reference-visual-system.css";
import "./styles/atelier-motion.css";
import "./styles/ink-motion.css";
import "./styles/atelier-depth-stages.css";
import "./styles/atelier-chromatic-depth.css";
import "./styles/spectrum-editorial-theme.css";
import "./styles/folio.css";
import "./styles/responsive-device-harmony.css";

ensureBrowserPolyfills();
ensureLegacyStorageMigrated();
ensureProgrammaticReloadHmr();

// 401 문구의 게스트·세션 구분은 도메인 인증 상태를 읽는다. 플랫폼 오류 모듈은 도메인을 import하지 않으므로
// 앱 진입점에서 판정 함수를 등록한다.
registerUnauthorizedSessionProbe(() => getAuthSession() !== null || getLastUnauthorizedDropHadSession());

const STUDIO_BG3D_MAGIC_PRODUCTION_PROOF_QUERY =
  "__studioBg3dMagicProductionProof";

/**
 * Keep the production proof in Vite's graph without joining any product activation path.
 *
 * The verifier normally imports the emitted hashed asset directly. This opt-in URL gate is the
 * sole application-reachable boundary and is intentionally unrelated to modal mount, intent
 * preload, hover, focus, or the automatic Three capture bridge.
 */
function loadStudioBg3dMagicProductionProofFromExplicitDiagnosticQuery(): void {
  if (!import.meta.env.PROD) return;
  const search = new URLSearchParams(globalThis.location.search);
  if (search.get(STUDIO_BG3D_MAGIC_PRODUCTION_PROOF_QUERY) !== "1") return;
  void import("../domains/creator/bg3d/studio-bg3d-magic-production-proof").catch(() => {
    // Opt-in diagnostic only; a failed proof load must not break app entry.
  });
}

// 프리렌더(Speculation Rules)된 /studio 문서는 사용자가 실제로 열 때까지 부팅하지 않는다. 미리 끝나는 것은
// HTML·엔트리 번들의 다운로드와 파싱이고, 페이지뷰·저장소 잠금·동기화 같은 부수효과는 활성화 뒤에만 생긴다.
function bootApplication(): void {
  // API 카탈로그 모드(기본): /api/* 서버 경로에서 KMAS 병합/런타임 정책을 적용한다.
  // VITE_CATALOG_SOURCE=static 일 때만 정적 파일/클라이언트 계산 라우팅을 설치한다.
  installStaticCatalog();
  loadStudioBg3dMagicProductionProofFromExplicitDiagnosticQuery();
  // `beforeinstallprompt` can fire before deferred UI mounts. Capture it at entry while the
  // continuity store hydrates only the allow-listed route and launch-preference envelope.
  initializePwaInstallCapture();
  initializeCreatorContinuity();
  // 실험 기능(Speculation Rules): 공개 페이지에서는 스튜디오 문서(문서 이동 대상)를 미리
  // 렌더링할 수 있게 규칙만 심어 둔다. 이미 스튜디오 문서 안이면 심지 않는다.
  // 미지원 브라우저는 태그를 무시하므로 폴백이 필요 없다.
  {
    const pathname = globalThis.location.pathname;
    const onStudioDocument = pathname === "/studio" || pathname.startsWith("/studio/");
    if (!onStudioDocument) {
      installSpeculationRules({
        urls: STUDIO_PRERENDER_URLS,
        isEnabled: () => getExperimentalFeatureSettingsSnapshot().studioPrerender,
      });
    }
  }
  // 작품 표지와 본문에 명조가 필요한 화면에서만 첫 글꼴을 준비한다.
  ensureSerifWebFontForRoute(globalThis.location.pathname);

  watchPublicOpening();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
  // Service Worker 등록은 첫 페인트와 경쟁하지 않도록 load 이후 동적 import 로 미룬다.
  // (정적 import 로 두면 등록 로직과 업데이트 프롬프트가 app entry 청크에 들어간다.)
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    const startServiceWorker = (): void => {
      void import("./service-worker/studio-service-worker-registration")
        .then((module) => {
          module.registerStudioServiceWorker();
        })
        .catch(() => {});
    };
    if (document.readyState === "complete") startServiceWorker();
    else globalThis.addEventListener("load", startServiceWorker, { once: true });
  }
}

runWhenDocumentActivated(bootApplication);
