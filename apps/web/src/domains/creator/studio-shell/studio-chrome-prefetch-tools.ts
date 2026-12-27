import { Box, Boxes, PersonStanding, UsersRound } from "lucide-react";

import type { StudioRailToolButtonProps } from "../workspace/chrome-tool-rail";

type Prefetch3dToolId = "bg3d" | "mannequin3d" | "vrm3d" | "hybrid-dcc";

const DOMAIN_PREFETCH_LOADERS = {
  preloadBackground3d: () => {
    void import("../workspace/background-3d-loader").then((m) => m.preloadStudioBackground3D());
  },
  preloadExportPanel: () => {
    void import("./StudioExportPanel");
  },
  loadArtboardPresets: async () => {
    const m = await import("../lettering/studio-smart-editor-magic-suite");
    return m.ED_ARTBOARD_PRESETS;
  },
  loadParametricBubblePresets: async () => {
    const m = await import("../lettering/studio-parametric-emotion-bubble");
    return m.PARAMETRIC_BUBBLE_SHAPE_META;
  },
};

export function triggerStudio3dIntentPrefetch(
  toolId: Prefetch3dToolId,
  warmupScope?: string,
): void {
  void import("@/shared/navigation/predictive-prefetch")
    .then((mod) => {
      mod.registerStudioPrefetchLoaders(DOMAIN_PREFETCH_LOADERS);
      mod.prefetchStudio3dToolIntent(toolId, DOMAIN_PREFETCH_LOADERS.preloadBackground3d);
      if (warmupScope) {
        mod.warmupEditorPresetsInIdle(warmupScope, DOMAIN_PREFETCH_LOADERS);
      }
    })
    .catch(() => {
      // 선택적 선제 로딩 실패는 도구 실행 흐름을 막지 않는다.
    });
}

export function studio3dIntentPrefetchProps(
  toolId: Prefetch3dToolId,
  warmupScope?: string,
) {
  return {
    onMouseEnter: () => triggerStudio3dIntentPrefetch(toolId, warmupScope),
    onFocus: () => triggerStudio3dIntentPrefetch(toolId),
  };
}

export function triggerStudioExportPrefetch(preloadCallback: () => void): void {
  preloadCallback();
  void import("@/shared/navigation/predictive-prefetch")
    .then((mod) => {
      mod.prefetchStudioExportIntent(preloadCallback);
    })
    .catch(() => {
      // 선택적 선제 로딩 실패는 내보내기 실행 흐름을 막지 않는다.
    });
}

export function studioExportPrefetchProps(preloadCallback: () => void) {
  const trigger = () => triggerStudioExportPrefetch(preloadCallback);
  return { onMouseEnter: trigger, onFocus: trigger };
}

interface StudioLeftRail3dToolsInput {
  readonly mannequinPoserOpen?: boolean;
  readonly setMannequinPoserOpen?: (updater: (value: boolean) => boolean) => void;
  readonly characterShaperOpen?: boolean;
  readonly setCharacterShaperOpen?: (updater: (value: boolean) => boolean) => void;
  readonly bg3dOpen?: boolean;
  readonly toggleBg3dEditor?: () => void;
  readonly hybridDccOpen?: boolean;
  readonly setHybridDccOpen?: (updater: (value: boolean) => boolean) => void;
}

export function buildStudioLeftRail3dLauncherTools({
  mannequinPoserOpen,
  setMannequinPoserOpen,
  characterShaperOpen,
  setCharacterShaperOpen,
  bg3dOpen,
  toggleBg3dEditor,
  hybridDccOpen,
  setHybridDccOpen,
}: StudioLeftRail3dToolsInput): Record<
  "mannequin3d" | "vrm3d" | "bg3d" | "hybrid-dcc",
  StudioRailToolButtonProps & { readonly "data-studio-rail-tool-id": string }
> {
  return {
    mannequin3d: {
      "data-studio-rail-tool-id": "mannequin3d",
      launcher: true,
      icon: PersonStanding,
      label: "3D 데생 인형",
      description: "모델 파일 없이 체형을 조절하고 포즈를 잡아 드로잉 참고 이미지로 캡처해요.",
      hintPreview: "mannequin-3d",
      active: mannequinPoserOpen,
      accented: true,
      ...studio3dIntentPrefetchProps("mannequin3d"),
      onClick: () => setMannequinPoserOpen?.((v) => !v),
    },
    vrm3d: {
      "data-studio-rail-tool-id": "vrm3d",
      launcher: true,
      icon: UsersRound,
      label: "3D 캐릭터 작업실",
      description: "캐릭터를 만들고 얼굴·헤어·체형·의상·포즈를 조절해 원고에 넣습니다.",
      hintPreview: "character-3d",
      active: characterShaperOpen,
      accented: true,
      ...studio3dIntentPrefetchProps("vrm3d"),
      onClick: () => setCharacterShaperOpen?.((v) => !v),
    },
    bg3d: {
      "data-studio-rail-tool-id": "bg3d",
      launcher: true,
      icon: Boxes,
      label: "3D 장면",
      description: "배경, 포즈, 구도를 3D로 먼저 잡고 선화와 톤 가이드로 작화에 바로 적용해요.",
      hintPreview: "background-library",
      active: bg3dOpen,
      accented: true,
      ...studio3dIntentPrefetchProps("bg3d"),
      onClick: toggleBg3dEditor,
    },
    "hybrid-dcc": {
      "data-studio-rail-tool-id": "hybrid-dcc",
      launcher: true,
      icon: Box,
      label: "3D 세트장",
      description: "웹툰 3D 세트장과 컷 구도를 한 화면에서 만들어요.",
      hintPreview: "object-3d",
      active: hybridDccOpen,
      accented: true,
      ...studio3dIntentPrefetchProps("hybrid-dcc", "studio-3d-stage"),
      onClick: () => setHybridDccOpen?.((v) => !v),
    },
  };
}
