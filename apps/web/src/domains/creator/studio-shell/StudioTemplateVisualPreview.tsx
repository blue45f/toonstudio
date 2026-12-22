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
        <PlaceholderImage accent={accent} />
        <div className="grid grid-cols-2 gap-1">
          {["ff", "bb", "88", "55"].map((alpha) => (
            <span key={alpha} className="aspect-square rounded-sm" style={{ backgroundColor: tone(accent, alpha) }} />
          ))}
        </div>
      </div>
    </div>
  );
}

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
          <span className="relative block aspect-square w-[60%] rounded-full" style={{ backgroundColor: tone(accent, "33") }}>
            <span className="absolute left-[24%] top-[36%] size-1 rounded-full bg-scrim/65" />
            <span className="absolute right-[24%] top-[36%] size-1 rounded-full bg-scrim/65" />
            <span className="absolute bottom-[24%] left-1/2 h-1 w-4 -translate-x-1/2 rounded-full" style={{ backgroundColor: tone(accent, index % 2 ? "aa" : "66") }} />
          </span>
        </div>
      ))}
    </div>
  );
}
function EnvironmentBoard({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div className="grid size-full grid-cols-[1.6fr_.8fr] gap-2 rounded-md bg-on-scrim p-3 shadow-sm">
      <div className="grid min-h-0 grid-rows-[1.4fr_.7fr] gap-2">
        <PlaceholderImage accent={accent} />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="relative overflow-hidden rounded border border-scrim/10 bg-scrim/5"><SampleCut index={cutSeed(accent) + index + 1} /></div>
          ))}
        </div>
      </div>
      <div className="space-y-3 rounded border border-scrim/10 bg-scrim/3 p-2">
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
function Poster({ accent }: { readonly accent: string }) {
  useBilingualI18nRevision();
  return (
    <div
      className="relative size-full overflow-hidden rounded-md border bg-on-scrim p-4 shadow-sm"
      style={{ borderColor: tone(accent, "55") }}
    >
      <div className="absolute inset-0 opacity-20" style={{ backgroundColor: accent }} />
      <div className="relative grid size-full grid-rows-[1fr_auto] gap-3">
        <PlaceholderImage accent={accent} />
        <div>
          <span className="block h-3 w-3/4 rounded-full" style={{ backgroundColor: accent }} />
          <span className="mt-2 block h-1.5 w-1/2 rounded-full bg-scrim/35" />
          <span
            className="mt-3 inline-block rounded-full px-3 py-1 text-xs font-bold text-on-scrim"
            style={{ backgroundColor: accent }}
          >
            CTA
          </span>
        </div>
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
function Slide({
  page,
  accent,
}: {
  readonly page: StudioTemplateCompositionPage;
  readonly accent: string;
}) {
  useBilingualI18nRevision();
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
        <div key={index} className="grid min-h-0 grid-rows-[1fr_auto] overflow-hidden rounded border border-scrim/15">
          <div className="relative bg-scrim/5">
            <SampleCut index={cutSeed(accent) + index} />
            <span className="absolute left-2 top-2 grid size-5 place-items-center rounded-full text-xs font-bold text-on-scrim" style={{ backgroundColor: accent }}>{index + 1}</span>
          </div>
          <div className="space-y-1 bg-on-scrim p-1.5"><TextLines count={2} /></div>
        </div>
      ))}
    </div>
  );
}
function renderLayout(
  layout: StudioTemplateLayoutKind,
  page: StudioTemplateCompositionPage,
  accent: string,
): ReactNode {
  if (layout === "vertical-strip") return <VerticalStrip page={page} accent={accent} />;
  if (layout === "panel-grid") return <PanelGrid page={page} accent={accent} />;
  if (layout === "character-sheet") return <CharacterSheet accent={accent} />;
  if (layout === "expression-grid") return <ExpressionGrid page={page} accent={accent} />;
  if (layout === "environment-board") return <EnvironmentBoard accent={accent} />;
  if (layout === "poster") return <Poster accent={accent} />;
  if (layout === "social-carousel") return <SocialCarousel accent={accent} />;
  if (layout === "slide") return <Slide page={page} accent={accent} />;
  return <Storyboard page={page} accent={accent} />;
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
    return (
      <span className={cn("absolute inset-0 grid place-items-center overflow-hidden p-2.5", className)}
        data-studio-template-preview={template.id} data-template-page-id={activePage.id}>
        <span className="block h-full max-w-full overflow-hidden rounded-md" style={canvasStyle}>
          {renderLayout(activePage.layout, activePage, accent)}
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
          {renderLayout(activePage.layout, activePage, accent)}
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
