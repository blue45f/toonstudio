import {
  Check,
  Download,
  HardDrive,
  Layers,
  Maximize2,
  MonitorDown,
  PanelTop,
  PenTool,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { resolveAssetUrl } from "@/shared/catalog/catalog-static";
import { LoadingState } from "@/shared/components/LoadingState";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import {
  translateBilingualValueForActiveLocale,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  getPwaInstallServerSnapshot,
  getPwaInstallSnapshot,
  requestPwaInstall,
  subscribePwaInstall,
  type PwaInstallPlatform,
} from "@/shared/lib/pwa-install-store";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  getPwaInstallPlatformGuide,
  listPwaInstallPlatformGuides,
} from "./pwa-install-platform-guide";
import type { PwaShowcaseTrigger } from "./pwa-install-showcase-schedule";

import "./pwa-install-showcase.css";
import "./pwa-install-page.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("pwa-install-showcase", ko, en);

const APP_ICON_URL = resolveAssetUrl("/brand/jewel-atelier-v1/icon-192.png");
/** 기존 고화질 브랜드 이미지 재활용 — 히어로 배경용. */

interface FeatureCard {
  readonly icon: "offline" | "fast" | "fullscreen" | "sync";
  readonly ko: string;
  readonly en: string;
  readonly koDescription: string;
  readonly enDescription: string;
}

const FEATURES: readonly FeatureCard[] = [
  {
    icon: "offline",
    ko: "오프라인에서도 그리기",
    en: "Draw even offline",
    koDescription: "기기에 저장된 화면과 작업은 인터넷이 끊겨도 열 수 있어요. 중요한 작업은 파일로도 백업해 주세요.",
    enDescription: "Screens and work saved on this device stay available offline. Keep a file backup of important work.",
  },
  {
    icon: "fast",
    ko: "홈 화면에서 바로 열기",
    en: "Open from your home screen",
    koDescription: "홈 화면 아이콘 하나로 스튜디오를 열 수 있어요.",
    enDescription: "One home-screen icon opens the studio.",
  },
  {
    icon: "fullscreen",
    ko: "전체화면 캔버스",
    en: "Fullscreen canvas",
    koDescription: "주소창 없는 넓은 화면에서 콘티와 작화에만 집중할 수 있어요.",
    enDescription: "Focus on storyboards and artwork with a chromeless, fullscreen canvas.",
  },
  {
    icon: "sync",
    ko: "연결 후 동기화 확인",
    en: "Sync check after reconnecting",
    koDescription: "연결이 돌아오면 저장 상태와 필요한 동기화를 확인해 주세요.",
    enDescription: "When the connection returns, check the save status and any required sync.",
  },
];

function FeatureArt({ icon }: { icon: FeatureCard["icon"] }) {
  switch (icon) {
    case "offline":
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true" className="pwa-showcase__art">
          <rect x="6" y="10" width="52" height="38" rx="10" className="art-bg" />
          <path d="M14 34a8 8 0 0 1 2-15.7A11 11 0 0 1 37 16a8.5 8.5 0 0 1 12 8.4" className="art-line" />
          <path d="M20 40l24-16M44 40L20 24" className="art-accent-line" strokeLinecap="round" />
          <path d="M28 52l4 6 4-6" className="art-line" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "fast":
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true" className="pwa-showcase__art">
          <rect x="6" y="10" width="52" height="38" rx="10" className="art-bg" />
          <path d="M36 14L20 36h10l-2 14 16-22H34l2-14z" className="art-accent-fill" strokeLinejoin="round" />
          <circle cx="50" cy="48" r="3" className="art-dot" />
          <circle cx="14" cy="52" r="2" className="art-dot" />
        </svg>
      );
    case "fullscreen":
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true" className="pwa-showcase__art">
          <rect x="14" y="14" width="36" height="36" rx="6" className="art-bg" />
          <path d="M22 26h6v6M42 26h-6v6M22 42h6v-6M42 42h-6v-6" className="art-line" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 20V12a4 4 0 0 1 4-4h8M56 20V12a4 4 0 0 0-4-4h-8M8 44v8a4 4 0 0 0 4 4h8M56 44v8a4 4 0 0 1-4 4h-8" className="art-accent-line" strokeLinecap="round" />
        </svg>
      );
    case "sync":
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true" className="pwa-showcase__art">
          <rect x="6" y="10" width="52" height="38" rx="10" className="art-bg" />
          <path d="M24 24a10 10 0 0 1 17-3M40 40a10 10 0 0 1-17 3" className="art-line" strokeLinecap="round" />
          <path d="M41 17v6h-6M23 47v-6h6" className="art-accent-line" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M28 32l4 4 7-8" className="art-accent-line" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

