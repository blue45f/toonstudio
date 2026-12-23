import { ArrowUp, ChevronDown, ChevronsDownUp, ChevronsUpDown, ListTree, Compass } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import "./engineering-surfaces.css";

import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringLongform", ko, en);

/**
 * 긴 기술 문서(스토리·플레이북·가이드·심화 노트) 공통 읽기 도구.
 * - 핵심 요약, 스크롤 위치를 따라가는 목차, 모두 펼치기/접기, 읽기 진행률, 맨 위로.
 * - 접기 상태는 네이티브 <details>를 그대로 사용한다(키보드·스크린 리더 기본 지원, 재렌더 없음).
 */

const DISCLOSURE_SELECTOR = "details[data-eng-disclosure], details[data-site-disclosure]";

/* ── 핵심 요약 ─────────────────────────────────────────────── */

export function EngineeringKeySummary({
  points,
  meta,
  className,
}: {
  readonly points: readonly string[];
  readonly meta?: ReactNode;
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  return (
    <section
      aria-labelledby="engineering-key-summary-title"
      className={cx(
        "grid gap-1",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="engineering-key-summary-title" className="flex items-center gap-2 text-sm font-bold text-fg">
          <Compass size={16} className="text-accent" aria-hidden="true" />
          {bi("핵심 요약", "Key summary")}
        </h2>
        {meta ? <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-fg-3">{meta}</div> : null}
      </div>
      <ul className="mt-4 grid gap-2.5">
        {points.map((point) => (
          <li key={point} className="flex gap-3 text-sm leading-7 text-fg-2 sm:text-[0.95rem]">
            <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent-2" aria-hidden="true" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EngineeringMetaChip({ children }: { readonly children: ReactNode }) {
  return (
    <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1">
      {children}
    </span>
  );
}

/* ── 접기 블록 ─────────────────────────────────────────────── */

export function EngineeringDisclosure({
  summary,
  children,
  defaultOpen = false,
  className,
  bodyClassName,
  onToggle,
}: {
  readonly summary: ReactNode;
  readonly children: ReactNode;
  readonly defaultOpen?: boolean;
  readonly className?: string;
  readonly bodyClassName?: string;
  /** 열림·닫힘이 바뀔 때(사용자가 누르거나 "모두 펼치기"·주소 앵커가 열 때도) 호출된다. 큰 본문을 처음 열 때 그리는 곳에서 쓴다. */
  readonly onToggle?: (open: boolean) => void;
}) {
  return (
    <details
      data-eng-disclosure=""
      open={defaultOpen || undefined}
      onToggle={onToggle ? (event) => onToggle(event.currentTarget.open) : undefined}
      className={cx("group/disclosure rounded-3xl border border-line/70 bg-card/45 open:bg-card/70", className)}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-3xl px-5 py-3 text-sm font-bold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">{summary}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-accent">
          <span className="group-open/disclosure:hidden">{bi("펼치기", "Expand")}</span>
          <span className="hidden group-open/disclosure:inline">{bi("접기", "Collapse")}</span>
          <ChevronDown size={16} className="transition-transform group-open/disclosure:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </summary>
      <div className={cx("border-t border-line/70 p-5", bodyClassName)}>{children}</div>
    </details>
  );
}

function setAllDisclosures(root: HTMLElement | null, open: boolean): void {
  root?.querySelectorAll<HTMLDetailsElement>(DISCLOSURE_SELECTOR).forEach((element) => {
    element.open = open;
  });
}

/* ── 스크롤 추적 ───────────────────────────────────────────── */

/** 화면 위쪽 20~40% 띠에 걸친 첫 섹션을 현재 위치로 본다. 섹션 사이 빈 곳에서는 직전 값을 유지한다. */
function useScrollSpy(idsKey: string): string | null {
  const [active, setActive] = useState<string | null>(() => idsKey.split("|")[0] || null);
  useEffect(() => {
    const ids = idsKey.split("|").filter(Boolean);
    if (typeof IntersectionObserver === "undefined" || ids.length === 0) return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      }
      const first = ids.find((id) => visible.has(id));
      if (first) setActive(first);
    }, { rootMargin: "-20% 0px -60% 0px" });
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [idsKey]);
  return active;
}

/** 본문 영역 기준 읽기 진행률(0~100, 정수). 스크롤마다 한 프레임에 한 번만 계산한다. */
function useReadingProgress(bodyId: string): number {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = (): void => {
      frame = 0;
      const body = document.getElementById(bodyId);
      if (!body) return;
      const rect = body.getBoundingClientRect();
      const travel = rect.height - window.innerHeight * 0.6;
      const value = travel <= 0 ? 100 : Math.round(Math.min(1, Math.max(0, -rect.top / travel)) * 100);
      setProgress((current) => (current === value ? current : value));
    };
    const schedule = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [bodyId]);
  return progress;
}

/* ── 목차 ──────────────────────────────────────────────────── */

export interface EngineeringTocItem {
  readonly id: string;
  readonly label: string;
  readonly marker?: string;
}

export interface EngineeringTocGroup {
  readonly id: string;
  readonly label?: string;
  readonly items: readonly EngineeringTocItem[];
}

function scrollToTop(): void {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  // 전역 맨 위로 버튼과 같이 본문 시작 랜드마크로 포커스를 옮긴다.
  document.getElementById("main-content")?.focus({ preventScroll: true });
}

function TocList({
  groups,
  activeId,
  onNavigate,
}: {
  readonly groups: readonly EngineeringTocGroup[];
  readonly activeId: string | null;
  readonly onNavigate?: () => void;
}) {
  return (
    <div className="grid gap-3">
      {groups.map((group) => (
        <div key={group.id}>
          {group.label ? (
            <p className="px-3 pb-1 pt-1 font-display text-xs font-bold tracking-[0.025em] text-fg-3">{group.label}</p>
          ) : null}
          <ol className="grid gap-0.5">
            {group.items.map((item) => {
              const active = item.id === activeId;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={onNavigate}
                    aria-current={active ? "location" : undefined}
                    className={cx(
                      "flex min-h-11 items-start gap-2.5 rounded-xl border-l-2 px-3 py-2.5 text-xs leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      active
                        ? "border-accent bg-accent-soft/40 font-bold text-fg"
                        : "border-transparent text-fg-3 hover:bg-raised hover:text-fg",
                    )}
                  >
                    {item.marker ? <span className="mt-px shrink-0 font-display font-bold tabular-nums text-accent">{item.marker}</span> : null}
                    <span className="min-w-0">{item.label}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function CollapseControls({ bodyId, className }: { readonly bodyId: string; readonly className?: string }) {
  const buttonClass = "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
  return (
    <div className={cx("flex gap-2", className)}>
      <button type="button" className={buttonClass} onClick={() => setAllDisclosures(document.getElementById(bodyId), true)}>
        <ChevronsUpDown size={14} aria-hidden="true" />
        {bi("모두 펼치기", "Expand all")}
      </button>
      <button type="button" className={buttonClass} onClick={() => setAllDisclosures(document.getElementById(bodyId), false)}>
        <ChevronsDownUp size={14} aria-hidden="true" />
        {bi("모두 접기", "Collapse all")}
      </button>
    </div>
  );
}

function ProgressBar({ value, label }: { readonly value: number; readonly label: string }) {
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-line/70"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      <span
        className="block h-full rounded-full bg-accent"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

/**
 * 긴 문서 배치: 본문 위에 붙어 따라오는 차례 한 줄. 누르면 목차·모두 펼치기·맨 위로가 열린다.
 * 목차 항목 id는 본문 요소의 id와 같아야 한다.
 */
export function EngineeringLongformLayout({
  groups,
  bodyId,
  tocLabel,
  children,
  collapsible = true,
}: {
  readonly groups: readonly EngineeringTocGroup[];
  readonly bodyId: string;
  readonly tocLabel: string;
  readonly children: ReactNode;
  readonly collapsible?: boolean;
}) {
  useBilingualI18nRevision();
  const ids = groups.flatMap((group) => group.items.map((item) => item.id));
  const activeId = useScrollSpy(ids.join("|"));
  const progress = useReadingProgress(bodyId);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const activeLabel = groups.flatMap((group) => group.items).find((item) => item.id === activeId)?.label ?? "";
  const progressLabel = formatI18nTemplate(String(bi("읽기 진행 {value0}%", "{value0}% read")), { value0: progress });
  const reading = progress > 0 && progress < 100 && activeLabel !== "";
  const closeMenu = (): void => menuRef.current?.removeAttribute("open");

  return (
    <div className="mt-8 grid gap-4">
      <details
        ref={menuRef}
        className="group/toc sticky top-[calc(var(--site-header-height,4rem)+0.5rem)] z-30 rounded-2xl border border-line bg-panel shadow-sm print:hidden"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <ListTree size={18} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-fg">
            {reading ? <><span className="sr-only">{bi("차례", "Contents")} · </span>{activeLabel}</> : bi("차례", "Contents")}
          </span>
          <ChevronDown size={18} className="shrink-0 text-accent transition-transform group-open/toc:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <nav aria-label={tocLabel} className="grid max-h-[60dvh] gap-3 overflow-y-auto overscroll-contain border-t border-line p-3">
          <TocList groups={groups} activeId={activeId} onNavigate={closeMenu} />
          {collapsible ? <CollapseControls bodyId={bodyId} /> : null}
          <button
            type="button"
            onClick={() => { closeMenu(); scrollToTop(); }}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold text-fg-3 transition-colors hover:bg-raised hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowUp size={14} aria-hidden="true" />
            {bi("맨 위로", "Back to top")}
          </button>
        </nav>
        <div className="px-4 pb-2"><ProgressBar value={progress} label={progressLabel} /></div>
      </details>

      <div id={bodyId} className="min-w-0">
        {children}
      </div>
    </div>
  );
}
