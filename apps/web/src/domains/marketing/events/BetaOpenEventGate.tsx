import { BadgeCheck, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useServiceCapabilityState } from "@/platform/service-capability-state";
import { useElementHeight } from "@/shared/lib/overlay-clearance";
import Link from "@/shared/navigation/router-link";
import { betaOpenEventGateEligible } from "./beta-open-event-gate-policy";
import { BETA_OPEN_EVENT, resolveMarketingEventStatus } from "./event-catalog";
import {
  hasSeenMarketingEventForIdentity,
  markMarketingEventSeen,
} from "./event-seen";
import { useMarketingEventText } from "./marketing-event-copy";

const BENEFIT_PICTURE = "/brand/ink-tide/states/stamp.webp";
const ROUTE_VISIT_KEY = "toonstudio:beta-open:eligible-routes:v2";
const MINIMUM_ENGAGEMENT_DELAY_MS = 8_000;
const FALLBACK_REVEAL_DELAY_MS = 32_000;
/** 화면이 스스로 밝힌 주 행동. 표지가 없으면 본문의 채움 강조 단추를 주 행동으로 본다. */
const PRIMARY_ACTION_SELECTOR = '[data-primary-action], [data-plaza-primary="true"]';
const CLEARANCE_PX = 12;
/** 스크롤이 이만큼 멎으면 글을 다 옮겨 읽은 것으로 보고 알약을 다시 보인다. */
const SCROLL_SETTLE_MS = 450;
const SCROLL_NOISE_PX = 4;
/** 본문이 이미 요금·혜택을 설명하는 화면. 같은 혜택 알약을 바로 띄우면 같은 말을 되풀이한다. */
const BENEFIT_PAGE_PREFIXES = ["/pricing", "/membership"] as const;
const isBenefitPage = (path: string) => BENEFIT_PAGE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
/** 구인·협업 화면(작업대가 없는 전체 공고 보기 포함). 알약이 필터 시트와 단계 도식에 걸리므로 접힌 칩으로 시작한다. */
const isCollaborationPage = (path: string) => path === "/collaborate" || path.startsWith("/collaborate/");

const OUTLINE_ACTION_CLASS = "inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-line-strong bg-transparent px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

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

/** 읽는 글과 누르는 조작. 그림 타일처럼 큰 누름 면은 뺀다(그림 위에는 떠 있어도 된다). */
const READING_SELECTOR = "p, h1, h2, h3, h4, li, dt, dd, label, figcaption, a[href], button, input, select, textarea, summary";
const TILE_HEIGHT_PX = 96;

/** 글자를 직접 담은 요소. 큰 타일이라도 그 안의 이름표와 숫자는 읽는 글이다. */
function holdsText(element: Element): boolean {
  return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()));
}

/** 읽는 글이나 작은 조작이면 참. 문단은 길어도 글이고, 큰 타일은 글자를 직접 담은 곳만 글이다. */
function isReading(element: Element): boolean {
  const text = holdsText(element);
  if (text && element.matches("p")) return true;
  const target = text ? element : element.closest(READING_SELECTOR);
  return target !== null && target.getBoundingClientRect().height <= TILE_HEIGHT_PX;
}

/**
 * 카드가 설 자리에 글이나 단추가 있으면 참. 자리의 모서리와 가운데 여섯 점만 짚는다.
 * 표지 카드처럼 투명한 링크가 전체를 덮어도 그 밑의 제목까지 보고, 그림을 만나면 거기서 멈춘다.
 */
