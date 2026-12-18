import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useServiceCapabilityState } from "@/platform/service-capability-state";
import { useElementHeight } from "@/shared/lib/overlay-clearance";
import Link from "@/shared/navigation/router-link";
import { betaOpenEventGateVariant } from "./beta-open-event-gate-policy";
import { BETA_OPEN_EVENT, resolveMarketingEventStatus } from "./event-catalog";
import {
  hasSeenMarketingEventForIdentity,
  markMarketingEventSeen,
} from "./event-seen";
import { useMarketingEventText } from "./marketing-event-copy";

const ROUTE_VISIT_KEY = "toonstudio:beta-open:eligible-routes:v2";
const MINIMUM_ENGAGEMENT_DELAY_MS = 8_000;
const FALLBACK_REVEAL_DELAY_MS = 32_000;
/** 화면이 스스로 밝힌 주 행동. 표지가 없으면 본문의 채움 강조 단추를 주 행동으로 본다. */
const PRIMARY_ACTION_SELECTOR = '[data-primary-action], [data-plaza-primary="true"]';
const CLEARANCE_PX = 12;
/** 본문이 이미 요금·혜택을 설명하는 화면. 같은 혜택 카드를 펼쳐 띄우면 본문을 가리고 같은 말을 되풀이한다. */
const BENEFIT_PAGE_PREFIXES = ["/pricing", "/membership"] as const;
const isBenefitPage = (path: string) => BENEFIT_PAGE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
/** 구인·협업 화면(작업대가 없는 전체 공고 보기 포함). 펼친 카드가 필터 시트와 단계 도식을 덮으므로 접힌 칩으로 시작한다. */
const isCollaborationPage = (path: string) => path === "/collaborate" || path.startsWith("/collaborate/");

const OUTLINE_ACTION_CLASS = "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--site-control-radius)] border border-line-strong bg-transparent px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function accentBackground(): string {
  const probe = document.createElement("span");
  probe.style.backgroundColor = "var(--color-accent)";
  document.body.append(probe);
  const value = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return value;
}

function onScreen(element: Element): DOMRect | null {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || box.bottom <= 0 || box.top >= window.innerHeight) return null;
  return box;
}

/**
 * 카드가 가리면 안 되는 조작들. 명시 표지가 있으면 그것, 없으면 본문에서 강조색으로 채운 단추·링크다.
 * 광장 작업대가 있는 화면은 무대 조작(작업대 안의 단추·링크)과 무대 바닥 줄(걷기 안내 글·내 상태 단추)도 함께 피한다.
 */
function primaryActions(card: Element, accent: string): Element[] {
  const workbench = [...document.querySelectorAll('[data-plaza-workbench="true"] :is(a[href], button, [data-plaza-stage-footer])')];
  const marked = [...document.querySelectorAll(PRIMARY_ACTION_SELECTOR)];
  const filled = marked.length > 0 ? [] : [...document.querySelectorAll("#main-content :is(a[href], button)")]
    .filter((element) => getComputedStyle(element).backgroundColor === accent);
  // 무대 전체처럼 화면 대부분을 덮는 누름 면은 피할 대상이 아니다(피하려다 카드가 엉뚱한 글 위로 올라간다).
  const viewportArea = window.innerWidth * window.innerHeight;
  return [...new Set([...marked, ...filled, ...workbench])].filter((element) => {
    if (card.contains(element)) return false;
    const box = element.getBoundingClientRect();
    return box.width * box.height <= viewportArea * 0.2;
  });
}

function intersects(a: DOMRect, b: DOMRect): boolean {
  return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
}

