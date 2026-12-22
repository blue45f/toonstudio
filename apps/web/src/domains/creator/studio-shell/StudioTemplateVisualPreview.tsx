import { ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import type { StudioTemplateCatalogItem } from "../project/template-catalog";
import type {
  StudioTemplateCompositionPage,
  StudioTemplateLayoutKind,
} from "../project/template-system";

import { StudioTemplateCutSheet } from "./StudioTemplateCutSheet";
import { templateCutLayout, templateFacePageId, templateStoryboardForm, type StoryboardForm } from "./studio-template-cut-layouts";

import { SCENES } from "@/shared/components/scene/scene-media";
import { useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";


export interface StudioTemplateVisualPreviewProps {
  readonly template: StudioTemplateCatalogItem;
  readonly locale?: string;
  readonly compact?: boolean;
  /** 그림 칸 안에 원고만 채운다. 이름과 쪽 수는 바깥 이름표가 맡는다. */
  readonly bare?: boolean;
  readonly showNavigation?: boolean;
  readonly pageIndex?: number;
  readonly onPageIndexChange?: (index: number) => void;
  readonly className?: string;
}

function clampCount(value: number, maximum = 12): number {
  return Math.max(1, Math.min(maximum, Math.floor(value)));
}
function templateAccent(template: StudioTemplateCatalogItem): string {
  const color = template.definition.slots
    .map((slot) => slot.defaultValue)
    .find((value) => value?.kind === "color");
  return color?.kind === "color" ? color.value : "#2563eb";
}

function tone(hex: string, alpha: string): string {
  return /^#[0-9a-f]{6}$/iu.test(hex) ? `${hex}${alpha}` : hex;
}

/** 칸을 채우는 예시 그림. 파일은 화면 머리에 쓰는 장면의 작은 판을 돌려 쓴다. */
const SAMPLE_CUTS = [SCENES.chase, SCENES.sunset, SCENES.courier, SCENES.harbor, SCENES.desk, SCENES.dusk] as const;

function SampleCut({ index }: { readonly index: number }) {
  const cut = SAMPLE_CUTS[index % SAMPLE_CUTS.length] ?? SAMPLE_CUTS[0];
  return (
    <img src={cut.wide.small} alt="" loading="lazy" decoding="async" draggable={false}
      className="absolute inset-0 size-full object-cover" style={{ objectPosition: cut.wide.focus }} />
  );
}

/** 같은 템플릿은 늘 같은 그림으로 시작하게 강조색에서 번호를 뽑는다. */
function cutSeed(accent: string): number {
  return Array.from(accent).reduce((total, letter) => total + letter.charCodeAt(0), 0);
}

function PlaceholderImage({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div
      className="relative size-full overflow-hidden rounded-md border"
      style={{ borderColor: tone(accent, "55"), backgroundColor: tone(accent, "12") }}
    >
      <SampleCut index={cutSeed(accent)} />
    </div>
  );
}

/*
 * 템플릿 미니어처는 새 문서의 흰 원고 종이(on-scrim은 어느 테마에서나 희다)를 그대로 축소한 것이라 UI 테마를 따르지 않는다.
 * 종이 위 칸·글줄·인물 자리는 검은 잉크의 투명도(black/N)로만 그려 어떤 테마에서도 같은 무채색 명도로
 * 보이게 한다(design-themes.css의 .appearance-preview-paper와 같은 원칙). 의미 토큰(panel·raised 등)은
 * 다크 테마에서 어두운 값으로 바뀌어 흰 종이 위 칸이 검게 반전되므로 여기서는 쓰지 않는다.
 */
function TextLines({ count = 3 }: { readonly count?: number }) {
  useBilingualI18nRevision();
  return (
    <div className="space-y-1.5" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="block h-1.5 rounded-full bg-scrim/15"
          style={{ width: `${Math.max(42, 100 - index * 17)}%` }}
        />
      ))}
    </div>
  );
}
function VerticalStrip({
  page,
  accent,
}: {
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
  const count = clampCount(page.panelCount, 8);
  return (
    <div className="mx-auto flex h-full w-[58%] flex-col gap-1.5 rounded-md bg-on-scrim p-2 shadow-sm">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="relative min-h-0 flex-1 overflow-hidden rounded-sm border border-scrim/15 bg-scrim/5"
          style={{ flexGrow: index % 3 === 0 ? 1.45 : 1 }}
        >
          <SampleCut index={cutSeed(accent) + index} />
          <span
            className="absolute inset-x-2 bottom-1 h-1 rounded-full"
            style={{ backgroundColor: tone(accent, index % 2 === 0 ? "77" : "33") }}
          />
        </div>
      ))}
    </div>
  );
}

