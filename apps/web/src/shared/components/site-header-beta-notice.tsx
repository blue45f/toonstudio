import { Check, ChevronDown, Database, Info, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";

import {
  GLOBAL_NOTICE_PRIORITY,
  useGlobalNoticeBudget,
} from "./site-experience/global-notice-budget";

import "./site-beta-strip.css";

import {
  closeSiteBetaNotice,
  useFirstVisitNoticeSlot,
  useSiteBetaNoticeHostClaim,
  useSiteBetaNoticeRequest,
  type SiteBetaNoticeRequest,
} from "./site-header-beta-notice-store";

const COPY = {
  ko: {
    title: "툰스튜디오는 현재 베타 테스트 중이에요",
    message: "베타예요. 저장한 작업이 지워질 수 있으니 중요한 원고는 파일로 내보내 두세요.",
    strip: "베타예요 · 원고는 파일로도 저장",
    stripRest: "저장한 작업이 지워질 수 있어요.",
    confirm: "확인",
    intro: "정식 서비스 전 베타라 결제는 이뤄지지 않아요. 저장 정책과 기능이 바뀔 수 있으니 중요한 결과물은 따로 백업해 주세요.",
    dataTitle: "저장 데이터 초기화 가능",
    dataBody: "테스트나 장애 복구 중에 프로젝트, 설정 같은 데이터가 일부 또는 전부 초기화될 수 있어요.",
    policyTitle: "기능·정책 수시 변경",
    policyBody: "기능, 화면 구성, 이용 범위, 운영 정책은 테스트 결과에 따라 자주 바뀔 수 있어요.",
    backupTitle: "중요한 작업은 별도 백업",
    backupBody: "원본 파일과 중요한 결과물은 로컬 파일이나 별도 저장소에 반드시 백업해 주세요.",
    showDetails: "베타 안내 자세히",
    hideDetails: "베타 안내 접기",
    action: "알겠어요",
    // 다시 여는 곳은 셸마다 다르다: 공개 머리는 전체 메뉴, 넓은 작업공간은 작업 화면 도구, 휴대폰은 아래 탭의 메뉴, 열려 있는 판은 그 안의 '베타 안내' 줄.
    reopen: {
      menu: "전체 메뉴 → 베타 안내에서 언제든 다시 볼 수 있어요.",
      workspace: "작업 화면 도구 → 베타 안내에서 언제든 다시 볼 수 있어요.",
      entry: "'베타 안내'를 누르면 언제든 다시 볼 수 있어요.",
      more: "메뉴 → 베타 안내에서 언제든 다시 볼 수 있어요.",
    },
  },
  en: {
    title: "ToonStudio is currently in beta testing",
    message: "This is a beta. Saved work may be erased, so export important pages to a file.",
    strip: "Beta · save files too",
    stripRest: "Saved work may be erased.",
    confirm: "OK",
    intro: "This is a pre-launch beta, so no payment is taken. Storage policies and features may change, so keep a separate backup of important results.",
    dataTitle: "Stored data may be reset",
    dataBody: "Some or all project and settings data may be reset during testing or incident recovery.",
    policyTitle: "Features and policies may change",
    policyBody: "Features, interface structure, availability, and operating policies may change frequently based on test results.",
    backupTitle: "Keep a separate backup",
    backupBody: "Back up original files and important results locally or in another storage location.",
    showDetails: "Beta details",
    hideDetails: "Hide beta details",
    action: "Got it",
    reopen: {
      menu: "Open All menu → Beta notice to read this again any time.",
      workspace: "Open Workspace tools → Beta notice to read this again any time.",
      entry: "Press “Beta notice” to read this again any time.",
      more: "Open Menu → Beta notice to read this again any time.",
    },
  },
} as const;

/** 몰입 에디터의 윗줄·그 밑 맥락 줄·왼쪽 도구 레일. 에디터에는 사이트 머리가 없다. */
const EDITOR_TOP_SELECTOR = '[data-studio-editor="true"] [data-studio-app-menubar="true"]';
const EDITOR_STRIP_SELECTOR = '[data-studio-editor="true"] [data-studio-floating-context-strip="true"]';
const EDITOR_RAIL_SELECTOR = '[data-studio-editor="true"] [data-studio-rail-width]';
/** 말풍선이 붙는 머리: 공개 셸의 사이트 머리, 없으면 작업공간 윗줄, 그것도 없으면 에디터 윗줄. */
const ANCHOR_SELECTOR = '[data-site-chrome="header"], .workspace-topbar, .workspace-focused-topbar, [data-slot="workspace-topbar"], [data-studio-editor="true"] [data-studio-app-menubar="true"]';
const BETA_MARK_SELECTOR = "[data-site-brand-beta]";
const BRAND_SELECTOR = "[data-site-brand-beta], .site-header__brand, .workspace-brand";
const GAP_PX = 8;
const EDGE_PX = 16;

type ReopenPlace = keyof (typeof COPY)["ko"]["reopen"];

interface NoticeFrame {
  readonly top: number;
  readonly left: number;
  /** 꼬리가 가리킬 BETA 표시·로고의 가로 위치. 가리킬 것이 없는 화면(에디터)에서는 꼬리를 그리지 않는다. */
  readonly tail: number | null;
  /** 이 화면에서 안내를 다시 여는 곳. 없으면 그 줄을 쓰지 않는다. */
  readonly reopen: ReopenPlace | null;
  /** 붙을 머리를 찾았는지. 화면이 아직 불러오는 중이면 머리가 나타날 때까지 보이지 않게 둔다. */
  readonly anchored: boolean;
}

function visibleBox(element: Element | null): DOMRect | null {
  if (!(element instanceof HTMLElement)) return null;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 ? box : null;
}

/** 작업공간에서 안내를 다시 여는 단추. 넓은 화면은 머리의 ⋯, 휴대폰은 아래 탭의 메뉴. */
const WORKSPACE_ENTRY_SELECTOR = ".workspace-more-trigger, [data-workspace-menu-trigger]";

/** 닫은 뒤 초점이 돌아갈 곳. 안내를 다시 여는 단추, 없으면 로고. */
function reopenTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>(WORKSPACE_ENTRY_SELECTOR)
    ?? document.querySelector<HTMLElement>(".site-header__brand, .workspace-brand");
}

