import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { AiToolGroupId } from "./ai-tool-groups";

export interface AiToolPickerProps {
  readonly picked: AiToolGroupId | null;
  readonly onPick: (next: AiToolGroupId) => void;
}

/** AI 도구 갈래 네 장. 폰에서는 한 줄에 한 장씩 크게 이어진다. 고른 갈래만 아래에 펼쳐진다. */
export function AiToolPicker({ picked, onPick }: AiToolPickerProps) {
  const bt = useBilingual("AiToolPicker");
  const ratio = useMediaQuery(SCENE_NARROW) ? "wide" : "photo";
  return (
    <PictureGrid min="13rem" label={bt("AI 도구 갈래", "AI tool groups")}>
      <PictureTile ratio={ratio} scene="draw" label={bt("글·코믹", "Write")} selected={picked === "write"} onSelect={() => onPick("write")} />
      <PictureTile ratio={ratio} scene="slice" label={bt("단계별", "By stage")} selected={picked === "stage"} onSelect={() => onPick("stage")} />
      <PictureTile ratio={ratio} scene="key" label={bt("AI 연결", "Connect")} selected={picked === "setup"} onSelect={() => onPick("setup")} />
      <PictureTile ratio={ratio} scene="engine" label={bt("영상·3D", "Video & 3D")} selected={picked === "runtime"} onSelect={() => onPick("runtime")} />
    </PictureGrid>
  );
}
