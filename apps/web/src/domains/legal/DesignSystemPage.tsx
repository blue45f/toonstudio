import { Command, Compass, Download, Film, Link2, MapPin, Moon, Music2, Search, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import {
  buildDesignTokensCsv,
  downloadDesignSystemCsv,
  parseDesignTokenQuery,
  type DesignTokenCsvRow,
} from "./design-system-csv";
import { useFoldOpen } from "./use-fold-open";
import { PrintSpecimen } from "./design-print/PrintSpecimen";
import { DocumentToneSurface } from "./document-tone-surface";
import { useLegalHashDisclosure } from "./use-legal-hash-disclosure";
import { copyPageAddress } from "./copy-page-address";

import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  FLOW_CLARITY_BGM_7,
  FLOW_SIMPLICITY_VIDEO_CLIPS_10,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { CountUp } from "@/shared/components/count-up";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Button } from "@/shared/components/ui/button";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { Badge, GenreChip, TagChip } from "@/shared/components/ui/chip";
import { Segmented, UnderlineTabs } from "@/shared/components/ui/segmented";
import { Select } from "@/shared/components/ui/select";
import { DistributionBars, GenreSpectrum, MeterBar } from "@/shared/components/ui/spectrum-bar";
import { RatingInline, Stars } from "@/shared/components/ui/stars";
import { useTheme } from "@/shared/lib/theme";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./legal-scene.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("design-system", ko, en);

function useResolvedToken(variable: string): string {
  const [value, setValue] = useState("");
  const theme = useTheme((s) => s.theme);
  useEffect(() => {
    const read = () =>
      setValue(getComputedStyle(document.documentElement).getPropertyValue(variable).trim());
    read();
  }, [variable, theme]);
  return value;
}

function Swatch({ token, label, ring }: { token: string; label: string; ring?: boolean }) {
  const value = useResolvedToken(token);
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "size-11 shrink-0 rounded-xl border border-line surface-hl",
          ring && "ring-1 ring-inset ring-accent/40"
        )}
        style={{ backgroundColor: `var(${token})` }}
        aria-hidden
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-fg">{label}</p>
        <code className="block truncate font-display text-xs text-fg-3">{token}</code>
        <code className="block truncate font-display text-xs text-fg-2 tnum">{value || "—"}</code>
      </div>
    </div>
  );
}

const NEUTRALS = [
  { token: "--color-canvas", label: "Canvas · 페이지 바탕" },
  { token: "--color-panel", label: "Panel · 상단바·시트" },
  { token: "--color-card", label: "Card · 카드 표면" },
  { token: "--color-raised", label: "Raised · 카드 위 요소" },
  { token: "--color-line", label: "Line · 기본 보더" },
  { token: "--color-line-strong", label: "Line-strong · 강조 보더" },
];

const TEXTS = [
  { token: "--color-fg", label: "Fg · 본문 크림" },
  { token: "--color-fg-2", label: "Fg-2 · 보조" },
  { token: "--color-fg-3", label: "Fg-3 · 희미 (AA)" },
];

const SEMANTICS = [
  { token: "--color-cool", label: "Cool · info" },
  { token: "--color-good", label: "Good · 성공·무료" },
  { token: "--color-warn", label: "Warn · 주의" },
  { token: "--color-bad", label: "Bad · 오류·19금" },
];

const ACCENTS = [
  { token: "--color-accent", label: "Accent" },
  { token: "--color-accent-2", label: "Accent-2 · hover" },
];

const TYPE_SCALE = [
  { cls: "text-5xl font-display font-bold tracking-[-0.04em]", label: "Display / 3rem · Space Grotesk + Pretendard Variable", sample: "ToonStudio 042" },
  { cls: "font-serif-editorial text-3xl", label: "Editorial Serif / 1.875rem · Nanum Myeongjo 700", sample: "연재 서사와 작품 소개" },
  { cls: "text-3xl font-bold tracking-tight", label: "Heading 1 / 1.875rem · Pretendard Variable", sample: "통합 인덱스" },
  { cls: "text-2xl font-bold tracking-tight", label: "Heading 2 / 1.5rem", sample: "오늘의 정주행" },
  { cls: "text-base font-semibold", label: "Heading 3 / 1rem", sample: "어디서 봐" },
  { cls: "text-sm text-fg-2", label: "Body / 0.875rem", sample: "무엇을, 어디서, 왜 볼지 한 곳에서." },
  { cls: "eyebrow text-accent", label: "Eyebrow / 0.75rem · 문장형 트래킹", sample: "시작 안내 · Studio" },
];

