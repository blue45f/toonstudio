import { Download, Link2 } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { MotionEmptyState } from "@/shared/motion-assets";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { OPEN_API_FEATURES } from "./open-api-features";
import { researchSourceArtSrc, researchSourceIdentityForRoute } from "./research-source-identity";
import { ResourceLayout } from "./ResourceLayout";
import { ResearchSourceCardCover } from "./ResearchSourceCover";
import {
  isFreeResourceSource, resourceSourceAuthLabel, resourceSourceCostLabel, resourceSourceImportLabel,
  resourceSourceIntegrationLabel, resourceSourceRightsLabel, RESOURCE_SOURCES,
  type ResourceSourceCommercialStatus,
} from "./sources";
import {
  buildResourceSourcesCsv,
  COMMERCIAL_STATUS_OPTIONS,
  parseCommercialStatusParam,
} from "./sources-directory-csv";
import { downloadText } from "./workspace";

const SCOPE = "domains.creator.resources.SourcesPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);

const FEATURE_STATUS_STYLE: Record<string, string> = {
  "사용 가능": "border-good/30 bg-good/10 text-fg",
  "부분 사용": "border-accent/30 bg-accent-soft text-accent",
  "신청 준비": "border-accent/30 bg-accent-soft text-accent",
  "기술 검토": "border-line bg-raised text-fg-2",
  "OAuth 설계": "border-warn/30 bg-warn/10 text-warn",
};

const COMMERCIAL_STYLE: Record<string, string> = {
  "상업 핵심 후보": "border-good/30 bg-good/10 text-fg",
  "조건부 상업 이용": "border-accent/30 bg-accent-soft text-accent",
  "계약 후 이용": "border-warn/30 bg-warn/10 text-warn",
  "비상업·내부 검토": "border-line bg-raised text-fg-2",
  "운영 제외": "border-danger/30 bg-danger/10 text-danger",
};

function sourceCostStyle(label: string): string {
  if (label.startsWith("무료")) return "border-good/30 bg-good/10 text-fg";
  if (label === "유료·계약 필요") return "border-warn/30 bg-warn/10 text-warn";
  if (label === "운영 제외") return "border-danger/30 bg-danger/10 text-danger";
  return "border-line bg-raised text-fg-2";
}

const INITIAL_VISIBLE = 24;

