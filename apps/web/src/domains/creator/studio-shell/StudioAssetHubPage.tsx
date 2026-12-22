import { Boxes, ChevronDown, Download, Library, Link2, Palette, Search, ShieldCheck, Store } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import { StudioAssetGovernancePanel } from "./StudioAssetGovernancePanel";
import { StudioAssetHubHeroStrip } from "./StudioAssetHubHeroStrip";
import { StudioAssetVisualIntro } from "./StudioAssetVisualIntro";
import { StudioAssetsPage } from "./StudioFrontDoorPages";
import { StudioSeriesKitPanel } from "./StudioSeriesKitPanel";
import { StudioSpecialistSuiteBar } from "./StudioSpecialistSuiteBar";
import {
  buildStudioAssetHubViewsCsv,
  downloadStudioAssetHubCsv,
} from "./studio-asset-hub-csv";
import { ASSET_HUB_VIEWS, resolveStudioAssetHubView, type AssetHubView } from "./studio-asset-hub-view";
import "./studio-illustrated-project-surfaces.css";

const CreatorEssentialsPage = lazyRetry(() => import("./creator-essentials/CreatorEssentialsPage"), "CreatorEssentialsPage");
const LazyMarketBrowsePage = lazyRetry(() => import("@/domains/market/public/market-browse-page").then((mod) => ({ default: mod.MarketBrowsePage })), "MarketBrowsePage");
const LazyMarketLibraryPage = lazyRetry(() => import("@/domains/market/public/market-cloud-library-page").then((mod) => ({ default: mod.MarketLibraryPage })), "MarketLibraryPage");
const LazyMarketManagePage = lazyRetry(() => import("@/domains/market/public/market-owned-resources-page").then((mod) => ({ default: mod.MarketManagePage })), "MarketManagePage");

const VIEW_LABELS: Readonly<Record<AssetHubView, Readonly<{ ko: string; en: string }>>> = {
  essentials: { ko: "무료 제작 소재", en: "Creator essentials" },
  overview: { ko: "소재 홈", en: "Materials home" },
  "series-kit": { ko: "Series Kit", en: "Series Kit" },
  library: { ko: "내 소재", en: "My assets" },
  market: { ko: "마켓에서 찾기", en: "Browse market" },
  safety: { ko: "사용 권리·안전", en: "Rights & safety" },
  seller: { ko: "배포 관리", en: "Distribution" },
};

const VIEW_ICONS = {
  overview: Boxes,
  essentials: Boxes,
  "series-kit": Palette,
  library: Library,
  market: Search,
  safety: ShieldCheck,
  seller: Store,
} as const;

function assetHubHref(view: AssetHubView, projectId: string | null): string {
  const query = new URLSearchParams();
  if (view !== "overview") query.set("view", view);
  if (projectId?.trim()) query.set("project", projectId.trim());
  query.sort();
  const serialized = query.toString();
  return serialized ? `/studio/assets?${serialized}` : "/studio/assets";
}

function MissingProjectView({
  view,
}: {
  readonly view: "safety" | "series-kit";
}) {
  const bt = useBilingual("StudioAssetHubPage");
  const seriesKit = view === "series-kit";
  return (
    <Container size="wide" className="py-8 sm:py-12">
      <section className="rounded-3xl border border-line bg-card p-6 text-center shadow-sm sm:p-10">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
          {seriesKit ? <Palette size={21} aria-hidden="true" /> : <ShieldCheck size={21} aria-hidden="true" />}
        </span>
        <h2 className="mt-4 text-xl font-bold text-fg">
          {seriesKit
            ? bt("프로젝트에서 Series Kit를 열어 주세요", "Open Series Kit from a project")
            : bt("확인할 프로젝트를 먼저 선택해 주세요", "Choose a project to check")}
        </h2>
        <details className="group mx-auto mt-3 max-w-xl rounded-2xl border border-line bg-panel/70 px-4 py-1 text-left">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>{bt("프로젝트 연결 안내", "How project connection works")}</span>
            <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <p className="border-t border-line/60 py-2.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {seriesKit
              ? bt("Series Kit는 작품별 색상·글꼴·말풍선·출력 규칙을 관리해요. 내 작업에서 프로젝트를 선택한 뒤 소재의 Series Kit를 열면 돼요.", "Series Kit manages project colors, typography, balloons and export defaults. Choose a project from My work, then open its Series Kit.")
              : bt("사용 목적, 구매 내역, 팀 좌석, 글꼴, AI 출처와 확장 기능 권한은 프로젝트마다 달라져요. 내 작업에서 프로젝트를 선택하면 한 번에 확인할 수 있어요.", "Usage purpose, purchases, team seats, fonts, AI provenance and extension permissions differ per project. Choose a project from My work to review them together.")}
          </p>
        </details>
        <Link href="/studio" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-bold text-on-accent">
          {bt("내 작업으로", "Go to My work")}
        </Link>
      </section>
    </Container>
  );
}

