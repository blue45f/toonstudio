import {
  ChevronDown,
  GraduationCap,
  Compass,
  X,
} from "lucide-react";
import { Component, Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";

import {
  requestStudioCreationMode,
  type StudioCreationMode,
} from "../workspace/creation-mode";
import { readStudioLaunchPrimaryTool } from "../workspace/launch-mode";
import { observeStudioCanvasNoticePlacement } from "./studio-canvas-notice-placement";
import {
  readStudioCanvasStartDockCollapsed,
  rememberStudioCanvasStartDockCollapsed,
} from "./studio-canvas-start-dock-preference";
import { setStudioCanvasStartDockExpanded } from "./studio-canvas-start-dock-state";
import { useStudioBodyFlag } from "../hardware/studio-mobile-chrome-flags";
import type { StudioCanvasStartMethodsProps } from "./StudioCanvasStartMethods";
import "./studio-canvas-start-dock.css";

// 협업 버튼 줄은 두 번째 참여자가 들어오면 나타나고 인원이 늘면 두 줄이 된다.
// 높이를 어림하지 않고 실제 아래쪽을 재서 시작 안내의 버튼이 그 밑에 깔리지 않게 한다.
function keepBelowCollaborationControls(dock: HTMLElement | null) {
  return dock ? observeStudioCanvasNoticePlacement(dock, false) : undefined;
}

// 실패한 청크를 다시 열면 새 lazy 인스턴스로 시도하되 공통 복구 가드는 그대로 따른다.
function createStartMethods() {
  return lazyRetry(
    () => import("./StudioCanvasStartMethods").then((module) => ({ default: module.StudioCanvasStartMethods })),
    "StudioCanvasStartMethods",
  );
}

interface StartMethodsBoundaryProps extends StudioCanvasStartMethodsProps {
  readonly loadingLabel: string;
  readonly errorLabel: string;
  readonly retryLabel: string;
  readonly onRestoreFocus: () => void;
}

/** 선택지 로딩 오류가 캔버스나 즉시 실행 버튼을 대신하지 않게 격리한다. */
class StartMethodsBoundary extends Component<StartMethodsBoundaryProps> {
  state = { failed: false, Methods: createStartMethods() };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onRestoreFocus();
  }

  private readonly retry = () => {
    this.props.onRestoreFocus();
    this.setState({ failed: false, Methods: createStartMethods() });
  };

  render() {
    if (this.state.failed) {
      return (
        <>
          <p role="alert" className="studio-canvas-start__status">{this.props.errorLabel}</p>
          <button type="button" className="studio-canvas-start__tutorial" onClick={this.retry} onKeyDown={this.props.onCloseWithEscape}>
            {this.props.retryLabel}
          </button>
        </>
      );
    }
    const { Methods } = this.state;
    return (
      <Suspense fallback={<p role="status" className="studio-canvas-start__status">{this.props.loadingLabel}</p>}>
        <Methods {...this.props} />
      </Suspense>
    );
  }
}

interface StudioCinematicCanvasWelcomeProps {
  readonly pageKey: string;
  readonly visible: boolean;
  readonly initiallyCollapsed?: boolean;
  /** 핵심 도구를 화면에서 차례로 안내하는 사용법 따라 하기를 연다. */
  readonly onOpenTutorial?: () => void;
  /** 즉시 작화 CTA는 속성 패널을 열지 않고 기존 도구 전이 포트를 사용한다. */
  readonly onDrawNow?: () => void;
}

/**
 * 빈 캔버스의 비차단 시작 도크. 캔버스 위쪽 한 줄만 차지하고 나머지 화면에서는 바로 그릴 수 있다.
 * 한 번 닫거나 방식을 고르면 이후 빈 페이지에서는 작은 "시작 방법" 버튼으로만 남는다.
 */