function StandaloneWindowPreview({
  SectionTitleTag,
  previewTitleId,
}: {
  readonly SectionTitleTag: "h2" | "h3";
  readonly previewTitleId: string;
}) {
  return (
    <section className="pwa-showcase__preview-section" aria-labelledby={previewTitleId}>
      <div className="pwa-window-section__head">
        <SectionTitleTag id={previewTitleId} className="pwa-window-section__title">
          {bi("컴퓨터 전용 창 · 독립 앱 실행 미리보기", "Desktop standalone window · App mode preview")}
        </SectionTitleTag>
        <p className="pwa-window-section__caption">
          {bi(
            "브라우저 주소창과 탭 바 없이 창을 캔버스에 더 많이 써요.",
            "Without the address bar and tabs, more of the window goes to your canvas.",
          )}
        </p>
      </div>

      <div className="pwa-window-preview" aria-hidden="true">
        <div className="pwa-window-preview__titlebar">
          <div className="pwa-window-preview__window-id">
            <span className="pwa-window-preview__dots">
              <i />
              <i />
              <i />
            </span>
            <span className="pwa-window-preview__app-chip">
              <img
                src={APP_ICON_URL}
                alt=""
                width={18}
                height={18}
                className="pwa-window-preview__mini-icon"
                decoding="async"
              />
              <span>{bi("툰스튜디오", "ToonStudio")}</span>
            </span>
          </div>

          <div className="pwa-window-preview__status-pills">
            <span className="pwa-window-preview__origin-pill">
              <ShieldCheck size={13} strokeWidth={2} />
              <span>toonstudio.cloud</span>
            </span>
            <span className="pwa-window-preview__sync-pill">
              <span className="pwa-window-preview__sync-dot" />
              <span>{bi("기기 자동 보관 · 오프라인 가능", "On-device auto-save · Offline ready")}</span>
            </span>
          </div>
        </div>

        <div className="pwa-window-preview__workspace">
          <div className="pwa-window-preview__rail">
            <span className="pwa-window-preview__tool" data-active="true">
              <PenTool size={14} strokeWidth={2} />
            </span>
            <span className="pwa-window-preview__tool">
              <Layers size={14} strokeWidth={1.8} />
            </span>
            <span className="pwa-window-preview__tool">
              <PanelTop size={14} strokeWidth={1.8} />
            </span>
            <span className="pwa-window-preview__tool">
              <Maximize2 size={14} strokeWidth={1.8} />
            </span>
          </div>

          <div className="pwa-window-preview__canvas">
            <div className="pwa-window-preview__canvas-hud">
              <span className="pwa-window-preview__doc-chip">
                {bi("제12화 · 콘티 & 펜선", "Ep. 12 · Storyboard & Ink")}
              </span>
            </div>

            <div className="pwa-window-preview__sheet">
              <svg viewBox="0 0 320 124" className="pwa-window-preview__panels-svg">
                <rect x="8" y="8" width="144" height="108" rx="8" className="pwa-panel-frame" />
                <path d="M22 92c14-28 32-44 58-46 22-2 38 12 56 32" className="pwa-panel-ink" />
                <circle cx="96" cy="40" r="14" className="pwa-panel-accent" />
                <rect x="24" y="20" width="54" height="22" rx="11" className="pwa-panel-bubble" />
                <rect x="166" y="8" width="146" height="50" rx="8" className="pwa-panel-frame" />
                <path d="M180 44L236 22l58 18" className="pwa-panel-accent-stroke" />
                <rect x="166" y="66" width="146" height="50" rx="8" className="pwa-panel-frame" />
                <path d="M184 98c24-18 54-20 82-6 12 6 24 8 34 4" className="pwa-panel-ink" />
              </svg>
            </div>

            <div className="pwa-window-preview__save-chip">
              <HardDrive size={12} strokeWidth={2} />
              <span>{bi("오프라인 작업도 다시 연결되면 자동 반영", "Offline edits sync automatically when online")}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface PwaInstallShowcaseProps {
  readonly onClose: () => void;
  readonly onInstalled: () => void;
  readonly trigger?: PwaShowcaseTrigger | null;
  /** 모달이 아닌 단독 페이지로 렌더링한다 (/install 라우트용). */
  readonly page?: boolean;
}

export function PwaInstallShowcase({
  onClose,
  onInstalled,
  trigger = null,
  page = false,
}: PwaInstallShowcaseProps) {
  useBilingualI18nRevision();
  const bt = useBilingual("pwa-install-showcase");
  const { triggerRipple } = useTactileRipple();
  const titleId = useId();
  const descriptionId = useId();
  const previewTitleId = useId();
  const featuresTitleId = useId();
  const guideTitleId = useId();
  const TitleTag = page ? "h1" : "h2";
  // 섹션 제목은 제목 위계를 건너뛰지 않는다: 페이지(h1)에선 h2, 임베드(h2)에선 h3.
  const SectionTitleTag = page ? "h2" : "h3";
  const dialogRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<HTMLElement>(null);
  const scrollToInstallGuide = useCallback(() => {
    const el = guideRef.current;
    if (!el || typeof el.scrollIntoView !== "function") return;
    const reducedMotion =
      typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
  }, []);
  // 이미 설치된 상태(standalone 등)로 열리면 처음부터 완료로 표시한다 —
  // 설치돼 있는데 "앱 설치하기"를 다시 권하면 고장난 것처럼 보인다.
  const [installState, setInstallState] = useState<"idle" | "prompting" | "done" | "manual">(
    () => {
      const initial = getPwaInstallSnapshot();
      return initial.standalone || initial.status === "installed" ? "done" : "idle";
    },
  );
  const [installNotice, setInstallNotice] = useState<"dismissed" | "unavailable" | "manual" | null>(null);
  const [activeTab, setActiveTab] = useState<PwaInstallPlatform>(() => {
    const snapshot = getPwaInstallSnapshot();
    return snapshot.platform === "unknown" ? "android" : snapshot.platform;
  });
  const guides = listPwaInstallPlatformGuides();
  // ARIA tabs 패턴: 선택된 탭만 Tab 순서에 넣고(roving tabindex), 방향키·Home·End로 이동한다.
  const onTabKeyDown = (event: ReactKeyboardEvent) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const current = guides.findIndex((g) => g.platform === activeTab);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % guides.length;
    if (event.key === "ArrowLeft") next = (current - 1 + guides.length) % guides.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = guides.length - 1;
    const target = guides[next];
    if (!target) return;
    setActiveTab(target.platform);
    document.getElementById(`pwa-guide-tab-${target.platform}`)?.focus();
  };

  const guide = getPwaInstallPlatformGuide(activeTab);

  const close = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (page) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        return;
      }
      // aria-modal을 선언했으므로 Tab이 배경으로 빠져나가지 않게 다이얼로그 안에 가둔다.
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      // 닫힌 뒤에는 연 트리거로 포커스를 되돌린다 (모달을 닫은 자리에 맥락이 남게).
      previouslyFocused?.focus?.();
    };
  }, [close, page]);

  // 설치 완료 이벤트를 구독해 스케줄에 반영한다.
  useEffect(() => subscribePwaInstall(() => {
    if (getPwaInstallSnapshot().status === "installed") {
      setInstallState("done");
      onInstalled();
    }
  }), [onInstalled]);

  const handleInstall = useCallback(async () => {
    setInstallState("prompting");
    setInstallNotice(null);
    const result = await requestPwaInstall();
    if (result === "accepted" || result === "installed") {
      setInstallState("done");
      onInstalled();
      // 설치 성공 뒤에는 스스로 닫지 않는다 — 닫기(onClose)는 "다음에 하기"의
      // 기록(recordDismissed)과 페이지 모드의 history.back()에 연결돼 있어,
      // 여기서 부르면 설치 완료가 dismiss로 기록되거나 완료 화면을 못 본다.
      // 다이얼로그를 닫는 건 onInstalled를 받은 호스트의 몫이다.
    } else if (result === "manual") {
      setInstallState("manual");
      setInstallNotice("manual");
      scrollToInstallGuide();
    } else if (result === "dismissed") {
      // 취소·거부를 무반응으로 끝내면 고장난 것처럼 보인다 — 상태를 알려준다.
      setInstallState("idle");
      setInstallNotice("dismissed");
    } else {
      setInstallState("manual");
      setInstallNotice("unavailable");
      scrollToInstallGuide();
    }
  }, [onInstalled, scrollToInstallGuide]);

  // 렌더 중 직접 읽으면 beforeinstallprompt의 늦은 도착·플랫폼 판정 변화가
  // CTA 라벨/iOS 판정에 반영되지 않는다 — 스토어 구독으로 반응형으로 읽는다.
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallServerSnapshot,
  );
  const isIos = snapshot.platform === "ios" && !snapshot.standalone;
  const ctaLabel = isIos
    ? bi("설치 방법 보기", "See install steps")
    : bi("앱 설치하기", "Install the app");

  const pageAction = {
    label: installState === "prompting"
      ? bt("설치 중", "Installing")
      : installState === "done"
        ? bt("설치 완료", "Installed")
        : isIos ? bt("방법 보기", "Steps") : bt("앱 설치", "Install"),
    icon: installState === "done" ? Check : Download,
    disabled: installState === "prompting" || installState === "done",
    onSelect: isIos ? () => {
      setInstallState("manual");
      setInstallNotice("manual");
      scrollToInstallGuide();
    } : () => void handleInstall(),
  };

  if (page) {
    return (
      <div className="pwa-showcase pwa-showcase--page" data-trigger={trigger ?? "manual"}>
        <SceneHead scene="pocketlight" size="hero" title={bt("설치", "Install")} titleId={titleId} action={pageAction} />
        {installNotice ? (
          <p role="status" className="pwa-showcase__install-notice">
            {installNotice === "dismissed"
              ? bi("설치가 취소됐어요. 언제든 다시 설치할 수 있어요.", "Install was cancelled. You can install again any time.")
              : installNotice === "manual"
                ? bi("아래 기기별 설치 방법을 따라 주세요.", "Follow the install steps for your device below.")
                : bi("이 브라우저에서는 설치 창을 열 수 없어요. 아래 방법으로 설치해 주세요.", "This browser can't open the install prompt. Use the steps below instead.")}
          </p>
        ) : null}

        <section ref={guideRef} className="pwa-showcase__guide" data-manual={installState === "manual" || undefined} aria-labelledby={guideTitleId}>
          <h2 id={guideTitleId} className="sr-only">{bi("기기별 설치 방법", "Install steps by device")}</h2>
          <div className="pwa-showcase__tabs" role="tablist" aria-label={bi("기기 선택", "Choose device")}>
            {guides.map((platformGuide) => (
              <button
                key={platformGuide.platform}
                id={`pwa-guide-tab-${platformGuide.platform}`}
                type="button"
                role="tab"
                aria-selected={activeTab === platformGuide.platform}
                aria-controls="pwa-guide-panel"
                tabIndex={activeTab === platformGuide.platform ? 0 : -1}
                className="pwa-showcase__tab fx-press fx-ripple"
                data-active={activeTab === platformGuide.platform || undefined}
                onClick={() => setActiveTab(platformGuide.platform)}
                onPointerDown={triggerRipple}
                onKeyDown={onTabKeyDown}
              >
                {platformGuide.platform === "desktop" ? (
                  <MonitorDown size={16} aria-hidden="true" />
                ) : (
                  <Smartphone size={16} aria-hidden="true" />
                )}
                <span>{bi(platformGuide.tabKo, platformGuide.tabEn)}</span>
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="pwa-guide-panel"
            aria-labelledby={`pwa-guide-tab-${activeTab}`}
            tabIndex={0}
            className="pwa-showcase__guide-panel"
          >
            <ol className="pwa-install-steps">
              {guide.steps.map((step, index) => (
                <li key={step.ko} className="pwa-install-step">
                  <span className="pwa-install-step__number" aria-hidden="true">{index + 1}</span>
                  <strong>{bi(step.ko, step.en)}</strong>
                  <details>
                    <summary>{bt("자세히", "More")}</summary>
                    <span>{bi(step.koDescription, step.enDescription)}</span>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <details className="pwa-install-fold">
          <summary>{bt("왜 앱으로?", "Why an app?")}</summary>
          <ul className="pwa-showcase__feature-grid">
            {FEATURES.map((feature) => (
              <li key={feature.icon} className="pwa-showcase__feature-card">
                <FeatureArt icon={feature.icon} />
                <strong>{bi(feature.ko, feature.en)}</strong>
                <span>{bi(feature.koDescription, feature.enDescription)}</span>
              </li>
            ))}
          </ul>
          <p className="pwa-showcase__footnote">
            <Zap size={14} aria-hidden="true" />
            <span>{bi("설치는 무료이고, 기존 계정과 작업은 그대로 유지돼요.", "Installation is free, and your account and work stay exactly as they are.")}</span>
          </p>
        </details>
        <details className="pwa-install-fold">
          <summary>{bt("미리보기", "Preview")}</summary>
          <StandaloneWindowPreview SectionTitleTag="h2" previewTitleId={previewTitleId} />
        </details>
      </div>
    );
  }

  const content = (
    <div className="pwa-showcase" data-trigger={trigger ?? "manual"}>
      <div className="pwa-showcase__hero">
        {!page && (
          <button
            type="button"
            className="pwa-showcase__close fx-press fx-ripple"
            onClick={close}
            onPointerDown={triggerRipple}
            aria-label={bi("닫기", "Close")}
            data-autofocus
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
        <div className="pwa-showcase__identity">
          <img
            src={APP_ICON_URL}
            alt=""
            width={88}
            height={88}
            className="pwa-showcase__icon"
            decoding="async"
          />
        </div>
        <TitleTag id={titleId} className="pwa-showcase__title">
          {bi("툰스튜디오를 앱으로 설치하세요", "Install ToonStudio as an app")}
        </TitleTag>
        <p id={descriptionId} className="pwa-showcase__subtitle">
          {bi(
            "베타 기간의 웹앱(PWA)이에요. 별도 설치 파일 없이 브라우저에서 홈 화면에 추가해요.",
            "A web app (PWA) during the beta. Add it to your home screen from the browser — no separate installer file.",
          )}
        </p>
        <div className="pwa-showcase__cta-row">
          <button
            type="button"
            className="pwa-showcase__cta fx-press fx-ripple"
            onPointerDown={triggerRipple}
            onClick={isIos ? () => {
              setInstallState("manual");
              setInstallNotice("manual");
              scrollToInstallGuide();
            } : handleInstall}
            disabled={installState === "prompting" || installState === "done"}
          >
            {installState === "done" ? (
              <Check size={18} aria-hidden="true" />
            ) : installState === "prompting" ? (
              <LoadingState variant="pulse" label={bi("설치 중", "Installing")} />
            ) : (
              <Download size={18} aria-hidden="true" />
            )}
            <span>
              {installState === "prompting"
                ? bi("설치 중…", "Installing…")
                : installState === "done"
                  ? bi("설치 완료!", "Installed!")
                  : ctaLabel}
            </span>
          </button>
          {!page && (
            <button
              type="button"
              className="pwa-showcase__later fx-press fx-ripple"
              onClick={close}
              onPointerDown={triggerRipple}
            >
              {bi("나중에", "Later")}
            </button>
          )}
        </div>
        {installNotice ? (
          <p role="status" className="pwa-showcase__install-notice">
            {installNotice === "dismissed"
              ? bi("설치가 취소됐어요. 언제든 다시 설치할 수 있어요.", "Install was cancelled. You can install again any time.")
              : installNotice === "manual"
                ? bi("아래 기기별 설치 방법을 따라 주세요.", "Follow the install steps for your device below.")
                : bi("이 브라우저에서는 설치 창을 열 수 없어요. 아래 방법으로 설치해 주세요.", "This browser can't open the install prompt. Use the steps below instead.")}
          </p>
        ) : null}
      </div>

      <StandaloneWindowPreview
        SectionTitleTag={SectionTitleTag}
        previewTitleId={previewTitleId}
      />

      <section className="pwa-showcase__features" aria-labelledby={featuresTitleId}>
        <SectionTitleTag id={featuresTitleId} className="pwa-showcase__section-title">
          {bi("왜 앱으로 설치하나요?", "Why install the app?")}
        </SectionTitleTag>
        <ul className="pwa-showcase__feature-grid">
          {FEATURES.map((feature) => (
            <li key={feature.icon} className="pwa-showcase__feature-card">
              <FeatureArt icon={feature.icon} />
              <strong>{bi(feature.ko, feature.en)}</strong>
              <span>{bi(feature.koDescription, feature.enDescription)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section ref={guideRef} className="pwa-showcase__guide" data-manual={installState === "manual" || undefined} aria-labelledby={guideTitleId}>
        <SectionTitleTag id={guideTitleId} className="pwa-showcase__section-title">
          {bi("기기별 설치 방법", "Install steps by device")}
        </SectionTitleTag>
        <div className="pwa-showcase__tabs" role="tablist" aria-label={bi("기기 선택", "Choose device")}>
          {guides.map((platformGuide) => (
            <button
              key={platformGuide.platform}
              id={`pwa-guide-tab-${platformGuide.platform}`}
              type="button"
              role="tab"
              aria-selected={activeTab === platformGuide.platform}
              aria-controls="pwa-guide-panel"
              tabIndex={activeTab === platformGuide.platform ? 0 : -1}
              className="pwa-showcase__tab fx-press fx-ripple"
              data-active={activeTab === platformGuide.platform || undefined}
              onClick={() => setActiveTab(platformGuide.platform)}
              onPointerDown={triggerRipple}
              onKeyDown={onTabKeyDown}
            >
              {platformGuide.platform === "desktop" ? (
                <MonitorDown size={16} aria-hidden="true" />
              ) : (
                <Smartphone size={16} aria-hidden="true" />
              )}
              <span>{bi(platformGuide.tabKo, platformGuide.tabEn)}</span>
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="pwa-guide-panel"
          aria-labelledby={`pwa-guide-tab-${activeTab}`}
          tabIndex={0}
          className="pwa-showcase__guide-panel"
        >
          <p className="pwa-showcase__guide-headline">{bi(guide.headlineKo, guide.headlineEn)}</p>
          <ol className="pwa-showcase__steps">
            {guide.steps.map((step, index) => (
              <li key={step.ko} className="pwa-showcase__step">
                <span className="pwa-showcase__step-number" aria-hidden="true">{index + 1}</span>
                <div className="pwa-showcase__step-body">
                  <strong>{bi(step.ko, step.en)}</strong>
                  <span>{bi(step.koDescription, step.enDescription)}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <p className="pwa-showcase__footnote">
        <Zap size={14} aria-hidden="true" />
        <span>
          {bi(
            "설치 자체는 무료예요. 베타 기간에는 결제가 없고, 기존 계정과 작업은 그대로 유지돼요.",
            "Installing is free. There are no payments during the beta, and your account and work stay as they are.",
          )}
        </span>
      </p>
    </div>
  );

  return (
    <div
      className="pwa-showcase__overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="pwa-showcase__dialog"
      >
        {content}
      </div>
    </div>
  );
}

/** /install 라우트용 페이지 래퍼. 본문 랜드마크(main)는 AppShell 하나만 소유한다. */
export function PwaInstallShowcasePage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("앱 설치 · ToonStudio", "Install the app · ToonStudio"));
  const handleClose = useCallback(() => {
    window.history.back();
  }, []);
  const handleInstalled = useCallback(() => undefined, []);
  return (
    <div className="pwa-showcase-page">
      <PwaInstallShowcase onClose={handleClose} onInstalled={handleInstalled} page trigger="manual" />
    </div>
  );
}
