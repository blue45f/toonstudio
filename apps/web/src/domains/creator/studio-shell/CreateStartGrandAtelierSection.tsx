import { ArrowRight, ChevronDown, Users } from "lucide-react";
import { Suspense, useId, useState, type ReactNode } from "react";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";

import { BeginnerInstantComicWizard } from "./beginner-quickstart/BeginnerInstantComicWizard";
import { StudioQuickStartBlockedNotice } from "./StudioQuickStartBlockedNotice";
import type { StudioQuickStartId } from "./studio-quick-start-launch";
import { useStudioQuickStartLink } from "./use-studio-quick-start-link";

const LazyAllInOneCreatorSuite = lazyRetry(
  () =>
    import("../presentation-ooxml/StudioPptProDrawingPanel").then((m) => ({
      default: m.StudioPptProDrawingPanel,
    })),
  "StudioPptProDrawingPanel",
);

interface CreateStartGrandAtelierSectionProps {
  readonly storyHref: string;
  readonly compactOnMobile?: boolean;
}

const PRESET_ACTION_CLASS =
  "create-start-format-select ink-arrow min-h-11";

/**
 * 규격 카드 중 설정 없이 바로 여는 카드(가로 스케치)의 행동. 누른 순간에만 작품을 만들고,
 * 저장하지 못하면 이동하지 않고 이유와 "저장 없이 그려 보기"를 알린다. href는 새 탭·스크립트 실패 때의 폴백이다.
 */
function PresetQuickStartAction({ quickStart, href, children }: {
  readonly quickStart: StudioQuickStartId;
  readonly href: string;
  readonly children: ReactNode;
}) {
  const quick = useStudioQuickStartLink(quickStart);
  const noticeId = useId();
  return (
    <>
      <Link
        href={href}
        prefetch={false}
        aria-busy={quick.state === "starting" ? true : undefined}
        aria-describedby={quick.state === "blocked" ? noticeId : undefined}
        onClick={quick.onClick}
        onMouseEnter={quick.warm}
        onFocus={quick.warm}
        onTouchStart={quick.warm}
        className={PRESET_ACTION_CLASS}
      >
        {children}
      </Link>
      {quick.state === "blocked" ? <StudioQuickStartBlockedNotice id={noticeId} className="text-xs leading-5" /> : null}
    </>
  );
}

// 도형의 비율과 실제 생성 주소는 같은 유효 크기를 쓴다. 원고 내용이나 자동 컷 배치를 가정하지 않는다.
function CanvasSizePreview({ width, height, testId, compact = false }: {
  readonly width: number;
  readonly height: number;
  readonly testId?: string;
  readonly compact?: boolean;
}) {
  const scale = Math.min(152 / width, 112 / height);
  const previewWidth = width * scale;
  const previewHeight = height * scale;
  const x = (200 - previewWidth) / 2;
  const y = (144 - previewHeight) / 2;
  return <span className={compact ? "block h-8 w-full min-w-0" : "create-start-size-preview"} aria-hidden="true" data-testid={testId}
    data-create-canvas-width={width} data-create-canvas-height={height}>
    <svg viewBox="0 0 200 144" focusable="false" className={compact ? "block h-full w-full" : undefined}>
      <rect x={x} y={y} width={previewWidth} height={previewHeight} className="create-start-size-paper" />
      <path className="create-start-size-measure"
        d={`M${x} ${y + previewHeight + 8} h${previewWidth} M${x} ${y + previewHeight + 5} v6 M${x + previewWidth} ${y + previewHeight + 5} v6 M${x + previewWidth + 8} ${y} v${previewHeight} M${x + previewWidth + 5} ${y} h6 M${x + previewWidth + 5} ${y + previewHeight} h6`} />
    </svg>
  </span>;
}

const PRO_STUDIO_LANES = [
  { id: "shaper", href: "/studio/assets/characters/new", kind: "character-preview", ko: "3D 캐릭터", en: "3D character" },
  { id: "brush-lab", href: "/studio/assets/brushes/new", kind: "brushes", ko: "브러시 만들기", en: "Make a brush" },
  { id: "collab", href: "/production", kind: "collaborate", ko: "연재 관리", en: "Production" },
] as const;