function PanelGrid({
  page,
  accent,
}: {
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
  const count = clampCount(page.panelCount, 6);
  return (
    <div className="grid size-full grid-cols-2 gap-2 rounded-md bg-on-scrim p-3 shadow-sm">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="relative min-h-0 overflow-hidden rounded-sm border border-scrim/15 bg-scrim/5"
          style={index === 0 && count % 2 === 1 ? { gridColumn: "1 / -1" } : undefined}
        >
          <SampleCut index={cutSeed(accent) + index} />
          <span className="absolute left-2 top-2 size-3 rounded-full" style={{ backgroundColor: tone(accent, "66") }} />
          <span className="absolute inset-x-2 bottom-2 h-1 rounded-full bg-scrim/15" />
        </div>
      ))}
    </div>
  );
}
function CharacterSheet({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div className="grid size-full grid-cols-[1fr_1fr_1fr_.7fr] gap-2 rounded-md bg-on-scrim p-3 shadow-sm">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex min-h-0 flex-col items-center justify-end rounded border border-scrim/10 bg-scrim/3 p-1">
          <span className="mb-1 size-7 rounded-full" style={{ backgroundColor: tone(accent, "44") }} />
          <span className="h-[62%] w-8 rounded-t-full" style={{ backgroundColor: tone(accent, index === 1 ? "88" : "66") }} />
          <span className="mt-1 h-1 w-10 rounded-full bg-scrim/15" />
        </div>
      ))}
      <div className="grid content-start gap-2">
        <div className="aspect-square"><PlaceholderImage accent={accent} /></div>
        <div className="grid grid-cols-2 gap-1">
          {["ff", "bb", "88", "55"].map((alpha) => (
            <span key={alpha} className="aspect-square rounded-sm" style={{ backgroundColor: tone(accent, alpha) }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** 눈 넷·입 다섯을 엇갈려 열두 표정이 서로 다르게 보이게 한다. */
const FACE_EYES = ["M14 17v1M26 17v1", "M12 17q2-3 4 0M24 17q2-3 4 0", "M12 14l5 3M28 14l-5 3", "M12 17h4M24 17h4"] as const;
const FACE_MOUTHS = ["M14 25q6 6 12 0", "M14 28q6-6 12 0", "M15 27h10", "M17 25h6v4h-6z", "M13 26q3-3 7 0t7 0"] as const;

function ExpressionGrid({
  page,
  accent,
}: {
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
  const count = clampCount(page.panelCount, 12);
  return (
    <div className="grid size-full grid-cols-4 gap-2 rounded-md bg-on-scrim p-3 shadow-sm">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="grid min-h-0 place-items-center rounded border border-scrim/10 bg-scrim/3 p-1">
          <svg viewBox="0 0 40 40" className="size-full max-h-full" fill="none" stroke="var(--color-scrim)" strokeWidth="2" strokeLinecap="round">
            <circle cx="20" cy="20" r="16" fill={tone(accent, "33")} stroke={accent} strokeWidth="1.5" />
            <path d={FACE_EYES[index % FACE_EYES.length]} />
            <path d={FACE_MOUTHS[index % FACE_MOUTHS.length]} />
          </svg>
        </div>
      ))}
    </div>
  );
}
function EnvironmentBoard({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div className="grid size-full grid-cols-[1.6fr_.8fr] grid-rows-[minmax(0,1fr)] gap-2 rounded-md bg-on-scrim p-3 shadow-sm">
      <div className="grid min-h-0 grid-rows-[minmax(0,1.4fr)_minmax(0,.7fr)] gap-2">
        <PlaceholderImage accent={accent} />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="relative overflow-hidden rounded border border-scrim/10 bg-scrim/5"><SampleCut index={cutSeed(accent) + index + 1} /></div>
          ))}
        </div>
      </div>
      <div className="min-h-0 space-y-2 overflow-hidden rounded border border-scrim/10 bg-scrim/3 p-2">
        <TextLines count={4} />
        <div className="grid grid-cols-3 gap-1">
          {["ff", "cc", "99", "77", "55", "33"].map((alpha) => (
            <span key={alpha} className="aspect-square rounded-sm" style={{ backgroundColor: tone(accent, alpha) }} />
          ))}
        </div>
        <TextLines count={3} />
      </div>
    </div>
  );
}
function Poster({ page, accent }: { readonly page: StudioTemplateCompositionPage; readonly accent: string }) {
  useBilingualI18nRevision();
  // 시리즈 표지는 그림이 한 장을 다 채우고 제목이 위에 얹힌다. 공개 홍보는 그림 아래에 제목과 날짜 줄을 둔다.
  if (page.id === "cover" || page.id === "thumbnail") {
    return (
      <div className="relative size-full overflow-hidden bg-on-scrim">
        <SampleCut index={2} />
        <div className="absolute inset-x-[10%] top-[7%] grid justify-items-center gap-1.5">
          <span className="block h-3.5 w-full rounded-sm bg-on-scrim" />
          <span className="block h-3.5 w-2/3 rounded-sm bg-on-scrim" />
        </div>
        <span className="absolute bottom-[6%] left-[10%] block h-1.5 w-1/3 rounded-full bg-on-scrim" />
      </div>
    );
  }
  return (
    <div className="grid size-full grid-rows-[1fr_auto] overflow-hidden bg-on-scrim">
      <div className="relative min-h-0"><SampleCut index={1} /></div>
      <div className="flex items-center gap-3 bg-scrim p-3">
        <span className="grid size-9 shrink-0 grid-rows-[1fr_2fr] overflow-hidden rounded-sm bg-on-scrim">
          <span className="bg-scrim/60" />
          <span className="m-auto block size-2 rounded-full" style={{ backgroundColor: accent }} />
        </span>
        <span className="grid flex-1 gap-1.5">
          <span className="block h-2.5 w-full rounded-sm bg-on-scrim" />
          <span className="block h-1.5 w-1/2 rounded-sm bg-on-scrim" />
        </span>
      </div>
    </div>
  );
}

