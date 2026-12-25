import { ArrowRight, Download, Link2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { AtelierBeforeAfterSplitCurtain } from "./AtelierBeforeAfterSplitCurtain";
import { benchmarkAboutLinks } from "./benchmark-about-links";
import { ALL_BENCHMARK_DATASETS } from "./benchmark-datasets";
import { downloadBenchmarkHubCsv, parseBenchmarkRoleParam } from "./benchmark-hub-csv";
import { BENCHMARK_PEER_DOMAIN_CATALOG, CREATOR_BENCHMARK_ROLES, type CreatorBenchmarkRoleId } from "./benchmark-hub-roles-data";
import {
  BENCHMARK_CROSS_LINKS,
  BENCHMARK_SNAPSHOT_DATE,
  pickBenchmarkText,
  summarizeToolSupport,
  type BenchmarkLocale,
} from "./benchmark-types";
import { BenchmarkCrossLinks } from "./BenchmarkCrossLinks";
import { BenchmarkHubIntro } from "./BenchmarkHubIntro";
import { BenchmarkHubRoleExplorer } from "./BenchmarkHubRoleExplorer";
import { BenchmarkSupportBar, BenchmarkSupportLegend } from "./BenchmarkSupportBar";
import { GlobalCompetitorLandscapeSection } from "./GlobalCompetitorLandscapeSection";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { BENCHMARK_SUITE_NAV, BenchmarkSwitch, TrademarkLine, copyPageAddress } from "@/domains/marketing/public/benchmark-navigation";
import { UiUxDesignComparisonSection } from "@/domains/marketing/public/ui-ux-design-comparison";
import { EcosystemBenchmarkVisualDeck } from "@/domains/showcase/public/ecosystem-benchmark-deck";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageShell } from "@/shared/components/layout/PageShell";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

const COPY = {
  ko: {
    title: "비교",
    docTitle: "ToonStudio 세부 항목별 기술 벤치마크 5종",
    metaDescription:
      "브러시, 필터, 실시간 협업과 가상 오피스, 3D/CAD/조형, AI 보조와 Rights BOM을 경쟁 도구와 1:1로 실측 대조한 기술 벤치마크 허브입니다.",
    more: "더보기",
    copyLink: "주소 복사",
    exportCsv: "CSV 저장",
    suites: "기능 비교",
    peers: "비교마다 보는 것",
    ecosystem: "웹툰 서비스 지도",
    curtain: "선화에서 완성까지",
    design: "화면 비교",
    landscape: "경쟁 제품",
    charter: "비교하는 원칙",
    cross: "이어 보기",
    axes: (services: number, axes: number) => `서비스 ${services} · 항목 ${axes}`,
    principles: [
      ["된 것과 안 된 것을 나눕니다", "코드로 동작하는 항목만 현재 구현(Current)으로 적고, `.skp` 256 MiB 브라우저 가드나 경량 스컬프 한계처럼 제약도 그대로 적습니다."],
      ["항목마다 파일 경로를 붙입니다", "모든 비교 항목에 저장소 경로를 붙이고, 그 파일이 정말 있는지 시험이 확인합니다."],
      ["다른 도구가 나은 곳도 적습니다", "CSP Assets, Rebelle 유화, Photoshop Firefly, Blender DCC, Shapr3D CAD, Nomad 스컬프처럼 앞서는 영역을 그대로 밝힙니다."],
    ],
  },
  en: {
    title: "Compare",
    docTitle: "ToonStudio 5-Domain Granular Technical Benchmarks",
    metaDescription:
      "Inspect granular 1:1 benchmarks across brushes, filters, realtime collaboration, 3D/CAD/sculpt and deterministic AI assist with verified codebase evidence.",
    more: "More",
    copyLink: "Copy link",
    exportCsv: "Save CSV",
    suites: "Feature comparisons",
    peers: "What each one covers",
    ecosystem: "Webtoon service map",
    curtain: "From line art to finish",
    design: "Screen comparison",
    landscape: "Competing products",
    charter: "How we compare",
    cross: "Keep reading",
    axes: (services: number, axes: number) => `${services} services · ${axes} criteria`,
    principles: [
      ["We separate done from not done", "Only live code is marked Current, and limits such as the 256 MiB `.skp` guard or lite sculpting are written down."],
      ["Every row cites a file", "Each criterion names real repository files, and tests check that they exist."],
      ["We say where others are stronger", "CSP, Rebelle, Photoshop, Blender, Shapr3D, Nomad, Magma, Gather and Tooning Plus are credited where they lead."],
    ],
  },
} as const;

function Section({ title, count, children }: { readonly title: string; readonly count?: number; readonly children: ReactNode }) {
  return (
    <SiteDisclosure
      title={<h2>{title}</h2>}
      badge={count === undefined ? undefined : <span className="text-sm font-bold tabular-nums text-fg-2">{count}</span>}
    >
      {children}
    </SiteDisclosure>
  );
}