function reopenPlace(): ReopenPlace | null {
  if (visibleBox(document.querySelector(".workspace-more-trigger"))) return "workspace";
  if (visibleBox(document.querySelector('[data-site-beta-entry="true"]'))) return "entry";
  if (visibleBox(document.querySelector("nav.site-bottom-tabs, [data-workspace-mobile-tabs]"))) return "more";
  if (visibleBox(document.querySelector('[data-site-menu-entry="available"]'))) return "menu";
  return null;
}

/**
 * 머리 바로 아래, 로고·BETA 표시와 같은 세로선에 둔다. 꼬리는 표시(없으면 로고) 가운데를 가리킨다.
 * 에디터에서는 윗줄과 맥락 줄 아래, 왼쪽 도구 레일 오른쪽에 둔다(도구를 가리지 않게).
 */
function measureFrame(width: number): NoticeFrame {
  const anchors = [...document.querySelectorAll(ANCHOR_SELECTOR)];
  const header = anchors.find((element) => visibleBox(element) !== null) ?? null;
  const headerBox = visibleBox(header);
  let bottom = Math.max(0, headerBox?.bottom ?? 0);
  let minLeft = EDGE_PX;
  if (header?.matches(EDITOR_TOP_SELECTOR)) {
    const strip = visibleBox(document.querySelector(EDITOR_STRIP_SELECTOR));
    if (strip && strip.top <= bottom + 4) bottom = Math.max(bottom, strip.bottom);
    const rail = visibleBox(document.querySelector(EDITOR_RAIL_SELECTOR));
    if (rail && rail.left < EDGE_PX && rail.top < bottom + 48) minLeft = Math.round(rail.right) + EDGE_PX;
  }
  const chip = header?.querySelector(BRAND_SELECTOR) ?? null;
  const brand = header?.querySelector(".site-header__brand, .workspace-brand") ?? null;
  const brandBox = visibleBox(brand) ?? visibleBox(chip);
  const markBox = visibleBox(brand?.querySelector(".site-header__brand-mark, .workspace-brand-mark") ?? null);
  const chipBox = visibleBox(header?.querySelector(BETA_MARK_SELECTOR) ?? null) ?? markBox ?? brandBox;
  const viewport = document.documentElement.clientWidth || window.innerWidth;
  const maxLeft = Math.max(EDGE_PX, viewport - width - EDGE_PX);
  const left = Math.min(maxLeft, Math.max(minLeft, Math.round(brandBox?.left ?? minLeft)));
  const tail = chipBox ? Math.min(Math.max(16, Math.round(chipBox.left + chipBox.width / 2 - left)), Math.max(16, width - 16)) : null;
  return { top: Math.round(bottom + GAP_PX), left, tail, reopen: reopenPlace(), anchored: header !== null };
}

