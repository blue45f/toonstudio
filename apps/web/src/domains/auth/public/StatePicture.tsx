import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

/** 잉크 타이드 상태 그림. 문장 대신 지금 어떤 상태인지 한 장으로 보여 준다. */
export type StatePictureArt = "basket" | "key" | "lost" | "private" | "search" | "send" | "stamp" | "table" | "trash" | "wait";

export interface StatePictureProps {
  readonly art: StatePictureArt;
  /** 짧은 제목 한 줄. 화면 제목이 따로 있으면 비운다. */
  readonly title?: string;
  /** 단추 하나나 짧은 보조 말. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/** 빈 자리·대기·완료를 그림 하나, 제목 하나로 알린다. 그림이 없어도 제목만으로 뜻이 통한다. */
export function StatePicture({ art, title, children, className }: StatePictureProps) {
  return (
    <div data-state-picture={art} className={cn("mx-auto grid max-w-md justify-items-center gap-3 text-center", className)}>
      <img
        src={`/brand/ink-tide/states/${art}.webp`}
        alt=""
        width={560}
        height={560}
        loading="lazy"
        decoding="async"
        className="size-40 rounded-2xl object-cover sm:size-48"
      />
      {title ? <h2 className="m-0 text-base font-semibold text-fg [word-break:keep-all]">{title}</h2> : null}
      {children}
    </div>
  );
}
