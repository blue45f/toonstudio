import { ENGINEERING_PAGE_SCENES } from "./engineering-page-scenes";
import type { LocalizedText } from "./engineering-story-content";
import { ENGINEERING_PAGES } from "./engineering-tech-pages";

import type { SceneId } from "@/shared/components/scene/scene-media";

export interface HubDocumentTile {
  readonly to: string;
  readonly label: LocalizedText;
  readonly scene: SceneId;
}

/** 허브의 그림 격자. 첫 단추로 가는 발표 모드를 뺀 기술 문서 전부와 따로 주소를 쓰는 문서 셋. */
export const HUB_DOCUMENT_TILES: readonly HubDocumentTile[] = [
  ...ENGINEERING_PAGES.filter((page) => page.id !== "deck").map((page): HubDocumentTile => ({ to: page.href, label: page.label, scene: ENGINEERING_PAGE_SCENES[page.id] })),
  { to: "/about/technology/infrastructure", label: { ko: "인프라", en: "Infrastructure" }, scene: "map" },
  { to: "/about/technology/benchmarks", label: { ko: "벤치마크", en: "Benchmarks" }, scene: "bars" },
  { to: "/about/compare", label: { ko: "경쟁 비교", en: "Compare tools" }, scene: "champion" },
];