export function StudioAssetHubPage() {
  useBilingualI18nRevision();
  const [searchParams] = useSearchParams();
  const language = useI18n((state) => state.lang);
  const legacyLocale = language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
  const bt = useBilingual("StudioAssetHubPage");
  const view = resolveStudioAssetHubView(searchParams.get("view"));
  const projectId = searchParams.get("project")?.trim() || null;
  const [copiedLink, setCopiedLink] = useState(false);
  const CurrentViewIcon = VIEW_ICONS[view];

  useEffect(() => {
    setCopiedLink(false);
  }, [view, projectId]);

  const currentLabel = bt(VIEW_LABELS[view].ko, VIEW_LABELS[view].en);
  const visibleViews = projectId
    ? ASSET_HUB_VIEWS
    : ASSET_HUB_VIEWS.filter((candidate) => candidate !== "series-kit" && candidate !== "safety");

  const handleCopyHubLink = async () => {
    const url = `${window.location.origin}${assetHubHref(view, projectId)}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportHubCsv = () => {
    const rows = visibleViews.map((candidate) => ({
      view: candidate,
      labelKo: VIEW_LABELS[candidate].ko,
      labelEn: VIEW_LABELS[candidate].en,
      href: assetHubHref(candidate, projectId),
      active: candidate === view,
    }));
    const csv = buildStudioAssetHubViewsCsv(rows, projectId);
    downloadStudioAssetHubCsv("toonstudio-asset-hub-views.csv", csv);
  };

  return (
    <div data-studio-illustrated-surface="assets" data-route-ready="studio-assets" data-studio-asset-hub={view}>
      <div className="border-b border-line bg-panel">
        <Container size="wide" className="py-3">
          <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3 lg:max-w-xs">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line text-fg-2">
                <CurrentViewIcon size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                {view === "series-kit" || view === "safety" ? (
                  <h1 className="text-sm font-bold text-fg">{currentLabel}</h1>
                ) : (
                  <span className="block text-sm font-bold text-fg">{currentLabel}</span>
                )}
                {projectId ? (
                  <span className="mt-0.5 block truncate text-xs text-fg-3" title={projectId}>
                    {bt(`프로젝트 ${projectId}에 연결`, `Connected to project ${projectId}`)}
                  </span>
                ) : null}
              </div>
            </div>

            <nav aria-label={bt("소재 화면", "Material views")} className="min-w-0 max-w-full overflow-x-auto lg:flex-1">
              <div className="flex w-max min-w-full gap-1 rounded-2xl border border-line bg-card p-1 lg:ml-auto lg:min-w-0">
                {visibleViews.map((candidate) => {
                  const active = candidate === view;
                  const Icon = VIEW_ICONS[candidate];
                  return (
                    <Link
                      key={candidate}
                      href={assetHubHref(candidate, projectId)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                        active
                          ? "bg-raised text-fg ring-1 ring-line-strong"
                          : "text-fg-2 hover:bg-raised hover:text-fg",
                      )}
                    >
                      <Icon size={15} aria-hidden="true" />
                      {bt(VIEW_LABELS[candidate].ko, VIEW_LABELS[candidate].en)}
                    </Link>
                  );
                })}
              </div>
            </nav>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyHubLink()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Link2 size={14} aria-hidden="true" />
                {copiedLink ? bt("화면 링크 복사됨", "Copied link") : bt("현재 화면 링크 복사", "Copy view link")}
              </button>
              <button
                type="button"
                onClick={handleExportHubCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Download size={14} aria-hidden="true" />
                {bt("소재 화면 구성 CSV", "Export views CSV")}
              </button>
            </div>
          </div>
        </Container>
      </div>

      <StudioSpecialistSuiteBar projectId={projectId} />

      {view === "overview" ? (
        <StudioAssetHubHeroStrip
          projectId={projectId}
          disclosureContent={<StudioAssetVisualIntro locale={legacyLocale} />}
        />
      ) : null}
      {view === "overview" ? <StudioAssetsPage /> : null}
      {view === "essentials" ? <Suspense fallback={<span role="status" className="block p-8 text-sm text-fg-2">{bt("제작 소재 준비 중…", "Loading creator essentials…")}</span>}><CreatorEssentialsPage /></Suspense> : null}
      {view === "series-kit" && projectId ? (
        <Container size="wide" className="py-7 sm:py-10">
          <StudioSeriesKitPanel projectId={projectId} locale={legacyLocale} />
        </Container>
      ) : null}
      {view === "series-kit" && !projectId ? <MissingProjectView view="series-kit" /> : null}
      {view === "library" ? <Suspense fallback={<span role="status" className="block p-8 text-sm text-fg-2">{bt("내 소재를 불러오는 중…", "Loading my assets…")}</span>}><LazyMarketLibraryPage embedded /></Suspense> : null}
      {view === "market" ? <Suspense fallback={<span role="status" className="block p-8 text-sm text-fg-2">{bt("마켓을 불러오는 중…", "Loading market…")}</span>}><LazyMarketBrowsePage embedded /></Suspense> : null}
      {view === "safety" && projectId ? (
        <Container size="wide" className="py-7 sm:py-10">
          <StudioAssetGovernancePanel projectId={projectId} locale={legacyLocale} />
        </Container>
      ) : null}
      {view === "safety" && !projectId ? <MissingProjectView view="safety" /> : null}
      {view === "seller" ? <Suspense fallback={<span role="status" className="block p-8 text-sm text-fg-2">{bt("배포 관리를 불러오는 중…", "Loading distribution tools…")}</span>}><LazyMarketManagePage /></Suspense> : null}
    </div>
  );
}
