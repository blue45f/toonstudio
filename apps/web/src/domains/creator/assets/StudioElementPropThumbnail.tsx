import { Box } from "lucide-react";
import { useState } from "react";

import { stagePropIllustration } from "../bg3d/StudioScenePropIllustration";
import { studioFloorPropId } from "../contracts/studio-floor-prop";
import type { StudioObjectInsertItem } from "../workspace/object-insert-catalog";

/** 요소와 장면에서 같은 소품 그림을 쓴다. 카드 목록에서는 모델 파일을 열지 않는다. */
export default function StudioElementPropThumbnail({ item }: { readonly item: StudioObjectInsertItem }) {
  const [failed, setFailed] = useState(false);
  const image = item.thumbnailUrl ?? item.sceneProp?.previewUrl;
  if (image && !failed) {
    return (
      <img src={image} alt="" loading="lazy" decoding="async" draggable={false}
        className="absolute inset-0 size-full object-contain" onError={() => setFailed(true)} />
    );
  }
  const illustrationId = studioFloorPropId(item.sourceId) ?? item.sceneProp?.id;
  return (illustrationId ? stagePropIllustration(illustrationId) : undefined) ?? <Box size={22} aria-hidden />;
}
