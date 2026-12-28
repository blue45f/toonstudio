import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, RefreshCw, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import {
  requestServiceCapabilityRefresh,
  useServiceCapabilityState,
} from "@/platform/service-capability-state";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { registerEditorSummaryNotice, useServiceStatusSlot, type ServiceStatusSlot } from "@/shared/lib/modal-status-slot";
import { useOverlayClearance } from "@/shared/lib/overlay-clearance";
import { cn } from "@/shared/lib/utils";
import { usePathname } from "@/shared/navigation/navigation";
import Link from "@/shared/navigation/router-link";

import { ServiceStatusCloud } from "./ServiceStatusCloud";
import { useServiceStatusAnchor } from "./service-status-anchor";
import "./service-status-cloud.css";

const COPY_SCOPE = "ServiceDegradedBanner";

/** 서버가 보고한 기능 키 → 사용자에게 보이는 이름(한국어·영어). */
const CAPABILITY_LABELS = {
  authSession: ["로그인·세션", "Sign-in & sessions"],
  communityRead: ["커뮤니티 조회", "Community browsing"],
  communityWrite: ["커뮤니티 작성", "Community posting"],
  marketplaceRead: ["마켓 리소스", "Market resources"],
  studioProjectRead: ["서버 프로젝트 불러오기", "Loading server projects"],
  studioCloudSave: ["클라우드 저장", "Cloud save"],
  realtimeCollaboration: ["실시간 협업", "Real-time collaboration"],
  publishing: ["게시", "Publishing"],
  serverAi: ["서버 AI", "Server AI"],
} as const satisfies Record<string, readonly [string, string]>;

const DETAIL_LIMIT = 4;

type CapabilityLabel = (typeof CAPABILITY_LABELS)[keyof typeof CAPABILITY_LABELS];

function unavailableLabels(
  capabilities: Record<string, string> | undefined,
): CapabilityLabel[] {
  if (!capabilities) return [];
  return Object.entries(CAPABILITY_LABELS)
    .filter(([key]) => capabilities[key] === "unavailable" || capabilities[key] === "degraded")
    .map(([, label]) => label);
}

