import "./scene3d-expansion.css";

import { useState } from "react";

import {
  Scene3dExtractLensTabs,
  type ExtractLensTabId,
} from "./Scene3dExtractLensTabs";
import {
  Scene3dInteractiveDecalPoseTabs,
  type InteractiveDecalPoseTabId,
} from "./Scene3dInteractiveDecalPoseTabs";

type Scene3dExpansionTabId = ExtractLensTabId | InteractiveDecalPoseTabId;

const TAB_ITEMS: readonly {
  readonly id: Scene3dExpansionTabId;
  readonly labelKo: string;
}[] = [
  { id: "webtoon-3layer", labelKo: "선화·톤" },
  { id: "hero-lens", labelKo: "히어로 렌즈" },
  { id: "couple-snap", labelKo: "자석 포즈" },
  { id: "face-sdf-lookat", labelKo: "얼굴·시선" },
  { id: "scene-props-season", labelKo: "소품·계절" },
  { id: "wall-decal-2d", labelKo: "벽면 데칼" },
  { id: "photo-pose-clone", labelKo: "사진 포즈" },
];

function isExtractLensTab(tab: Scene3dExpansionTabId): tab is ExtractLensTabId {
  return (
    tab === "webtoon-3layer" ||
    tab === "hero-lens" ||
    tab === "couple-snap" ||
    tab === "face-sdf-lookat"
  );
}

/**
 * 웹툰 3D 기능 확장 7선 통합 제어판.
 * 100% 무과금(₩0)·브라우저 로컬 결정론 연산. OKLCH 스펙트럼 · >= 44x44px 터치 타겟 준수.
 */
export function StudioScene3dExpansionPanel() {
  const [activeTab, setActiveTab] = useState<Scene3dExpansionTabId>("webtoon-3layer");

  return (
    <section
      className="s3e-shell"
      data-testid="studio-scene3d-expansion-panel"
      aria-label="3D 연출 도구"
    >
      <div className="s3e-stack">
        <div
          className="s3e-tablist"
          role="tablist"
          aria-label="3D 연출 도구 고르기"
        >
          {TAB_ITEMS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`s3e-tab-btn-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls={`s3e-tabpanel-${tab.id}`}
              className="s3e-tab"
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.labelKo}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`s3e-tabpanel-${activeTab}`}
          aria-labelledby={`s3e-tab-btn-${activeTab}`}
        >
          {isExtractLensTab(activeTab) ? (
            <Scene3dExtractLensTabs activeTab={activeTab} />
          ) : (
            <Scene3dInteractiveDecalPoseTabs activeTab={activeTab} />
          )}
        </div>
      </div>
    </section>
  );
}