function coversReading(card: Element, spot: DOMRect): boolean {
  if (typeof document.elementsFromPoint !== "function") return false;
  const columns = [spot.left + 4, spot.left + spot.width / 2, spot.right - 4];
  const rows = [spot.top + 4, spot.bottom - 4];
  return columns.some((x) => rows.some((y) => {
    const stack = document.elementsFromPoint(x, y).filter((element) => !card.contains(element));
    const picture = stack.findIndex((element) => element.matches("img, video, canvas"));
    return (picture < 0 ? stack : stack.slice(0, picture)).some(isReading);
  }));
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
  /** 아래로 읽어 내려가는 동안에는 물러나 있다. */
  const [tucked, setTucked] = useState(false);
  /** 설 자리에 글이나 단추가 있는 동안에는 비켜 준다. */
  const [yielded, setYielded] = useState(false);
  // 광장 작업대가 있거나 카드가 주 행동과 겹치는 화면에서는 44px 접힌 칩으로 시작한다.
  const [collapsed, setCollapsed] = useState(false);
  const [lift, setLift] = useState(0);
  const [userExpanded, setUserExpanded] = useState(false);
  const compactAsideRef = useRef<HTMLElement>(null);
  /** 이미 띄운 동안의 클릭·스크롤은 다시 띄우지 않는다(펼친 알약이 다시 접히지 않게). */
  const shownRef = useRef(false);
  const serviceState = useServiceCapabilityState();
  const serviceDegraded = serviceState.status === "degraded";
  const userId = status === "authenticated" ? session?.user?.id ?? null : null;
  const signupMonths = BETA_OPEN_EVENT.signupFreeMonths;
  const active = resolveMarketingEventStatus(BETA_OPEN_EVENT) === "active";
  const eligible = active && betaOpenEventGateEligible(pathname);
  useElementHeight(compactAsideRef, "--beta-open-compact-height", visible);

  const dismiss = useCallback(() => {
    markMarketingEventSeen(BETA_OPEN_EVENT.id, userId);
    setVisible(false);
  }, [userId]);

  useEffect(() => {
    setVisible(false);
    setCollapsed(false);
    setUserExpanded(false);
    setLift(0);
    setYielded(false);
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
    };
    const reveal = (whileScrolling: boolean) => {
      // 사용자가 연 탐색 메뉴·대화상자에는 홍보를 유예한다. 본문 FAQ는 대상이 아니다.
      if (interactionOpen()) return;
      if (hasSeenMarketingEventForIdentity(BETA_OPEN_EVENT.id, userId) || shownRef.current) return;
      shownRef.current = true;
      // 작은 기능 지도에서는 원고와 다음 단계 버튼이 가려지지 않도록 혜택을 접어 둔다.
      const mobileFeatureMap = /^\/features\/*$/iu.test(pathname) && window.matchMedia?.("(max-width: 47.99rem)").matches === true;
      setCollapsed(mobileFeatureMap || document.querySelector('[data-plaza-workbench="true"]') !== null || isBenefitPage(pathname) || isCollaborationPage(pathname));
      setTucked(whileScrolling);
      setVisible(true);
    };
    const onIntent = (event: Event) => {
      if (armed) reveal(event.type === "scroll");
    };
    const armTimer = window.setTimeout(() => { armed = true; }, MINIMUM_ENGAGEMENT_DELAY_MS);
    const fallbackTimer = window.setTimeout(() => reveal(false), visits > 1 ? 14_000 : FALLBACK_REVEAL_DELAY_MS);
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
      // 직접 펼쳤거나 초점이 안에 있으면 발밑에서 사라지지 않는다.
      const held = userExpanded || card.contains(document.activeElement);
      setYielded(!held && coversReading(card, new DOMRect(resting.left, resting.top - next, resting.width, resting.height)));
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
  }, [visible, collapsed, userExpanded]);

  // 아래로 스크롤하는 동안에는 숨고, 위로 가거나 멈추면 돌아온다. 초점이 안에 있으면 숨기지 않는다.
  useEffect(() => {
    if (!visible) return undefined;
    let last = window.scrollY;
    let settle = window.setTimeout(() => setTucked(false), SCROLL_SETTLE_MS);
    const onScroll = () => {
      const next = window.scrollY;
      const moved = next - last;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => setTucked(false), SCROLL_SETTLE_MS);
      if (Math.abs(moved) < SCROLL_NOISE_PX) return;
      last = next;
      setTucked(moved > 0 && !compactAsideRef.current?.contains(document.activeElement));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener("scroll", onScroll);
    };
  }, [visible]);

  if (!visible || typeof document === "undefined") return null;
  const away = tucked || yielded;
  // 홈을 포함해 하단 탭이 있는 폭에서는 탭 위 기준선(--site-float-base)에 선다. 높이는 clearance로 게시한다.
  const mobileBottomClass = "bottom-[max(var(--site-float-base),var(--service-status-overlay-clearance,0px))] min-[1180px]:bottom-5";
  // 공용 배치 CSS가 transition을 bottom 하나로 정해 두므로 숨김 움직임까지 여기서 함께 적는다.
  const placement: CSSProperties = {
    ...(lift > 0 ? { translate: `0px ${-lift}px` } : {}),
    ...(away ? { opacity: 0, transform: "translateY(8px)", pointerEvents: "none" } : {}),
    transition: "bottom 180ms ease, opacity 200ms ease-out, transform 200ms ease-out",
  };

  if (collapsed) {
    return createPortal(
      <aside
        ref={compactAsideRef}
        role="region"
        aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
        data-beta-open-prompt="engaged"
        data-beta-open-variant="collapsed"
        data-tucked={away ? "true" : undefined}
        inert={away}
        style={placement}
        className={`pointer-events-none fixed right-3 ${mobileBottomClass} z-[175] motion-reduce:!transition-none sm:right-5`}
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

  // 그림·혜택·받기·닫기 한 줄이 전부다. 자세한 조건은 받기로 들어간 화면에 있다.
  return createPortal(
    <aside
      ref={compactAsideRef}
      role="region"
      aria-label={text({ ko: "베타 오픈 혜택", en: "Beta opening benefit" })}
      data-beta-open-prompt="engaged"
      data-beta-open-variant="compact"
      data-tucked={away ? "true" : undefined}
      inert={away}
      style={{ ...placement, width: "fit-content", maxWidth: "min(20rem, calc(100vw - 2rem))" }}
      className={`pointer-events-auto fixed right-3 ${mobileBottomClass} z-[175] flex h-14 items-center gap-2 overflow-hidden rounded-full border border-line bg-panel ps-2 pe-1 text-fg shadow-[var(--elevation-2)] motion-reduce:!transition-none sm:right-5`}
    >
      <img src={BENEFIT_PICTURE} alt="" width={40} height={40} decoding="async" className="size-10 shrink-0 rounded-full object-cover" />
      <p aria-live="polite" className="min-w-0 truncate text-sm font-semibold text-fg">
        {text({ ko: `${signupMonths}개월 무료`, en: `${signupMonths} months free` })}
      </p>
      <Link href="/events/beta-open" onClick={dismiss} className={OUTLINE_ACTION_CLASS}>
        {text({ ko: "받기", en: "Get it" })}
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label={text({ ko: "베타 혜택 닫기", en: "Dismiss beta benefit" })}
        className="grid size-11 shrink-0 place-items-center rounded-full text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
      >
        <X size={18} strokeWidth={1.8} aria-hidden />
      </button>
    </aside>,
    document.body,
  );
}

export default BetaOpenEventGate;
