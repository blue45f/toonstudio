import {
  BENCHMARK_PEER_DOMAIN_CATALOG,
  BENCHMARK_TOTAL_HUB_PAGES,
  BENCHMARK_TOTAL_OVERVIEW_PAGES,
} from "./benchmark-hub-roles-data";
import { ALL_BENCHMARK_DATASETS } from "./benchmark-datasets";
import { BENCHMARK_SNAPSHOT_DATE, BENCHMARK_SUPPORT_META, summarizeToolSupport, type BenchmarkLocale } from "./benchmark-types";

import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";

const COPY = {
  ko: {
    title: "서비스 비교 11종과 기능 비교 5종",
    body: "브러시 15종, 필터 15종, 실시간 협업과 가상 오피스 14종, 3D/CAD/조형 15종, AI 보조와 저작권 12종을 실제 코드 근거와 경쟁 도구의 강점까지 함께 비교했습니다.",
    peers: "서비스 비교",
    profiles: "비교한 서비스",
    suites: "기능 비교",
    pages: "비교 화면",
    items: "비교 항목",
    tools: "견준 도구",
    evidence: "근거 파일",
    date: "기준일",
    hud: "기능 비교 지원 현황",
    alt: "웹툰 기획·작화·검수 공정이 이어지는 툰스튜디오 작업실 그림",
  },
  en: {
    title: "11 service and 5 feature comparisons",
    body: "15 brushes, 15 filters, 14 collaboration and virtual-office features, 15 3D/CAD/sculpt items and 12 AI assist and rights controls, with code references and the areas where other tools are stronger.",
    peers: "Service comparisons",
    profiles: "Services covered",
    suites: "Feature comparisons",
    pages: "Pages",
    items: "Criteria",
    tools: "Tools",
    evidence: "Code files",
    date: "As of",
    hud: "Support across feature comparisons",
    alt: "ToonStudio atelier illustration spanning planning, drawing and review",
  },
} as const;

/** 허브의 소개 글, 숫자, 듣기, 안내 영상. 그림 귀퉁이 단추 안에 들어간다. */
export function BenchmarkHubIntro({ locale }: { readonly locale: BenchmarkLocale }) {
  const copy = COPY[locale];
  const ko = locale === "ko";
  const rows = ALL_BENCHMARK_DATASETS.flatMap((dataset) => dataset.rows);
  const support = summarizeToolSupport(rows, "toonstudio");
  const partial = support.partial;
  const facts = [
    [copy.peers, BENCHMARK_PEER_DOMAIN_CATALOG.length],
    [copy.profiles, BENCHMARK_PEER_DOMAIN_CATALOG.reduce((sum, item) => sum + item.serviceCount, 0)],
    [copy.suites, ALL_BENCHMARK_DATASETS.length],
    [copy.pages, BENCHMARK_TOTAL_HUB_PAGES + BENCHMARK_PEER_DOMAIN_CATALOG.length + ALL_BENCHMARK_DATASETS.length + BENCHMARK_TOTAL_OVERVIEW_PAGES],
    [copy.items, rows.length],
    [copy.tools, new Set(ALL_BENCHMARK_DATASETS.flatMap((dataset) => dataset.tools.map((tool) => tool.name))).size],
    [copy.evidence, new Set(rows.flatMap((row) => row.evidencePaths)).size],
    [copy.date, BENCHMARK_SNAPSHOT_DATE],
  ] as const;

  return (
    <PageExtra>
      <div className="grid gap-4 text-sm leading-6 text-fg-2">
        <img src="/brand/atelier-process-960.webp" alt={copy.alt} width={960} height={540} loading="lazy" decoding="async" className="aspect-[16/9] w-full rounded-lg object-cover" />
        <p className="text-base font-bold text-fg">{copy.title}</p>
        <p>{copy.body}</p>
        <dl data-testid="benchmark-total-coverage-strip" className="flex flex-wrap gap-x-8 gap-y-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="text-lg font-bold tabular-nums text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <SurfaceTelemetryAudioHud
          testId="benchmark-hub-telemetry-hud"
          audioButtonTestId="benchmark-hub-audio-btn"
          locale={locale}
          title={copy.hud}
          summaryBadge={`${support.full}/${rows.length}`}
          segments={[
            { id: "full", label: BENCHMARK_SUPPORT_META.full.label[locale], value: support.full, tone: "good" },
            { id: "partial", label: BENCHMARK_SUPPORT_META.partial.label[locale], value: partial, tone: "warn" },
            { id: "gap", label: BENCHMARK_SUPPORT_META.none.label[locale], value: Math.max(0, rows.length - support.full - partial), tone: "muted" },
          ]}
        />
        <PageMotionExplainerBanner
          id="benchmarks-motion-guide"
          locale={locale}
          domain="market"
          heading={ko ? "비교표 보는 법" : "How to read a comparison"}
          summary={ko ? "비교할 도구를 고르고, 항목을 열어 근거 코드와 한계를 봅니다." : "Pick the tools, then open a row for its code references and limits."}
          steps={[
            { id: "pick-domain", label: ko ? "영역 고르기" : "Pick an area", detail: ko ? "브러시·필터·협업·3D·AI 가운데 궁금한 곳을 고릅니다." : "Choose brushes, filters, collaboration, 3D or AI assist.", previewTimeSec: 0 },
            { id: "toggle-tools", label: ko ? "도구 고르기" : "Pick tools", detail: ko ? "비교할 도구만 남기고 지원 수준을 봅니다." : "Keep only the tools you want to compare.", previewTimeSec: 1.4 },
            { id: "verify-code", label: ko ? "근거 보기" : "Check the code", detail: ko ? "항목을 열면 코드 경로와 한계가 나옵니다." : "Open a row to see its code paths and limits.", previewTimeSec: 2.8 },
          ]}
          cta={{ label: ko ? "기능 비교 보기" : "See feature comparisons", href: "#benchmark-suites-heading" }}
          videoSrc="/brand/page-guides/benchmarks-verify.mp4"
          posterSrc="/brand/atelier-editorial/pose-studio-character-card.webp"
          posterAlt={ko ? "비교표에서 도구를 고르고 근거를 여는 4초 안내 영상" : "4-second guide to picking tools and opening code references"}
        />
      </div>
    </PageExtra>
  );
}
