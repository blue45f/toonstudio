import { ArrowLeft, Download, Link2, MoreHorizontal } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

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
  overview: { ko: "소재 홈", en: "Materials" },
  "series-kit": { ko: "Series Kit", en: "Series Kit" },
  library: { ko: "내 소재", en: "My assets" },
  market: { ko: "마켓에서 찾기", en: "Browse market" },
  safety: { ko: "사용 권리·안전", en: "Rights & safety" },
  seller: { ko: "배포 관리", en: "Distribution" },
};

/** 화면마다 다른 그림. 같은 주소에 물음표만 다른 화면이라 이름표가 그림을 스스로 찾지 못한다. */
const VIEW_SCENES: Readonly<Record<AssetHubView, SceneId>> = {
  essentials: "crate",
  overview: "drawer",
  "series-kit": "drawerwall",
  library: "boathouse",
  market: "stall",
  safety: "vaultdoor",
  seller: "parcels",
};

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
    <Container size="reading" className="grid gap-4 pb-10">
      <SceneEmpty
        scene={seriesKit ? "drawerwall" : "vaultdoor"}
        text={seriesKit
          ? bt("프로젝트에서 Series Kit를 열어 주세요", "Open Series Kit from a project")
          : bt("확인할 프로젝트를 먼저 선택해 주세요", "Choose a project to check")}
        action={{ label: bt("내 작업으로", "Go to My work"), to: "/studio" }}
      />
      <SiteDisclosure title={bt("프로젝트 연결 안내", "How project connection works")}>
        <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          {seriesKit
            ? bt("Series Kit는 작품별 색상·글꼴·말풍선·출력 기준을 적어 두는 곳이에요. 내 작업에서 프로젝트를 선택한 뒤 소재의 Series Kit를 열면 돼요.", "Series Kit is where you write down a project's colors, fonts, balloons and export settings. Choose a project from My work, then open its Series Kit.")
            : bt("사용 목적, 구매 내역, 팀 좌석, 글꼴, AI 출처와 확장 기능 권한은 프로젝트마다 달라져요. 내 작업에서 프로젝트를 선택하면 한 번에 확인할 수 있어요.", "Usage purpose, purchases, team seats, fonts, AI provenance and extension permissions differ per project. Choose a project from My work to review them together.")}
        </p>
      </SiteDisclosure>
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
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setNotice("");
  }, [view, projectId]);

  const currentLabel = bt(VIEW_LABELS[view].ko, VIEW_LABELS[view].en);
  const visibleViews = projectId
    ? ASSET_HUB_VIEWS
    : ASSET_HUB_VIEWS.filter((candidate) => candidate !== "series-kit" && candidate !== "safety");

  const handleCopyHubLink = async () => {
    const url = `${window.location.origin}${assetHubHref(view, projectId)}`;
    const ok = await copyText(url);
    setNotice(ok ? bt("화면 링크를 복사했어요.", "Copied the link.") : bt("링크를 복사하지 못했어요.", "Couldn't copy the link."));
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

  const views = (
    <SceneSwitch
      label={bt("소재 화면", "Material views")}
      items={visibleViews.map((candidate) => ({
        id: candidate,
        label: bt(VIEW_LABELS[candidate].ko, VIEW_LABELS[candidate].en),
        scene: VIEW_SCENES[candidate],
        to: assetHubHref(candidate, projectId),
        active: candidate === view,
      }))}
    />
  );
  const more: readonly MoreItem[] = [
    { id: "copy", label: bt("현재 화면 링크 복사", "Copy view link"), icon: Link2, onSelect: () => void handleCopyHubLink() },
    { id: "csv", label: bt("소재 화면 구성 CSV", "Export views CSV"), icon: Download, onSelect: handleExportHubCsv },
    { id: "work", label: bt("내 작업으로", "My work"), icon: ArrowLeft, to: "/studio" },
  ];
  const ownsTitle = view === "series-kit" || view === "safety";
  const status = (
    <Container size="wide">
      <p role="status" className="m-0 py-1 text-sm text-fg-2 empty:hidden">{notice}</p>
      {projectId ? (
        <p className="m-0 truncate text-xs text-fg-3" title={projectId}>
          {bt(`프로젝트 ${projectId}에 연결`, `Connected to project ${projectId}`)}
        </p>
      ) : null}
    </Container>
  );

  return (
    <div data-studio-illustrated-surface="assets" data-route-ready="studio-assets" data-studio-asset-hub={view}>
      {view === "overview" ? (
        <>
          <StudioAssetsPage projectId={projectId} corner={views} more={more}>
            <StudioAssetHubHeroStrip disclosureContent={<StudioAssetVisualIntro locale={legacyLocale} />} />
          </StudioAssetsPage>
          {status}
        </>
      ) : (
        <>
          <Container size="wide" className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-3">
            {ownsTitle ? <h1 className="sr-only">{currentLabel}</h1> : null}
            {views}
            <MoreMenu label={bt("더보기", "More")} items={more} icon={MoreHorizontal} />
          </Container>
          {status}
        </>
      )}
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
      <Container size="wide" className="py-8">
        <StudioSpecialistSuiteBar projectId={projectId} />
      </Container>
    </div>
  );
}
