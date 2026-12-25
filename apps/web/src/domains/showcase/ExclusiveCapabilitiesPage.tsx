/**
 * 툰스튜디오에만 있는 구성을 보여 주는 화면 (`/about/technology/exclusive-capabilities`).
 */

import { ArrowRight, Download, Link2 } from "lucide-react";
import { useEffect, useRef, type ReactElement } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import type { BilingualText } from "./competitor-benchmark-data";
import { ECOSYSTEM_STATUS_LABELS } from "./ecosystem-benchmark-data";
import {
  buildExclusiveCapabilitiesCsv,
  downloadExclusiveCapabilitiesCsv,
  parseExclusiveDomainParam,
  parseExclusiveStatusParam,
} from "./exclusive-capabilities-csv";
import {
  EXCLUSIVE_ARCHITECTURE_LAYERS,
  EXCLUSIVE_CAPABILITY_ITEMS,
  EXCLUSIVE_DOMAIN_TABS,
  filterExclusiveCapabilities,
  type ExclusiveCapabilityItem,
} from "./exclusive-capabilities-data";
import { ExclusiveArchitectureSvg } from "./ExclusiveArchitectureSvg";
import { ExclusiveMaturityVisualHud } from "./ExclusiveMaturityVisualHud";
import { ExclusiveStatusMark } from "./ExclusiveStatusMark";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { BenchmarkSwitch, copyPageAddress } from "@/domains/marketing/public/benchmark-navigation";
import { OrgScale3dEcosystemSection } from "@/domains/marketing/public/org-scale-3d-ecosystem";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_COMICS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageShell } from "@/shared/components/layout/PageShell";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

import "./ecosystem-benchmark-visuals.css";

export interface ExclusiveCapabilitiesPageProps {
  readonly localeOverride?: "ko" | "en";
}

const COPY = {
  ko: {
    docTitle: "ToonStudio 독자 기술·신기능 — 경쟁 도구에 없는 통합 파이프라인",
    metaDescription:
      "7밴드 분광 혼색 + OPFS 정본, OpenSKP + HLR + CAD, Fail-Closed Rights BOM, 비학습 로컬 보조, /devices 버스, 원고 직결 2D 가상 스튜디오, E2EE P2P 홈 GPU 목표 설계를 코드 참조와 함께 공개합니다.",
    title: "독자 기능",
    intro: "앱 대여섯 개를 오가던 제작 과정을 브라우저 한 탭에서 잇습니다. 지금 되는 것, 만드는 중인 것, 앞으로 할 것을 나눠 적었습니다.",
    evidence: "근거 파일",
    more: "더보기",
    copyLink: "주소 복사",
    exportCsv: "CSV 저장",
    links: { threeD: "3D 서비스 비교", infra: "인프라와 비용", devices: "보조 기기", studio: "스튜디오 열기" },
    domain: "분야",
    status: "구현 상태",
    allStatus: "모든 상태",
    allDomain: "모든 분야",
    items: "독자 기능",
    count: (shown: number, total: number) => (shown === total ? `${total}개` : `${total}개 중 ${shown}개`),
    why: "하는 일",
    legacy: "기존 방식의 문제",
    core: "구현 핵심",
    limit: "지금의 한계",
    code: "근거 코드",
    empty: "맞는 기능이 없어요",
    reset: "조건 지우기",
    layers: "다섯 층의 구성",
    layersNote:
      "로컬 저장과 3D, 권리 검사(1~3층)는 현재 구현입니다. 원고와 이어진 가상 작업실의 대규모 실증(4층)은 전환·확장 중이고, 개인 GPU 나눠 쓰기와 월 기본 크레딧 안전핀(5층)은 향후 목표입니다.",
    org: "규모별 3D 협업",
  },
  en: {
    docTitle: "ToonStudio Exclusive Capabilities — Architecture Absent in Competing Tools",
    metaDescription:
      "Inspect ToonStudio's browser-native 7-band KM spectral + OPFS authority, OpenSKP + HLR + CAD bridge, fail-closed Rights BOM, zero-training local assist, /devices bus, canvas-linked virtual studio and E2EE home GPU target design.",
    title: "Only here",
    intro: "One browser tab replaces the five or six apps a webtoon usually needs. Each part is marked as current, in progress or target.",
    evidence: "Code files",
    more: "More",
    copyLink: "Copy link",
    exportCsv: "Save CSV",
    links: { threeD: "3D service comparison", infra: "Infrastructure and cost", devices: "Devices", studio: "Open the studio" },
    domain: "Area",
    status: "Status",
    allStatus: "Any status",
    allDomain: "All areas",
    items: "Exclusive features",
    count: (shown: number, total: number) => `Showing ${shown} of ${total}`,
    why: "What it does",
    legacy: "The usual problem",
    core: "How it works",
    limit: "Current limit",
    code: "Code",
    empty: "No matching feature",
    reset: "Clear filters",
    layers: "The five layers",
    layersNote:
      "Layers 1-3 (on-device files, 3D and rights checks) are current. Large-scale validation of the page-linked virtual studio (layer 4) is in progress. Home GPU sharing and the monthly credit cap (layer 5) are targets.",
    org: "3D teamwork by team size",
  },
} as const;