export function StudioCinematicCanvasWelcome({
  pageKey,
  visible,
  initiallyCollapsed = false,
  onOpenTutorial,
  onDrawNow,
}: StudioCinematicCanvasWelcomeProps) {
  const bt = useBilingual("StudioCinematicCanvasWelcome");
  const waysId = useId();
  const reopenRef = useRef<HTMLButtonElement>(null);
  const waysRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [waysOpen, setWaysOpen] = useState(false);
  const [dismissedPageKey, setDismissedPageKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(() => !initiallyCollapsed && !readStudioCanvasStartDockCollapsed());
  const [scenesOpen, setScenesOpen] = useState(false);
  const [artworkFailed, setArtworkFailed] = useState(false);
  // 홈 "바로 그리기"·빠른 시작(`?startTool=draw`)으로 연 원고는 이미 그리기를 골랐다.
  // 같은 선택지를 캔버스 위에 다시 띄우지 않는다 — 사용법은 보기/도움말 메뉴와 F1에서 연다.
  const [launchedToDraw] = useState(() => typeof window !== "undefined"
    && readStudioLaunchPrimaryTool(window.location.search) === "draw");
  const shown = visible && !launchedToDraw && dismissedPageKey !== pageKey;
  const dockOpen = shown && expanded;
  useStudioBodyFlag("data-studio-mobile-coach-active", dockOpen);

  useEffect(() => { if (initiallyCollapsed) setExpanded(false); }, [initiallyCollapsed]);

  // 펼친 도크가 유일한 시작 안내가 되도록 코치·인스펙터 시작 카드에 알린다.
  useEffect(() => {
    setStudioCanvasStartDockExpanded(dockOpen);
    return () => setStudioCanvasStartDockExpanded(false);
  }, [dockOpen]);

  // 캔버스 위에서 바로 첫 획을 그리기 시작하면 시작 도크를 자동으로 접어 작업 시야를 비운다.
  useEffect(() => {
    if (!dockOpen) return;
    const onCanvasPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest(".konvajs-content")) return;
      setExpanded(false);
      setWaysOpen(false);
      setScenesOpen(false);
      rememberStudioCanvasStartDockCollapsed();
    };
    document.addEventListener("pointerdown", onCanvasPointerDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onCanvasPointerDown);
  }, [dockOpen]);

  useEffect(() => {
    if (restoreFocus.current) {
      (expanded ? waysRef : reopenRef).current?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }
  }, [expanded]);

  if (!shown) return null;

  const collapseGuide = () => {
    restoreFocus.current = true;
    setExpanded(false);
    setWaysOpen(false);
    setScenesOpen(false);
    rememberStudioCanvasStartDockCollapsed();
  };

  const closeForPage = () => {
    setDismissedPageKey(pageKey);
    setScenesOpen(false);
    // 같은 편집 세션에서 새 빈 페이지를 만들어도 다시 펼치지 않고 접힌 버튼만 보여 준다.
    setExpanded(false);
    rememberStudioCanvasStartDockCollapsed();
  };

  const launch = (mode: StudioCreationMode) => {
    closeForPage();
    requestStudioCreationMode(mode);
  };

  const drawNow = () => {
    closeForPage();
    if (onDrawNow) onDrawNow();
    else requestStudioCreationMode("draw");
  };

  const openTutorial = () => {
    closeForPage();
    onOpenTutorial?.();
  };

  // 도크 안의 어느 버튼에 초점이 있어도 Esc로 캔버스 편집에 바로 돌아간다.
  const closeWithEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    collapseGuide();
  };

  if (!expanded) {
    return (
      <div ref={keepBelowCollaborationControls} className="studio-canvas-start studio-canvas-start--collapsed" data-studio-cinematic-canvas-welcome="collapsed">
        <button
          type="button"
          ref={reopenRef}
          className="studio-canvas-start__pill"
          aria-expanded={false}
          onClick={() => { restoreFocus.current = true; setWaysOpen(true); setExpanded(true); }}
        >
          <Compass size={14} aria-hidden="true" />
          <span className="studio-canvas-start__pill-long">{bt("빈 캔버스 · 시작 방법 보기", "Blank canvas · Show ways to start")}</span>
          <span className="studio-canvas-start__pill-short">{bt("시작 방법 보기", "Ways to start")}</span>
        </button>
        <button
          type="button"
          className="studio-canvas-start__pill-close"
          aria-label={bt("시작 안내 닫기", "Close start guide")}
          onClick={() => setDismissedPageKey(pageKey)}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <section
      ref={keepBelowCollaborationControls}
      className="studio-canvas-start"
      aria-label={bt("빈 캔버스 시작 방법", "Ways to start a blank canvas")}
      data-studio-cinematic-canvas-welcome="true"
      data-studio-mobile-coach="true"
    >
      <div className="studio-canvas-start__welcome-card">
        {!artworkFailed ? (
          <span className="studio-canvas-start__artwork" aria-hidden="true">
            <img
              src="/brand/atelier-editorial/atelier-spot-canvas-first-stroke.webp"
              width={1280}
              height={720}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setArtworkFailed(true)}
              className="studio-canvas-start__artwork-img"
            />
          </span>
        ) : null}
        <div className="studio-canvas-start__welcome-body">
          <p className="studio-canvas-start__greeting">
            <strong>{bt("빈 종이 위의 첫 획을 바로 시작해 보세요.", "Begin your first stroke on the blank sheet.")}</strong>
            <span>{bt("펜으로 그리거나 시작 방법으로 장면을 열 수 있어요.", "Draw right away or pick a starting flow for your scene.")}</span>
          </p>
          <div className="studio-canvas-start__quick-actions">
            <button type="button" className="studio-canvas-start__tutorial studio-canvas-start__draw-now" onKeyDown={closeWithEscape} onClick={drawNow}>
              <StudioToolArtwork tool="pen" />{bt("바로 그리기", "Draw now")}
            </button>
            {onOpenTutorial ? (
              <button type="button" className="studio-canvas-start__tutorial" data-canvas-start-tutorial="true" onKeyDown={closeWithEscape} onClick={openTutorial}>
                <GraduationCap size={14} aria-hidden="true" />{bt("사용법 따라 하기", "Guided tour")}
              </button>
            ) : null}
            <button ref={waysRef} type="button" className="studio-canvas-start__scenes-toggle" aria-expanded={waysOpen} aria-controls={waysId} onKeyDown={closeWithEscape} onClick={() => setWaysOpen((value) => !value)}>
              {bt("다른 시작 방법", "More ways to start")}<ChevronDown size={14} aria-hidden="true" />
            </button>
            <button type="button" className="studio-canvas-start__pill-close" aria-label={bt("시작 안내 닫기", "Close start guide")} onClick={collapseGuide} onKeyDown={closeWithEscape}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      <div id={waysId} hidden={!waysOpen}>
        {waysOpen ? (
          <StartMethodsBoundary
            scenesOpen={scenesOpen}
            onToggleScenes={() => setScenesOpen((open) => !open)}
            onLaunch={launch}
            onCloseWithEscape={closeWithEscape}
            onRestoreFocus={() => waysRef.current?.focus({ preventScroll: true })}
            loadingLabel={bt("시작 방법을 불러오는 중…", "Loading ways to start…")}
            errorLabel={bt("시작 방법을 불러오지 못했어요. 다시 시도하거나 바로 그리기를 선택해 주세요.", "Couldn't load ways to start. Try again or choose Draw now.")}
            retryLabel={bt("시작 방법 다시 불러오기", "Retry loading ways to start")}
          />
        ) : null}
      </div>
    </section>
  );
}
