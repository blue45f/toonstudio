import {
  StudioOnnxAnimeStylePanel,
  StudioOnnxColorizePanel,
  StudioOnnxUpscalePanel,
} from "../studio-page-lazy-ui";

import { hasOwnModelWeights } from "../wasm64/own-model-weights";

import { useStudioPersonalImageRoute } from "./studio-ai-personal-image-route";
import { StudioFreeImageLayerEditLauncher } from "./StudioFreeImageLayerEditLauncher";
import { StudioKeylessColorLauncher } from "./StudioKeylessColorLauncher";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

interface StudioOnnxInspectorImageToolsProps {
  readonly model: StudioInspectorAsideModel;
}

/** 빠른 수정 탭의 그림 도구: AI 지우기·채우기·넓히기 실행 버튼, 키 없는 채색, 확대, 애니풍. 기기 채색은 모델이 있을 때만 보인다. */
export function StudioOnnxInspectorImageTools({ model }: StudioOnnxInspectorImageToolsProps) {
  const cloudConfigured = useStudioPersonalImageRoute();
  const { selected, patchEl } = model;
  if (selected?.type !== "image") return null;
  const onResult = (dataUrl: string) => patchEl(selected.id, { src: dataUrl });
  return (
    <>
      <StudioFreeImageLayerEditLauncher model={model} entry="quick" />
      {hasOwnModelWeights("tag2pix")
        ? <StudioOnnxColorizePanel src={selected.src} cloudConfigured={cloudConfigured} onResult={onResult} />
        : <StudioKeylessColorLauncher />}
      <StudioOnnxUpscalePanel src={selected.src} onResult={onResult} />
      <StudioOnnxAnimeStylePanel src={selected.src} cloudConfigured={cloudConfigured} onResult={onResult} />
    </>
  );
}