/** 화면 글은 아래 표에 있는 언어로만 보여 준다. 나머지 언어는 한국어 표를 쓴다. */
type CopyLanguage = keyof typeof COPY;

const pick = (text: BilingualText, locale: CopyLanguage): string => (locale === "en" ? text.en : text.ko);

function ExclusiveItem({ item, locale }: { readonly item: ExclusiveCapabilityItem; readonly locale: CopyLanguage }): ReactElement {
  const copy = COPY[locale];
  return (
    <li data-testid={`exclusive-card-${item.id}`} className="border-b border-line">
      <details>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <ExclusiveStatusMark status={item.status} label={pick(ECOSYSTEM_STATUS_LABELS[item.status], locale)} />
          <h3 className="text-base font-bold text-fg">{pick(item.name, locale)}</h3>
        </summary>
        <div className="grid max-w-3xl gap-4 pb-6 text-sm leading-6 text-fg-2">
          <p className="font-semibold text-fg">{pick(item.title, locale)}</p>
          <p>{pick(ECOSYSTEM_STATUS_LABELS[item.status], locale)} · {pick(item.badge, locale)}</p>
          <dl className="grid gap-3">
            {([
              [copy.why, item.whyUnique],
              [copy.legacy, item.legacyFragmentation],
              [copy.core, item.technicalCore],
              [copy.limit, item.honestLimit],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="font-bold text-fg">{label}</dt>
                <dd>{pick(value, locale)}</dd>
              </div>
            ))}
            <div>
              <dt className="font-bold text-fg">{copy.code}</dt>
              <dd>
                <ul className="grid gap-1 font-mono text-xs">
                  {item.evidencePaths.map((path) => <li key={path} className="break-all">{path}</li>)}
                </ul>
              </dd>
            </div>
          </dl>
          <Link href={item.relatedRoute} className="inline-flex min-h-11 items-center gap-1.5 justify-self-start font-bold text-fg underline underline-offset-4">
            {pick(item.relatedRouteLabel, locale)}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </details>
    </li>
  );
}

