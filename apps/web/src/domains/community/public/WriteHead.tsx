import type { ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import "./write-steps.css";

/** 쓰기 화면의 머리. 그림 자리는 지금 쓰는 글의 미리보기가 맡으므로 제목 한 줄만 둔다. */
export function WriteHead({ title, views, more = [], moreLabel }: {
  readonly title: string;
  /** 작성과 미리보기를 오가는 고르개. */
  readonly views: ReactNode;
  readonly more?: readonly MoreItem[];
  readonly moreLabel: string;
}) {
  return (
    <header className="write-head">
      <h1>{title}</h1>
      <div className="write-views">{views}</div>
      {more.length > 0 ? <MoreMenu label={moreLabel} items={more} /> : null}
    </header>
  );
}