export function CreateStartGrandAtelierSection({
  storyHref,
}: CreateStartGrandAtelierSectionProps) {
  const bt = useBilingual("CreateStartPage");
  const [customWidth, setCustomWidth] = useState(800);
  const [customHeight, setCustomHeight] = useState(12800);
  const [customDpi, setCustomDpi] = useState<300 | 350>(300);
  const [teamCollab, setTeamCollab] = useState(true);
  const [proToolsOpen, setProToolsOpen] = useState(false);
  const [allInOneSuiteOpen, setAllInOneSuiteOpen] = useState(false);
  const [allInOneSuiteActivated, setAllInOneSuiteActivated] = useState(false);
  const allInOneSuiteId = useId();

  const safeWidth = Math.min(8000, Math.max(320, Number.isFinite(customWidth) ? customWidth : 800));
  const safeHeight = Math.min(40000, Math.max(320, Number.isFinite(customHeight) ? customHeight : 12800));
  const customStudioHref = `/studio/new?lane=blank&width=${safeWidth}&height=${safeHeight}&dpi=${customDpi}${teamCollab ? "&collab=team" : ""}`;

  const presetCards = [
    {
      id: "webtoon-standard",
      href: "/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=300",
      visualSrc: "/brand/atelier-editorial/start-webtoon-vertical.webp",
      title: bt("세로 웹툰", "Vertical webtoon"),
      spec: "800 × 12,800 px",
      caption: bt("세로 스크롤 원고로 시작", "Open a vertical scroll canvas"),
      width: 800, height: 12800,
      cta: bt("이 규격으로 만들기", "Use this format"),
      quickStart: null,
    },
    {
      id: "instatoon-square",
      href: "/studio/new?lane=blank&preset=instatoon-square&width=1080&height=1080&dpi=300",
      visualSrc: "/brand/atelier-editorial/start-cut-storyboard.webp",
      title: bt("4컷 만화", "4-panel comic"),
      spec: "1,080 × 1,080 px",
      caption: bt("정사각 4컷 원고로 시작", "Start a square 4-panel comic"),
      width: 1080, height: 1080,
      cta: bt("4컷 규격으로 만들기", "Use the 4-panel format"),
      quickStart: null,
    },
    {
      id: "story-script",
      href: storyHref,
      visualSrc: "/brand/atelier-editorial/start-story-planning.webp",
      title: bt("이야기", "Story"),
      spec: bt("인물·줄거리", "Characters & plot"),
      caption: bt("등장인물과 줄거리부터 정리", "Outline cast and plot first"),
      width: null, height: null,
      cta: bt("이야기 정리하기", "Outline my story"),
      quickStart: null,
    },
    {
      id: "quick-sketch",
      href: "/studio/new?kind=illustration&template=quick-sketch",
      visualSrc: "/brand/atelier-editorial/start-blank-atelier.webp",
      title: bt("가로 스케치", "Landscape sketch"),
      spec: "1,600 × 1,200 px",
      caption: bt("넓은 가로 도화지 열기", "Open a wide sketching canvas"),
      width: 1600, height: 1200,
      cta: bt("가로 스케치 열기", "Open landscape sketch"),
      quickStart: "draw",
    },
  ] as const;

  return (
    <div className="space-y-6" data-testid="create-grand-atelier">
      <section aria-label={bt("규격 고르기", "Choose a format")} data-testid="create-grand-atelier-presets">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="create-start-formats-heading">{bt("원고 규격", "Canvas formats")}</h2>
          <p className="text-xs text-fg-3 [word-break:keep-all]">{bt("원하는 판형을 고르면 바로 열려요.", "Pick a canvas door to open fast.")}</p>
        </div>
        <div className="create-start-format-grid">
          {presetCards.map((card) => {
            const contents = <>
              <span className="relative block aspect-video w-full overflow-hidden bg-raised" aria-hidden="true">
                <img
                  src={card.visualSrc}
                  alt=""
                  width={1280}
                  height={720}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                {card.width !== null && card.height !== null ? (
                  <span className="pointer-events-none absolute bottom-2 right-2 w-11 rounded-md border border-line bg-panel/95 p-0.5">
                    <CanvasSizePreview width={card.width} height={card.height} compact />
                  </span>
                ) : null}
              </span>
              <span className="create-start-format-copy">
                <strong className="[word-break:keep-all]">{card.title}</strong><ArrowRight size={16} aria-hidden="true" />
                <span className="tabular-nums">{card.spec}</span>
                <span className="col-span-full text-xs text-fg-3 [word-break:keep-all]">{card.caption}</span>
              </span>
              <span className="sr-only">{card.cta}</span>
            </>;
            return <article key={card.id} className="create-start-format-card" data-create-format={card.id}>
              {card.quickStart
                ? <PresetQuickStartAction quickStart={card.quickStart} href={card.href}>{contents}</PresetQuickStartAction>
                : <Link href={card.href} className={PRESET_ACTION_CLASS}>{contents}</Link>}
            </article>;
          })}
        </div>
      </section>

      <BeginnerInstantComicWizard />

      <details open={proToolsOpen} onToggle={(event) => {
        if (event.target === event.currentTarget) setProToolsOpen(event.currentTarget.open);
      }} data-testid="create-pro-tools-disclosure" className="group/pro border-t border-line pt-4">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 [word-break:keep-all]">{bt("규격 직접 정하기 · 전문 도구", "Custom size · pro tools")}</span>
          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open/pro:rotate-180 motion-reduce:transition-none" />
        </summary>
        <section aria-label={bt("전문 도구와 규격 직접 정하기", "Pro tools and custom size")} className="create-start-custom-workspace">
          <div data-testid="create-inline-spec-builder" className="create-start-custom-builder">
            <h2 className="create-start-formats-heading">{bt("규격 직접 정하기", "Set a custom size")}</h2>
            <div className="create-start-custom-layout">
              <div className="create-start-custom-canvas">
                <CanvasSizePreview width={safeWidth} height={safeHeight} testId="create-inline-spec-preview" />
                <output aria-label={bt("만들 원고 규격", "Canvas size to create")} aria-live="polite">{safeWidth} × {safeHeight} px</output>
              </div>
              <div className="create-start-custom-fields">
                <div className="grid min-w-0 grid-cols-2 gap-2.5">
                  <label className="block min-w-0 text-xs font-medium text-fg-2">
                    <span>{bt("폭 (px)", "Width (px)")}</span>
                    <input type="number" min={320} max={8000} step={10} value={customWidth}
                      onChange={(event) => setCustomWidth(Number(event.target.value))}
                      aria-label={bt("캔버스 가로 폭 픽셀", "Canvas width in pixels")}
                      className="mt-1 min-h-12 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
                  </label>
                  <label className="block min-w-0 text-xs font-medium text-fg-2">
                    <span>{bt("세로 높이 (px)", "Height (px)")}</span>
                    <input type="number" min={320} max={40000} step={100} value={customHeight}
                      onChange={(event) => setCustomHeight(Number(event.target.value))}
                      aria-label={bt("캔버스 세로 높이 픽셀", "Canvas height in pixels")}
                      className="mt-1 min-h-12 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
                  </label>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <button type="button" aria-pressed={customDpi === 350}
                    onClick={() => setCustomDpi((prev) => (prev === 300 ? 350 : 300))}
                    className="inline-flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-1 rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    <span>{bt("해상도", "Resolution")}</span><span className="font-semibold tabular-nums">{customDpi} DPI</span>
                  </button>
                  <button type="button" aria-pressed={teamCollab} onClick={() => setTeamCollab((prev) => !prev)}
                    className="inline-flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-1 rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    <span className="inline-flex items-center gap-1.5"><Users size={14} aria-hidden="true" />{bt("팀 공동작업", "Team collaboration")}</span>
                    <span className={teamCollab ? "font-semibold text-fg" : "text-fg-3"}>{teamCollab ? bt("켜짐", "On") : bt("꺼짐", "Off")}</span>
                  </button>
                </div>
              </div>
            </div>
            <Link href={customStudioHref} data-testid="create-inline-spec-submit"
              className="ink-arrow mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              {bt("이 크기로 시작", "Start at this size")}<ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="create-start-pro-tools">
            <div className="create-start-pro-heading">
              <h2 className="create-start-formats-heading">{bt("전문 도구", "Specialist tools")}</h2>
              <Link href="/studio" className="ink-arrow inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                {bt("내 작업 보기", "View my work")}<ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <nav aria-label={bt("전문 작업실", "Specialist studios")} className="create-start-pro-destinations">
              {PRO_STUDIO_LANES.map((lane) => <Link key={lane.id} href={lane.href} className="create-start-destination min-h-11">
                <WorkflowIllustration kind={lane.kind} decorative />
                <span>{bt(lane.ko, lane.en)}</span>
              </Link>)}
            </nav>
          </div>
        </section>
      </details>

      <section
        data-testid="create-allinone-pro-suite-disclosure"
        aria-label={bt("고급 도구 더 보기", "More advanced tools")}
        className="mt-2 border-t border-line pt-4"
      >
        <button
          type="button"
          aria-expanded={allInOneSuiteOpen}
          aria-controls={allInOneSuiteId}
          onClick={() => { setAllInOneSuiteActivated(true); setAllInOneSuiteOpen((prev) => !prev); }}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-2 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span className="text-sm font-semibold text-fg [word-break:keep-all]">
            {bt("고급 도구 더 보기", "More advanced tools")}
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${allInOneSuiteOpen ? "rotate-180" : ""}`}
          />
        </button>
        <div id={allInOneSuiteId} hidden={!allInOneSuiteOpen} className="mt-3">
          {allInOneSuiteActivated ? (
            <Suspense
              fallback={
                <p className="py-4 text-center text-xs text-fg-3">
                  {bt("고급 도구를 불러오는 중이에요…", "Loading advanced tools…")}
                </p>
              }
            >
              <LazyAllInOneCreatorSuite initialTab="design" />
            </Suspense>
          ) : null}
        </div>
      </section>
    </div>
  );
}
