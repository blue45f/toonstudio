import type { ReactElement } from "react";

import { BENCHMARK_SUITE_NAV } from "./benchmark-suite-nav";
import {
  DOMAIN_BENCHMARK_NAV_ITEMS,
  pickDomainText,
  resolveDomainNavPath,
  type DomainBenchmarkLocale,
} from "./domain-peer-benchmark-types";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";

export interface BenchmarkSwitchProps {
  /** peers: 바깥 서비스끼리 견주는 화면들. suites: 툰스튜디오 기능을 견주는 화면들. */
  readonly family: "peers" | "suites";
  readonly locale: DomainBenchmarkLocale;
  readonly currentPath: string;
}

/** 비교 화면끼리 오가는 이름표 하나. */
export function BenchmarkSwitch({ family, locale, currentPath }: BenchmarkSwitchProps): ReactElement {
  const items = family === "peers"
    ? DOMAIN_BENCHMARK_NAV_ITEMS.map((item) => ({ id: item.id, label: item.label, path: resolveDomainNavPath(item.slug) }))
    : BENCHMARK_SUITE_NAV;
  return (
    <SceneSwitch
      label={family === "peers"
        ? (locale === "en" ? "Service comparisons" : "서비스 비교")
        : (locale === "en" ? "Feature comparisons" : "기능 비교")}
      items={items.map((item) => ({
        id: item.id,
        label: pickDomainText(item.label, locale),
        to: item.path,
        active: item.path === currentPath,
      }))}
    />
  );
}
