import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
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
  const compactAsideRef = useRef<HTMLElement>(null);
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
    if (!ready || !eligible || hasSeenMarketingEventForIdentity(BETA_OPEN_EVENT.id, userId)) return undefined;

    const visits = recordEligibleRouteVisit();
    let armed = visits > 1;
    // 상태·동기화 안내, 베타 안내, 사용자가 펼친 음악 패널을 홍보보다 먼저 보여 준다.
    // 안내가 사라져도 자동으로 끼어들지 않고 다음 사용자 조작에서 노출을 재개한다.
    const interactionOpen = () => document.querySelector(
      '[aria-modal="true"], dialog[open], nav details[open], [data-service-degraded-banner], [data-studio-beta-notice-host="true"], .pwa-pulse, [data-site-ost-expanded="true"]',
    ) !== null;
    const deferForInteraction = () => {
      if (!interactionOpen()) return;
      setVisible(false);
      setDetailsOpen(false);
    };
    const reveal = () => {
      // 사용자가 연 탐색 메뉴·대화상자에는 홍보를 유예한다. 본문 FAQ는 대상이 아니다.
      if (interactionOpen()) return;
      if (!hasSeenMarketingEventForIdentity(BETA_OPEN_EVENT.id, userId)) setVisible(true);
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
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "aria-modal", "data-service-degraded-banner", "data-site-ost-expanded"] });
    return () => {
      observer.disconnect();
      window.clearTimeout(armTimer);
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("click", onIntent);
      window.removeEventListener("keydown", onIntent);
      window.removeEventListener("scroll", onIntent);
    };
  }, [eligible, pathname, ready, status, userId]);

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
  const isHomeRoute = pathname === "/";
  const mobileBottomClass = isHomeRoute
    ? "bottom-[max(calc(0.75rem+env(safe-area-inset-bottom)),var(--service-status-overlay-clearance,0px))] sm:bottom-5"
    : "bottom-[max(calc(5.75rem+env(safe-area-inset-bottom)),var(--service-status-overlay-clearance,0px))] min-[1180px]:bottom-5";

  // 레일형 탐색 표면에서는 한 줄 배너로 축소한다: 제목·CTA·닫기만 남겨
  // 마지막 레일과 그리드 하단을 가리지 않는다 (discover D-5).
  if (compact) {
    return createPortal(
      <aside
        ref={compactAsideRef}
        role="region"
        aria-live="polite"
        aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
        data-beta-open-prompt="engaged"
        data-beta-open-variant="compact"
        className={`pointer-events-auto fixed right-3 ${mobileBottomClass} z-[175] flex w-[min(26rem,calc(100vw-1.5rem))] items-center gap-2.5 overflow-hidden rounded-2xl border border-line bg-card px-3 py-2 text-fg shadow-md sm:right-5 sm:w-auto sm:max-w-[calc(100vw-2.5rem)] sm:px-4`}
      >
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-2">
          <BadgeCheck size={16} strokeWidth={1.5} aria-hidden />
        </span>
        <p className="min-w-0 flex-1 truncate text-xs font-medium leading-5 text-fg">
          {text(BETA_OPEN_EVENT.title)}
        </p>
        {authenticated ? (
          <Link href="/studio/new" onClick={dismiss} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none">
            {text(BETA_OPEN_EVENT.secondaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </Link>
        ) : (
          <button type="button" onClick={openSignup} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none">
            {text(BETA_OPEN_EVENT.primaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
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
      body: { ko: `가입일부터 ${signupMonths}개월 전 서비스 무료`, en: `${signupMonths} months of every service free` },
    },
    {
      strong: { ko: `공개 작품 ${publicContentCount}개`, en: `Publish ${publicContentCount} work` },
      body: { ko: `${publicDays}일 공개 유지 시 최대 1년 무료`, en: `Keep it public ${publicDays} days for up to 1 year free` },
    },
  ] as const;

  return createPortal(
    <aside
      ref={compactAsideRef}
      role="region"
      aria-live="polite"
      aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
      data-beta-open-prompt="engaged"
      data-beta-open-variant="full"
      className={`pointer-events-auto fixed right-3 ${mobileBottomClass} z-[175] w-[min(26rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-line bg-card text-fg shadow-md sm:right-5 sm:w-[min(30rem,calc(100vw-2.5rem))]`}
    >
      <div data-beta-open-header className="relative flex items-start gap-3 p-4">
        <span data-beta-open-icon className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-panel text-fg-2">
          <BadgeCheck size={18} strokeWidth={1.5} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-balance break-keep text-base font-semibold leading-6 text-fg">{text(BETA_OPEN_EVENT.title)}</h2>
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
          className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors duration-150 hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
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

      <div data-beta-open-footer className="relative grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-line bg-panel/60 p-3 sm:flex sm:flex-wrap sm:justify-end sm:px-4">
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((current) => !current)}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
        >
          <ChevronDown size={14} strokeWidth={1.5} className={detailsOpen ? "rotate-180" : undefined} aria-hidden />
          {text(detailsOpen ? { ko: "조건 접기", en: "Hide terms" } : { ko: "혜택·조건", en: "Benefits & terms" })}
        </button>
        {authenticated ? (
          <Link href="/studio/new" onClick={dismiss} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none">
            {text(BETA_OPEN_EVENT.secondaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </Link>
        ) : (
          <button type="button" onClick={openSignup} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none">
            {text(BETA_OPEN_EVENT.primaryCta)}<ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
        <Link href="/events/beta-open" onClick={dismiss} className="col-span-2 inline-flex min-h-11 items-center justify-center text-xs font-medium text-fg-2 transition-colors duration-150 hover:text-fg motion-reduce:transition-none sm:mr-auto sm:order-first sm:col-auto">
          {text({ ko: "전체 안내 보기", en: "View full details" })}
        </Link>
      </div>
    </aside>,
    document.body,
  );
}

export default BetaOpenEventGate;
