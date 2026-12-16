import type { ComponentType } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { createStudioIntentLazyLoader } from "../../workspace/intent-lazy-loader";
import type { LazyPanelId } from "./panelDockStore";

export interface LazyPanelDescriptor {
  readonly id: LazyPanelId;
  readonly label: string;
  readonly Component: ComponentType<Record<string, unknown>>;
  readonly preload: () => void;
}

const aiSuperSuiteLoader = createStudioIntentLazyLoader(() =>
  import("../../ai/StudioAiSuperSuiteModal").then((mod) => ({
    default: mod.StudioAiSuperSuiteModal as unknown as ComponentType<Record<string, unknown>>,
  })),
);

const webtoonAssistantLoader = createStudioIntentLazyLoader(() =>
  import("../../assistant/StudioWebtoonAssistantModal").then((mod) => ({
    default: mod.StudioWebtoonAssistantModal as unknown as ComponentType<Record<string, unknown>>,
  })),
);

const checkpointPanelLoader = createStudioIntentLazyLoader(() =>
  import("../../StudioCheckpointPanel").then((mod) => ({
    default: mod.StudioCheckpointPanel as unknown as ComponentType<Record<string, unknown>>,
  })),
);

const timelapsePanelLoader = createStudioIntentLazyLoader(() =>
  import("../../StudioTimelapsePanel").then((mod) => ({
    default: mod.StudioTimelapsePanel as unknown as ComponentType<Record<string, unknown>>,
  })),
);

export const LAZY_PANEL_REGISTRY: Readonly<Record<LazyPanelId, LazyPanelDescriptor>> = {
  "ai-super-suite": {
    id: "ai-super-suite",
    label: "AI 통합 스튜디오",
    Component: lazyRetry(aiSuperSuiteLoader.load, "StudioAiSuperSuiteModal"),
    preload: () => aiSuperSuiteLoader.preload(),
  },
  "webtoon-assistant": {
    id: "webtoon-assistant",
    label: "웹툰 어시스턴트",
    Component: lazyRetry(webtoonAssistantLoader.load, "StudioWebtoonAssistantModal"),
    preload: () => webtoonAssistantLoader.preload(),
  },
  checkpoint: {
    id: "checkpoint",
    label: "체크포인트 보관함",
    Component: lazyRetry(checkpointPanelLoader.load, "StudioCheckpointPanel"),
    preload: () => checkpointPanelLoader.preload(),
  },
  timelapse: {
    id: "timelapse",
    label: "타임랩스",
    Component: lazyRetry(timelapsePanelLoader.load, "StudioTimelapsePanel"),
    preload: () => timelapsePanelLoader.preload(),
  },
};

export function preloadLazyPanel(id: LazyPanelId): void {
  LAZY_PANEL_REGISTRY[id].preload();
}
