import { Suspense } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import type { StudioVirtualSpacePhaserCanvasProps } from "../studio-virtual-space-phaser-canvas-model";

const LazyPhaserCanvas = lazyRetry(() => import("../StudioVirtualSpacePhaserCanvas").then((module) => ({ default: module.StudioVirtualSpacePhaserCanvas })), "StudioVirtualSpacePhaserCanvas");

function StageLoading() {
  const bt = useBilingual("StudioVirtualSpaceStageLoading");
  return <p className="studio-office2d__loading" role="status">{bt("화면 엔진을 불러오는 중…", "Loading the stage engine…")}</p>;
}

/** 레거시 Phaser 스테이지. 월드 편집(저작 모드)과 `?stage=legacy` 비교·롤백용으로만 내려받는다. */
export function StudioVirtualSpaceLegacyStage(props: StudioVirtualSpacePhaserCanvasProps) {
  return <Suspense fallback={<StageLoading />}><LazyPhaserCanvas {...props} /></Suspense>;
}
