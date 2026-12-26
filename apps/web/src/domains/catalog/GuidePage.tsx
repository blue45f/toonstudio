import { Scale, Sigma, Gauge, ShieldCheck, ArrowRight, Calculator, Check, ChevronDown, Headphones, Link2, BookOpen, Info, Play, Search, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { PlatformId } from "@/shared/lib/types";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { GoogleVidsWalkthroughDock } from "@/shared/components/GoogleVidsWalkthroughDock";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { VisualStepGuide, type VisualStepGuideStep } from "@/shared/components/VisualStepGuide";
import { GuideUxComplexityScorecardCard } from "./GuideUxComplexityScorecardCard";
import Link from "@/shared/navigation/router-link";
import { PLATFORMS } from "@/shared/lib/platforms";
import { RANK_AXES, PLATFORM_REACH_WEIGHT } from "@/shared/lib/ranking";
import { useI18n, useT } from "@/shared/lib/i18n";

import "./guide-page.css";
import "./guide-i18n";
import { copyText } from "@/shared/lib/copy-text";

type TranslationResolver = ReturnType<typeof useT>;

const INK = "var(--color-fg-2)";
const ACCENT = "var(--color-accent)";

function BayesDiagram({ t }: { t: TranslationResolver }) {
  return (
    <svg viewBox="0 0 320 150" role="img" aria-label={t("guide.diagram.bayes.aria")} className="block h-auto w-full">
      <defs>
        <marker id="bayes-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 1 L 9 5 L 0 9 z" fill={ACCENT} />
        </marker>
      </defs>
      <line x1="160" y1="18" x2="160" y2="122" stroke={ACCENT} strokeDasharray="5 4" strokeWidth="1.5" opacity="0.7" />
      <text x="160" y="14" textAnchor="middle" fontSize="11" fill={ACCENT}>{t("guide.diagram.bayes.prior")}</text>
      <line x1="24" y1="122" x2="296" y2="122" stroke={INK} strokeWidth="1.5" />
      {[3, 4, 5].map((v) => {
        const x = 24 + ((v - 3) / 2) * 272;
        return (
          <g key={v}>
            <line x1={x} y1="122" x2={x} y2="128" stroke={INK} strokeWidth="1.5" />
            <text x={x} y="141" textAnchor="middle" fontSize="11" fill={INK}>{v}.0</text>
          </g>
        );
      })}
      <circle cx="296" cy="88" r="6" fill={ACCENT} />
      <text x="296" y="76" textAnchor="end" fontSize="11" fill={INK}>{t("guide.diagram.bayes.few")}</text>
      <path d="M 288 84 Q 230 40 170 78" fill="none" stroke={ACCENT} strokeWidth="1.8" strokeDasharray="4 3" markerEnd="url(#bayes-arrow)" />
      <circle cx="161" cy="88" r="5" fill="none" stroke={ACCENT} strokeWidth="2" />
      <text x="161" y="110" textAnchor="middle" fontSize="11" fill={INK}>{t("guide.diagram.bayes.fewResult")}</text>
      <circle cx="242" cy="52" r="6" fill={INK} opacity="0.75" />
      <text x="242" y="40" textAnchor="middle" fontSize="11" fill={INK}>{t("guide.diagram.bayes.many")}</text>
      <text x="242" y="70" textAnchor="middle" fontSize="11" fill={ACCENT}>{t("guide.diagram.bayes.manyResult")}</text>
    </svg>
  );
}

function PercentileDiagram({ t }: { t: TranslationResolver }) {
  return (
    <svg viewBox="0 0 320 150" role="img" aria-label={t("guide.diagram.pct.aria")} className="block h-auto w-full">
      <rect x="252" y="18" width="44" height="104" fill={ACCENT} opacity="0.1" />
      <text x="274" y="34" textAnchor="middle" fontSize="11" fill={ACCENT}>{t("guide.diagram.pct.top1")}</text>
      <text x="274" y="48" textAnchor="middle" fontSize="11" fill={ACCENT}>{t("guide.diagram.pct.top2")}</text>
      <line x1="24" y1="122" x2="296" y2="122" stroke={INK} strokeWidth="1.5" />
      <line x1="24" y1="122" x2="24" y2="18" stroke={INK} strokeWidth="1.5" />
      <text x="160" y="141" textAnchor="middle" fontSize="11" fill={INK}>{t("guide.diagram.pct.x")}</text>
      <text x="12" y="70" textAnchor="middle" fontSize="11" fill={INK} transform="rotate(-90 12 70)">{t("guide.diagram.pct.y")}</text>
      <path d="M 24 119 C 140 117, 205 112, 248 84 S 288 30, 294 22" fill="none" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />
      <text x="120" y="105" fontSize="11" fill={INK}>{t("guide.diagram.pct.note")}</text>
    </svg>
  );
}

function ReachDiagram({ t }: { t: TranslationResolver }) {
  return (
    <div role="img" aria-label={t("guide.diagram.reach.aria")} className="space-y-3">
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-fg">{t("guide.diagram.reach.naver")}</span>
          <span className="numeral text-fg-2">×1.00</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-line/50">
          <div className="h-full rounded-full bg-accent" style={{ width: "100%" }} />
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-fg">{t("guide.diagram.reach.lezhin")}</span>
          <span className="numeral text-fg-2">×0.62</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-line/50">
          <div className="h-full rounded-full bg-accent/55" style={{ width: "62%" }} />
        </div>
      </div>
      <p className="text-xs leading-relaxed text-fg-3">{t("guide.diagram.reach.note")}</p>
    </div>
  );
}

function TrustDiagram({ t }: { t: TranslationResolver }) {
  return (
    <svg viewBox="0 0 320 140" role="img" aria-label={t("guide.diagram.trust.aria")} className="block h-auto w-full">
      <line x1="36" y1="112" x2="284" y2="112" stroke={INK} strokeWidth="1.5" />
      <text x="104" y="22" textAnchor="middle" fontSize="12" fontWeight="700" className="tabular-nums" fill="var(--color-fg)">
        ×1.00~1.06
      </text>
      <rect x="76" y="30" width="56" height="82" rx="8" fill={ACCENT} />
      <text x="104" y="130" textAnchor="middle" fontSize="11" fill={INK}>
        {t("guide.diagram.trust.real")}
      </text>
      <text x="216" y="42" textAnchor="middle" fontSize="12" fontWeight="700" className="tabular-nums" fill="var(--color-fg)">
        ×0.78~0.80
      </text>
      <rect x="188" y="50" width="56" height="62" rx="8" fill="var(--color-fg-3)" opacity="0.72" />
      <text x="216" y="130" textAnchor="middle" fontSize="11" fill={INK}>
        {t("guide.diagram.trust.est")}
      </text>
    </svg>
  );
}

function PillarFigure({
  icon: Icon,
  sub,
  diagram,
  formula,
  t,
}: {
  icon: LucideIcon;
  sub: string;
  diagram: ReactNode;
  formula: string;
  t: TranslationResolver;
}) {
  return (
    <figure className="m-0 overflow-hidden rounded-2xl border border-line/70 bg-card/60">
      <figcaption className="flex items-center gap-2 border-b border-line/60 px-4 py-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="text-xs font-medium text-fg-3">{sub}</span>
      </figcaption>
      <div className="p-4">{diagram}</div>
      <details className="border-t border-line/60 px-4">
        <summary className="flex min-h-11 cursor-pointer items-center py-2 text-xs font-medium text-fg-3 transition-colors hover:text-accent [word-break:keep-all]">
          {t("guide.formula.toggle")}
        </summary>
        <code className="mb-3 block rounded-lg bg-raised px-3 py-2 text-xs leading-relaxed text-fg-2">
          {formula}
        </code>
      </details>
    </figure>
  );
}

type Pillar = {
  icon: LucideIcon;
  title: string;
  sub: string;
  body: string;
  diagram: ReactNode;
  formula: string;
};

function buildPillars(t: TranslationResolver): Pillar[] {
  return [
    {
      icon: Scale,
      title: t("guide.pillar.bayes.title"),
      sub: t("guide.pillar.bayes.sub"),
      body: t("guide.pillar.bayes.body"),
      diagram: <BayesDiagram t={t} />,
      formula: t("guide.pillar.bayes.formula"),
    },
    {
      icon: Sigma,
      title: t("guide.pillar.percentile.title"),
      sub: t("guide.pillar.percentile.sub"),
      body: t("guide.pillar.percentile.body"),
      diagram: <PercentileDiagram t={t} />,
      formula: t("guide.pillar.percentile.formula"),
    },
    {
      icon: Gauge,
      title: t("guide.pillar.reach.title"),
      sub: t("guide.pillar.reach.sub"),
      body: t("guide.pillar.reach.body"),
      diagram: <ReachDiagram t={t} />,
      formula: t("guide.pillar.reach.formula"),
    },
    {
      icon: ShieldCheck,
      title: t("guide.pillar.trust.title"),
      sub: t("guide.pillar.trust.sub"),
      body: t("guide.pillar.trust.body"),
      diagram: <TrustDiagram t={t} />,
      formula: t("guide.pillar.trust.formula"),
    },
  ];
}

function reachTierKey(w: number): string {
  if (w >= 0.9) return "guide.tier.major";
  if (w >= 0.7) return "guide.tier.large";
  if (w >= 0.5) return "guide.tier.mid";
  return "guide.tier.small";
}

const VOTE_PRESETS = [10, 800, 10_000] as const;
const GUIDE_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["reader-guide"];
const GUIDE_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const PLATFORM_EN_NAMES: Partial<Record<PlatformId, string>> = {
  "naver-webtoon": "Naver Webtoon", "naver-series": "Naver Series", "kakao-page": "KakaoPage",
  "kakao-webtoon": "Kakao Webtoon", ridi: "RIDI", munpia: "Munpia", joara: "Joara",
  novelpia: "Novelpia", lezhin: "Lezhin Comics", bomtoon: "Bomtoon", toptoon: "Toptoon",
  postype: "Postype", mrblue: "Mr.Blue", comico: "Comico", toomics: "Toomics",
  bookcube: "Bookcube", onestory: "Onestory", kyobo: "Kyobo Book", yes24: "YES24", kmas: "KMAS Archive",
};

export function GuidePage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);

  const pillars = buildPillars(t);
  const reachRows = (Object.entries(PLATFORM_REACH_WEIGHT) as [PlatformId, number][])
    .map(([id, w]) => ({ id, w, p: PLATFORMS[id] }))
    .filter((r) => r.p)
    .sort((a, b) => b.w - a.w);

  const [simPlatformId, setSimPlatformId] = useState<PlatformId>(
    () => reachRows[0]?.id ?? ("naver-webtoon" as PlatformId),
  );
  const [simVotes, setSimVotes] = useState<number>(800);
  const [simRawRating, setSimRawRating] = useState<number>(4.8);
  const [simProvenance, setSimProvenance] = useState<"real" | "estimated">("real");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const methodRef = useRef<HTMLDetailsElement>(null);

  // 목차 앵커나 주소의 #guide-* 로 들어오면 접힌 계산법을 먼저 펼친다.
  useEffect(() => {
    const open = () => {
      if (window.location.hash.startsWith("#guide-") && methodRef.current) methodRef.current.open = true;
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const activeReachWeight = PLATFORM_REACH_WEIGHT[simPlatformId] ?? 1.0;
  const trustFactor = simProvenance === "real" ? 1.05 : 0.79;
  const bayesianRating = (4.0 * 800 + simRawRating * simVotes) / (800 + simVotes);
  const calibratedIndex = Math.round(100 * (bayesianRating / 5.0) * activeReachWeight * trustFactor);

  const handleCopyGuideUrl = async () => {
    setCopiedUrl(await copyText(`${window.location.origin}/guide`));
  };

  const guideMore: MoreItem[] = [
    {
      id: "copy",
      label: copiedUrl ? pickLang("안내 링크 복사됨", "Guide link copied") : pickLang("안내 링크 복사", "Copy guide link"),
      icon: copiedUrl ? Check : Link2,
      onSelect: () => void handleCopyGuideUrl(),
    },
    { id: "manual", label: pickLang("창작 스튜디오 제작 매뉴얼", "Creator Studio Manual"), to: "/studio/manual", icon: BookOpen },
    { id: "about", label: t("guide.cta.about"), to: "/about", icon: Info },
  ];

  return (
    <Container size="prose" className="py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="crossroads"
        size="hero"
        title={pickLang("길잡이", "Guide")}
        titleId="guide-title"
        action={{ label: pickLang("찾기", "Find"), to: "/search", icon: Search }}
        more={guideMore}
        moreLabel={pickLang("더보기", "More")}
        corner={<SiteContextualSubNav pathnameOverride="/guide" />}
      />

      <nav
        aria-label={pickLang("빠른 시작 바로가기", "Quick start shortcuts")}
        data-testid="guide-quick-start-bar"
        className="mt-4 flex flex-wrap gap-2"
      >
        {[
          { href: "/discover", ko: "작품 둘러보기", en: "Browse titles" },
          { href: "/create", ko: "바로 그리기", en: "Start drawing" },
          { href: "/about/workflow", ko: "5단계 제작 흐름", en: "5-step workflow" },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="inline-flex min-h-11 flex-1 items-center justify-between gap-2 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:border-accent hover:bg-accent-soft hover:text-accent motion-reduce:transition-none [word-break:keep-all] sm:flex-initial"
          >
            <span>{pickLang(item.ko, item.en)}</span>
            <ArrowRight size={14} aria-hidden="true" className="shrink-0" />
          </Link>
        ))}
      </nav>

      <PictureGrid label={pickLang("하고 싶은 일", "What to do")} min="8rem" className="mt-4">
        <PictureTile label={pickLang("랭킹", "Ranking")} scene="weigh" ratio="wide" to="/ranking" />
        <PictureTile label={pickLang("둘러보기", "Browse")} scene="map" ratio="wide" to="/discover" />
        <PictureTile label={pickLang("그리기", "Draw")} scene="train" ratio="wide" to="/studio" />
        <PictureTile label={pickLang("도움말", "Help")} scene="story" ratio="wide" to="/help" />
      </PictureGrid>

      <div className="mt-4">
        <AtelierPageVisualHero
          testId="guide-atelier-visual-hero"
          imageSrc={GUIDE_HERO.src}
          imageAlt={pickLang(GUIDE_HERO.altKo, GUIDE_HERO.altEn)}
          eyebrow={pickLang(GUIDE_HERO.eyebrowKo, GUIDE_HERO.eyebrowEn)}
          title={pickLang(GUIDE_HERO.titleKo, GUIDE_HERO.titleEn)}
          subtitle={pickLang(GUIDE_HERO.subtitleKo, GUIDE_HERO.subtitleEn)}
          chips={GUIDE_HERO.chips.map((chip) => ({
            label: pickLang(chip.labelKo, chip.labelEn),
            value: pickLang(chip.valueKo, chip.valueEn),
          }))}
          actions={
            GUIDE_AUDIO_GUIDE ? (
              <div className="grid w-full gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="guide-audio-brief-toggle"
                    aria-pressed={heroAudioOpen}
                    onClick={() => setHeroAudioOpen((open) => !open)}
                    className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                      heroAudioOpen
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {heroAudioOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                    <Headphones size={14} aria-hidden="true" className="shrink-0" />
                    <span>
                      {heroAudioOpen
                        ? pickLang("오디오 가이드 닫기", "Close audio guide")
                        : pickLang("랭킹·발견 오디오 가이드 듣기", "Listen to ranking & discovery audio guide")}
                    </span>
                  </button>
                </div>
                {heroAudioOpen ? (
                  <audio
                    controls
                    preload="none"
                    src={GUIDE_AUDIO_GUIDE.src}
                    aria-label={pickLang(GUIDE_AUDIO_GUIDE.titleKo, GUIDE_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={GUIDE_AUDIO_GUIDE.captionsSrc}
                      srcLang="ko"
                      label={pickLang("한국어 자막", "Korean captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            ) : null
          }
        />
      </div>

      <details id="guide-method" ref={methodRef} className="guide-fold mt-4">
        <summary className="min-h-11 [word-break:keep-all]">{t("guide.title")}</summary>
        <div className="px-4 pb-5">
        <p className="mt-3 text-base leading-relaxed text-fg-2">{t("guide.lede")}</p>
        <div className="mt-4 rounded-lg border border-line bg-panel/40 p-4">
          <p className="text-xs font-medium text-fg-3">{t("guide.toc.label")}</p>
          <nav aria-label={t("guide.toc.label")} className="mt-3 flex flex-wrap gap-2">
            {[
              { href: "#guide-honesty", label: t("guide.toc.honesty") },
              { href: "#guide-how", label: t("guide.toc.how") },
              { href: "#guide-reach", label: t("guide.toc.reach") },
              { href: "#guide-axes", label: t("guide.toc.axes") },
              { href: "#guide-example", label: t("guide.toc.example") },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-line/60 pt-4">
            <div>
              <dt className="text-xs text-fg-3">{t("guide.summary.pillars")}</dt>
              <dd className="numeral mt-0.5 text-2xl font-bold tabular-nums text-fg">{pillars.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-3">{t("guide.summary.axes")}</dt>
              <dd className="numeral mt-0.5 text-2xl font-bold tabular-nums text-fg">{RANK_AXES.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-3">{t("guide.summary.platforms")}</dt>
              <dd className="numeral mt-0.5 text-2xl font-bold tabular-nums text-fg">{reachRows.length}</dd>
            </div>
          </dl>
        </div>

      <section id="guide-honesty" className="mt-8 scroll-mt-24 rounded-2xl border border-line bg-panel/40 p-5 sm:p-6">
        <h2 className="text-lg font-bold text-fg">
          {t("guide.honesty.title")}
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-fg-2">
          {t("guide.honesty.pre")}<strong className="text-fg">{t("guide.honesty.measured")}</strong>{t("guide.honesty.mid1")}{" "}
          <strong className="text-fg">{t("guide.honesty.estimated")}</strong>{t("guide.honesty.mid2")}{" "}
          <code className="rounded bg-raised px-1 py-0.5 text-xs text-fg-2">≈</code>{" "}
          {t("guide.honesty.mid3")}<strong className="text-fg">{t("guide.honesty.trust")}</strong>{t("guide.honesty.mid4")}
        </p>
      </section>
        </div>
      </details>

      <div id="guide-how" className="scroll-mt-24">
        <VisualStepGuide
          className="mt-10"
          heading={t("guide.how.heading")}
          steps={
            pillars.map(
              (p): VisualStepGuideStep => ({
                title: p.title,
                body: p.body,
                illustration: (
                  <PillarFigure icon={p.icon} sub={p.sub} diagram={p.diagram} formula={p.formula} t={t} />
                ),
              }),
            )
          }
        />
        <p className="mt-4 text-sm leading-relaxed text-fg-3">
          {t("guide.how.note")}
        </p>
      </div>

      <section id="guide-reach" className="mt-10 scroll-mt-24">
        <h2 className="text-xl font-bold tracking-tight text-fg">{t("guide.reach.title")}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-fg-2">
          {t("guide.reach.desc")}
        </p>
        <div className="mt-4 overflow-hidden rounded-2xl border border-line">
          {reachRows.map((r, i) => (
            <div
              key={r.id}
              className={`flex items-center gap-3 px-4 py-2.5 ${i % 2 ? "bg-card/20" : "bg-transparent"}`}
            >
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.p.color }} />
              <span className="min-w-0 flex-1 truncate text-sm text-fg">
                {isKo ? r.p.name : (PLATFORM_EN_NAMES[r.id] ?? r.p.name)}
              </span>
              <span className="shrink-0 text-xs text-fg-3">{t(reachTierKey(r.w))}</span>
              <span className="numeral w-12 shrink-0 text-right text-sm tabular-nums text-fg-2">
                ×{r.w.toFixed(2)}
              </span>
              <span aria-hidden className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-line sm:block">
                <span className="block h-full rounded-full bg-accent/70" style={{ width: `${r.w * 100}%` }} />
              </span>
            </div>
          ))}
        </div>
      </section>

      <section id="guide-axes" className="mt-10 scroll-mt-24">
        <h2 className="text-xl font-bold tracking-tight text-fg">{t("guide.axes.title")}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-fg-2">
          {t("guide.axes.desc")}
        </p>
        <details
          data-testid="guide-axes-details"
          className="mt-4 rounded-2xl border border-line bg-panel/40 px-4 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-fg transition-colors hover:text-accent motion-reduce:transition-none [word-break:keep-all]">
            <span>{pickLang("8개 랭킹 축 기준·바로가기 보기", "View all 8 ranking axes & links")}</span>
            <span className="text-xs tabular-nums text-fg-3">
              {pickLang(`${RANK_AXES.length}개 축`, `${RANK_AXES.length} axes`)}
            </span>
          </summary>
          <ol className="flex flex-col gap-2.5 border-t border-line/60 pb-4 pt-3">
            {RANK_AXES.map((a) => (
              <li key={a.key} className="rounded-2xl border border-line bg-card/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h3 className="font-bold text-fg">{t(`guide.axis.${a.key}.label`, a.label)}</h3>
                    <span className="text-xs text-fg-3">{t(`guide.axis.${a.key}.desc`, a.desc)}</span>
                  </div>
                  <Link
                    href={`/ranking?axis=${encodeURIComponent(a.key)}`}
                    data-testid={`guide-axis-link-${a.key}`}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-medium text-accent hover:border-accent/55"
                  >
                    <span>{pickLang("이 축 랭킹 보기", "Open axis")}</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                </div>
                <code className="mt-2 block rounded-lg border border-line/70 bg-raised px-3 py-2 text-xs leading-relaxed text-fg-2">
                  {t(`guide.axis.${a.key}.formula`, a.formula)}
                </code>
              </li>
            ))}
          </ol>
        </details>
      </section>

      <section id="guide-example" className="mt-10 scroll-mt-24 rounded-2xl border border-line bg-panel/40 p-5 sm:p-6">
        <h2 className="text-lg font-bold text-fg">{t("guide.example.title")}</h2>
        <p className="mt-2.5 text-sm leading-relaxed text-fg-2">
          {t("guide.example.body")}
        </p>
        <figure className="mt-4">
          <div className="space-y-3.5">
            <div>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-fg">
                  {t("guide.diagram.reach.naver")} <span className="font-normal text-fg-3">{t("guide.example.realTag")}</span>
                </span>
                <span className="numeral text-fg-2">
                  100 × 1.00({t("guide.word.reach")}) × 1.05({t("guide.word.trust")}) ≈ <strong className="text-fg">105</strong>
                </span>
              </div>
              <div
                className="h-4 overflow-hidden rounded-full bg-line/50"
                role="img"
                aria-label={t("guide.example.naverAria")}
              >
                <div className="h-full rounded-full bg-accent" style={{ width: "100%" }} />
              </div>
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-fg">
                  {t("guide.example.lezhinShort")} <span className="font-normal text-fg-3">{t("guide.example.estTag")}</span>
                </span>
                <span className="numeral text-fg-2">
                  100 × 0.62({t("guide.word.reach")}) × 0.79({t("guide.word.trust")}) ≈ <strong className="text-fg">49</strong>
                </span>
              </div>
              <div
                className="h-4 overflow-hidden rounded-full bg-line/50"
                role="img"
                aria-label={t("guide.example.lezhinAria")}
              >
                <div className="h-full rounded-full bg-fg-3" style={{ width: "46.7%" }} />
              </div>
            </div>
          </div>
          <figcaption className="mt-2 text-xs text-fg-3">
            {t("guide.example.caption")}
          </figcaption>
        </figure>
        <p className="mt-3 text-sm leading-relaxed text-fg-3">
          {t("guide.example.note")}
        </p>
      </section>

      <details
        data-testid="guide-score-simulator"
        className="mt-5 rounded-2xl border border-line bg-card px-4 py-1"
      >
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <Calculator size={15} className="text-accent" aria-hidden="true" />
              <span>{pickLang("보정 점수 직접 계산해 보기", "Try the score calculator")}</span>
            </span>
            <span data-testid="guide-sim-output" className="text-xs font-semibold tabular-nums text-accent [word-break:keep-all]">
              {pickLang(
                `베이지안 ${bayesianRating.toFixed(2)}점 (적은 평가 보정) · 보정 지수 ${calibratedIndex}`,
                `Bayesian ${bayesianRating.toFixed(2)} (sample-adjusted) · Calibrated index ${calibratedIndex}`,
              )}
            </span>
          </summary>
          <div className="border-t border-line/60 pb-4 pt-3">
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {pickLang(
              "평가 수가 적을수록 전체 평균(4.0점) 쪽으로 부드럽게 당겨 우연한 별점 쏠림을 줄이고, 평가가 쌓일수록 실제 별점에 가까워져요.",
              "When vote counts are small, scores pull smoothly toward the catalog average (4.0); as votes grow, the score converges toward the raw average.",
            )}
          </p>
          <div className="mt-2.5 rounded-xl border border-line/70 bg-panel/60 px-3 py-2">
            <svg viewBox="0 0 360 58" className="h-auto w-full text-fg-2" aria-hidden="true">
              <line x1="24" y1="42" x2="336" y2="42" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.5" strokeDasharray="3 3" />
              <path
                d="M24 42 Q 160 39 336 16"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.38"
                strokeWidth="2"
                strokeLinecap="round"
              />
              {(() => {
                const ratio = Math.min(1, Math.log10(Math.max(1, simVotes)) / 4);
                const px = 24 + ratio * 312;
                const py = 42 - ratio * 26;
                return (
                  <g className="text-accent">
                    <path
                      d={`M24 42 Q ${24 + ratio * 136} ${42 - ratio * 3} ${px.toFixed(1)} ${py.toFixed(1)}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    <circle cx={px} cy={py} r="4.5" fill="currentColor" />
                    <text x="24" y="14" fontSize="10" fill="currentColor" fontWeight="600">
                      {pickLang(`사전 평균 4.00 → 보정 ${bayesianRating.toFixed(2)}`, `Prior 4.00 → Adjusted ${bayesianRating.toFixed(2)}`)}
                    </text>
                  </g>
                );
              })()}
              <text x="336" y="54" textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.8">
                {pickLang("평가 수 증가 → 실제 별점 수렴", "More votes → raw rating")}
              </text>
            </svg>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-fg-3">
              <span>{pickLang("플랫폼 규모 반영", "Platform reach")}</span>
              <select
                data-testid="guide-sim-platform-select"
                value={simPlatformId}
                onChange={(e) => setSimPlatformId(e.target.value as PlatformId)}
                className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-medium text-fg"
              >
                {reachRows.map((row) => {
                  const label = isKo ? row.p.name : (PLATFORM_EN_NAMES[row.id] ?? row.p.name);
                  return (
                    <option key={row.id} value={row.id}>
                      {label} (×{row.w.toFixed(2)})
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-fg-3">
              <span>{pickLang("원 별점 선택", "Raw rating")}</span>
              <select
                data-testid="guide-sim-rating-select"
                value={String(simRawRating)}
                onChange={(e) => setSimRawRating(Number(e.target.value))}
                className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-medium text-fg"
              >
                {[3.6, 4.2, 4.6, 4.8, 5.0].map((val) => (
                  <option key={val} value={String(val)}>
                    ★ {val.toFixed(1)}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col gap-1 text-xs text-fg-3">
              <span>{pickLang("데이터 출처 구분", "Data provenance")}</span>
              <div className="flex gap-1.5">
                {(
                  [
                    ["real", pickLang("실측 (×1.05)", "Measured (×1.05)")],
                    ["estimated", pickLang("추정 (×0.79)", "Estimated (×0.79)")],
                  ] as const
                ).map(([provId, label]) => (
                  <button
                    key={provId}
                    type="button"
                    aria-pressed={simProvenance === provId}
                    data-testid={`guide-sim-prov-${provId}`}
                    onClick={() => setSimProvenance(provId)}
                    className={
                      simProvenance === provId
                        ? "min-h-11 flex-1 rounded-xl border border-accent/55 bg-accent-soft px-2 text-xs font-semibold text-accent"
                        : "min-h-11 flex-1 rounded-xl border border-line bg-panel px-2 text-xs font-medium text-fg-2 hover:bg-raised"
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-1 space-y-1 text-xs text-fg-3" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  <span className="w-14 shrink-0">{pickLang("실측 가중", "Measured")}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/60">
                    <span
                      className={simProvenance === "real" ? "block h-full rounded-full bg-accent" : "block h-full rounded-full bg-fg-3/50"}
                      style={{ width: "100%" }}
                    />
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-14 shrink-0">{pickLang("추정 가중", "Estimated")}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/60">
                    <span
                      className={simProvenance === "estimated" ? "block h-full rounded-full bg-accent" : "block h-full rounded-full bg-fg-3/50"}
                      style={{ width: "75%" }}
                    />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-fg-3">{pickLang("참여 평가 수:", "Vote count:")}</span>
            {VOTE_PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={simVotes === v}
                data-testid={`guide-sim-votes-${v}`}
                onClick={() => setSimVotes(v)}
                className={
                  simVotes === v
                    ? "min-h-11 rounded-full border border-accent/55 bg-accent-soft px-3 text-xs font-semibold tabular-nums text-accent"
                    : "min-h-11 rounded-full border border-line bg-panel px-3 text-xs tabular-nums text-fg-2 hover:bg-raised"
                }
              >
                {v.toLocaleString(isKo ? "ko-KR" : "en-US")}
              </button>
            ))}
          </div>
          </div>
      </details>

      <details
        data-testid="guide-ux-complexity-details"
        className="mt-8 rounded-2xl border border-line bg-panel/40 px-5 py-2"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-fg transition-colors hover:text-accent motion-reduce:transition-none [word-break:keep-all]">
          <span>
            {pickLang(
              "화면별 단순화 진단 결과",
              "Screen simplicity scorecard",
            )}
          </span>
          <span className="text-xs tabular-nums text-fg-3">
            {pickLang("실측 5개 화면", "5 audited screens")}
          </span>
        </summary>
        <div className="border-t border-line/60 pb-4">
          <GuideUxComplexityScorecardCard isKo={isKo} />
        </div>
      </details>

      <details
        data-testid="guide-vids-walkthrough-fold"
        className="group mt-4 rounded-2xl border border-line bg-panel/40 px-5 py-2 [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span>{pickLang("10초 내보내기 흐름 · 집중음 보기", "10s export preview & focus audio")}</span>
          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-accent transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/60 pb-4 pt-3">
          <GoogleVidsWalkthroughDock videoId="vids-export-3choices" audioId="lyria-manuscript-proof-calm" />
        </div>
      </details>
    </Container>
  );
}
