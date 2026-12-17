import { useState } from "react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { MANUAL_TOOLS } from "./manual-tools";
import "./manual-tool-tiles.css";

/** 매뉴얼 첫 화면: 도구 장면 타일. 누르면 그 자리에서 움직임과 쓰는 법 한 줄이 열린다. */
export function ManualToolTiles() {
  const bt = useBilingual("StudioManualPage.tools");
  const [picked, setPicked] = useState<SceneId | null>(null);
  const tool = MANUAL_TOOLS.find((entry) => entry.scene === picked);
  return (
    <div className="manual-tools" data-manual-tools="">
      {tool ? (
        <figure className="manual-tools__stage" aria-live="polite">
          <ScenePanel key={tool.scene} scene={tool.scene} ratio="wide" playback="view" decorative />
          <figcaption><strong>{bt(tool.ko, tool.en)}</strong> {bt(tool.howKo, tool.howEn)}</figcaption>
        </figure>
      ) : null}
      <PictureGrid label={bt("도구", "Tools")} min="7.5rem">
        {MANUAL_TOOLS.map((entry) => (
          <PictureTile
            key={entry.scene}
            scene={entry.scene}
            ratio="square"
            label={bt(entry.ko, entry.en)}
            selected={entry.scene === picked}
            onSelect={() => setPicked((current) => (current === entry.scene ? null : entry.scene))}
          />
        ))}
      </PictureGrid>
    </div>
  );
}