function SocialCarousel({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div className="grid size-full grid-cols-[1.05fr_.95fr] gap-3 rounded-md bg-on-scrim p-4 shadow-sm">
      <PlaceholderImage accent={accent} />
      <div className="flex min-h-0 flex-col justify-between">
        <div>
          <span className="block h-3 w-full rounded-full" style={{ backgroundColor: accent }} />
          <div className="mt-3"><TextLines count={4} /></div>
        </div>
        <span className="block h-2 w-1/2 rounded-full" style={{ backgroundColor: tone(accent, "88") }} />
      </div>
    </div>
  );
}
/** 일정 쪽: 공정마다 막대가 계단처럼 이어진다. */
function ScheduleSlide({ rows, accent }: { readonly rows: number; readonly accent: string }) {
  return (
    <div className="grid size-full grid-rows-[auto_1fr] gap-3 bg-on-scrim p-4">
      <span className="block h-3 w-1/2 rounded-full" style={{ backgroundColor: accent }} />
      <div className="grid min-h-0 content-around border-l border-scrim/25">
        {Array.from({ length: rows }, (_, index) => (
          <span key={index} className="block h-2 rounded-r-full"
            style={{ marginLeft: `${(index * 72) / rows}%`, width: `${index % 2 === 0 ? 30 : 22}%`, backgroundColor: tone(accent, index % 2 === 0 ? "ff" : "88") }} />
        ))}
      </div>
    </div>
  );
}