function eligibleRouteVisits(): number {
  if (typeof window === "undefined") return 0;
  try {
    const value = Number.parseInt(window.sessionStorage.getItem(ROUTE_VISIT_KEY) ?? "0", 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function recordEligibleRouteVisit(): number {
  const next = Math.min(99, eligibleRouteVisits() + 1);
  if (typeof window === "undefined") return next;
  try {
    window.sessionStorage.setItem(ROUTE_VISIT_KEY, String(next));
  } catch {
    // A private browsing context can deny session storage.
  }
  return next;
}

/**
 * A quiet conversion prompt shown after the visitor has had time to inspect the product.
 * It never locks scrolling, steals focus or covers the page as a first-visit interstitial.
 */
export function BetaOpenEventGate({ pathname }: { pathname: string }) {
  const text = useMarketingEventText();
  const { data: session, ready, status } = useSession();
  const [visible, setVisible] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // 광장 작업대가 있거나 카드가 주 행동과 겹치는 화면에서는 44px 접힌 칩으로 시작한다.
  const [collapsed, setCollapsed] = useState(false);
  const [lift, setLift] = useState(0);
  const [userExpanded, setUserExpanded] = useState(false);
  const compactAsideRef = useRef<HTMLElement>(null);
  /** 이미 띄운 동안의 클릭·스크롤은 다시 띄우지 않는다(펼친 카드가 다시 접히지 않게). */
  const shownRef = useRef(false);
  const serviceState = useServiceCapabilityState();
  const serviceDegraded = serviceState.status === "degraded";
  const userId = status === "authenticated" ? session?.user?.id ?? null : null;
  const signupMonths = BETA_OPEN_EVENT.signupFreeMonths;
  const publicContentCount = BETA_OPEN_EVENT.minimumPublicContentCount;
  const publicDays = BETA_OPEN_EVENT.minimumPublicDays;
  const active = resolveMarketingEventStatus(BETA_OPEN_EVENT) === "active";
  const gateVariant = active ? betaOpenEventGateVariant(pathname) : null;
  const eligible = gateVariant !== null;
  const compact = gateVariant === "compact";
  useElementHeight(compactAsideRef, "--beta-open-compact-height", visible);

  const dismiss = useCallback(() => {
    markMarketingEventSeen(BETA_OPEN_EVENT.id, userId);
    setVisible(false);
    setDetailsOpen(false);
  }, [userId]);

  useEffect(() => {
    setVisible(false);
    setDetailsOpen(false);
    setCollapsed(false);
    setUserExpanded(false);
    setLift(0);
    shownRef.current = false;
    // 서비스가 일부 기능을 쓸 수 없는 동안에는 가입 홍보를 띄우지 않는다.
    if (!ready || !eligible || serviceDegraded || hasSeenMarketingEventForIdentity(BETA_OPEN_EVENT.id, userId)) return undefined;

    const visits = recordEligibleRouteVisit();
    let armed = visits > 1;
    // 상태·동기화 안내, 베타 안내, 사용자가 펼친 음악 패널을 홍보보다 먼저 보여 준다.
    // 안내가 사라져도 자동으로 끼어들지 않고 다음 사용자 조작에서 노출을 재개한다.
    // 화면이 불러오기 실패를 보이는 동안(본문 경고·경로 오류)에도 홍보를 미룬다.
    const interactionOpen = () => document.querySelector(
      '[aria-modal="true"], dialog[open], nav details[open], [data-service-degraded-banner], [data-site-beta-notice="true"], .pwa-pulse, [data-site-ost-expanded="true"], #main-content [role="alert"], [data-route-error]',
    ) !== null;
    const deferForInteraction = () => {
      if (!interactionOpen()) return;
      shownRef.current = false;
      setVisible(false);
      setDetailsOpen(false);
    };
    const reveal = () => {
      // 사용자가 연 탐색 메뉴·대화상자에는 홍보를 유예한다. 본문 FAQ는 대상이 아니다.
      if (interactionOpen()) return;
      if (hasSeenMarketingEventForIdentity(BETA_OPEN_EVENT.id, userId) || shownRef.current) return;
      shownRef.current = true;
      // 작은 기능 지도에서는 원고와 다음 단계 버튼이 가려지지 않도록 혜택을 접어 둔다.
      const mobileFeatureMap = /^\/features\/*$/iu.test(pathname) && window.matchMedia?.("(max-width: 47.99rem)").matches === true;
      setCollapsed(mobileFeatureMap || document.querySelector('[data-plaza-workbench="true"]') !== null || isBenefitPage(pathname) || isCollaborationPage(pathname));
      setVisible(true);
    };
    const onIntent = () => {
      if (armed) reveal();
    };
    const armTimer = window.setTimeout(() => { armed = true; }, MINIMUM_ENGAGEMENT_DELAY_MS);
    const fallbackTimer = window.setTimeout(reveal, visits > 1 ? 14_000 : FALLBACK_REVEAL_DELAY_MS);
    const passive = { passive: true } as const;
    // 누르기와 떼기 사이에 안내가 클릭 대상을 가리지 않도록 완료된 클릭만 받는다.
    window.addEventListener("click", onIntent, passive);
    window.addEventListener("keydown", onIntent);
    window.addEventListener("scroll", onIntent, passive);
    // 이미 표시된 안내도 메뉴가 열리면 숨기고, 닫은 뒤 다음 조작에서만 재개한다.
    const observer = new MutationObserver(deferForInteraction);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "aria-modal", "data-service-degraded-banner", "data-site-ost-expanded", "data-route-error"] });
    return () => {
      observer.disconnect();
      window.clearTimeout(armTimer);
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("click", onIntent);
      window.removeEventListener("keydown", onIntent);
      window.removeEventListener("scroll", onIntent);
    };
  }, [eligible, pathname, ready, serviceDegraded, status, userId]);

  // 카드는 주 행동과 바닥글 정책 링크를 가리지 않는다: 처음 그릴 때 주 행동과 겹치면 접고,
  // 그래도 겹치거나 바닥글이 화면에 들어오면 그만큼 위로 비켜선다(그리기 전에 잰다).
  // 화면이 뒤늦게 그려지거나(광장 무대·바닥 줄) 자리가 바뀌면 피할 대상을 다시 모아 다시 잰다.
  useLayoutEffect(() => {
    if (!visible) return undefined;
    const card = compactAsideRef.current;
    if (!card) return undefined;
    // 강조색은 한 번만 읽는다(읽을 때마다 문서에 탐침을 넣으면 아래 감시가 스스로를 다시 깨운다).
    const accent = accentBackground();
    // 접힌 칩은 단추만 실제 면이다(알림 열 너비로 늘어나는 바깥 상자는 눌리지 않는다).
    const surface = collapsed ? card.querySelector("button") ?? card : card;
    let frame = 0;
    let applied = 0;
    let primaries = primaryActions(card, accent);
    let stale = false;
    const measure = () => {
      frame = 0;
      if (stale) {
        primaries = primaryActions(card, accent);
        stale = false;
      }
      const box = surface.getBoundingClientRect();
      const resting = new DOMRect(box.left, box.top + applied, box.width, box.height);
      const targets = primaries.map(onScreen).filter((target): target is DOMRect => target !== null);
      const footer = document.querySelector('[data-site-chrome="footer"]');
      const footerTop = footer?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
      let needed = footerTop < resting.bottom ? resting.bottom - footerTop + CLEARANCE_PX : 0;
      // 한 대상을 비켜 올라간 자리가 그 위의 다른 대상(예: 광장 바닥 줄 위의 무대 단추)과 겹치면 한 번 더 비켜선다.
      for (let pass = 0; pass < 4; pass += 1) {
        const lifted = new DOMRect(resting.left, resting.top - needed, resting.width, resting.height);
        const extra = targets.reduce((most, target) => (intersects(lifted, target) ? Math.max(most, lifted.bottom - target.top + CLEARANCE_PX) : most), 0);
        if (extra <= 0) break;
        needed += extra;
      }
      const headerBottom = document.querySelector('[data-site-chrome="header"]')?.getBoundingClientRect().bottom ?? 0;
      const next = Math.max(0, Math.min(needed, resting.top - Math.max(0, headerBottom) - CLEARANCE_PX));
      applied = next;
      setLift((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    };
    if (!collapsed && !userExpanded) {
      const box = surface.getBoundingClientRect();
      if (primaries.some((element) => {
        const target = onScreen(element);
        return target !== null && intersects(box, target);
      })) {
        setCollapsed(true);
        return undefined;
      }
    }
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const refresh = () => {
      stale = true;
      schedule();
    };
    const mutations = typeof MutationObserver === "function" ? new MutationObserver(refresh) : null;
    mutations?.observe(document.body, { childList: true, subtree: true });
    const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(refresh) : null;
    sizes?.observe(document.body);
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      mutations?.disconnect();
      sizes?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [visible, collapsed, detailsOpen, userExpanded]);

  const openSignup = () => {
    dismiss();
    requestAuthModalOpen({
      reason: "beta-event",
      source: "engaged-beta-prompt",
      mode: "signup",
    });
  };

  if (!visible || typeof document === "undefined") return null;
  const authenticated = status === "authenticated";
  // 홈을 포함해 하단 탭이 있는 폭에서는 탭 위 기준선(--site-float-base)에 선다. 높이는 clearance로 게시한다.
  const mobileBottomClass = "bottom-[max(var(--site-float-base),var(--service-status-overlay-clearance,0px))] min-[1180px]:bottom-5";
  const liftStyle = lift > 0 ? { translate: `0 ${-lift}px` } : undefined;
  const cta = authenticated ? (
    <Link href="/studio/new" onClick={dismiss} className={OUTLINE_ACTION_CLASS}>
      {text(BETA_OPEN_EVENT.secondaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
    </Link>
  ) : (
    <button type="button" onClick={openSignup} className={OUTLINE_ACTION_CLASS}>
      {text(BETA_OPEN_EVENT.primaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
    </button>
  );

  if (collapsed) {
    return createPortal(
      <aside
        ref={compactAsideRef}
        role="region"
        aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
        data-beta-open-prompt="engaged"
        data-beta-open-variant="collapsed"
        style={liftStyle}
        className={`pointer-events-none fixed right-3 ${mobileBottomClass} z-[175] sm:right-5`}
      >
        <button
          type="button"
          aria-expanded={false}
          aria-label={text({ ko: "가입 혜택 펼치기", en: "Show signup benefit" })}
          onClick={() => {
            setUserExpanded(true);
            setCollapsed(false);
          }}
          className="pointer-events-auto inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--site-control-radius)] border border-line bg-panel px-3 text-xs font-semibold text-fg shadow-[var(--elevation-2)] transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <BadgeCheck size={16} strokeWidth={1.5} aria-hidden className="text-fg-2" />
          <span aria-hidden>{text({ ko: "가입 혜택", en: "Signup benefit" })}</span>
        </button>
      </aside>,
      document.body,
    );
  }

  // 레일형 탐색 표면에서는 한 줄 배너로 축소한다: 제목·CTA·닫기만 남겨
  // 마지막 레일과 그리드 하단을 가리지 않는다 (discover D-5).
  if (compact) {
    return createPortal(
      <aside
        ref={compactAsideRef}
        role="region"
        aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
        data-beta-open-prompt="engaged"
        data-beta-open-variant="compact"
        style={liftStyle}
        className={`pointer-events-auto fixed right-3 ${mobileBottomClass} z-[175] flex w-[min(26rem,calc(100vw-1.5rem))] items-center gap-2.5 overflow-hidden rounded-xl border border-line bg-panel px-3 py-2 text-fg shadow-[var(--elevation-2)] sm:right-5 sm:w-auto sm:max-w-[calc(100vw-2.5rem)] sm:px-4`}
      >
        <BadgeCheck size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-fg-2" />
        <p aria-live="polite" className="min-w-0 flex-1 truncate text-xs font-medium leading-5 text-fg">
          {text(BETA_OPEN_EVENT.title)}
        </p>
        {cta}
        <button
          type="button"
          onClick={dismiss}
          aria-label={text({ ko: "베타 혜택 닫기", en: "Dismiss beta benefit" })}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors duration-150 hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <X size={18} strokeWidth={1.5} aria-hidden />
        </button>
      </aside>,
      document.body,
    );
  }

  const benefits = [
    {
      strong: { ko: "베타 기간", en: "During beta" },
      body: { ko: "주요 서비스 이용료 무료 · 공정 사용 한도 적용", en: "Major services free · fair-use limits apply" },
    },
    {
      strong: { ko: "회원가입", en: "Create an account" },
      body: { ko: `가입일부터 ${signupMonths}개월 대상 서비스 무료`, en: `${signupMonths} months of eligible services free` },
    },
    {
      strong: { ko: `공개 작품 ${publicContentCount}개`, en: `Publish ${publicContentCount} work` },
      body: { ko: `${publicDays}일 공개 유지 시 가입일부터 최대 1년 무료(합산 아님)`, en: `Keep it public ${publicDays} days for up to 1 year free from signup (not added together)` },
    },
  ] as const;

  return createPortal(
    <aside
      ref={compactAsideRef}
      role="region"
      aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
      data-beta-open-prompt="engaged"
      data-beta-open-variant="full"
      style={liftStyle}
      className={`pointer-events-auto fixed right-3 ${mobileBottomClass} z-[175] w-[min(26rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-panel text-fg shadow-[var(--elevation-2)] sm:right-5 sm:w-[min(30rem,calc(100vw-2.5rem))]`}
    >
      <div data-beta-open-header className="relative flex items-start gap-3 p-4">
        <span data-beta-open-icon className="mt-0.5 shrink-0 text-fg-2">
          <BadgeCheck size={18} strokeWidth={1.5} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 aria-live="polite" className="text-balance break-keep text-base font-semibold leading-6 text-fg">{text(BETA_OPEN_EVENT.title)}</h2>
          <p data-beta-open-copy className="mt-1 break-keep text-xs leading-5 text-fg-2">
            {text({
              ko: "먼저 둘러본 뒤 필요할 때 가입하세요. 혜택과 조건은 한 화면에서 확인할 수 있어요",
              en: "Explore first, then join when it is useful. Review every benefit and condition in one place",
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={text({ ko: "베타 혜택 닫기", en: "Dismiss beta benefit" })}
          className="grid size-11 shrink-0 place-items-center rounded-[var(--site-control-radius)] text-fg-3 transition-colors duration-150 hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <X size={18} strokeWidth={1.5} aria-hidden />
        </button>
      </div>

      {detailsOpen ? (
        <div className="relative divide-y divide-line/60 border-t border-line px-4 py-2">
          {benefits.map((item) => (
            <div key={item.strong.ko} className="flex items-start gap-2.5 py-2.5">
              <BadgeCheck size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <div>
                <p className="text-xs font-medium text-fg-2">{text(item.strong)}</p>
                <p className="mt-0.5 text-xs font-semibold leading-5 text-fg">{text(item.body)}</p>
              </div>
            </div>
          ))}
          <p className="py-2 text-xs leading-5 text-fg-3">
            {text({
              ko: "무료 기간 종료 후 일부 기능이 유료화될 수 있으며, 적용 전 충분히 안내해요",
              en: "Some features may become paid after the free period, with advance notice before any change",
            })}
          </p>
        </div>
      ) : null}

      <div data-beta-open-footer className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-line p-3 sm:flex sm:flex-wrap sm:justify-end sm:px-4">
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((current) => !current)}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--site-control-radius)] px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
        >
          <ChevronDown size={14} strokeWidth={1.5} className={detailsOpen ? "rotate-180" : undefined} aria-hidden />
          {text(detailsOpen ? { ko: "조건 접기", en: "Hide terms" } : { ko: "혜택·조건", en: "Benefits & terms" })}
        </button>
        {cta}
        <Link href="/events/beta-open" onClick={dismiss} className="col-span-2 inline-flex min-h-11 items-center justify-center text-xs font-medium text-fg-2 transition-colors duration-150 hover:text-fg motion-reduce:transition-none sm:mr-auto sm:order-first sm:col-auto">
          {text({ ko: "전체 안내 보기", en: "View full details" })}
        </Link>
      </div>
    </aside>,
    document.body,
  );
}

export default BetaOpenEventGate;
