/**
 * 서비스 비교 화면 공용 본문. 그래프가 먼저, 서비스 목록이 다음, 긴 글은 접기 안에 둔다.
 */

import { Download, Link2 } from "lucide-react";
import { useMemo, useRef, useState, type ReactElement } from "react";
import { useLocation } from "react-router-dom";

import { BenchmarkSwitch } from "./BenchmarkSwitch";
import { copyPageAddress } from "./copy-page-address";
import {
  DOMAIN_BENCHMARK_NAV_ITEMS,
  DOMAIN_BENCHMARK_SNAPSHOT_DATE,
  DOMAIN_MAX_COMPARE_SLOTS,
  DOMAIN_MIN_COMPARE_SLOTS,
  filterDomainServices,
  pickDomainText,
  pickServiceName,
  resolveSelectedDomainServices,
  toggleDomainSelection,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "./domain-peer-benchmark-types";
import { DomainPeerChartSection } from "./DomainPeerChartSection";
import { DomainPeerDetails } from "./DomainPeerDetails";
import { DomainPeerDirectorySection } from "./DomainPeerDirectorySection";
import { DomainPeerIntro } from "./DomainPeerIntro";
import { TrademarkLine } from "./TrademarkLine";
import "./domain-peer-benchmark.css";

import { SceneHead } from "@/shared/components/scene/SceneHead";

export interface DomainPeerBenchmarkDeckProps {
  readonly dataset: DomainBenchmarkDataset;
  readonly locale: DomainBenchmarkLocale;
  readonly currentPath: string;
  readonly onExportCsv: () => void;
}

const COPY = {
  ko: {
    more: "더보기",
    copyLink: "주소 복사",
    exportCsv: "CSV 저장",
    added: (name: string, count: number) => `${name} 추가 (${count}/${DOMAIN_MAX_COMPARE_SLOTS})`,
    removed: (name: string, count: number) => `${name} 빠짐 (${count}/${DOMAIN_MAX_COMPARE_SLOTS})`,
    replaced: (name: string, old: string) => `${old} 대신 ${name}`,
    minLocked: `${DOMAIN_MIN_COMPARE_SLOTS}개는 있어야 비교할 수 있어요`,
  },
  en: {
    more: "More",
    copyLink: "Copy link",
    exportCsv: "Save CSV",
    added: (name: string, count: number) => `Added ${name} (${count}/${DOMAIN_MAX_COMPARE_SLOTS})`,
    removed: (name: string, count: number) => `Removed ${name} (${count}/${DOMAIN_MAX_COMPARE_SLOTS})`,
    replaced: (name: string, old: string) => `${name} instead of ${old}`,
    minLocked: `Keep at least ${DOMAIN_MIN_COMPARE_SLOTS} to compare`,
  },
} as const;

export function DomainPeerBenchmarkDeck({ dataset, locale, currentPath, onExportCsv }: DomainPeerBenchmarkDeckProps): ReactElement {
  const location = useLocation();
  const copy = COPY[locale];
  const prefix = dataset.testIdPrefix;
  const page = DOMAIN_BENCHMARK_NAV_ITEMS.find((item) => item.slug === dataset.routeSlug) ?? DOMAIN_BENCHMARK_NAV_ITEMS[0];
  const defaultPreset = dataset.presets.find((item) => item.id === dataset.defaultPresetId) ?? dataset.presets[0];

  const [selectedIds, setSelectedIds] = useState<readonly string[]>(
    () => defaultPreset?.serviceIds ?? dataset.services.slice(0, DOMAIN_MAX_COMPARE_SLOTS).map((service) => service.id),
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(defaultPreset?.id ?? null);
  const [categoryId, setCategoryId] = useState("all");
  const [query, setQuery] = useState("");
  const [liveMessage, setLiveMessage] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedServices = useMemo(
    () => resolveSelectedDomainServices(dataset.services, selectedIds),
    [dataset.services, selectedIds],
  );
  const selectedIdSet = useMemo(() => new Set(selectedServices.map((service) => service.id)), [selectedServices]);
  const filteredServices = useMemo(
    () => filterDomainServices(dataset.services, { categoryId, query, locale }),
    [dataset.services, categoryId, query, locale],
  );

  const nameOf = (serviceId: string): string => {
    const service = dataset.services.find((item) => item.id === serviceId);
    return service ? pickServiceName(service, locale) : serviceId;
  };

  const selectPreset = (presetId: string): void => {
    const found = dataset.presets.find((item) => item.id === presetId);
    if (!found) return;
    setSelectedIds(found.serviceIds);
    setActivePresetId(found.id);
    setLiveMessage(pickDomainText(found.description, locale));
  };

  const toggleService = (serviceId: string): void => {
    const outcome = toggleDomainSelection(selectedServices.map((service) => service.id), serviceId);
    if (outcome.event === "min-locked") {
      setLiveMessage(copy.minLocked);
      return;
    }
    setSelectedIds(outcome.nextIds);
    setActivePresetId(
      dataset.presets.find((preset) =>
        preset.serviceIds.length === outcome.nextIds.length
        && preset.serviceIds.every((id, index) => id === outcome.nextIds[index]))?.id ?? null,
    );
    const name = nameOf(serviceId);
    if (outcome.replacedId) setLiveMessage(copy.replaced(name, nameOf(outcome.replacedId)));
    else setLiveMessage((outcome.event === "added" ? copy.added : copy.removed)(name, outcome.nextIds.length));
  };

  return (
    <div data-testid={`${prefix}-benchmark-deck`} className="dpb-root grid gap-8">
      <SceneHead
        scene={page?.scene ?? "podium"}
        size="strip"
        title={page ? pickDomainText(page.label, locale) : pickDomainText(dataset.title, locale)}
        corner={<BenchmarkSwitch family="peers" locale={locale} currentPath={currentPath} />}
        moreLabel={copy.more}
        more={[
          { id: "copy", label: copy.copyLink, icon: Link2, onSelect: () => void copyPageAddress(locale, location) },
          { id: "csv", label: copy.exportCsv, icon: Download, onSelect: onExportCsv },
          ...(dataset.relatedLinks ?? []).map((link) => ({ id: link.id, label: pickDomainText(link.label, locale), to: link.href })),
        ]}
      />
      <DomainPeerIntro dataset={dataset} locale={locale} selectedCount={selectedServices.length} />

      <DomainPeerChartSection
        locale={locale}
        testIdPrefix={prefix}
        axes={dataset.axes}
        selectedServices={selectedServices}
        presets={dataset.presets}
        activePresetId={activePresetId}
        liveMessage={liveMessage}
        onSelectPreset={selectPreset}
        onToggleService={toggleService}
        onPickServices={() => {
          searchRef.current?.scrollIntoView?.({ block: "center" });
          searchRef.current?.focus({ preventScroll: true });
        }}
      />

      <DomainPeerDirectorySection
        locale={locale}
        testIdPrefix={prefix}
        axes={dataset.axes}
        categories={dataset.categories}
        totalServiceCount={dataset.services.length}
        filteredServices={filteredServices}
        selectedIdSet={selectedIdSet}
        categoryId={categoryId}
        query={query}
        searchRef={searchRef}
        onCategoryChange={setCategoryId}
        onQueryChange={setQuery}
        onResetFilters={() => {
          setCategoryId("all");
          setQuery("");
        }}
        onToggleService={toggleService}
      />

      <DomainPeerDetails dataset={dataset} locale={locale} selectedServices={selectedServices} />
      <TrademarkLine locale={locale} snapshotDate={DOMAIN_BENCHMARK_SNAPSHOT_DATE} />
    </div>
  );
}