/** 지도 쪽: 섬 두 덩이와 장소 네 곳을 잇는 길. */
function MapSlide({ accent }: { readonly accent: string }) {
  return (
    <svg viewBox="0 0 178 100" className="size-full bg-on-scrim" aria-hidden>
      <path d="M18 34q14-22 44-18t42 10q12 8 2 24t-20 22q-24 12-46 2T14 56q-4-12 4-22z" fill={tone(accent, "33")} stroke={accent} strokeWidth="1.5" />
      <path d="M122 48q10-14 28-8t14 22q-4 18-22 20t-26-10q-4-14 6-24z" fill={tone(accent, "33")} stroke={accent} strokeWidth="1.5" />
      <path d="M36 44q20 20 40-8t62 24" fill="none" stroke="var(--color-scrim)" strokeWidth="1.5" strokeDasharray="4 3" />
      {[[36, 44], [58, 47], [82, 32], [138, 60]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="4" fill={accent} stroke="var(--color-on-scrim)" strokeWidth="1.5" />)}
    </svg>
  );
}

function Slide({
  page,
  accent,
}: {
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
  if (page.id === "cover") {
    return (
      <div className="grid size-full grid-cols-[3fr_2fr] bg-on-scrim">
        <div className="grid content-center gap-2 p-4">
          <span className="block h-3.5 w-full rounded-sm" style={{ backgroundColor: accent }} />
          <span className="block h-3.5 w-3/5 rounded-sm" style={{ backgroundColor: accent }} />
          <span className="mt-1 block h-1.5 w-2/5 rounded-full bg-scrim/35" />
        </div>
        <div className="relative min-h-0"><SampleCut index={cutSeed(accent)} /></div>
      </div>
    );
  }
  if (page.id === "schedule") return <ScheduleSlide rows={page.panelCount} accent={accent} />;
  if (page.id === "map") return <MapSlide accent={accent} />;
  const columns = Math.max(1, Math.min(4, Math.ceil(page.panelCount / 2)));
  return (
    <div className="grid size-full grid-rows-[auto_1fr_auto] gap-3 rounded-md bg-on-scrim p-4 shadow-sm">
      <div>
        <span className="block h-3 w-2/3 rounded-full" style={{ backgroundColor: accent }} />
        <span className="mt-2 block h-1.5 w-1/3 rounded-full bg-scrim/15" />
      </div>
      <div className="grid min-h-0 gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }, (_, index) => (
          <div key={index} className="rounded border border-scrim/10 bg-scrim/3 p-2">
            {index === 0 ? <PlaceholderImage accent={accent} /> : <TextLines count={4} />}
          </div>
        ))}
      </div>
      <span className="block h-1 w-full rounded-full" style={{ backgroundColor: tone(accent, "55") }} />
    </div>
  );
}

