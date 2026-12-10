import { ArrowLeft, ArrowRight, Check, ChevronDown, Search } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { cx } from "@/shared/lib/cx";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useUi } from "@/shared/lib/ui-store";
import Link from "@/shared/navigation/router-link";

import { useCampus } from "../spatial-campus/campus-context";
import {
  CREATOR_JOURNEY_STAGES,
  accentToneChipClasses,
  resolvePageRoleJourney,
} from "./page-role-journey-map";
import { journeyTonePigment, type PageJourneyAccentTone } from "./page-role-journey-shell-lite";
import {
  workspaceNavigationHref,
  type WorkspaceNavigationContext,
} from "./workspace-navigation-model";
import { workspaceTaskRoute } from "./workspace-task-route";

const GlobalAssetSearchPalette = lazyRetry(
  () =>
    import("./GlobalAssetSearchPalette").then((module) => ({
      default: module.GlobalAssetSearchPalette,
    })),
  "GlobalAssetSearchPalette",
);

interface PageRoleAndJourneyNavigatorProps {
  readonly pathname: string;
  readonly context?: WorkspaceNavigationContext;
  readonly compact?: boolean;
  readonly defaultCollapsed?: boolean;
  readonly homeHref?: string;
  readonly taskHint?: string;
}

function readNarrowOrTabletViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(max-width: 1279px)").matches;
}

/**
 * 작업공간 위치 줄: 좁은 화면에서는 머리 경로 대신 위치 이름 하나를, 넓은 화면에서는 5칸 진행 띠만 보이고
 * 펼치면 5단계 지도·다음 동선·소재 검색(⌘⇧K)이 떠서 열린다. WorkspaceTaskFrame에 지연 연결된다.
 */