export function SourcesPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  useDocumentTitle(tx("자료 출처"));
  const { pathname, hash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedLink, setCopiedLink] = useState(false);
  // /about/data는 소개 영역에서 들어오는 데이터 투명성 안내가 본체다 — 같은 목록이라도
  // 리서치 데스크(/insights/resources)와 달리 권리 판정 분포와 검토 기준을 첫 화면에 세운다.
  const isAboutData = pathname.replace(/\/$/u, "") === "/about/data";
  const query = searchParams.get("q") ?? "";
  const freeOnly = searchParams.get("free") === "1";
  const keylessOnly = searchParams.get("keyless") === "1";
  const liveOnly = searchParams.get("live") === "1";
  const directImportOnly = searchParams.get("direct") === "1";
  const commercialFilter = parseCommercialStatusParam(searchParams.get("commercial"));
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE);

  const updateFilterParams = (patch: {
    q?: string;
    free?: boolean;
    keyless?: boolean;
    live?: boolean;
    direct?: boolean;
    commercial?: ResourceSourceCommercialStatus | "all";
  }) => {
    const nextQ = patch.q ?? query;
    const nextFree = patch.free ?? freeOnly;
    const nextKeyless = patch.keyless ?? keylessOnly;
    const nextLive = patch.live ?? liveOnly;
    const nextDirect = patch.direct ?? directImportOnly;
    const nextCommercial = patch.commercial ?? commercialFilter;
    setCopiedLink(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextQ.trim()) next.set("q", nextQ); else next.delete("q");
      if (nextFree) next.set("free", "1"); else next.delete("free");
      if (nextKeyless) next.set("keyless", "1"); else next.delete("keyless");
      if (nextLive) next.set("live", "1"); else next.delete("live");
      if (nextDirect) next.set("direct", "1"); else next.delete("direct");
      if (nextCommercial !== "all") next.set("commercial", nextCommercial); else next.delete("commercial");
      return next;
    }, { replace: true });
  };

  const normalized = query.toLocaleLowerCase().trim();
  const rows = RESOURCE_SOURCES.filter((source) =>
    (commercialFilter === "all" || source.commercial === commercialFilter)
    && (!freeOnly || isFreeResourceSource(source))
    && (!keylessOnly || source.freeKeyless === true)
    && (!liveOnly || resourceSourceIntegrationLabel(source) === "운영 연결")
    && (!directImportOnly || resourceSourceImportLabel(source) === "Studio 직접 가져오기")
    && `${source.name} ${source.category} ${source.status} ${source.commercial} ${resourceSourceCostLabel(source)} ${resourceSourceIntegrationLabel(source)} ${resourceSourceAuthLabel(source)} ${resourceSourceRightsLabel(source)} ${resourceSourceImportLabel(source)} ${source.note}`
      .toLocaleLowerCase()
      .includes(normalized),
  );
  const autoExpand = Boolean(normalized) || commercialFilter !== "all" || freeOnly || keylessOnly || liveOnly || directImportOnly || Boolean(hash);
  const visibleRows = autoExpand ? rows : rows.slice(0, visibleLimit);
  const remainingRows = Math.max(0, rows.length - visibleRows.length);
  const matchedCoreCount = rows.filter((source) => source.commercial === "상업 핵심 후보").length;
  const matchedConditionalCount = rows.filter((source) => source.commercial === "조건부 상업 이용").length;
  const matchedLiveCount = rows.filter((source) => resourceSourceIntegrationLabel(source) === "운영 연결").length;
  const matchedKeylessCount = rows.filter((source) => source.freeKeyless === true).length;
  const resetFilters = () => {
    updateFilterParams({ q: "", free: false, keyless: false, live: false, direct: false, commercial: "all" });
  };
  const copyDirectoryLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}${pathname}${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };
  // 머리말 한눈에 — 개수는 제공처 원본 데이터에서 직접 세어, 목록과 어긋나지 않게 한다.
  const liveCount = RESOURCE_SOURCES.filter((source) => resourceSourceIntegrationLabel(source) === "운영 연결").length;
  const keylessCount = RESOURCE_SOURCES.filter((source) => source.freeKeyless === true).length;
  const categoryCount = new Set(RESOURCE_SOURCES.map((source) => source.category)).size;
  const dataFlowSteps = [
    { title: tx("모으기"), body: tx("공식 API·오픈데이터·표준 인터페이스로만 수집해요.") },
    { title: tx("판정하기"), body: tx("자료마다 권리·상업 이용 상태를 따로 기록하고, 미확인은 차단해요.") },
    { title: tx("쓰기"), body: tx("리서치 검색과 Studio 가져오기로 제작 흐름에 연결해요.") },
  ];
  // 투명성 밴드의 수치는 목록 원본에서 직접 센다 — 머리말 규모와 같은 원본이라 어긋나지 않는다.
  const commercialCounts = Object.keys(COMMERCIAL_STYLE).map((label) => ({
    label,
    count: RESOURCE_SOURCES.filter((source) => source.commercial === label).length,
  }));
  const reviewedDates = RESOURCE_SOURCES
    .map((source) => source.termsReviewedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  const latestReviewedAt = reviewedDates[reviewedDates.length - 1];
  // 마스트헤드 얼굴 그리드 (디자인 웨이브 13) — 리서치 데스크 변형의 첫 화면은 범용
  // 일러스트 대신, 실제로 연결된 제공처들의 정체성 키트 표지를 그대로 보여 준다.
  // 경로 바인딩으로 확정되고 실물 아트가 있는 소스만 디렉터리 순서로 6곳까지.
  // 이름·정체성은 아래 디렉터리 카드가 텍스트로 담당하므로 그리드는 장식으로 둔다.
  const faceIdentities = (() => {
    const seen = new Set<string>();
    const faces: { provider: string; src: string }[] = [];
    for (const source of RESOURCE_SOURCES) {
      const identity = researchSourceIdentityForRoute(source.productRoute);
      if (!identity || seen.has(identity.provider)) continue;
      const src = researchSourceArtSrc(identity);
      if (!src) continue;
      seen.add(identity.provider);
      faces.push({ provider: identity.provider, src });
      if (faces.length >= 6) break;
    }
    return faces;
  })();
  return <ResourceLayout title={tx("데이터 출처·상업 이용 준비")} intro={tx("구현된 검색 어댑터, 신청 예정 API, 계약 검토 대상과 운영 제외 소스를 구분해요. 연결 상태와 개별 자료 권리는 별도이며, 권리가 확인되지 않은 자료는 Studio 가져오기와 상업 활용을 차단해요.")}
    heroAside={isAboutData ? undefined : <div aria-hidden="true" className="grid grid-cols-2 gap-2">
      {faceIdentities.map((face) => <img key={face.provider} src={face.src} alt="" width={320} height={240} onError={(event) => { event.currentTarget.style.display = "none"; }} className="aspect-[4/3] w-full rounded-xl border border-line object-cover" />)}
    </div>}
    mastheadArt={isAboutData ? {
      src: "/brand/hero/about-data-archive-1680.webp",
      srcSet: "/brand/hero/about-data-archive-960.webp 960w, /brand/hero/about-data-archive-1680.webp 1680w",
      alt: tx("밤의 자료 아카이브에서 출처 카드와 태그가 붙은 표본을 돋보기로 검수하는 창작자"),
    } : undefined}
    heroContent={<div className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <p className="text-sm font-semibold leading-6 text-fg">{formatI18nTemplate(tx("제공처 {v0}곳 · 실제 검색 연결 {v1}곳 · 가입·키 없이 바로 사용 {v2}곳 · 분야 {v3}개"), { v0: RESOURCE_SOURCES.length, v1: liveCount, v2: keylessCount, v3: categoryCount })}</p>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {dataFlowSteps.map((step, index) => <li key={step.title} className="flex gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent" aria-hidden="true">{index + 1}</span>
          <div><h2 className="text-sm font-bold">{step.title}</h2><p className="mt-0.5 text-xs leading-5 text-fg-2">{step.body}</p></div>
        </li>)}
      </ol>
      <Link className={`${RESOURCE_BUTTON} mt-4`} to="/about/crawler">{tx("수집 정책")}</Link>
    </div>}>
    {isAboutData && <section className="space-y-4 rounded-2xl border border-line bg-panel p-6" aria-labelledby="about-data-transparency-title">
      <p className="text-xs font-semibold text-accent">{tx("서비스 소개 · 데이터 투명성")}</p>
      <h2 id="about-data-transparency-title" className="break-keep text-xl font-bold">{tx("데이터 출처와 권리 판정을 그대로 공개해요")}</h2>
      <p className="text-sm leading-7 text-fg-2">{formatI18nTemplate(tx("ToonStudio가 연결한 제공처 {v0}곳 전부에 상업 이용 판정을 붙여 공개해요. 권리가 확인되지 않은 자료는 Studio 가져오기와 상업 활용에서 차단해요."), { v0: RESOURCE_SOURCES.length })}</p>
      <ul className="flex flex-wrap gap-2" aria-label={tx("상업 이용 판정 분포")}>
        {commercialCounts.map(({ label, count }) => <li key={label} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${COMMERCIAL_STYLE[label]}`}>{formatI18nTemplate(tx("{v0} {v1}곳"), { v0: tx(label), v1: count })}</li>)}
      </ul>
      {latestReviewedAt && <p className="text-xs leading-6 text-fg-3">{formatI18nTemplate(tx("약관·기술 검토를 마친 제공처 {v0}곳 · 가장 최근 검토일 {v1}"), { v0: reviewedDates.length, v1: latestReviewedAt })}</p>}
      <div className="flex flex-wrap gap-2">
        <Link className={`${RESOURCE_BUTTON} bg-accent-soft`} to="/about">{tx("서비스 소개")}</Link>
        <Link className={RESOURCE_BUTTON} to="/about/crawler">{tx("수집 정책")}</Link>
        <Link className={RESOURCE_BUTTON} to="/copyright">{tx("저작권 안내")}</Link>
      </div>
    </section>}
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label={tx("상업 이용 상태 설명")}>
      {COMMERCIAL_STATUS_OPTIONS.map((label) => {
        const active = commercialFilter === label;
        return (
          <button
            key={label}
            type="button"
            aria-pressed={active}
            onClick={() => updateFilterParams({ commercial: active ? "all" : label })}
            className={`min-h-11 rounded-xl border p-3 text-center text-xs font-semibold transition-colors ${COMMERCIAL_STYLE[label]} ${active ? "ring-2 ring-accent" : ""}`}
          >
            {tx(label)}
          </button>
        );
      })}
    </section>
    <label htmlFor="resource-source-filter" className="block font-semibold">{tx("제공처·분야·비용·상업 준비 상태 필터")}<input id="resource-source-filter" type="search" className={`${RESOURCE_INPUT} mt-2`} value={query} onChange={(event) => updateFilterParams({ q: event.target.value })} placeholder={tx("예: 무료, 글로벌 판본, 계약 후 이용, 3D")} /></label>
    <div className="flex flex-wrap gap-x-6 gap-y-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 shrink-0 cursor-pointer accent-accent" checked={freeOnly} onChange={(event) => updateFilterParams({ free: event.target.checked })} />{tx("무료 제공처만 보기")}</label>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 shrink-0 cursor-pointer accent-accent" checked={keylessOnly} onChange={(event) => updateFilterParams({ keyless: event.target.checked })} />{tx("가입·키 없는 제공처만 보기")}</label>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 shrink-0 cursor-pointer accent-accent" checked={liveOnly} onChange={(event) => updateFilterParams({ live: event.target.checked })} />{tx("실제 검색 연결만 보기")}</label>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 shrink-0 cursor-pointer accent-accent" checked={directImportOnly} onChange={(event) => updateFilterParams({ direct: event.target.checked })} />{tx("Studio 직접 가져오기 후보만 보기")}</label>
    </div>
    <p className="text-xs text-fg-2">{tx("무료 표시는 API 이용료 기준이며 계정·키·호스팅·개별 저작권 조건은 별도예요.")}</p>
    <SurfaceTelemetryAudioHud
      testId="sources-directory-telemetry-hud"
      title={isKo ? "제공처 권리·연결 분포" : "Provider rights & integration mix"}
      summaryBadge={isKo ? `필터 결과 ${rows.length}곳` : `${rows.length} providers`}
      locale={isKo ? "ko" : "en"}
      segments={[
        { id: "core", label: isKo ? "상업 핵심" : "Commercial core", value: matchedCoreCount, tone: "good" },
        { id: "cond", label: isKo ? "조건부 상업" : "Conditional", value: matchedConditionalCount, tone: "accent" },
        { id: "live", label: isKo ? "운영 연결" : "Live connected", value: matchedLiveCount, tone: "cool" },
        { id: "keyless", label: isKo ? "키 없는 무료" : "Keyless free", value: matchedKeylessCount, tone: "good" },
      ]}
    />
    <details className="rounded-2xl border border-accent/30 bg-accent-soft/50 px-5 py-3">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold text-fg">
        <span>{tx("자료를 모으는 데서, 콘텐츠를 만드는 데까지")}</span>
        <span className="text-xs font-semibold text-accent">{tx("무료 운영 · 공개 API 활용")}</span>
      </summary>
      <div className="space-y-3 border-t border-accent/20 pb-2 pt-3">
        <p className="text-sm leading-7 text-fg-2">{tx("시카고·클리블랜드 미술관 자료와 한국어 배경지식을 검색하고, 기존 저장 자료를 재료 보드로 연결하세요. 콘티·캐릭터·세계관·홍보 구성안·연습 과제·큐레이션 초안을 출처와 함께 만들 수 있어요.")}</p>
        <p className="text-xs leading-6 text-fg-2">{tx("키 없는 제공처는 가입·API 키·유료 AI 없이 사용해요. 무료 키가 필요한 제공처는 서버에 설정되기 전 호출하지 않으며, 한도 초과 시 유료 전환하지 않아요. 기존 호스팅·도메인·전송량 비용은 별도이며, 무료 공개 자료도 개별 이용조건을 확인해야 해요.")}</p>
        <Link className={RESOURCE_BUTTON} to="/research/open-creation">{tx("무료 창작 재료실 열기")}</Link>
      </div>
    </details>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm text-fg-2">{formatI18nTemplate(tx("{v0}개 제공처"), { v0: rows.length })}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={RESOURCE_BUTTON} onClick={() => void copyDirectoryLink()}>
          <Link2 size={15} aria-hidden="true" />
          {copiedLink ? tx("필터 링크 복사됨") : tx("필터 링크 복사")}
        </button>
        <button
          type="button"
          className={RESOURCE_BUTTON}
          disabled={!rows.length}
          onClick={() => downloadText("toonstudio-resource-sources.csv", buildResourceSourcesCsv(rows), "text/csv;charset=utf-8")}
        >
          <Download size={15} aria-hidden="true" />
          {tx("제공처 목록 CSV 내보내기")}
        </button>
      </div>
    </div>
    {rows.length === 0 && <MotionEmptyState
      kind="search"
      title={tx("조건에 맞는 제공처가 없어요")}
      description={tx("검색어를 줄이거나 필터 선택을 해제하면 더 많은 제공처를 확인할 수 있어요.")}
      action={<button type="button" className={RESOURCE_BUTTON} onClick={resetFilters}>{tx("검색·필터 초기화")}</button>}
    />}
    <div className="grid gap-4 md:grid-cols-2">{visibleRows.map((source) => {
      // 정체성은 이름 추정이 아니라 기능 경로(productRoute) 바인딩으로만 확정한다.
      const identity = researchSourceIdentityForRoute(source.productRoute);
      return <article key={source.name} className={`flex flex-col gap-3 rounded-2xl border border-line bg-panel p-5${identity ? ` research-source research-source--${identity.provider}` : ""}`}>
      {identity && <ResearchSourceCardCover identity={identity} />}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-accent">{tx(source.category)} · {tx(source.status)}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${sourceCostStyle(resourceSourceCostLabel(source))}`}>{tx(resourceSourceCostLabel(source))}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${COMMERCIAL_STYLE[source.commercial]}`}>{tx(source.commercial)}</span>
        <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{tx(resourceSourceIntegrationLabel(source))}</span>
      </div>
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-bold">{source.name}</h2>
      </div>
      <p className="flex-1 text-sm leading-7 text-fg-2">{tx(source.note)}</p>
      <dl className="grid grid-cols-1 gap-2 rounded-xl bg-raised p-3 text-xs text-fg-2 sm:grid-cols-3">
        <div><dt className="font-semibold text-fg">{tx("인증")}</dt><dd>{tx(resourceSourceAuthLabel(source))}</dd></div>
        <div><dt className="font-semibold text-fg">{tx("권리 판정")}</dt><dd>{tx(resourceSourceRightsLabel(source))}</dd></div>
        <div><dt className="font-semibold text-fg">{tx("제품 반입")}</dt><dd>{tx(resourceSourceImportLabel(source))}</dd></div>
      </dl>
      {source.termsReviewedAt && <p className="text-xs text-fg-3">{formatI18nTemplate(tx("약관·기술 검토 기준일 {v0}"), { v0: source.termsReviewedAt })}</p>}
      <div className="flex flex-wrap gap-2">{source.productRoute && <Link className={`${RESOURCE_BUTTON} bg-accent-soft`} to={source.productRoute}>{tx("기능 열기")}</Link>}<a className={RESOURCE_BUTTON} href={source.url} target="_blank" rel="noopener noreferrer">{tx("공식 안내 확인 ↗")}</a></div>
      </article>;
    })}</div>
    {remainingRows > 0 && <div className="flex flex-wrap items-center justify-center gap-3">
      <button type="button" className={`${RESOURCE_BUTTON} min-h-11 min-w-11 bg-accent-soft font-bold text-accent`} onClick={() => setVisibleLimit((prev) => prev + INITIAL_VISIBLE)}>
        {formatI18nTemplate(tx("항목 더보기 (남은 {v0}개)"), { v0: remainingRows })}
      </button>
      <button type="button" className={`${RESOURCE_BUTTON} min-h-11 min-w-11`} onClick={() => setVisibleLimit(rows.length)}>
        {tx("전체 펼치기")}
      </button>
    </div>}

    <section className="space-y-4 rounded-2xl border border-line bg-panel p-6" aria-labelledby="live-open-api-searches">
      <div><p className="text-xs font-semibold text-accent">{tx("가입·인증키 없이 바로 검색")}</p><h2 id="live-open-api-searches" className="mt-2 text-xl font-bold">{tx("가입 없이 바로 쓰는 새 레퍼런스 검색")}</h2></div>
      <p className="text-sm leading-7 text-fg-2">{tx("ambientCG의 공개(CC0) 제작 소재, NASA·빅토리아 앨버트 박물관(V&A)·네덜란드 릭스미술관(Rijksmuseum) 레퍼런스, GBIF 생물, Internet Archive, MET Norway, 국가유산 정보를 같은 저장 보드와 출처 내보내기 흐름으로 연결했어요.")}</p>
      <div className="flex flex-wrap gap-2">
        <Link className={`${RESOURCE_BUTTON} bg-accent-soft`} to="/research/material-assets">{tx("ambientCG 소재")}</Link>
        <Link className={RESOURCE_BUTTON} to="/research/space-assets">{tx("NASA 이미지")}</Link>
        <Link className={RESOURCE_BUTTON} to="/research/vam">{tx("빅토리아 앨버트 박물관")}</Link>
        <Link className={RESOURCE_BUTTON} to="/research/rijksmuseum">{tx("네덜란드 릭스미술관")}</Link>
        <Link className={RESOURCE_BUTTON} to="/research/open-data">{tx("공개 데이터 창작실")}</Link>
      </div>
    </section>
    <section className="space-y-3 rounded-2xl border border-accent/30 bg-accent-soft p-6" aria-labelledby="material-atlas-entry"><h2 id="material-atlas-entry" className="text-xl font-bold">{tx("무료 소재를 장면 제작으로 연결하세요")}</h2><p className="text-sm leading-7 text-fg-2">{tx("Poly Haven·ambientCG의 확인된 소재 목록, 한글 검색, 8개 제작 가이드와 출처 내보내기. 추가 가입·API 키·유료 생성 없이 브라우저에서 사용해요.")}</p><Link className={RESOURCE_BUTTON} to="/research/material-assets">{tx("무료 배경·소품 소재 도감 열기")}</Link></section>
    <section className="space-y-4 rounded-2xl border border-line bg-panel p-6">
      <h2 className="text-xl font-bold">{tx("서로 다른 데이터는 서로 다른 의미로 읽어요")}</h2>
      <p className="leading-8 text-fg-2">{tx("도서관 대출, 작품 조회수, 검색 관심도, 매출, 산업 종사자 수는 서로 다른 지표예요. 조사연도·발표일·단위·집계 범위가 다르면 합산하거나 하나의 인기 점수로 표시하지 않아요.")}</p>
      <div className="flex flex-wrap gap-3">
        <Link className={`${RESOURCE_BUTTON} bg-accent-soft`} to="/research/open-creation">{tx("창작 재료실에서 제작 시작")}</Link>
        <Link className={RESOURCE_BUTTON} to="/research/packs">{tx("12개 장면 팩으로 연습하기")}</Link>
        <Link className={RESOURCE_BUTTON} to="/insights">{tx("기존 인사이트 보기")}</Link>
        <Link className={RESOURCE_BUTTON} to="/about/crawler">{tx("수집 정책 보기")}</Link>
        <Link className={RESOURCE_BUTTON} to="/copyright">{tx("저작권 안내")}</Link>
      </div>
    </section>
    <section className="space-y-5" aria-labelledby="open-api-feature-map">
      <header><p className="text-sm font-semibold text-accent">{tx("API 활용 기능 지도")}</p><h2 id="open-api-feature-map" className="mt-1 text-2xl font-bold">{tx("추가 콘텐츠가 실제 제작 흐름으로 이어지는 위치")}</h2><p className="mt-2 max-w-3xl leading-7 text-fg-2">{tx("사용 가능한 기능과 계정·승인·OAuth가 필요한 기능을 분리했어요. 준비 상태 카드는 구현 완료를 가장하지 않으며, 연결 전에는 원문 탐색과 설계 근거만 제공해요.")}</p></header>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {OPEN_API_FEATURES.map((feature) => <article key={feature.title} className="flex flex-col rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-start justify-between gap-3"><h3 className="font-bold">{tx(feature.title)}</h3><span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${FEATURE_STATUS_STYLE[feature.status]}`}>{tx(feature.status)}</span></div>
          <p className="mt-3 text-sm leading-6 text-fg-2">{tx(feature.description)}</p>
          <p className="mt-3 text-xs font-semibold text-fg">{formatI18nTemplate(tx("연결 제공처 · {v0}"), { v0: feature.providers })}</p>
          {feature.route && <Link className={`${RESOURCE_BUTTON} mt-4 self-start bg-accent-soft`} to={feature.route}>{tx("기능 열기")}</Link>}
        </article>)}
      </div>
    </section>
  </ResourceLayout>;
}