const DEMO_GENRES = ["로맨스", "판타지", "액션", "스릴러", "일상"];
const DEMO_DIST: [number, number, number, number, number] = [12, 9, 22, 64, 140];
const DESIGN_HERO = ATELIER_CLARITY_PAGE_HEROES_24["living-atelier-tokens"];
const DESIGN_TILE_CLIP = FLOW_SIMPLICITY_VIDEO_CLIPS_10[9];
const DESIGN_EVENING_BGM = FLOW_CLARITY_BGM_7[6];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function StateRow({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line/70 bg-card/40 p-3.5">
      <p className="eyebrow text-fg-3">{caption}</p>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function DesignSystemPage() {
  useLegalHashDisclosure();
  const theme = useTheme((s) => s.theme);
  const toggle = useTheme((s) => s.toggle);
  const isDark = theme === "dark";

  const [tokenQuery, setTokenQuery] = useState(() =>
    typeof window === "undefined" ? "" : parseDesignTokenQuery(window.location.search),
  );
  const [seg, setSeg] = useState("rank");
  const [tab, setTab] = useState("all");
  const [platform, setPlatform] = useState("all");
  const [tag, setTag] = useState(true);
  const [designClipOpen, setDesignClipOpen] = useState(false);
  const [designBgmOpen, setDesignBgmOpen] = useState(false);

  useEffect(() => {
    document.title = bi("디자인 시스템 · 툰스튜디오", "Design system · ToonStudio");
  }, []);

  const updateTokenQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setTokenQuery(cleaned);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (cleaned.trim()) params.set("q", cleaned.trim());
      else params.delete("q");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
      );
    }
  };

  const normalizedQuery = tokenQuery.trim().toLowerCase();
  const matchToken = (item: { token: string; label: string }) =>
    !normalizedQuery || `${item.token} ${item.label}`.toLowerCase().includes(normalizedQuery);

  const visibleNeutrals = NEUTRALS.filter(matchToken);
  const visibleTexts = TEXTS.filter(matchToken);
  const visibleSemantics = SEMANTICS.filter(matchToken);
  const visibleAccents = ACCENTS.filter(matchToken);

  const handleCopyDesignLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (tokenQuery.trim()) params.set("q", tokenQuery.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    await copyPageAddress(shareUrl);
  };

  const handleExportTokensCsv = () => {
    const rows: DesignTokenCsvRow[] = [
      ...visibleNeutrals.map((item) => ({ group: "Neutral", ...item })),
      ...visibleAccents.map((item) => ({ group: "Accent", ...item })),
      ...visibleTexts.map((item) => ({ group: "Text", ...item })),
      ...visibleSemantics.map((item) => ({ group: "Semantic", ...item })),
    ];
    downloadDesignSystemCsv("toonstudio-design-tokens.csv", buildDesignTokensCsv(rows));
  };

  const tokenFold = useFoldOpen(Boolean(normalizedQuery));
  const more: MoreItem[] = [
    { label: bi("토큰 주소 복사", "Copy token link"), icon: Link2, onSelect: () => void handleCopyDesignLink() },
    { label: bi("OKLCH 토큰 CSV", "OKLCH token CSV"), icon: Download, onSelect: handleExportTokensCsv },
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <div className="legal-scene [word-break:keep-all] [&_button]:min-h-11 [&_button]:min-w-11">
        <SceneHead
          scene="color"
          size="strip"
          title={bi("활자와 스펙트럼", "Type and spectrum")}
          action={{
            label: isDark ? bi("낮으로 보기", "View in day") : bi("밤으로 보기", "View in night"),
            icon: isDark ? Sun : Moon,
            onSelect: toggle,
          }}
          more={more}
          moreLabel={bi("더보기", "More")}
        />

          <AtelierPageVisualHero
            imageSrc={DESIGN_HERO.src}
            imageAlt={bi(DESIGN_HERO.altKo, DESIGN_HERO.altEn)}
            eyebrow={bi("디자인 시스템 · OKLCH", "DESIGN SYSTEM · OKLCH")}
            title={bi("실제 토큰과 컴포넌트를 한눈에 봅니다", "Live tokens and components at a glance")}
            subtitle={bi("현재 테마의 계산된 CSS 변수를 그대로 표시합니다.", "Displays computed CSS variables directly from the active theme.")}
            chips={[
              { label: bi("색상", "Colors"), value: `${NEUTRALS.length + ACCENTS.length + TEXTS.length + SEMANTICS.length}` },
              { label: bi("서체", "Fonts"), value: "3" },
              { label: bi("테마", "Theme"), value: isDark ? bi("야간", "Dark") : bi("주간", "Light") },
            ]}
            disclosureLabel={bi("설계 원칙과 출처 안내", "Principles and source guide")}
            disclosureCount={5}
          >
            <p className="text-pretty leading-relaxed text-fg-2">
              {bi(
                "따뜻한 잉크-블랙 위의 에디토리얼 다크입니다. 이 페이지는 실제 토큰과 실제 컴포넌트를 그대로 전시하는 살아있는 가이드이며, 값은 getComputedStyle로 현재 테마에서 직접 읽어옵니다.",
                "Editorial dark over warm ink-black. This page exhibits live tokens and components read directly from getComputedStyle.",
              )}
            </p>
            <p className="leading-relaxed text-fg-2">
              {bi(
                "중립은 따뜻한 잉크(hue ≈ 64–70)에만 둡니다. 순수 검정·흰색 HEX 리터럴 사용을 금지합니다. persimmon 악센트는 라이브, 액티브, 프라이머리 신호 전용입니다.",
                "Neutrals stay in warm ink (hue 64-70). Pure black/white HEX literals are forbidden. Persimmon accent is reserved for live, active, and primary signals.",
              )}
            </p>
            <p className="text-fg-3">
              {bi(
                "이 페이지는 src/styles/globals.css와 DESIGN.md를 단일 출처로 합니다. 디자인 변경은 토큰에서 시작합니다.",
                "This page treats src/styles/globals.css and DESIGN.md as its single source of truth. Design changes start in tokens.",
              )}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                aria-pressed={designClipOpen}
                onClick={() => setDesignClipOpen((open) => !open)}
                className={`${HERO_MEDIA_BTN_CLASS} ${designClipOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
              >
                <Film size={14} aria-hidden="true" />
                <span>{bi(`${DESIGN_TILE_CLIP.titleKo} (${DESIGN_TILE_CLIP.durationLabel})`, `${DESIGN_TILE_CLIP.titleEn} (${DESIGN_TILE_CLIP.durationLabel})`)}</span>
              </button>
              <button
                type="button"
                aria-pressed={designBgmOpen}
                onClick={() => setDesignBgmOpen((open) => !open)}
                className={`${HERO_MEDIA_BTN_CLASS} ${designBgmOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
              >
                <Music2 size={14} aria-hidden="true" />
                <span>{bi(`${DESIGN_EVENING_BGM.titleKo} (${DESIGN_EVENING_BGM.durationLabel})`, `${DESIGN_EVENING_BGM.titleEn} (${DESIGN_EVENING_BGM.durationLabel})`)}</span>
              </button>
            </div>
            {designClipOpen ? (
              <div className="rounded-xl border border-line bg-card p-2.5">
                <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                  {bi(DESIGN_TILE_CLIP.titleKo, DESIGN_TILE_CLIP.titleEn)} · {bi(DESIGN_TILE_CLIP.badgeKo, DESIGN_TILE_CLIP.badgeEn)}
                </p>
                <video controls muted playsInline preload="none" poster={DESIGN_TILE_CLIP.posterSrc} src={DESIGN_TILE_CLIP.videoSrc} aria-label={bi(DESIGN_TILE_CLIP.titleKo, DESIGN_TILE_CLIP.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                  <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={bi("ko", "en")} label={bi("자막", "Captions")} />
                </video>
              </div>
            ) : null}
            {designBgmOpen ? (
              <div className="rounded-xl border border-line bg-card p-2.5">
                <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                  {bi(DESIGN_EVENING_BGM.titleKo, DESIGN_EVENING_BGM.titleEn)} · {bi(DESIGN_EVENING_BGM.moodKo, DESIGN_EVENING_BGM.moodEn)}
                </p>
                <audio controls preload="none" src={DESIGN_EVENING_BGM.src} aria-label={bi(DESIGN_EVENING_BGM.titleKo, DESIGN_EVENING_BGM.titleEn)} className="w-full">
                  <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={bi("ko", "en")} label={bi("자막", "Captions")} />
                </audio>
              </div>
            ) : null}
          </AtelierPageVisualHero>

        {/* 지금 테마의 실제 색을 그대로 늘어놓은 띠. 이름과 값은 아래 접기에 있다. */}
        <div className="design-strip" role="img" aria-label={bi("지금 테마의 색 토큰", "Color tokens in the current theme")}>
          {[...NEUTRALS, ...ACCENTS, ...TEXTS, ...SEMANTICS].map((item) => (
            <span key={item.token} style={{ backgroundColor: `var(${item.token})` }} />
          ))}
        </div>

        {/* ── 파운데이션: 색 ── */}
        <section id="foundations" className="scroll-mt-20">
          <details className="legal-fold legal-clause" {...tokenFold}>
          <summary className="min-h-11 [word-break:keep-all]"><h2 className="text-base font-bold">{bi("색 · OKLCH 토큰", "Color · OKLCH tokens")}</h2></summary>
          <div className="legal-doc-fold__body">
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/60 px-3.5 py-2.5">
            <label className="relative flex min-w-[200px] flex-1 items-center">
              <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                data-testid="design-token-search"
                value={tokenQuery}
                onChange={(event) => updateTokenQuery(event.target.value)}
                placeholder={bi("토큰 검색 (--color-canvas, accent, good…)", "Search tokens (--color-canvas, accent, good…)")}
                aria-label={bi("디자인 토큰 검색", "Search design tokens")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
              />
            </label>
          </div>

          <div className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleNeutrals.map((s) => (
              <Swatch key={s.token} {...s} />
            ))}
          </div>

          <div className="mt-6 rounded-2xl border border-line bg-panel/60 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
              <h3 className="m-0 text-sm font-bold text-fg [word-break:keep-all]">
                {bi("악센트 · 텍스트 · 시맨틱 토큰", "Accent, text, and semantic tokens")}
              </h3>
              <span className="font-display text-xs text-fg-3 tabular-nums">
                {visibleAccents.length + visibleTexts.length + visibleSemantics.length}
              </span>
            </div>
            <div className="space-y-6 pt-4">
              <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
                <div className="rounded-2xl border border-line bg-card/40 p-5">
                  <p className="eyebrow text-fg-3">{bi("악센트 · PERSIMMON", "ACCENT · PERSIMMON")}</p>
                  <div className="mt-3 flex flex-wrap items-stretch gap-3">
                    <div
                      className="grid h-20 flex-1 min-w-[8rem] place-items-center rounded-xl text-sm font-semibold"
                      style={{ backgroundColor: "var(--color-accent)", color: "var(--color-on-accent)" }}
                    >
                      accent · on-accent
                    </div>
                    <div className="grid h-20 flex-1 min-w-[8rem] place-items-center rounded-xl bg-accent-soft text-sm font-semibold text-accent">
                      accent-soft
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                    {visibleAccents.map((item) => (
                      <Swatch key={item.token} token={item.token} label={item.label} ring={item.token === "--color-accent"} />
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-line bg-card/40 p-5">
                  <p className="eyebrow text-fg-3">{bi("텍스트", "TEXT")}</p>
                  <div className="mt-3 grid gap-3">
                    {visibleTexts.map((s) => (
                      <Swatch key={s.token} {...s} />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <p className="eyebrow text-fg-3">{bi("시맨틱", "SEMANTIC")}</p>
                <div className="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                  {visibleSemantics.map((s) => (
                    <Swatch key={s.token} {...s} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          </div>
          </details>
        </section>

        {/* ── 타이포그래피 ── */}
        <section id="typography" className="scroll-mt-20">
          <details className="legal-fold legal-clause">
          <summary className="min-h-11 [word-break:keep-all]"><h2 className="text-base font-bold">{bi("타이포그래피", "Typography")}</h2></summary>
          <div className="legal-doc-fold__body">
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-line bg-card/40 p-5">
              <p className="font-display text-3xl font-bold tracking-tight">Aa 한글 042</p>
              <p className="mt-3 text-sm font-medium text-fg">Space Grotesk</p>
            </div>
            <div className="rounded-2xl border border-line bg-card/40 p-5">
              <p className="text-3xl font-bold tracking-tight">Aa 가나다 042</p>
              <p className="mt-3 text-sm font-medium text-fg">Pretendard Variable</p>
            </div>
            <div className="rounded-2xl border border-line bg-card/40 p-5">
              <p className="font-serif text-3xl font-bold">Aa 가나다 042</p>
              <p className="mt-3 text-sm font-medium text-fg">Nanum Myeongjo</p>
            </div>
          </div>

          <div>
            <div className="space-y-5 pb-5 pt-3">
              <p className="max-w-[65ch] text-sm leading-relaxed text-fg-2">
                {bi(
                  "grotesque는 데이터와 인덱스 넘버럴에, serif는 문학 인용에, sans는 한국어 본문과 UI에 사용합니다. 세 패밀리는 대비 축에서만 짝짓습니다.",
                  "Use grotesque for data/index numerals, serif for editorial quotes, and sans for UI and Korean body text.",
                )}
              </p>
              <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card/40 p-5 sm:p-6">
                {TYPE_SCALE.map((t) => (
                  <div key={t.label} className="flex flex-col gap-1 border-b border-line/50 pb-4 last:border-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                    <span className={cn("min-w-0 text-balance", t.cls)}>{t.sample}</span>
                    <code className="shrink-0 font-display text-xs text-fg-3">{t.label}</code>
                  </div>
                ))}
              </div>
              <figure className="rounded-2xl border border-line bg-panel/40 p-5 sm:p-6">
                <figcaption className="eyebrow text-fg-3">{bi("본문 행폭 65–75ch", "Body measure 65–75ch")}</figcaption>
                <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-fg-2">
                  툰스튜디오는 작품을 직접 서비스하지 않습니다. 대신 국내 웹툰·웹소설 플랫폼을 가로질러
                  고르는 단계를 책임지는 통합 인덱스입니다. 흩어진 작품을 하나로 묶고, 어디서 가장 좋게
                  볼 수 있는지 알려주며, 믿을 수 있는 데이터로 순위를 매깁니다. 본문은 한 줄에 65–75자
                  사이를 유지해 눈의 회귀 부담을 줄입니다.
                </p>
                <blockquote className="mt-4 max-w-[60ch] border-l-2 border-accent/50 pl-4 font-serif text-lg leading-relaxed text-fg">
                  “새벽 1시, 폰으로 다음 정주행작을 고르는 순간을 위해.”
                </blockquote>
              </figure>
            </div>
          </div>
          </div>
          </details>
        </section>

        {/* ── 여백·반경·깊이 ── */}
        <section id="spacing" className="scroll-mt-20">
          <details className="legal-fold legal-clause">
          <summary className="min-h-11 [word-break:keep-all]"><h2 className="text-base font-bold">{bi("여백 · 반경 · 깊이", "Spacing · radius · depth")}</h2></summary>
          <div className="legal-doc-fold__body">
          <div>
            <div className="grid gap-6 pb-5 pt-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-line bg-card/40 p-5">
                <p className="eyebrow text-fg-3">{bi("스페이싱 스케일", "SPACING SCALE")}</p>
                <div className="mt-4 flex flex-col gap-2.5">
                  {[
                    ["1", "0.25rem"],
                    ["2", "0.5rem"],
                    ["3", "0.75rem"],
                    ["4", "1rem"],
                    ["6", "1.5rem"],
                    ["10", "2.5rem"],
                  ].map(([step, rem]) => (
                    <div key={step} className="flex items-center gap-3">
                      <span className="tnum w-8 shrink-0 text-right text-xs text-fg-3">{step}</span>
                      <span className="h-3 rounded bg-accent/80" style={{ width: rem }} />
                      <code className="font-display text-xs text-fg-3">{rem}</code>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-line bg-card/40 p-5">
                <p className="eyebrow text-fg-3">{bi("반경 & 깊이", "RADIUS & DEPTH")}</p>
                <div className="mt-4 flex flex-wrap gap-4">
                  {[
                    ["rounded-lg", "--radius-lg · 0.875rem"],
                    ["rounded-xl", "--radius-xl · 1.1rem"],
                    ["rounded-2xl", "--radius-2xl · 1.4rem"],
                    ["rounded-section", "--radius-section · 1.75rem"],
                    ["rounded-4xl", "--radius-4xl · 2rem"],
                  ].map(([cls, label]) => (
                    <div key={cls} className="flex flex-col items-center gap-1.5">
                      <span className={cn("size-16 border border-line bg-raised surface-hl", cls)} />
                      <code className="font-display text-xs text-fg-3">{label}</code>
                    </div>
                  ))}
                </div>
                <p className="mt-5 eyebrow text-fg-3">{bi("표면 깊이 (보더 우선 · 그림자 절제)", "Surface depth (border first)")}</p>
                <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs text-fg-3">
                  {["canvas", "panel", "card", "raised"].map((surf) => (
                    <div key={surf} className="flex flex-col items-center gap-1.5">
                      <span
                        className="size-12 rounded-lg border border-line surface-hl"
                        style={{ backgroundColor: `var(--color-${surf})` }}
                      />
                      {surf}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          </div>
          </details>
        </section>

        {/* ── 모션 ── */}
        <section id="motion" className="scroll-mt-20">
          <details className="legal-fold legal-clause">
          <summary className="min-h-11 [word-break:keep-all]"><h2 className="text-base font-bold">{bi("모션", "Motion")}</h2></summary>
          <div className="legal-doc-fold__body">
          <div>
            <div className="space-y-4 pb-5 pt-3">
              <p className="max-w-[65ch] text-sm leading-relaxed text-fg-2">
                {bi(
                  "150–250ms, ease-out-expo로 상태 전달에만 사용합니다. 모든 데모는 prefers-reduced-motion을 존중하며 전역 base 레이어가 애니메이션을 멈춥니다.",
                  "150–250ms ease-out-expo strictly for state feedback. All demos honor prefers-reduced-motion.",
                )}
              </p>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-card/40 p-5">
                  <p className="eyebrow text-fg-3">shimmer · 스켈레톤</p>
                  <div className="skeleton h-4 w-3/4" />
                  <div className="skeleton h-4 w-1/2" />
                  <div className="skeleton aspect-[3/4] w-full rounded-xl" />
                </div>

                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-card/40 p-5">
                  <p className="eyebrow text-fg-3">breathe-soft · 라이브</p>
                  <div className="flex items-center gap-2 text-sm text-fg">
                    <span className="size-2.5 animate-breathe-soft motion-reduce:animate-none rounded-full bg-accent" aria-hidden />
                    연재중 · LIVE
                  </div>
                  <p className="mt-auto eyebrow text-fg-3">count-up · 수치</p>
                  <span className="numeral text-4xl text-accent">
                    <CountUp value={30412} />
                  </span>
                </div>

                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-card/40 p-5">
                  <p className="eyebrow text-fg-3">fill-in · 스펙트럼 바</p>
                  <DistributionBars dist={DEMO_DIST} />
                  <MeterBar value={86} label="완독률" suffix="%" className="mt-2" />
                </div>
              </div>
            </div>
          </div>
          </div>
          </details>
        </section>

        {/* ── 컴포넌트 갤러리 ── */}
        <section id="components" data-own-control-size="" className="scroll-mt-20 [&_button]:min-h-11 [&_button]:min-w-11">
          <details className="legal-fold legal-clause">
          <summary className="min-h-11 [word-break:keep-all]"><h2 className="text-base font-bold">{bi("컴포넌트", "Components")}</h2></summary>
          <div className="legal-doc-fold__body">
          <div className="mt-2 rounded-2xl border border-line bg-panel/60 px-4 py-3 [word-break:keep-all]">
            <p className="m-0 text-xs font-semibold text-fg-2">
              {bi("컴포넌트 상태 기준 안내", "Component state guidelines")}
            </p>
            <p className="mt-1 mb-0 max-w-[65ch] text-sm leading-relaxed text-fg-2">
              {bi(
                "components/ui/*의 실제 프리미티브입니다. 상태 캡션을 달아 default, hover, active, disabled 상태를 함께 보여줍니다.",
                "Live primitives from components/ui/* displayed with default, hover, active, and disabled states.",
              )}
            </p>
          </div>

          <div className="mt-6 grid gap-3 md:grid-cols-2">
            <StateRow caption="Button · variants">
              <Button variant="solid" className="min-h-11">Solid</Button>
              <Button variant="outline" className="min-h-11">Outline</Button>
              <Button variant="ghost" className="min-h-11">Ghost</Button>
              <Button variant="quiet" className="min-h-11">Quiet</Button>
              <Button variant="solid" className="min-h-11" disabled>
                Disabled
              </Button>
            </StateRow>

            <StateRow caption="Button · sizes">
              <Button size="sm" className="min-h-11">Small</Button>
              <Button size="md" className="min-h-11">Medium</Button>
              <Button size="lg" className="min-h-11">Large</Button>
              <button type="button" className={buttonClass({ variant: "solid", className: "min-h-11 gap-1.5" })}>
                <Compass size={15} />
                아이콘
              </button>
            </StateRow>

            <StateRow caption="Badge · tone">
              <Badge tone="neutral">기본</Badge>
              <Badge tone="accent">LIVE</Badge>
              <Badge tone="good">무료</Badge>
              <Badge tone="warn">기다무</Badge>
              <Badge tone="bad">19세</Badge>
              <Badge tone="cool">정보</Badge>
            </StateRow>

            <StateRow caption="Chip · 장르 스펙트럼 / 태그">
              {DEMO_GENRES.slice(0, 3).map((g) => (
                <GenreChip key={g} genre={g} />
              ))}
              <TagChip label="회귀" active={tag} onClick={() => setTag((v) => !v)} />
              <TagChip label="먼치킨" active={false} onClick={() => undefined} />
            </StateRow>

            <StateRow caption="Stars · 0.5 단위 / RatingInline">
              <Stars value={4.5} size="md" />
              <RatingInline value={4.7} count={1820} />
              <RatingInline value={4.7} size="xs" />
            </StateRow>

            <StateRow caption="Select · Radix 포털(오버플로 탈출)">
              <Select
                value={platform}
                onValueChange={setPlatform}
                ariaLabel="플랫폼"
                triggerClassName="h-11 min-h-11 sm:min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg"
                options={[
                  { value: "all", label: "전체 플랫폼" },
                  { value: "naver", label: "네이버 웹툰" },
                  { value: "kakao", label: "카카오페이지" },
                  { value: "ridi", label: "리디" },
                ]}
              />
            </StateRow>

            <StateRow caption="Segmented · layoutId 슬라이딩">
              <Segmented
                value={seg}
                onChange={setSeg}
                className="[&_button]:min-h-11 [&_button]:sm:min-h-11"
                items={[
                  { value: "rank", label: "랭킹" },
                  { value: "new", label: "신작" },
                  { value: "free", label: "무료" },
                ]}
              />
            </StateRow>

            <StateRow caption="UnderlineTabs · 텍스트 내비">
              <UnderlineTabs
                value={tab}
                onChange={setTab}
                className="[&_button]:min-h-11 [&_button]:sm:min-h-11"
                items={[
                  { value: "all", label: "전체" },
                  { value: "toon", label: "웹툰" },
                  { value: "novel", label: "웹소설" },
                ]}
              />
            </StateRow>
          </div>

          <h3 className="mt-10 text-base font-semibold text-fg">{bi("시그니처", "Signature")}</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-line bg-card/40 p-5">
              <p className="eyebrow text-fg-3">스펙트럼 바 · 장르 믹스 (호버 스크럽)</p>
              <GenreSpectrum
                genres={DEMO_GENRES}
                height={8}
                interactive
                label="데모 장르 스펙트럼"
                className="mt-4"
              />
              <div className="mt-4 flex flex-wrap gap-1.5">
                {DEMO_GENRES.map((g) => (
                  <GenreChip key={g} genre={g} size="sm" />
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-card/40 p-5">
              <p className="eyebrow text-fg-3">커맨드 팔레트 · 통합 검색 진입점</p>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event("toonspectrum:search"))}
                className="mt-4 flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-left text-sm text-fg-3 transition-colors hover:border-line-strong hover:text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Search size={15} className="shrink-0" />
                <span className="flex-1">작품, 작가, 태그 검색…</span>
                <kbd className="inline-flex items-center gap-0.5 rounded-md border border-line bg-card px-1.5 py-0.5 font-display text-xs text-fg-3">
                  <Command size={11} />K
                </kbd>
              </button>
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-fg-3">
                <MapPin size={12} className="text-accent" />
                실제 ⌘K 팔레트를 엽니다.
              </p>
            </div>
          </div>
          </div>
          </details>
        </section>

        <PrintSpecimen />
      </div>
    </DocumentToneSurface>
  );
}
