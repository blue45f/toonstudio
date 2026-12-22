import type { ReactNode } from "react";

import { BenchmarkCrossLinks } from "./BenchmarkCrossLinks";
import { BenchmarkSupportCells } from "./BenchmarkSupportBar";
import { SUPPORT_TONE_CLASS } from "./benchmark-support-tone";
import {
  BENCHMARK_CROSS_LINKS,
  BENCHMARK_MATURITY_META,
  BENCHMARK_SUPPORT_META,
  pickBenchmarkText,
  type BenchmarkDataset,
  type BenchmarkLocale,
  type BenchmarkRow,
  type BenchmarkToolProfile,
} from "./benchmark-types";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { cn } from "@/shared/lib/utils";

const COPY = {
  ko: {
    origin: "어디서 배웠나",
    evidence: "근거 코드",
    limit: "아직 못 하는 것",
    tradeoffs: "경쟁 도구가 앞서는 영역",
    tradeoffsNote: "툰스튜디오가 언제나 가장 좋은 선택은 아닙니다. 다른 도구가 나은 곳을 그대로 적었습니다.",
    edge: "앞서는 점",
    ours: "툰스튜디오는",
    profiles: "도구 소개",
    pricing: "가격",
    platform: "환경",
    takeaway: "눈여겨본 점",
    strength: "강점",
    next: "이어 보기",
  },
  en: {
    origin: "Where it comes from",
    evidence: "Code",
    limit: "Not there yet",
    tradeoffs: "Where competitors lead",
    tradeoffsNote: "ToonStudio is not the best choice every time. These are the areas where other tools are stronger.",
    edge: "Their edge",
    ours: "ToonStudio",
    profiles: "About the tools",
    pricing: "Pricing",
    platform: "Platforms",
    takeaway: "What we looked at",
    strength: "Strengths",
    next: "Keep reading",
  },
} as const;

/** 비교 항목 한 줄. 닫으면 제목과 색 칸, 열면 도구별 설명과 근거. */
export function BenchmarkRowItem({ row, tools, locale }: {
  readonly row: BenchmarkRow;
  readonly tools: readonly BenchmarkToolProfile[];
  readonly locale: BenchmarkLocale;
}) {
  const copy = COPY[locale];
  const levelOf = (toolId: string) => row.cells[toolId]?.level ?? "none";
  return (
    <li data-testid={`benchmark-row-${row.id}`} className="border-b border-line">
      <details>
        <summary
          data-testid={`benchmark-evidence-toggle-${row.id}`}
          className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden"
        >
          <h3 className="text-base font-bold text-fg">{pickBenchmarkText(row.title, locale)}</h3>
          <BenchmarkSupportCells locale={locale} cells={tools.map((tool) => ({ id: tool.id, name: tool.shortName, level: levelOf(tool.id) }))} />
        </summary>
        <div className="grid gap-6 pb-6 text-sm leading-6 text-fg-2">
          <p className="font-semibold">{pickBenchmarkText(row.metricTag, locale)}</p>
          <dl className="grid gap-x-10 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {tools.map((tool) => {
              const cell = row.cells[tool.id];
              const level = levelOf(tool.id);
              return (
                <div key={tool.id}>
                  <dt className="flex items-center gap-2 font-bold text-fg">
                    <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-sm", SUPPORT_TONE_CLASS[level])} />
                    {tool.name}
                    <span className="font-normal text-fg-2">{pickBenchmarkText(BENCHMARK_SUPPORT_META[level].shortLabel, locale)}</span>
                  </dt>
                  <dd>{cell ? pickBenchmarkText(cell.summary, locale) : null}</dd>
                </div>
              );
            })}
          </dl>
          <dl data-testid={`benchmark-evidence-table-${row.id}`} className="grid gap-x-10 gap-y-4 md:grid-cols-3">
            <div>
              <dt className="font-bold text-fg">{copy.origin}</dt>
              <dd>{pickBenchmarkText(row.benchmarkOrigin, locale)}</dd>
            </div>
            <div>
              <dt className="font-bold text-fg">
                {copy.evidence} · {pickBenchmarkText(BENCHMARK_MATURITY_META[row.toonstudioMaturity].label, locale)}
              </dt>
              <dd>
                {pickBenchmarkText(row.evidenceSummary, locale)}
                <ul className="mt-2 grid gap-1 font-mono text-xs">
                  {row.evidencePaths.map((repoPath) => <li key={repoPath} className="break-all">{repoPath}</li>)}
                </ul>
              </dd>
            </div>
            <div>
              <dt className="font-bold text-fg">{copy.limit}</dt>
              <dd>{pickBenchmarkText(row.honestLimit, locale)}</dd>
            </div>
          </dl>
        </div>
      </details>
    </li>
  );
}

function Count({ children }: { readonly children: ReactNode }) {
  return <span className="text-sm font-bold tabular-nums text-fg-2">{children}</span>;
}

/** 앞서는 도구, 도구 소개, 이어 보기. 모두 닫힌 채로 시작한다. */
export function BenchmarkFooterSections({ dataset, locale }: { readonly dataset: BenchmarkDataset; readonly locale: BenchmarkLocale }) {
  const copy = COPY[locale];
  return (
    <div className="grid gap-2">
      <SiteDisclosure title={<h2>{copy.tradeoffs}</h2>} badge={<Count>{dataset.honestTradeoffs.length}</Count>}>
        <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.tradeoffsNote}</p>
        <div className="mt-5 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {dataset.honestTradeoffs.map((item) => (
            <article key={`${item.competitorId}-${item.competitorName}`} className="text-sm leading-6 text-fg-2">
              <h3 className="text-base font-bold text-fg">{item.competitorName}</h3>
              <p className="font-semibold">{pickBenchmarkText(item.area, locale)}</p>
              <dl className="mt-2 grid gap-2">
                <div>
                  <dt className="font-bold text-fg">{copy.edge}</dt>
                  <dd>{pickBenchmarkText(item.competitorEdge, locale)}</dd>
                </div>
                <div>
                  <dt className="font-bold text-fg">{copy.ours}</dt>
                  <dd>{pickBenchmarkText(item.toonstudioPosition, locale)}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </SiteDisclosure>

      <SiteDisclosure title={<h2>{copy.profiles}</h2>} badge={<Count>{dataset.tools.length}</Count>}>
        <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
          {dataset.tools.map((tool) => (
            <article key={tool.id} className="text-sm leading-6 text-fg-2">
              <h3 className="text-base font-bold text-fg">{tool.name}</h3>
              <p>{pickBenchmarkText(tool.role, locale)}</p>
              <dl className="mt-2 grid gap-2">
                {([
                  [copy.pricing, tool.pricing],
                  [copy.platform, tool.platform],
                  [copy.takeaway, tool.benchmarkTakeaway],
                  [copy.strength, tool.honestStrength],
                ] as const).map(([label, value]) => (
                  <div key={label}>
                    <dt className="font-bold text-fg">{label}</dt>
                    <dd>{pickBenchmarkText(value, locale)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      </SiteDisclosure>

      <SiteDisclosure title={<h2>{copy.next}</h2>} badge={<Count>{BENCHMARK_CROSS_LINKS.length}</Count>}>
        <BenchmarkCrossLinks locale={locale} />
      </SiteDisclosure>
    </div>
  );
}