export function BenchmarkHubPage() {
  const lang = useI18n((state) => state.lang);
  const locale: BenchmarkLocale = lang === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [roleId, setRoleId] = useState<CreatorBenchmarkRoleId>(() => parseBenchmarkRoleParam(searchParams.get("role")));
  const role = CREATOR_BENCHMARK_ROLES.find((item) => item.id === roleId);
  const benchHero = resolveAtelierUltraHeroLocale("eng-benchmark-lab", locale);

  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const selectRole = (next: CreatorBenchmarkRoleId) => {
    setRoleId(next);
    const params = new URLSearchParams(searchParams);
    if (next === "all") params.delete("role");
    else params.set("role", next);
    setSearchParams(params, { replace: true });
  };

  return (
    <PageShell surfaceKind="explanation">
      <div className="grid gap-8">
        <SceneHead
          scene="paperboats"
          size="strip"
          title={copy.title}
          corner={<BenchmarkSwitch family="suites" locale={locale} currentPath="/about/technology/benchmarks" />}
          moreLabel={copy.more}
          more={[
            { id: "copy", label: copy.copyLink, icon: Link2, onSelect: () => void copyPageAddress(locale, location) },
            { id: "csv", label: copy.exportCsv, icon: Download, onSelect: () => downloadBenchmarkHubCsv(ALL_BENCHMARK_DATASETS, locale) },
            ...benchmarkAboutLinks(locale),
          ]}
        />
        <BenchmarkHubIntro locale={locale} />
        <AtelierPageVisualHero
          {...benchHero}
          testId="benchmark-hub-visual-hero"
          actions={(
            <AtelierDockedMediaDeck
              ko={locale !== "en"}
              heroPreview={{ src: benchHero.imageSrc, alt: benchHero.imageAlt }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[6]}
              audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[2]}
              visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[5]}
              testIdPrefix="benchmark-hub-media"
            />
          )}
        />

        <BenchmarkHubRoleExplorer locale={locale} selectedRoleId={roleId} onSelectRole={selectRole} />

        <section aria-labelledby="benchmark-suites-heading" className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h2 id="benchmark-suites-heading" className="scroll-mt-24 text-xl font-bold text-fg">{copy.suites}</h2>
            <BenchmarkSupportLegend locale={locale} />
          </div>
          <ul>
            {ALL_BENCHMARK_DATASETS.map((dataset) => {
              const summary = summarizeToolSupport(dataset.rows, "toonstudio");
              const highlighted = roleId !== "all" && Boolean(role?.granularSuiteIds.includes(dataset.id));
              const nav = BENCHMARK_SUITE_NAV.find((item) => item.id === dataset.id);
              return (
                <li
                  key={dataset.id}
                  data-testid={`benchmark-hub-card-${dataset.id}`}
                  data-role-highlighted={highlighted ? "true" : "false"}
                  className={cn("border-b border-line transition-opacity motion-reduce:transition-none", roleId !== "all" && !highlighted && "opacity-40")}
                >
                  <Link
                    href={dataset.path}
                    aria-label={`${nav ? nav.label[locale] : pickBenchmarkText(dataset.shortLabel, locale)} ${summary.full}/${summary.total}. ${pickBenchmarkText(dataset.title, locale)}. ${pickBenchmarkText(dataset.subtitle, locale)}`}
                    className="grid min-h-14 grid-cols-[6rem_minmax(0,1fr)_auto_auto] items-center gap-4 focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span className="font-bold text-fg">{nav ? nav.label[locale] : pickBenchmarkText(dataset.shortLabel, locale)}</span>
                    <span aria-hidden="true" className="contents"><BenchmarkSupportBar summary={summary} locale={locale} /></span>{" "}
                    <span className="text-sm tabular-nums text-fg-2">{summary.full}/{summary.total}</span>
                    <ArrowRight size={18} aria-hidden="true" className="text-fg-2" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="grid gap-2">
          <Section title={copy.peers} count={BENCHMARK_PEER_DOMAIN_CATALOG.length}>
            <dl className="grid gap-x-10 gap-y-5 text-sm leading-6 text-fg-2 md:grid-cols-2">
              {BENCHMARK_PEER_DOMAIN_CATALOG.map((domain) => (
                <div key={domain.id}>
                  <dt className="font-bold text-fg">{pickBenchmarkText(domain.label, locale)}</dt>
                  <dd>{pickBenchmarkText(domain.summary, locale)}</dd>
                  <dd>{copy.axes(domain.serviceCount, domain.axisCount)}</dd>
                  <dd>{domain.samplePeers}</dd>
                </div>
              ))}
            </dl>
          </Section>
          <Section title={copy.ecosystem} count={24}><EcosystemBenchmarkVisualDeck locale={locale} /></Section>
          <Section title={copy.curtain}><AtelierBeforeAfterSplitCurtain locale={locale} /></Section>
          <Section title={copy.design}><UiUxDesignComparisonSection locale={locale} /></Section>
          <Section title={copy.landscape}><GlobalCompetitorLandscapeSection locale={locale} /></Section>
          <Section title={copy.charter} count={copy.principles.length}>
            <div className="grid gap-x-10 gap-y-5 md:grid-cols-3">
              {copy.principles.map(([title, body]) => (
                <div key={title}>
                  <h3 className="font-bold text-fg">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-fg-2">{body}</p>
                </div>
              ))}
            </div>
          </Section>
          <Section title={copy.cross} count={BENCHMARK_CROSS_LINKS.length}><BenchmarkCrossLinks locale={locale} /></Section>
        </div>
        <TrademarkLine locale={locale} snapshotDate={BENCHMARK_SNAPSHOT_DATE} />
      </div>
    </PageShell>
  );
}
