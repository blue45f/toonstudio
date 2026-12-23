import { useState } from "react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { MANUAL_TOOLS } from "./manual-tools";
import "./manual-tool-tiles.css";

/** 매뉴얼 도구 타일. main은 자주 하는 일 열두 가지, more는 나머지. 누르면 그 자리에서 움직임과 쓰는 법 한 줄이 열린다. */
export function ManualToolTiles({ group }: { readonly group: "main" | "more" }) {
  const bt = useBilingual("StudioManualPage.tools");
  const [picked, setPicked] = useState<SceneId | null>(null);
  const tools = MANUAL_TOOLS.filter((entry) => Boolean(entry.art) === (group === "main"));
  const tool = tools.find((entry) => entry.scene === picked);
  return (
    <div className="manual-tools" data-manual-tools={group}>
      {tool ? (
        <figure className="manual-tools__stage" aria-live="polite">
          <ScenePanel key={tool.scene} scene={tool.scene} ratio="wide" playback="view" decorative />
          <figcaption><strong>{bt(tool.ko, tool.en)}</strong> {bt(tool.howKo, tool.howEn)}</figcaption>
        </figure>
      ) : null}
      <PictureGrid label={group === "main" ? bt("무엇을 하고 싶나요?", "What do you want to do?") : bt("도구", "Tools")} min="7.5rem">
        {tools.map((entry) => (
          <PictureTile
            key={entry.scene}
            {...(entry.art
              ? { art: <img src={`/brand/ink-tide/tools/${entry.art}.webp`} alt="" width={480} height={480} loading="lazy" decoding="async" /> }
              : { scene: entry.scene })}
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