export function PageRoleAndJourneyNavigator({
  pathname,
  context = {},
  compact = false,
  defaultCollapsed,
  homeHref,
  taskHint,
}: PageRoleAndJourneyNavigatorProps) {
  const bt = useBilingual("PageRoleAndJourneyNavigator");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const entry = resolvePageRoleJourney(pathname);
  const { search } = useLocation();
  const campus = useCampus();
  // 위치 이름은 머리 경로(AppShell: 작업 경로표 → 캠퍼스 방)와 같은 순서로 고른 한 이름이다.
  const taskRoute = workspaceTaskRoute(pathname, search);
  const locationName = taskRoute
    ? (isKo ? taskRoute.titleKo : taskRoute.titleEn)
    : campus?.binding.surface === "room"
      ? campus.district.label[isKo ? "ko" : "en"]
      : isKo ? entry.pageLabelKo : entry.pageLabelEn;
  const guideRef = useRef<HTMLDetailsElement>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [narrowOrTablet, setNarrowOrTablet] = useState<boolean>(readNarrowOrTabletViewport);

  useEffect(() => {
    if (defaultCollapsed !== undefined) return undefined;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const media = window.matchMedia("(max-width: 1279px)");
    const sync = () => setNarrowOrTablet(media.matches);
    sync();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", sync);
      return () => media.removeEventListener("change", sync);
    }
    return undefined;
  }, [defaultCollapsed]);

  const collapsedMode = defaultCollapsed ?? narrowOrTablet;

  useEffect(() => {
    const guide = guideRef.current;
    if (!guide || typeof document === "undefined") return undefined;
    // 떠서 열리는 공간 안내는 바깥을 누르면 닫힌다.
    const onPointerDown = (event: PointerEvent) => {
      if (guide.open && event.target instanceof Node && !guide.contains(event.target)) guide.open = false;
    };
    // Esc는 펼친 면 안 어디에 초점이 있든 닫고 여는 단추로 초점을 돌려준다.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || !guide.open) return;
      guide.open = false;
      guide.querySelector("summary")?.focus();
      event.stopPropagation();
    };
    // 펼칠 때: 면은 작업 영역 오른쪽 끝 안에서만 넓어지고, 목록이 가로로 넘치는 폭에서는 지금 단계가 보이게 맞춘다.
    const onOpen = () => {
      if (!guide.open) return;
      const area = guide.closest<HTMLElement>(".workspace-task-content") ?? document.documentElement;
      const room = area.getBoundingClientRect().left + area.clientWidth - guide.getBoundingClientRect().left - 12;
      guide.style.setProperty("--journey-panel-room", `${Math.max(0, Math.floor(room))}px`);
      const list = guide.querySelector<HTMLElement>("[data-journey-stage-list]");
      const current = list?.querySelector<HTMLElement>('[aria-current="step"]');
      if (!list || !current || list.scrollWidth <= list.clientWidth) return;
      const listBox = list.getBoundingClientRect();
      const currentBox = current.getBoundingClientRect();
      list.scrollLeft += currentBox.left - listBox.left - (listBox.width - currentBox.width) / 2;
    };
    document.addEventListener("pointerdown", onPointerDown);
    guide.addEventListener("keydown", onKeyDown);
    guide.addEventListener("toggle", onOpen);
    window.addEventListener("resize", onOpen);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      guide.removeEventListener("keydown", onKeyDown);
      guide.removeEventListener("toggle", onOpen);
      window.removeEventListener("resize", onOpen);
    };
  }, [collapsedMode, pathname]);

  const openPalette = useCallback(() => {
    if (useUi.getState().commandPaletteOpen) {
      useUi.getState().setCommandPaletteOpen(false);
    }
    setPaletteOpen(true);
  }, []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  useEffect(() => {
    const handleGlobalShortcut = (event: KeyboardEvent) => {
      const isK = event.key.toLowerCase() === "k";
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && isK) {
        event.preventDefault();
        setPaletteOpen((prev) => {
          const next = !prev;
          if (next && useUi.getState().commandPaletteOpen) {
            useUi.getState().setCommandPaletteOpen(false);
          }
          return next;
        });
        return;
      }
      // 전역 CommandPaletteHost(⌘K)가 열릴 때 소재 검색 팔레트가 겹쳐 남지 않도록 즉시 닫는다.
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && isK) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, []);

  const body = (
    <>
      {/* 넓은 화면의 5칸 격자는 workspace-task-frame.css가 맡는다(공통 여정 규칙의 display:flex가 유틸리티 층을 이기기 때문). */}
      <ol
        aria-label={bt("5단계 창작 여정", "5-stage creation journey")}
        data-journey-stage-list="true"
        className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 snap-x"
      >
        {CREATOR_JOURNEY_STAGES.map((stage) => {
          const isCurrent = stage.stageNumber === entry.stageNumber;
          const isCompleted = stage.stageNumber < entry.stageNumber;
          const state = isCurrent ? "current" : isCompleted ? "completed" : "upcoming";
          const stageHref = workspaceNavigationHref(stage.primaryHref, context);
          const stageLabel = isKo ? stage.shortLabelKo : stage.shortLabelEn;
          const stageSub = isKo ? stage.subtitleKo : stage.subtitleEn;

          return (
            <li key={stage.stageId} className="shrink-0 snap-start">
              <Link
                href={stageHref}
                aria-current={isCurrent ? "step" : undefined}
                data-journey-stage={stage.stageNumber}
                data-accent-tone={stage.accentTone}
                data-stage-state={state}
                title={stageSub}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                  accentToneChipClasses(stage.accentTone, isCurrent),
                )}
              >
                <JourneyStageGlyph tone={stage.accentTone} state={state} />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold leading-tight text-fg">
                    {stageLabel}
                  </span>
                  {!compact ? (
                    <span className="mt-0.5 hidden truncate text-xs leading-tight text-fg-2 xl:block">
                      {stageSub}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
        <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {taskHint ?? (isKo ? entry.roleHeadlineKo : entry.roleHeadlineEn)}
        </p>
        <button
          type="button"
          data-testid="journey-asset-search-launcher"
          data-accent-tone="market"
          aria-haspopup="dialog"
          aria-expanded={paletteOpen}
          onClick={openPalette}
          title={bt("어느 화면에서든 ⌘⇧K로 통합 소재 검색 열기", "Open unified asset search anywhere with ⌘⇧K")}
          className={cx(
            "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
            accentToneChipClasses("market", paletteOpen),
          )}
        >
          <Search size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-fg-2" />
          <span>
            {bt("소재 검색", "Assets")}
            <span className="hidden pointer-fine:inline"> (⌘⇧K)</span>
          </span>
        </button>
        {homeHref ? (
          <Link
            href={homeHref}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg transition-[border-color,background-color,color] duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{bt("작업 홈으로", "Back to workspace home")}</span>
          </Link>
        ) : null}
      </div>

      <nav
        aria-label={bt("다음 추천 동선", "Recommended next steps")}
        className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5"
      >
        <span className="text-xs font-semibold text-fg-2">{bt("다음", "Next")}</span>
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {entry.recommendedNextSteps.map((next) => {
            const label = isKo ? next.labelKo : next.labelEn;
            const reason = isKo ? next.reasonKo : next.reasonEn;
            return (
              <li key={next.href} className="shrink-0">
                <Link
                  href={workspaceNavigationHref(next.href, context)}
                  title={reason}
                  data-next-step-href={next.href}
                  data-accent-tone={next.accentTone}
                  className={cx(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                    accentToneChipClasses(next.accentTone, false),
                  )}
                >
                  <span>{label}</span>
                  <span className="sr-only"> — {reason}</span>
                  <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-fg-2" />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );

  const palette = paletteOpen ? (
    <Suspense fallback={null}>
      <GlobalAssetSearchPalette open={paletteOpen} onClose={closePalette} />
    </Suspense>
  ) : null;

  if (collapsedMode) {
    const guide = (
      <details
        ref={guideRef}
        data-role-journey-bar="true"
        data-role-journey-collapsed="true"
        data-journey-stage={entry.stageNumber}
        data-accent-tone={entry.accentTone}
        className="group mb-2.5 rounded-xl border border-line bg-panel text-fg"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-2.5 text-sm text-fg-2 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          {/* 위치 이름은 머리 경로와 같은 이름 하나. 머리 경로가 보이는 넓은 화면에서는 되풀이하지 않는다. */}
          <span data-journey-location="true" className="min-w-0 truncate font-semibold text-fg md:sr-only [word-break:keep-all]">
            {locationName}
          </span>
          <JourneyStageRail stageNumber={entry.stageNumber} />
          <span className="sr-only md:not-sr-only md:text-xs md:font-semibold md:text-fg-2">{bt("공간 안내", "Space guide")}</span>
          <kbd aria-hidden="true" className="hidden font-mono text-xs tabular-nums text-fg-2 pointer-fine:md:inline">⌘⇧K</kbd>
          <ChevronDown
            size={14}
            strokeWidth={1.8}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div data-role-journey-body="true" className="border-t border-line p-3 sm:p-3.5">{body}</div>
      </details>
    );
    return <>{guide}{palette}</>;
  }

  return (
    <section
      data-role-journey-bar="true"
      data-journey-stage={entry.stageNumber}
      data-accent-tone={entry.accentTone}
      aria-label={bt("페이지 역할과 5단계 창작 여정", "Page role and 5-stage creation journey")}
      className={cx(
        "mb-3 rounded-xl border border-line bg-panel text-fg",
        compact ? "p-2.5 sm:p-3" : "p-3 sm:p-3.5",
      )}
    >
      <p className="mb-2 text-sm font-semibold text-fg [word-break:keep-all]">{locationName}</p>
      {body}
      {palette}
    </section>
  );
}

/** 단계 표식: 지난 단계는 체크, 지금 단계는 채운 망점, 다음 단계는 빈 칸. 색과 모양이 함께 다르다. */
function JourneyStageGlyph({ tone, state }: { readonly tone: PageJourneyAccentTone; readonly state: "current" | "completed" | "upcoming" }) {
  const pigment = journeyTonePigment(tone);
  return (
    <span
      aria-hidden="true"
      data-stage-glyph={state}
      className="grid size-6 shrink-0 place-items-center rounded-md border border-line text-fg-2"
      style={state === "upcoming" ? undefined : { borderColor: pigment, color: pigment }}
    >
      {state === "completed" ? (
        <Check size={13} strokeWidth={2.4} />
      ) : (
        <span
          className="block size-2.5 rounded-[3px] border-2 border-current"
          style={state === "current" ? { backgroundColor: pigment } : undefined}
        />
      )}
    </span>
  );
}

/** 접힌 줄의 5칸 진행 띠: 지난·지금 단계는 각자의 안료 색, 남은 단계는 선 색. 그림만이라 읽기 도구에는 숨긴다. */
function JourneyStageRail({ stageNumber }: { readonly stageNumber: number }) {
  return (
    <span aria-hidden="true" data-journey-progress-rail={stageNumber} className="hidden shrink-0 items-center gap-0.5 sm:flex">
      {CREATOR_JOURNEY_STAGES.map((stage) => (
        <span
          key={stage.stageId}
          data-stage-state={stage.stageNumber === stageNumber ? "current" : stage.stageNumber < stageNumber ? "completed" : "upcoming"}
          className={cx("block h-1.5 rounded-xs bg-line", stage.stageNumber === stageNumber ? "w-4" : "w-2")}
          style={stage.stageNumber <= stageNumber ? { backgroundColor: journeyTonePigment(stage.accentTone) } : undefined}
        />
      ))}
    </span>
  );
}

export default PageRoleAndJourneyNavigator;