const sameFrame = (a: NoticeFrame | null, b: NoticeFrame) =>
  a !== null && a.top === b.top && a.left === b.left && a.tail === b.tail && a.reopen === b.reopen && a.anchored === b.anchored;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 첫 방문 안내: 쪽 맨 위에 밀려 들어오는 한 줄(아이콘 + 할 일 한 문장 + 확인). 내용을 가리지 않는다.
 * 까닭(지워질 수 있음)은 자리가 넉넉한 화면에서 같은 줄에 이어 보이고, 좁은 화면에서는 화면 읽기로만 읽는다.
 * 데이터 손실 경고라 확인하기 전에는 사라지지 않고, 확인하면 다시 나오지 않는다. 자세한 말은 더보기의 베타 안내에서 본다.
 * 자리가 없는 몰입 화면(에디터)에서만 머리 아래에 같은 한 줄로 뜬다.
 */
function SiteBetaNoticeStrip({ request, inline }: { readonly request: SiteBetaNoticeRequest; readonly inline: boolean }) {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const copy = korean ? COPY.ko : COPY.en;
  const titleId = useId();
  const stripRef = useRef<HTMLElement>(null);
  const [frame, setFrame] = useState<NoticeFrame | null>(null);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return undefined;
    if (inline) {
      // 편집기의 떠 있는 도구는 본문과 달리 body 포털에 열린다. 글자 크기가 바뀌어도 닫기 버튼을 가리지 않는다.
      if (!strip.closest(".site-notice-slot")) return undefined;
      const root = document.documentElement.style;
      const measure = () => root.setProperty("--site-strip-height", `${strip.offsetHeight}px`);
      const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
      measure();
      observer?.observe(strip);
      window.addEventListener("resize", measure);
      return () => {
        observer?.disconnect();
        window.removeEventListener("resize", measure);
        root.removeProperty("--site-strip-height");
      };
    }
    const sync = () => {
      const next = measureFrame(strip.getBoundingClientRect().width || 320);
      setFrame((previous) => (sameFrame(previous, next) ? previous : next));
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [inline]);

  const acknowledge = () => {
    const hadFocus = stripRef.current?.contains(document.activeElement) ?? false;
    request.acknowledge?.();
    closeSiteBetaNotice();
    if (hadFocus) reopenTarget()?.focus({ preventScroll: true });
  };

  return (
    <aside
      ref={stripRef}
      role="region"
      aria-labelledby={titleId}
      data-site-beta-notice="true"
      data-site-beta-notice-reason={request.reason}
      data-placement={inline ? "strip" : "floating-strip"}
      data-anchored={inline || frame?.anchored ? "true" : "false"}
      data-motion={request.instant || prefersReducedMotion() ? "none" : "enter"}
      style={inline ? undefined : { top: frame ? `${frame.top}px` : "calc(var(--site-header-height, 60px) + 8px)", left: frame ? `${frame.left}px` : "1rem" }}
      className="site-beta-strip"
    >
      <h2 id={titleId} className="sr-only">{copy.title}</h2>
      <Info size={18} strokeWidth={1.8} aria-hidden="true" className="site-beta-strip__icon" />
      <p aria-live="polite" className="site-beta-strip__text">
        {copy.strip}
        <span className="site-beta-strip__rest"> {copy.stripRest}</span>
      </p>
      <button type="button" data-site-beta-notice-acknowledge="true" onClick={acknowledge} className="site-beta-strip__ok">
        <Check size={16} strokeWidth={2} aria-hidden="true" />
        <span>{copy.confirm}</span>
      </button>
    </aside>
  );
}

