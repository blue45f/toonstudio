import { useState } from "react";

import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";
import { STAGE_POSE_TILES } from "./useStageActingPoses";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly actor: WebtoonStageActor;
  readonly index: number;
  readonly compact?: boolean;
  readonly onError?: () => void;
}

/** 배치 전 인물 비교와 배치 후 자세 선택에 같은 120×162 칸을 쓴다. */
export function StudioStagePoseTile({ actor, index, compact, onError }: Props) {
  const bt = useBilingual("StudioStagePoseTile");
  const [failed, setFailed] = useState<WebtoonStageActor>();
  return (
    <span className={cn("block w-full bg-accent-soft bg-gradient-to-b from-on-scrim to-on-scrim/70", compact && "rounded-md")}>
      <span className={cn("relative mx-auto block aspect-[20/27] w-full overflow-hidden",
        compact ? "max-w-[34px] sm:max-w-[52px]" : "max-w-[100px]")}>
        {failed === actor ? (
          <span className="absolute inset-0 grid place-items-center bg-raised px-1 text-center text-xs text-fg-2">
            {bt("포즈 미리보기 없음", "Pose preview unavailable")}
          </span>
        ) : (
          <img alt="" src={`${WEBTOON_STAGE_FOLDER}/poses/${actor}.webp`} width={960} height={162} draggable={false}
            className="pointer-events-none absolute top-0 h-full max-w-none"
            style={{ width: `${STAGE_POSE_TILES.length * 100}%`, left: `${-100 * index}%` }}
            loading={compact ? "eager" : "lazy"} decoding="async"
            onError={() => onError ? onError() : setFailed(actor)} />
        )}
      </span>
    </span>
  );
}
