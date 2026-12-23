import type { DomainBilingualText } from "./domain-peer-benchmark-types";

import type { SceneId } from "@/shared/components/scene/scene-media";

export type BenchmarkSuiteId = "brushes" | "filters" | "collab-office" | "3d-studio" | "ai-assist";

export interface BenchmarkSuiteNavItem {
  readonly id: "hub" | BenchmarkSuiteId | "exclusive";
  readonly path: string;
  /** 쪽 제목이자 이웃 화면 이름표. 서비스 비교 쪽과 겹치지 않게 짓는다. */
  readonly label: DomainBilingualText;
  readonly scene: SceneId;
}

/** 툰스튜디오 기능을 항목별로 견주는 화면들. */
export const BENCHMARK_SUITE_NAV: readonly BenchmarkSuiteNavItem[] = [
  { id: "hub", path: "/about/technology/benchmarks", label: { ko: "비교", en: "Compare" }, scene: "paperboats" },
  { id: "brushes", path: "/about/technology/benchmarks/brushes", label: { ko: "브러시", en: "Brushes" }, scene: "brushes" },
  { id: "filters", path: "/about/technology/benchmarks/filters", label: { ko: "필터", en: "Filters" }, scene: "adjust" },
  { id: "collab-office", path: "/about/technology/benchmarks/collab-office", label: { ko: "협업 기능", en: "Team tools" }, scene: "crew" },
  { id: "3d-studio", path: "/about/technology/benchmarks/3d-studio", label: { ko: "3D 기능", en: "3D tools" }, scene: "figure" },
  { id: "ai-assist", path: "/about/technology/benchmarks/ai-assist", label: { ko: "AI 기능", en: "AI tools" }, scene: "alive" },
  { id: "exclusive", path: "/about/technology/exclusive-capabilities", label: { ko: "독자 기능", en: "Only here" }, scene: "summit" },
];