function SiteBetaNoticeBubble({ request, inline }: { readonly request: SiteBetaNoticeRequest; readonly inline: boolean }) {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const copy = korean ? COPY.ko : COPY.en;
  const titleId = useId();
  const detailsId = useId();
  const bubbleRef = useRef<HTMLElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(request.reason === "requested");
  const [frame, setFrame] = useState<NoticeFrame | null>(null);
  const requested = request.reason === "requested";
  const { pathname } = useLocation();
  const [openedAt] = useState(pathname);

  // 다시 연 안내는 그 화면의 도움말이라 다른 화면으로 옮기면 닫는다(첫 방문 안내는 도메인 게이트가 거둔다).
  useEffect(() => {
    if (requested && pathname !== openedAt) closeSiteBetaNotice();
  }, [openedAt, pathname, requested]);

  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble || inline) return undefined;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const next = measureFrame(bubble.getBoundingClientRect().width || 320);
      setFrame((previous) => (sameFrame(previous, next) ? previous : next));
    };
    const schedule = () => {
      if (raf === 0) raf = window.requestAnimationFrame(sync);
    };
    sync();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    // 첫 방문 안내는 머리(작업공간 윗줄·에디터 윗줄)가 늦게 그려지는 화면에서도 열린다. 머리가 나타나거나
    // 바뀌면 다시 잰다(한 프레임에 한 번).
    const observer = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => {
      if (raf !== 0) window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
    };
  }, [detailsOpen, inline]);

  // 더보기 판에서 연 안내는 초점을 받아 바로 읽히고, 첫 방문 안내는 화면 조작을 빼앗지 않는다.
  useEffect(() => {
    if (!requested) return undefined;
    const raf = window.requestAnimationFrame(() => bubbleRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(raf);
  }, [request.id, requested]);

  const close = (store: boolean) => {
    const bubble = bubbleRef.current;
    const hadFocus = bubble?.contains(document.activeElement) ?? false;
    if (store) request.acknowledge?.();
    closeSiteBetaNotice();
    if (!hadFocus) return;
    const target = request.returnFocus?.isConnected ? request.returnFocus : reopenTarget();
    target?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const inside = bubbleRef.current?.contains(document.activeElement) ?? false;
      // 첫 방문 안내는 '알겠어요'를 눌러야 저장한다. 바깥의 Esc는 다른 창을 닫는 데 쓰인다.
      if (!requested && !inside) return;
      event.preventDefault();
      close(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const notices = [
    { icon: Database, title: copy.dataTitle, body: copy.dataBody },
    { icon: RefreshCw, title: copy.policyTitle, body: copy.policyBody },
    { icon: ShieldCheck, title: copy.backupTitle, body: copy.backupBody },
  ] as const;

  const style = {
    top: frame ? `${frame.top}px` : "calc(var(--site-header-height, 60px) + 8px)",
    left: frame ? `${frame.left}px` : "1rem",
    "--site-beta-notice-tail": frame?.tail != null ? `${frame.tail}px` : "1.5rem",
  } as CSSProperties;
  const showTail = !inline && (frame === null || frame.tail !== null);
  const reopen = frame?.reopen ?? null;

  return (
    <aside
      ref={bubbleRef}
      role="region"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-site-beta-notice="true"
      data-site-beta-notice-reason={request.reason}
      data-placement={inline ? "inline" : "floating"}
      data-anchored={inline || frame?.anchored ? "true" : "false"}
      data-motion={request.instant || prefersReducedMotion() ? "none" : "enter"}
      style={inline ? undefined : style}
      className={`site-beta-notice rounded-xl border border-line bg-panel px-4 pb-2 pt-3 text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        inline ? "w-full" : "fixed z-[60] w-[min(22.5rem,calc(100vw-2rem))] shadow-[var(--elevation-2)]"
      }`}
    >
      {showTail ? <span aria-hidden="true" className="site-beta-notice__tail" /> : null}
      <h2 id={titleId} className="sr-only">{copy.title}</h2>
      {/* 읽어 주는 곳은 이 한 줄뿐이다. 말풍선 전체를 알림 영역으로 두면 '자세히'를 펼칠 때마다 통째로 다시 읽힌다. */}
      <p aria-live="polite" className="text-sm leading-6 text-fg [word-break:keep-all]">{copy.message}</p>
      {detailsOpen ? (
        <div id={detailsId} className="mt-2 grid max-h-[min(50dvh,20rem)] gap-3 overflow-y-auto overscroll-contain border-t border-line pt-3">
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{copy.intro}</p>
          <ul className="grid gap-3">
            {notices.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-2.5">
                <Icon size={16} strokeWidth={1.6} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-3" />
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-fg">{title}</h3>
                  <p className="mt-0.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">{body}</p>
                </div>
              </li>
            ))}
          </ul>
          {reopen ? <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">{copy.reopen[reopen]}</p> : null}
        </div>
      ) : null}
      <div className="mt-1 flex items-center justify-end gap-1">
        <button
          type="button"
          aria-expanded={detailsOpen}
          aria-controls={detailsOpen ? detailsId : undefined}
          onClick={() => setDetailsOpen((open) => !open)}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[var(--site-control-radius)] px-3 text-sm font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {detailsOpen ? copy.hideDetails : copy.showDetails}
          <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" className={detailsOpen ? "rotate-180" : undefined} />
        </button>
        <button
          type="button"
          data-site-beta-notice-acknowledge="true"
          onClick={() => close(true)}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--site-control-radius)] border border-line-strong bg-transparent px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {copy.action}
        </button>
      </div>
    </aside>
  );
}

