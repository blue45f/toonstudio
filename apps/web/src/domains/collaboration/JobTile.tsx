import { Shapes } from "lucide-react";

import { COLLAB_MEDIA_HAIRLINE_FRAME } from "./collaboration-ui";

import { PictureTile } from "@/shared/components/scene/PictureTile";
import { jobArt } from "@/shared/lib/job-art";

/** 작업 분야 한 칸. 맞는 그림이 없는 분야는 비슷한 그림 대신 아이콘을 둔다. */
export function JobTile({ job, label, selected, onSelect }: {
  /** 그림을 찾는 한국어 분야 이름. */
  readonly job: string;
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const src = jobArt(job);
  return (
    <PictureTile
      ratio="square"
      label={label}
      selected={selected}
      onSelect={onSelect}
      className="min-h-11 transition-[color,opacity,transform] duration-150 motion-reduce:transition-none [word-break:keep-all]"
      art={src
        ? (
          <img
            src={src}
            alt=""
            width={480}
            height={480}
            loading="lazy"
            decoding="async"
            className={`size-full object-cover ${COLLAB_MEDIA_HAIRLINE_FRAME}`}
          />
        )
        : (
          <span className={`grid h-full w-full place-items-center text-fg-2 ${COLLAB_MEDIA_HAIRLINE_FRAME}`}>
            <Shapes size={32} aria-hidden="true" />
          </span>
        )}
    />
  );
}
