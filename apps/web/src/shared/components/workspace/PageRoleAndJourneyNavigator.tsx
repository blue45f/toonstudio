import {
  ArrowRight, Brush, CalendarDays, ChevronDown, Compass, FolderOpen, House, MessagesSquare, Search, Store,
} from "lucide-react";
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
import { journeyTonePigment } from "./page-role-journey-shell-lite";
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

/** 단일 5단계 제작 여정 바로가기와 이 화면에서 이어갈 일을 보여 준다. */
export function PageRoleAndJourneyNavigator({
  pathname,
  context = {},
  compact = false,
  defaultCollapsed,
  homeHref,
  taskHint,
}: PageRoleAndJourneyNavigatorProps) {
  const bt = useBilingual("PageRoleAndJourneyNavigator");
  const shortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.platform)
    ? "⌘⇧K" : "Ctrl+Shift+K";
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const entry = resolvePageRoleJourney(pathname);
  const { search } = useLocation();
  const campus = useCampus();
  const taskRoute = workspaceTaskRoute(pathname, search);
  const locationName = taskRoute
    ? (isKo ? taskRoute.titleKo : taskRoute.titleEn)
    : campus?.binding.surface === "room"
      ? campus.district.label[isKo ? "ko" : "en"]
      : isKo ? entry.pageLabelKo : entry.pageLabelEn;
  const stageBadge = isKo ? entry.stageBadgeKo : entry.stageBadgeEn;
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
    const onPointerDown = (event: PointerEvent) => {
      if (guide.open && event.target instanceof Node && !guide.contains(event.target)) guide.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || !guide.open) return;
      guide.open = false;
      guide.querySelector("summary")?.focus();
      event.stopPropagation();
    };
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
      if (event.isComposing || event.repeat || event.defaultPrevented) return;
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
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && isK) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, []);

  const body = (
    <>
      <ol
        aria-label={bt("주요 공간", "Workspace destinations")}
        data-journey-stage-list="true"
        className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 snap-x"
      >
        {CREATOR_JOURNEY_STAGES.map((stage) => {
          const isCurrent = stage.stageNumber === entry.stageNumber;
          const stageState = isCurrent
            ? "current"
            : stage.stageNumber < entry.stageNumber
              ? "completed"
              : "upcoming";
          const Icon = DESTINATION_ICONS[stage.stageId];
          const isHomeOverride = stage.stageId === "start" && Boolean(homeHref);
          const stageHref = isHomeOverride && homeHref
            ? homeHref
            : workspaceNavigationHref(stage.primaryHref, context);
          const stageLabel = isHomeOverride
            ? bt("작업 홈", "Work home")
            : isKo ? stage.shortLabelKo : stage.shortLabelEn;
          const stageSub = isKo ? stage.subtitleKo : stage.subtitleEn;

          return (
            <li key={stage.stageId} className="shrink-0 snap-start">
              <Link
                href={stageHref}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={stageLabel}
                data-journey-stage={stage.stageNumber}
                data-accent-tone={stage.accentTone}
                data-stage-state={stageState}
                title={stageSub}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
                  accentToneChipClasses(stage.accentTone, isCurrent),
                )}
              >
                <span aria-hidden="true" data-area-icon={stage.stageId} className="grid size-6 shrink-0 place-items-center"
                  style={{ color: journeyTonePigment(stage.accentTone) }}>
                  <Icon size={19} strokeWidth={isCurrent ? 2.25 : 1.8} />
                </span>
                <span className="min-w-0">
                  <span className={cx("block text-xs font-semibold leading-tight text-fg", isCurrent && "underline decoration-2 underline-offset-4")}>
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
          aria-keyshortcuts="Meta+Shift+K Control+Shift+K"
          title={bt(`소재 검색 열기 (${shortcut})`, `Find assets (${shortcut})`)}
          className={cx(
            "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]",
            accentToneChipClasses("market", paletteOpen),
          )}
        >
          <Search size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-fg-2" />
          <span>
            {bt("소재 검색", "Assets")}
            <kbd aria-hidden="true" className="hidden font-sans pointer-fine:inline"> ({shortcut})</kbd>
          </span>
        </button>
      </div>

      <nav
        aria-label={bt("이어서 할 일", "Related actions")}
        className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5"
      >
        <span className="text-xs font-semibold text-fg-2">{bt("이어서 할 일", "Related actions")}</span>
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
          <span data-journey-location="true" className="min-w-0 truncate font-semibold text-fg md:sr-only [word-break:keep-all]">
            {locationName}
          </span>
          <Compass aria-hidden="true" size={16} className="shrink-0" />
          <span className="sr-only md:not-sr-only md:text-xs md:font-semibold md:text-fg-2">
            {bt("작업실 바로가기", "Workspace shortcuts")}
          </span>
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
      aria-label={bt("작업실 바로가기", "Workspace shortcuts")}
      className={cx(
        "mb-3 rounded-xl border border-line bg-panel text-fg",
        compact ? "p-2.5 sm:p-3" : "p-3 sm:p-3.5",
      )}
    >
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
        <span>{locationName}</span>
        <span className="text-xs font-medium text-fg-2">{stageBadge}</span>
      </p>
      {body}
      {palette}
    </section>
  );
}

const DESTINATION_ICONS = {
  start: House,
  create: FolderOpen,
  draw: Brush,
  collaborate: CalendarDays,
  "discover-market": Store,
  "support-account": MessagesSquare,
} as const;

export default PageRoleAndJourneyNavigator;
