import { Download, Link2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { benchmarkAboutLinks } from "./benchmark-about-links";
import { BENCHMARK_3D_STUDIO_DATASET } from "./benchmark-3d-studio-data";
import { BENCHMARK_AI_ASSIST_DATASET } from "./benchmark-ai-assist-data";
import { BENCHMARK_BRUSHES_DATASET } from "./benchmark-brushes-data";
import { BENCHMARK_COLLAB_OFFICE_DATASET } from "./benchmark-collab-office-data";
import { downloadBenchmarkDetailCsv, parseBenchmarkLevelFilter } from "./benchmark-detail-csv";
import { BENCHMARK_FILTERS_DATASET } from "./benchmark-filters-data";
import {
  BENCHMARK_SUPPORT_META,
  filterBenchmarkRows,
  pickBenchmarkText,
  summarizeToolSupport,
  type BenchmarkDataset,
  type BenchmarkLocale,
} from "./benchmark-types";
import { BenchmarkFooterSections, BenchmarkRowItem } from "./BenchmarkDetailPrimitives";
import { BenchmarkSupportBar, BenchmarkSupportLegend } from "./BenchmarkSupportBar";

import { BENCHMARK_SUITE_NAV, BenchmarkSwitch, copyPageAddress } from "@/domains/marketing/public/benchmark-navigation";
import { PageShell } from "@/shared/components/layout/PageShell";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

type LevelFilter = "all" | "full" | "watch";

const COPY = {
  ko: {
    more: "더보기",
    copyLink: "주소 복사",
    exportCsv: "CSV 저장",
    chart: "도구별 지원",
    rows: "비교 항목",
    search: "항목 찾기",
    group: "분류",
    groupAll: "모든 분류",
    level: "지원 수준",
    levels: { all: "모든 수준", full: "완전 지원", watch: "고치는 중" },
    tools: "비교할 도구",
    allTools: "모두 보기",
    topTools: "세 개만 보기",
    count: (shown: number, total: number) => `${total}개 중 ${shown}개`,
    empty: "맞는 항목이 없어요",
    reset: "조건 지우기",
    facts: { items: "항목", tools: "도구", full: "툰스튜디오 완전 지원", cost: "브라우저 로컬 비용" },
    hint: "막대는 지금 보이는 항목의 지원 상태를 그대로 센 것이고 따로 매긴 점수가 아닙니다.",
    hud: "지금 보이는 항목의 지원 현황",
  },
  en: {
    more: "More",
    copyLink: "Copy link",
    exportCsv: "Save CSV",
    chart: "Support by tool",
    rows: "Criteria",
    search: "Find a feature",
    group: "Group",
    groupAll: "All groups",
    level: "Support level",
    levels: { all: "Any level", full: "Full support", watch: "In progress" },
    tools: "Tools",
    allTools: "Show all",
    topTools: "Show three",
    count: (shown: number, total: number) => `${shown} of ${total}`,
    empty: "No matching feature",
    reset: "Clear filters",
    facts: { items: "Criteria", tools: "Tools", full: "ToonStudio full support", cost: "Local browser cost" },
    hint: "Bars simply count the support status of the rows shown. They are not separate scores.",
    hud: "Support across the rows shown",
  },
} as const;

export function BenchmarkDetailPage({ dataset }: { readonly dataset: BenchmarkDataset }) {
  const lang = useI18n((state) => state.lang);
  const locale: BenchmarkLocale = lang === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = BENCHMARK_SUITE_NAV.find((item) => item.id === dataset.id);
  const competitors = useMemo(() => dataset.tools.filter((tool) => tool.id !== "toonstudio"), [dataset.tools]);

  const [group, setGroup] = useState<string>(() => {
    const raw = searchParams.get("group");
    return raw && dataset.subGroups.some((item) => item.id === raw) ? raw : "all";
  });
  const [query, setQuery] = useState<string>(() => searchParams.get("q") ?? "");
  const [level, setLevel] = useState<LevelFilter>(() => parseBenchmarkLevelFilter(searchParams.get("level")));
  const [competitorIds, setCompetitorIds] = useState<readonly string[]>(() => competitors.map((tool) => tool.id));

  const applyFilters = (next: { readonly group?: string; readonly query?: string; readonly level?: LevelFilter }) => {
    const merged = { group, query, level, ...next };
    setGroup(merged.group);
    setQuery(merged.query);
    setLevel(merged.level);
    const params = new URLSearchParams(searchParams);
    const write = (key: string, value: string, empty: string) => {
      if (value === empty) params.delete(key);
      else params.set(key, value);
    };
    write("group", merged.group, "all");
    write("q", merged.query.trim(), "");
    write("level", merged.level, "all");
    setSearchParams(params, { replace: true });
  };

  const toggleTool = (toolId: string) => {
    setCompetitorIds((ids) => {
      if (!ids.includes(toolId)) return [...ids, toolId];
      return ids.length <= 1 ? ids : ids.filter((id) => id !== toolId);
    });
  };

  const visibleTools = useMemo(
    () => dataset.tools.filter((tool) => tool.id === "toonstudio" || competitorIds.includes(tool.id)),
    [dataset.tools, competitorIds],
  );
  const rows = useMemo(
    () => filterBenchmarkRows(dataset.rows, { subGroupId: group, query, levelFilter: level, locale }),
    [dataset.rows, group, query, level, locale],
  );
  const ours = summarizeToolSupport(rows, "toonstudio");
  const activeGroup = dataset.subGroups.find((item) => item.id === group);

  useDocumentTitle(`${pickBenchmarkText(dataset.title, locale)} · ToonStudio`);
  useMetaDescription(pickBenchmarkText(dataset.subtitle, locale));

  return (
    <PageShell surfaceKind="explanation">
      <div className="grid gap-8">
        <SceneHead
          scene={page?.scene ?? "podium"}
          size="strip"
          title={page ? page.label[locale] : pickBenchmarkText(dataset.shortLabel, locale)}
          corner={<BenchmarkSwitch family="suites" locale={locale} currentPath={dataset.path} />}
          moreLabel={copy.more}
          more={[
            { id: "copy", label: copy.copyLink, icon: Link2, onSelect: () => void copyPageAddress(locale, location) },
            { id: "csv", label: copy.exportCsv, icon: Download, onSelect: () => downloadBenchmarkDetailCsv(dataset, rows, visibleTools, locale) },
            ...benchmarkAboutLinks(locale),
          ]}
        />
        <PageExtra>
          <div className="grid gap-4 text-sm leading-6 text-fg-2">
            <p className="text-base font-bold text-fg">{pickBenchmarkText(dataset.title, locale)}</p>
            <p>{pickBenchmarkText(dataset.subtitle, locale)}</p>
            <dl className="flex flex-wrap gap-x-8 gap-y-3">
              {([
                [copy.facts.items, dataset.rows.length],
                [copy.facts.tools, dataset.tools.length],
                [copy.facts.full, `${summarizeToolSupport(dataset.rows, "toonstudio").full}/${dataset.rows.length}`],
                [copy.facts.cost, "₩0"],
              ] as const).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="text-lg font-bold tabular-nums text-fg">{value}</dd>
                </div>
              ))}
            </dl>
            <SurfaceTelemetryAudioHud
              testId="benchmark-detail-telemetry-hud"
              audioButtonTestId="benchmark-detail-audio-btn"
              locale={locale}
              title={copy.hud}
              summaryBadge={`${ours.full}/${rows.length}`}
              segments={[
                { id: "full", label: BENCHMARK_SUPPORT_META.full.shortLabel[locale], value: ours.full, tone: "good" },
                { id: "partial", label: BENCHMARK_SUPPORT_META.partial.shortLabel[locale], value: ours.partial + ours.plugin, tone: "warn" },
                { id: "none", label: BENCHMARK_SUPPORT_META.none.shortLabel[locale], value: ours.none, tone: "muted" },
              ]}
            />
            <p>{copy.hint}</p>
            <p>{pickBenchmarkText(dataset.scopeNote, locale)}</p>
          </div>
        </PageExtra>

        <section aria-label={copy.chart} data-testid="benchmark-support-chart">
          <ul className="grid gap-y-6 lg:gap-y-5">
            {visibleTools.map((tool) => (
              <li key={tool.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-4">
                <span className={tool.id === "toonstudio" ? "truncate font-bold text-fg" : "truncate text-fg-2"}>{tool.shortName}</span>
                <BenchmarkSupportBar summary={summarizeToolSupport(rows, tool.id)} locale={locale} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-label={copy.rows} className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-full sm:basis-64">
              <span className="sr-only">{copy.search}</span>
              <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-2" />
              <input
                type="search"
                value={query}
                onChange={(event) => applyFilters({ query: event.target.value })}
                placeholder={copy.search}
                className="min-h-11 w-full rounded-lg border border-line-strong bg-card pl-10 pr-3 text-base text-fg placeholder:text-fg-2 focus-visible:outline-2 focus-visible:outline-accent"
              />
            </label>
            <MoreMenu
              label={copy.group}
              text={activeGroup ? pickBenchmarkText(activeGroup.label, locale) : copy.groupAll}
              items={[{ id: "all", label: copy.groupAll }, ...dataset.subGroups.map((item) => ({ id: item.id, label: pickBenchmarkText(item.label, locale) }))]
                .map((item) => ({ ...item, active: item.id === group, onSelect: () => applyFilters({ group: item.id }) }))}
            />
            <MoreMenu
              label={copy.level}
              text={copy.levels[level]}
              items={(["all", "full", "watch"] as const).map((id) => ({ id, label: copy.levels[id], active: id === level, onSelect: () => applyFilters({ level: id }) }))}
            />
            <MoreMenu
              label={copy.tools}
              text={`${copy.tools} ${visibleTools.length}`}
              items={[
                { id: "all-tools", label: copy.allTools, onSelect: () => setCompetitorIds(competitors.map((tool) => tool.id)) },
                { id: "top-tools", label: copy.topTools, onSelect: () => setCompetitorIds(competitors.slice(0, 3).map((tool) => tool.id)) },
                ...competitors.map((tool) => ({ id: tool.id, label: tool.shortName, active: competitorIds.includes(tool.id), onSelect: () => toggleTool(tool.id) })),
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p role="status" data-testid="benchmark-row-count" className="text-sm tabular-nums text-fg-2">{copy.count(rows.length, dataset.rows.length)}</p>
            <BenchmarkSupportLegend locale={locale} />
          </div>
          {rows.length === 0 ? (
            <div className="grid justify-items-center gap-3 py-10">
              <p className="font-bold text-fg">{copy.empty}</p>
              <button
                type="button"
                onClick={() => applyFilters({ group: "all", query: "", level: "all" })}
                className="min-h-11 rounded-lg border border-line-strong bg-card px-4 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {copy.reset}
              </button>
            </div>
          ) : (
            <ul>{rows.map((row) => <BenchmarkRowItem key={row.id} row={row} tools={visibleTools} locale={locale} />)}</ul>
          )}
        </section>

        <BenchmarkFooterSections dataset={dataset} locale={locale} />
      </div>
    </PageShell>
  );
}

export function BenchmarkBrushesPage() {
  return <BenchmarkDetailPage dataset={BENCHMARK_BRUSHES_DATASET} />;
}

export function BenchmarkFiltersPage() {
  return <BenchmarkDetailPage dataset={BENCHMARK_FILTERS_DATASET} />;
}

export function BenchmarkCollabOfficePage() {
  return <BenchmarkDetailPage dataset={BENCHMARK_COLLAB_OFFICE_DATASET} />;
}

export function Benchmark3dStudioPage() {
  return <BenchmarkDetailPage dataset={BENCHMARK_3D_STUDIO_DATASET} />;
}

export function BenchmarkAiAssistPage() {
  return <BenchmarkDetailPage dataset={BENCHMARK_AI_ASSIST_DATASET} />;
}
