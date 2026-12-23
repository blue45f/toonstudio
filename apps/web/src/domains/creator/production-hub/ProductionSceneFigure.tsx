import type { ReactNode } from "react";

import { sceneMedia, type SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 아직 보여 줄 자료가 없는 제작 화면의 그림. 자료가 생기면 이 자리에 그 자료를 그린 도식이 온다. */
export function ProductionSceneFigure({ scene, children }: { readonly scene: SceneId; readonly children?: ReactNode }) {
  const bt = useBilingual("ProductionSceneFigure");
  const media = sceneMedia(scene);
  return (
    <figure className="mx-auto grid max-w-3xl gap-3 text-center">
      <img
        src={media.wide.src}
        srcSet={`${media.wide.small} 640w, ${media.wide.src} 1280w`}
        sizes="(min-width: 48rem) 48rem, 100vw"
        alt={bt(media.ko, media.en)}
        width={media.wide.width}
        height={media.wide.height}
        decoding="async"
        className="aspect-video w-full rounded-xl object-cover"
        style={{ objectPosition: media.wide.focus }}
      />
      {children ? <figcaption className="text-sm font-semibold text-fg-2">{children}</figcaption> : null}
    </figure>
  );
}