function Storyboard({
  form,
  page,
  accent,
}: {
  readonly form: StoryboardForm;
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
  const count = clampCount(page.panelCount, 6);
  const shots = Array.from({ length: count }, (_, index) => index);
  if (form !== "timeline") {
    // 세로 콘티는 그림이 크고 옆에 메모가 붙는다. 샷 리스트는 번호·작은 그림·글 세 칸의 표다.
    return (
      <div className={cn("grid size-full bg-on-scrim", form === "notes" ? "gap-[1.5%] p-2" : "divide-y divide-scrim/25 px-3 py-1")}>
        {shots.map((index) => (
          <div key={index} className={cn("grid min-h-0 items-center gap-2", form === "notes" ? "grid-cols-[3fr_2fr]" : "grid-cols-[1rem_2.75rem_1fr_1fr] py-1")}>
            {form === "table" ? <span className="text-center text-xs font-bold leading-none" style={{ color: accent }}>{index + 1}</span> : null}
            <span className="relative block size-full min-h-0 overflow-hidden border border-scrim/60"><SampleCut index={cutSeed(accent) + index} /></span>
            <TextLines count={2} />
            {form === "table" ? <span className="block h-1.5 w-1/2 rounded-full" style={{ backgroundColor: tone(accent, "88") }} /> : null}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid size-full grid-rows-[1fr_auto] gap-2 bg-on-scrim p-3">
      <div className="grid min-h-0 grid-cols-2 gap-2">
        {shots.map((index) => (
          <div key={index} className="relative min-h-0 overflow-hidden border border-scrim/60">
            <SampleCut index={cutSeed(accent) + index} />
          </div>
        ))}
      </div>
      <div className="flex h-2.5 gap-0.5">
        {shots.map((index) => <span key={index} className="block h-full rounded-sm" style={{ flexGrow: [3, 2, 4, 2, 3, 2][index], backgroundColor: tone(accent, index % 2 ? "88" : "ff") }} />)}
      </div>
    </div>
  );
}

/** 여러 장짜리 카드뉴스는 첫 장을 크게, 나머지 장을 아래에 줄지어 몇 장인지 보인다. */
function CarouselDeck({ pageCount, accent }: { readonly pageCount: number; readonly accent: string }) {
  return (
    <div className="grid size-full grid-rows-[3fr_1fr] gap-1.5">
      <SocialCarousel accent={accent} />
      <div className="grid min-h-0 gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, pageCount - 1)}, minmax(0, 1fr))` }}>
        {Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => (
          <span key={index} data-template-carousel-page={index + 2} className="relative block min-h-0 overflow-hidden rounded-sm bg-on-scrim">
            {index < 2 ? <SampleCut index={cutSeed(accent) + index + 1} /> : <span className="absolute inset-x-1.5 top-1/3 block h-1.5 rounded-full" style={{ backgroundColor: accent }} />}
          </span>
        ))}
      </div>
    </div>
  );
}

function renderLayout(
  templateId: string,
  layout: StudioTemplateLayoutKind,
  page: StudioTemplateCompositionPage,
  accent: string,
): ReactNode {
  const cutLayout = templateCutLayout(templateId, page.id);
  if (cutLayout) return <StudioTemplateCutSheet layout={cutLayout} accent={accent} />;
  if (layout === "vertical-strip") return <VerticalStrip page={page} accent={accent} />;
  if (layout === "panel-grid") return <PanelGrid page={page} accent={accent} />;
  if (layout === "character-sheet") return <CharacterSheet accent={accent} />;
  if (layout === "expression-grid") return <ExpressionGrid page={page} accent={accent} />;
  if (layout === "environment-board") return <EnvironmentBoard accent={accent} />;
  if (layout === "poster") return <Poster page={page} accent={accent} />;
  if (layout === "social-carousel") return <SocialCarousel accent={accent} />;
  if (layout === "slide") return <Slide page={page} accent={accent} />;
  return <Storyboard form={templateStoryboardForm(templateId)} page={page} accent={accent} />;
}

function pageLabel(page: StudioTemplateCompositionPage, bt: (ko: string, en: string) => string): string {
  return bt(page.labelKo, page.labelEn);
}

function fallbackLabel(template: StudioTemplateCatalogItem, bt: (ko: string, en: string) => string): string {
  return bt(template.titleKo, template.titleEn);
}

function normalizedIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((Math.floor(index) % length) + length) % length;
}
export function StudioTemplateVisualPreview({
  template,
  locale: _locale,
  compact = false,
  bare = false,
  showNavigation = false,
  pageIndex,
  onPageIndexChange,
  className,
}: StudioTemplateVisualPreviewProps) {
  const bt = useBilingual("StudioTemplateVisualPreview");
  const composition = template.definition.composition;
  const [internalIndex, setInternalIndex] = useState(0);

  useEffect(() => {
    setInternalIndex(0);
  }, [template.id]);

  const pages = composition?.pages ?? [];
  const requestedIndex = pageIndex ?? internalIndex;
  const activeIndex = normalizedIndex(requestedIndex, pages.length);
  const activePage = pages[activeIndex] ?? null;
  const accent = useMemo(() => templateAccent(template), [template]);

  const setPage = (nextIndex: number) => {
    const resolved = normalizedIndex(nextIndex, pages.length);
    if (pageIndex === undefined) setInternalIndex(resolved);
    onPageIndexChange?.(resolved);
  };

  if (!composition || !activePage) {
    return (
      <div className={cn("grid aspect-[4/3] place-items-center rounded-xl border border-line bg-panel", className)}>
        <div className="text-center text-xs text-fg-3">
          <ImageIcon size={22} className="mx-auto mb-2" aria-hidden />
          {fallbackLabel(template, bt)}
        </div>
      </div>
    );
  }

  const canvasStyle: CSSProperties = {
    aspectRatio: String(composition.aspectRatio),
  };
  if (bare) {
    const face = pages.find((page) => page.id === templateFacePageId(template.id)) ?? activePage;
    return (
      <span className={cn("absolute inset-0 grid place-items-center overflow-hidden p-2.5", className)}
        data-studio-template-preview={template.id} data-template-page-id={face.id}>
        <span className={cn("block max-h-full max-w-full overflow-hidden rounded-md", composition.aspectRatio > 1 ? "w-full" : "h-full")} style={canvasStyle}>
          {face.layout === "social-carousel" ? <CarouselDeck pageCount={pages.length} accent={accent} /> : renderLayout(template.id, face.layout, face, accent)}
        </span>
      </span>
    );
  }
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-xl border border-line bg-raised",
        className,
      )}
      data-studio-template-preview={template.id}
      data-template-page-id={activePage.id}
    >
      <div className={cn("grid place-items-center p-3", compact ? "h-44" : "h-72 sm:h-80")}>
        <div className="h-full max-w-full overflow-hidden rounded-lg" style={canvasStyle}>
          {renderLayout(template.id, activePage.layout, activePage, accent)}
        </div>
      </div>
      <figcaption className="flex min-h-11 items-center justify-between gap-2 border-t border-line bg-card px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-fg">{pageLabel(activePage, bt)}</p>
          <p className="text-xs text-fg-3">
            {activePage.panelCount > 0
              ? bt(`${activePage.panelCount}개 컷·영역`, `${activePage.panelCount} panels`)
              : bt("레이아웃", "Layout")}
          </p>
        </div>
        {showNavigation && pages.length > 1 ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(activeIndex - 1)}
              aria-label={bt("이전 템플릿 페이지", "Previous template page")}
              className="grid size-9 place-items-center rounded-lg border border-line text-fg-3 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronLeft size={15} aria-hidden />
            </button>
            <span className="min-w-10 text-center text-xs font-bold tabular-nums text-fg-3">
              {activeIndex + 1}/{pages.length}
            </span>
            <button
              type="button"
              onClick={() => setPage(activeIndex + 1)}
              aria-label={bt("다음 템플릿 페이지", "Next template page")}
              className="grid size-9 place-items-center rounded-lg border border-line text-fg-3 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronRight size={15} aria-hidden />
            </button>
          </div>
        ) : (
          <span className="text-xs font-bold text-fg-3">{pages.length}P</span>
        )}
      </figcaption>
    </figure>
  );
}