export function ExclusiveCapabilitiesPage({ localeOverride }: ExclusiveCapabilitiesPageProps = {}): ReactElement {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const storeLang = useI18n((state) => state.lang);
  const locale: CopyLanguage = localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const exclusiveHero = resolveAtelierUltraHeroLocale("atelier-signature-craft", locale);
  const copy = COPY[locale];
  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const domainId = parseExclusiveDomainParam(searchParams.get("domain"));
  const status = parseExclusiveStatusParam(searchParams.get("status"));
  const filtersRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef(false);

  const items = filterExclusiveCapabilities(domainId, status);
  const countOf = (target: ExclusiveCapabilityItem["status"]) => EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => item.status === target).length;
  const domain = EXCLUSIVE_DOMAIN_TABS.find((tab) => tab.id === domainId && tab.id !== "all");

  const setFilters = (next: { readonly domain?: string; readonly status?: string }) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(next)) {
        if (value === "all") params.delete(key);
        else params.set(key, value);
      }
      return params;
    }, { replace: true });
  };

  useEffect(() => {
    if (!returnFocusRef.current) return;
    returnFocusRef.current = false;
    filtersRef.current?.querySelector("button")?.focus();
  }, [domainId, status]);

  const exportCsv = () => {
    if (items.length === 0) return;
    downloadExclusiveCapabilitiesCsv("toonstudio-exclusive-capabilities.csv", buildExclusiveCapabilitiesCsv(items, locale));
  };

  return (
    <PageShell surfaceKind="explanation">
      <div data-testid="exclusive-capabilities-page" lang={localeOverride} className="eb-root grid gap-8">
        <SceneHead
          scene="breaker"
          size="strip"
          title={copy.title}
          corner={<BenchmarkSwitch family="suites" locale={locale} currentPath="/about/technology/exclusive-capabilities" />}
          moreLabel={copy.more}
          more={[
            { id: "copy", label: copy.copyLink, icon: Link2, onSelect: () => void copyPageAddress(locale, location) },
            { id: "csv", label: copy.exportCsv, icon: Download, disabled: items.length === 0, onSelect: exportCsv },
            { id: "3d", label: copy.links.threeD, to: "/about/technology/3d-benchmarks" },
            { id: "infra", label: copy.links.infra, to: "/about/technology/infrastructure" },
            { id: "devices", label: copy.links.devices, to: "/devices" },
            { id: "studio", label: copy.links.studio, to: "/studio/new" },
          ]}
        />
        <AtelierPageVisualHero
          {...exclusiveHero}
          testId="exclusive-capabilities-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={locale !== "en"}
              heroPreview={{ src: exclusiveHero.imageSrc, alt: exclusiveHero.imageAlt }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[3]}
              visualCard={NOTEBOOKLM_ATLAS_COMICS_4[1]}
              testIdPrefix="exclusive-media"
            />
          }
        />
        <PageExtra>
          <div className="grid gap-4 text-sm leading-6 text-fg-2">
            <p>{copy.intro}</p>
            <dl className="flex flex-wrap gap-x-8 gap-y-3">
              {([
                [pick(ECOSYSTEM_STATUS_LABELS.current, locale), countOf("current")],
                [pick(ECOSYSTEM_STATUS_LABELS["in-progress"], locale), countOf("in-progress")],
                [pick(ECOSYSTEM_STATUS_LABELS.target, locale), countOf("target")],
                [copy.evidence, new Set(EXCLUSIVE_CAPABILITY_ITEMS.flatMap((item) => item.evidencePaths)).size],
              ] as const).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="text-lg font-bold tabular-nums text-fg">{value}</dd>
                </div>
              ))}
            </dl>
            <ExclusiveMaturityVisualHud
              locale={locale}
              currentCount={countOf("current")}
              progressCount={countOf("in-progress")}
              targetCount={countOf("target")}
              filteredCount={items.length}
            />
          </div>
        </PageExtra>

        <ExclusiveArchitectureSvg locale={locale} note={copy.layersNote} />

        <section aria-label={copy.items} className="grid gap-3">
          <div ref={filtersRef} className="flex flex-wrap items-center gap-2">
            <MoreMenu
              label={copy.domain}
              text={domain ? pick(domain.label, locale) : copy.allDomain}
              items={EXCLUSIVE_DOMAIN_TABS.map((tab) => ({
                id: tab.id,
                label: tab.id === "all" ? copy.allDomain : pick(tab.label, locale),
                active: tab.id === domainId,
                onSelect: () => setFilters({ domain: tab.id }),
              }))}
            />
            <MoreMenu
              label={copy.status}
              text={status === "all" ? copy.allStatus : pick(ECOSYSTEM_STATUS_LABELS[status], locale)}
              items={(["all", "current", "in-progress", "target"] as const).map((id) => ({
                id,
                label: id === "all" ? copy.allStatus : pick(ECOSYSTEM_STATUS_LABELS[id], locale),
                active: id === status,
                onSelect: () => setFilters({ status: id }),
              }))}
            />
            <p data-testid="exclusive-result-status" role="status" className="ml-auto text-sm tabular-nums text-fg-2">
              {copy.count(items.length, EXCLUSIVE_CAPABILITY_ITEMS.length)}
            </p>
          </div>
          {items.length === 0 ? (
            <div data-testid="exclusive-empty-state" className="grid justify-items-center gap-3 py-10">
              <p className="font-bold text-fg">{copy.empty}</p>
              <button
                type="button"
                data-testid="exclusive-reset-filters"
                onClick={() => {
                  returnFocusRef.current = true;
                  setFilters({ domain: "all", status: "all" });
                }}
                className="min-h-11 rounded-lg border border-line-strong bg-card px-4 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {copy.reset}
              </button>
            </div>
          ) : (
            <ul className="grid items-start gap-x-10 lg:grid-cols-2">
              {items.map((item) => <ExclusiveItem key={item.id} item={item} locale={locale} />)}
            </ul>
          )}
        </section>

        <div className="grid gap-2">
          <SiteDisclosure
            title={<h2>{copy.layers}</h2>}
            badge={<span className="text-sm font-bold tabular-nums text-fg-2">{EXCLUSIVE_ARCHITECTURE_LAYERS.length}</span>}
          >
            <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.layersNote}</p>
            <dl className="mt-4 grid gap-3 text-sm leading-6 text-fg-2">
              {EXCLUSIVE_ARCHITECTURE_LAYERS.map((layer) => (
                <div key={layer.id}>
                  <dt className="font-bold text-fg">{pick(layer.title, locale)}</dt>
                  <dd>{pick(ECOSYSTEM_STATUS_LABELS[layer.status], locale)} · {pick(layer.detail, locale)}</dd>
                </div>
              ))}
            </dl>
          </SiteDisclosure>
          <SiteDisclosure title={<h2>{copy.org}</h2>} badge={<span className="text-sm font-bold tabular-nums text-fg-2">4</span>}>
            <OrgScale3dEcosystemSection locale={locale} />
          </SiteDisclosure>
        </div>
      </div>
    </PageShell>
  );
}