export function ServiceDegradedBanner({ immersive = false }: { immersive?: boolean }) {
  const state = useServiceCapabilityState();
  const bt = useBilingual(COPY_SCOPE);
  const pathname = usePathname();
  // 로컬 학습 조작을 가리지 않도록 안내를 본문 위 문서 흐름에 둔다.
  const pageInline = !immersive && (pathname === "/learn" || pathname.startsWith("/learn/"));
  const [recoveryVisible, setRecoveryVisible] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  // 몰입형은 모든 폭에서 한 줄로 접고, 학습 본문 흐름 안내는 휴대폰 폭(<640px)에서만 설명을 접는다.
  // 일반 화면 왼쪽 아래에 떠 있는 알림은 본문 카드를 가리지 않게 모든 폭에서 접힌 한 줄(제목·펼치기·닫기)로
  // 시작하고, 펼치면 설명과 재확인·상태 자세히가 나온다(알림 내용·노출 조건은 그대로다).
  const collapsed = !detailsExpanded;
  const compact = immersive && collapsed;
  const floating = !immersive && !pageInline;
  const floatingCollapsed = floating && collapsed;
  const bannerRef = useRef<HTMLDivElement>(null);
  // 거의 전체 화면을 쓰는 모달이 상태 자리를 내주면 떠 있는 배너 대신 그 자리에 한 줄 칩으로 들어간다.
  // 떠 있는 배너(z-90)가 모달의 뷰포트 아래쪽·검색창을 가리던 문제를 막는다(알림은 숨기지 않는다).
  const statusSlot = useServiceStatusSlot();
  // 브라우저 오프라인에서는 좌하단 PwaConnectionPulse가 단일 오프라인 알림을 맡아 중복 노출을 막는다.
  const yieldedToOfflinePulse = offline && !recoveryVisible && !pageInline && statusSlot === null;
  const visible = !dismissed && !yieldedToOfflinePulse && (state.status === "degraded" || recoveryVisible);
  // 머리가 있는 화면에서는 떠 있는 알림 대신 머리의 구름 하나가 같은 내용을 맡는다.
  const cloudAnchor = useServiceStatusAnchor(visible && !immersive && !pageInline && statusSlot === null, pathname);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // 실제 알림 높이를 공유해 OST·베타 안내·연결 펄스가 경고·재시도 버튼을 가리거나 겹치지 않게 한다.
  // 웜업(일반 인라인 제외)·저하·복구와 펼침/접힘 전이에서도 높이를 다시 잰다.
  useOverlayClearance(
    bannerRef,
    visible && !pageInline && !(state.warmingUp === true && state.status === "degraded") && statusSlot === null,
    `${state.status}:${state.warmingUp === true}:${compact}:${floatingCollapsed}`,
  );

  useEffect(() => {
    if (!state.recoveredAt) return;
    setDismissed(false);
    setRecoveryVisible(true);
    const remaining = Math.max(0, 8_000 - (Date.now() - state.recoveredAt));
    const timer = globalThis.setTimeout(() => setRecoveryVisible(false), remaining);
    return () => globalThis.clearTimeout(timer);
  }, [state.recoveredAt]);

  const unavailable = useMemo(
    () => unavailableLabels(state.report?.capabilities),
    [state.report?.capabilities],
  );
  if (!visible) return null;
  if (state.warmingUp === true && state.status === "degraded") {
    if (cloudAnchor) {
      return (
        <ServiceStatusCloud
          anchor={cloudAnchor}
          tone="warming"
          label={bt("온라인 기능 연결 중", "Connecting online features")}
          title={bt("온라인 기능을 연결하는 중이에요.", "Connecting online features.")}
          description={bt("탐색과 로컬 작업은 지금 바로 할 수 있어요.", "You can browse and work locally right now.")}
        />
      );
    }
    return statusSlot
      ? <ServiceStatusSlotNotice
          slot={statusSlot}
          tone="warming"
          title={bt("온라인 기능을 연결하는 중이에요.", "Connecting online features.")}
          description={bt("탐색과 로컬 작업은 지금 바로 할 수 있어요.", "You can browse and work locally right now.")}
        />
      : <ServiceWarmupNotice immersive={immersive} />;
  }

  const recovered = state.status === "available" && recoveryVisible;
  const hiddenCount = Math.max(0, unavailable.length - DETAIL_LIMIT);
  const detail = unavailable.length > 0
    ? bt(
      `${unavailable.slice(0, DETAIL_LIMIT).map(([ko]) => ko).join(", ")}${hiddenCount ? ` 외 ${hiddenCount}개` : ""}`,
      `${unavailable.slice(0, DETAIL_LIMIT).map(([, en]) => en).join(" · ")}${hiddenCount ? ` and ${hiddenCount} more` : ""}`,
    )
    : null;
  const title = recovered
    ? bt("온라인 기능이 다시 연결됐어요.", "Online features are back.")
    : detail
      ? bt("일부 온라인 기능을 잠시 쓸 수 없어요.", "Some online features are temporarily unavailable.")
      : bt("온라인 연결 상태를 다시 확인하고 있어요.", "Rechecking the online connection.");
  // 접힌 떠 있는 알림은 제목이 유일한 정보다. 휴대폰 폭의 좁은 글 칸(단추 두 개 옆)에서도
  // 두 줄 안에 서술어까지 보이도록 짧은 제목을 쓴다(펼치면 위 제목과 설명이 전부 보인다).
  const collapsedTitle = recovered
    ? title
    : detail
      ? bt("일부 온라인 기능이 제한돼요.", "Some features are limited.")
      : bt("온라인 연결을 확인하고 있어요.", "Checking the connection.");
  const description = recovered
    ? bt("대기 중인 저장과 동기화를 순서대로 다시 확인해요.", "Pending saves and sync are being rechecked in order.")
    : detail
      ? bt(
        `지금은 ${detail} 기능이 제한돼요. 탐색과 로컬 편집은 계속할 수 있어요.`,
        `${detail} are limited. Browsing and local editing keep working.`,
      )
      : bt(
        "일부 온라인 요청에 응답이 없어요. 서비스 전체 장애로 확인된 건 아니에요. 탐색과 로컬 편집은 계속할 수 있어요.",
        "Some online requests did not respond. This is not a confirmed full outage, and browsing and local editing keep working.",
      );

  if (cloudAnchor && floating) {
    return (
      <ServiceStatusCloud
        anchor={cloudAnchor}
        tone={recovered ? "recovered" : "degraded"}
        label={collapsedTitle}
        title={title}
        description={description}
        checking={state.checking}
        onRefresh={recovered ? undefined : requestServiceCapabilityRefresh}
      />
    );
  }

  if (statusSlot) {
    return (
      <ServiceStatusSlotNotice
        slot={statusSlot}
        tone={recovered ? "recovered" : "degraded"}
        title={title}
        description={description}
        checking={state.checking}
        onRefresh={recovered ? undefined : requestServiceCapabilityRefresh}
      />
    );
  }

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-service-degraded-banner={recovered ? "recovered" : "degraded"}
      data-service-status-placement={pageInline ? "page-inline" : undefined}
      className={cn(
        // 떠 있는 면: 불투명 면 + 선 하나 + 그림자 하나. 경고는 아이콘 색이 맡는다.
        "border border-line px-3 py-2.5 text-sm shadow-[var(--elevation-2)]",
        recovered ? "bg-panel text-good" : "bg-panel text-fg",
        pageInline
          ? "mx-auto my-2 w-[calc(100%_-_2rem)] max-w-[var(--site-content-max,82.5rem)] rounded-lg"
          : immersive
          ? "pointer-events-none fixed left-1/2 bottom-[calc(max(5.5rem,var(--immersive-dock-clearance,0px),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem))+env(safe-area-inset-bottom))] z-[90] w-[min(46rem,calc(100vw-1rem))] -translate-x-1/2 rounded-lg border bg-panel md:left-4 md:bottom-4 md:w-auto md:max-w-[34rem] md:translate-x-0"
          : "fixed bottom-[calc(var(--site-bottom-tabs-height,0px)+0.75rem)] left-3 z-[65] max-w-[min(34rem,calc(100vw-4.5rem))] rounded-lg md:bottom-4 md:left-4",
      )}
    >
      <div className={cn("mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-3 gap-y-2",
        immersive && "max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:items-start") }>
        {recovered
          ? <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
          : <AlertTriangle className="size-5 shrink-0 text-warn" aria-hidden="true" />}
        <div className="min-w-0 flex-1 break-keep [word-break:keep-all] sm:min-w-[12rem]">
          {/* 접힌 한 줄에서는 짧은 제목을 두 줄까지만 — 다른 언어의 긴 번역도 단추 높이를 넘지 않게(펼치면 전부 보인다). */}
          <p className={cn("font-bold", floatingCollapsed && "line-clamp-2")}>{floatingCollapsed ? collapsedTitle : title}</p>
          <p hidden={compact || floatingCollapsed} className={cn("mt-0.5 text-xs leading-relaxed text-fg-2", pageInline && collapsed && "max-sm:hidden")}>{description}</p>
        </div>
        <button
          type="button"
          aria-label={collapsed
            ? bt("서비스 상태 알림 펼치기", "Expand the service status notice")
            : bt("서비스 상태 알림 접기", "Collapse the service status notice")}
          aria-expanded={!collapsed}
          onClick={() => setDetailsExpanded((expanded) => !expanded)}
          className={cn("grid size-11 shrink-0 place-items-center rounded-md border border-line text-fg-2 hover:bg-raised hover:text-fg", pageInline && "sm:hidden", immersive && "pointer-events-auto")}
        >
          {collapsed ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={bt("알림 닫기", "Dismiss notice")}
          className={cn("grid size-11 shrink-0 place-items-center rounded-md border border-line text-fg-2 hover:bg-raised hover:text-fg", !floating && "sm:order-last", !immersive && "max-sm:ml-auto", immersive && "max-sm:justify-self-end pointer-events-auto")}
        >
          <X size={16} aria-hidden="true" />
        </button>
        {!recovered ? (
          <div hidden={floatingCollapsed} className={cn("ml-auto flex shrink-0 items-center gap-2 max-sm:ml-0 max-sm:grid max-sm:w-full max-sm:grid-cols-2",
            // 떠 있는 알림을 펼치면 조작은 제목 줄(펼치기·닫기) 아래 한 줄로 내린다.
            floating && "sm:w-full sm:justify-end",
            immersive && "pointer-events-auto max-sm:col-span-2") }>
            <button
              type="button"
              onClick={requestServiceCapabilityRefresh}
              disabled={state.checking}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line px-3 text-xs font-bold text-fg transition-[background-color,border-color,color] duration-150 enabled:hover:bg-raised motion-reduce:transition-none disabled:opacity-50 max-sm:justify-center"
            >
              <RefreshCw
                className={cn("size-3.5", state.checking && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              {state.checking ? bt("확인 중", "Checking") : bt("다시 확인", "Check again")}
            </button>
            <Link
              href="/status"
              // 상태 알림은 화면의 주 행동과 다투지 않도록 채움이 아닌 테두리형 단추만 쓴다.
              className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-xs font-bold text-fg transition-[background-color,color] duration-150 hover:bg-raised motion-reduce:transition-none max-sm:justify-center"
            >
              {bt("상태 자세히", "Status details")}
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 알림 열(왼쪽 아래)의 맨 아래 칸. 넓은 화면은 왼쪽 아래 모서리에, 태블릿 폭(640~767px)은 하단 탭 위 기준선에 놓고
 * 오른쪽 조작 열(⚙·음성 안내·맨 위로)을 비켜 폭을 줄인다.
 * 좁은 모바일 화면(<640px)에서는 `/studio/new`의 하단 "바로 그리기" 강조 버튼과 하단 탭바를 절대 가리지 않도록
 * 상단 헤더 아래 우측 안전 영역으로 옮기고 하단 점유 높이(useOverlayClearance)를 올리지 않는다.
 * 칩은 모든 폭에서 한 줄로 유지한다 — 두 번째 문장까지 보이면 칩이 두 줄·넓어져
 * 첫 화면 본문 카드를 덮는 면적이 커지기 때문이다(보조 설명은 화면 읽기 전용으로 남긴다).
 */
const WARMUP_CHIP_CLASS = cn(
  "pointer-events-none fixed left-4 z-[90] flex w-max items-center gap-2.5 border border-line bg-panel text-sm text-fg-2 shadow-md",
  "bottom-[calc(max(1rem,var(--immersive-dock-clearance,0px),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem))+env(safe-area-inset-bottom))] max-w-[min(24rem,calc(100vw-2rem))] rounded-2xl px-4 py-2",
  "max-md:bottom-[max(var(--site-float-base),calc(var(--immersive-dock-clearance,0px)+env(safe-area-inset-bottom)),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem+env(safe-area-inset-bottom)))] max-md:left-3 max-md:max-w-[calc(100vw-0.75rem-max(0.75rem,var(--site-float-column)))] max-md:rounded-[1.25rem] max-md:px-3",
  "max-sm:top-[calc(max(var(--site-header-height,3.75rem),var(--layout-workspace-topbar,4rem))+0.25rem+env(safe-area-inset-top))] max-sm:right-2 max-sm:bottom-auto max-sm:left-auto max-sm:max-w-[min(11rem,calc(100vw-12.5rem))] max-sm:gap-1.5 max-sm:rounded-full max-sm:px-2 max-sm:py-1 max-sm:text-[11px] max-sm:leading-4 max-sm:tracking-tight",
);

/**
 * 연결 준비 중임을 알리는 안내.
 * 일반 페이지는 본문 위 일반 문서 흐름(page-inline)에 컴팩트한 상태 점과 한 줄 안내를 배치해
 * `/studio` 등 자체 상단바 우상단 인증 버튼과의 겹침·포인터 가로채기를 원천 차단한다.
 * 몰입 화면에서는 640px 미만 모바일에서 상단 헤더 아래 우측에, 640px 이상에서는 좌하단 한 줄 칩으로 유지한다.
 */
function ServiceWarmupNotice({ immersive }: { readonly immersive: boolean }) {
  const bt = useBilingual(COPY_SCOPE);
  const chipRef = useRef<HTMLDivElement>(null);
  const narrowViewport = useMediaQuery("(max-width: 639px)");
  // 640px 미만에서는 상단 헤더 아래에 놓이므로 하단 플로팅 스택 여백을 밀어 올리지 않는다.
  useOverlayClearance(chipRef, immersive && !narrowViewport);
  return (
    <div
      ref={chipRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-service-degraded-banner="warming"
      data-service-status-placement={immersive ? "floating" : "page-inline"}
      data-service-status-dot={immersive ? undefined : "true"}
      className={immersive ? WARMUP_CHIP_CLASS : "mx-auto flex w-full max-w-[var(--site-content-max,82.5rem)] min-w-0 items-center justify-end gap-1.5 px-[var(--site-page-gutter,1rem)] pt-1.5 text-xs text-fg-2"}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-fg-3/70"
      />
      <span className="min-w-0 break-keep [word-break:keep-all] max-sm:truncate">
        <strong className="font-normal text-fg-2">{bt("온라인 기능을 연결하는 중이에요.", "Connecting online features.")}</strong>{" "}
        <span className="sr-only">{bt("탐색과 로컬 작업은 지금 바로 할 수 있어요.", "You can browse and work locally right now.")}</span>
      </span>
    </div>
  );
}

/**
 * 모달이 내준 상태 자리에 들어가는 한 줄 칩. 떠 있는 배너와 같은 상태·문구를 쓰되
 * 설명은 화면 읽기용(sr-only)과 툴팁으로만 두고, 다시 확인 버튼 하나만 남긴다.
 */
interface ServiceStatusNoticeProps {
  readonly tone: "degraded" | "recovered" | "warming";
  readonly title: string;
  readonly description: string;
  readonly checking?: boolean;
  readonly onRefresh?: () => void;
}

/** 모달에는 한 줄 칩, 편집기에는 같은 상태 버튼의 요약과 펼쳐 보는 상세를 제공한다. */
function ServiceStatusSlotNotice({ slot, ...notice }: ServiceStatusNoticeProps & { readonly slot: ServiceStatusSlot }) {
  const bt = useBilingual(COPY_SCOPE);
  const compactWarmup = slot.kind === "editor" && notice.tone === "warming" && slot.summary.dataset.studioDrawingSaveSummary === "true";
  const editorSummary = slot.kind === "editor" && !compactWarmup ? slot.summary : null;
  useLayoutEffect(() => (editorSummary ? registerEditorSummaryNotice(editorSummary, "service-status") : undefined), [editorSummary]);
  useLayoutEffect(() => {
    if (slot.kind !== "modal" || !slot.element.classList.contains("space-status-slot")) return undefined;
    const hud = slot.element.closest<HTMLElement>(".space-hud");
    if (!hud) return undefined;
    hud.dataset.statusSlotActive = "true";
    return () => {
      delete hud.dataset.statusSlotActive;
    };
  }, [slot]);
  if (slot.kind === "modal") return createPortal(<ServiceStatusSlotChip {...notice} />, slot.element);
  const label = notice.tone === "warming"
    ? bt("온라인 연결 확인 중", "Checking online connection")
    : notice.tone === "recovered"
      ? bt("온라인 기능 복구", "Online features restored")
      : bt("온라인 기능 확인 필요", "Check online features");
  return <>
    {!compactWarmup && createPortal(
      <span role="status" aria-live="polite" aria-atomic="true" title={notice.title}
        data-service-status-placement="editor-summary" data-service-degraded-banner={notice.tone}
        className="inline-flex min-w-0 items-center gap-1.5 text-xs text-fg-2">
        {notice.tone === "warming" ? (
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
        ) : notice.tone === "recovered" ? (
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{label}</span>
        <span className="sr-only">{notice.title}</span>
      </span>, slot.summary,
    )}
    {createPortal(
      <section aria-label={bt("온라인 연결 상태", "Online connection status")}
        data-service-status-placement="editor-details" className="mt-3 rounded-lg border border-line bg-panel/60 p-2.5 text-xs">
        <p className="font-semibold text-fg">{notice.title}</p>
        <p className="mt-1 leading-relaxed text-fg-2">{notice.description}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {notice.onRefresh ? <button type="button" onClick={notice.onRefresh} disabled={notice.checking}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-line px-3 font-semibold disabled:opacity-50">
            <RefreshCw className={cn("size-3.5", notice.checking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            {notice.checking ? bt("확인 중", "Checking") : bt("다시 확인", "Check again")}
          </button> : null}
          <Link href="/status" className="inline-flex min-h-12 items-center rounded-lg border border-line px-3 font-semibold">
            {bt("상태 자세히", "Status details")}
          </Link>
        </div>
      </section>, slot.element,
    )}
  </>;
}

function ServiceStatusSlotChip({
  tone,
  title,
  description,
  checking = false,
  onRefresh,
}: ServiceStatusNoticeProps): ReactElement {
  const bt = useBilingual(COPY_SCOPE);
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-service-degraded-banner={tone}
      data-service-status-placement="modal-slot"
      data-service-status-dot={tone === "warming" ? "true" : undefined}
      title={description}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border py-0.5 pl-2 pr-0.5 text-xs font-semibold",
        tone === "recovered" && "border-good/35 bg-good/10 text-good",
        tone === "degraded" && "border-warn/40 bg-warn/10 text-fg",
        tone === "warming" && "border-line bg-panel/90 text-fg-2",
        !onRefresh && "pr-2",
      )}
    >
      {tone === "recovered" ? (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
      ) : tone === "warming" ? (
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
      ) : (
        <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
      )}
      <span className="min-w-0 truncate">{title}</span>
      <span className="sr-only">{description}</span>
      {onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          disabled={checking}
          aria-label={checking ? bt("확인 중", "Checking") : bt("다시 확인", "Check again")}
          title={checking ? bt("확인 중", "Checking") : bt("다시 확인", "Check again")}
          className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-warn/15 disabled:opacity-50 pointer-coarse:size-11"
        >
          <RefreshCw
            className={cn("size-3.5", checking && "animate-spin motion-reduce:animate-none")}
            aria-hidden="true"
          />
        </button>
      ) : null}
    </div>
  );
}

export default ServiceDegradedBanner;
