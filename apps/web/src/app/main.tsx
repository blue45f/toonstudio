import { ensureBrowserPolyfills } from "../platform/browser/polyfills"; // 최상단 브라우저 API 폴리필 보완
import { ensureLegacyStorageMigrated } from "../platform/browser/storage-migrate"; // 스토어 hydrate 전에 레거시 키 이관
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { getAuthSession, getLastUnauthorizedDropHadSession } from "../domains/auth/public/session/auth-session-state";
import { registerUnauthorizedSessionProbe } from "../platform/api-error";
import { installGenerativeAiRequestGate } from "../shared/ai/generative-ai-request-gate";
import { installStaticCatalog } from "../shared/catalog/catalog-static";
import { getExperimentalFeatureSettingsSnapshot } from "../shared/lib/experimental-feature-settings";
import {
  CATALOG_PRERENDER_URLS,
  installSpeculationRules,
  runWhenDocumentActivated,
  STUDIO_PREFETCH_URLS,
} from "../shared/lib/speculation-rules";
import { initializeCreatorContinuity } from "../shared/lib/creator-continuity-store";
import { initializePwaInstallCapture } from "../shared/lib/pwa-install-store";
import { watchPublicOpening } from "../shared/lib/public-opening-guard";
import { ensureProgrammaticReloadHmr } from "../shared/lib/programmatic-reload-hmr";
import { mirrorBodyScrollLock } from "../shared/lib/body-scroll-lock-mirror";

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
mirrorBodyScrollLock();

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

// 프리렌더(Speculation Rules) 활성화 시점까지 앱 부팅을 지연한다.
function bootApplication(): void {
  installGenerativeAiRequestGate();
  installStaticCatalog();
  loadStudioBg3dMagicProductionProofFromExplicitDiagnosticQuery();
  initializePwaInstallCapture();
  initializeCreatorContinuity();
  {
    const pathname = globalThis.location.pathname;
    const onStudioDocument = pathname === "/studio" || pathname.startsWith("/studio/");
    if (!onStudioDocument) {
      installSpeculationRules({
        urls: STUDIO_PREFETCH_URLS,
        prerenderUrls: CATALOG_PRERENDER_URLS,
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
  const runIdleTasks = (): void => {
    void import("./idle-startup-tasks").then((module) => { module.runIdleStartupTasks(); }).catch(() => {});
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(runIdleTasks, { timeout: 4_000 });
  else setTimeout(runIdleTasks, 1_000);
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