/**
 * 베타 안내 말풍선을 그리는 자리. 공개 머리와 작업공간 탐색이 각각 하나씩 두고,
 * 같은 화면에 둘이 있으면 먼저 마운트된 쪽만 그린다. 새 작품의 첫 안내는 두 선택지를 가리지 않게 본문에 둔다.
 */
export function SiteBetaNoticeHost() {
  const request = useSiteBetaNoticeRequest();
  const owner = useSiteBetaNoticeHostClaim();
  const slot = useFirstVisitNoticeSlot();
  const isRequested = request?.reason === "requested";
  const budget = useGlobalNoticeBudget({
    id: isRequested ? "site-beta-notice:requested" : "site-beta-notice:first-visit",
    priority: isRequested ? GLOBAL_NOTICE_PRIORITY.betaRequested : GLOBAL_NOTICE_PRIORITY.betaFirstVisit,
    active: owner && request !== null && typeof document !== "undefined",
  });
  if (!owner || request === null || typeof document === "undefined" || !budget.isWinner) return null;
  const notice = request.reason === "first-visit"
    ? <SiteBetaNoticeStrip key={request.id} request={request} inline={slot !== null} />
    : <SiteBetaNoticeBubble key={request.id} request={request} inline={false} />;
  return createPortal(notice, slot ?? document.body);
}

export default SiteBetaNoticeHost;
