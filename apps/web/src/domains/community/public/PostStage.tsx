import { ArrowLeft, MoreHorizontal, Share2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { usePageExtrasMenu } from "@/shared/components/scene/use-page-extras-menu";
import type { SharePayload } from "@/shared/lib/share";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ShareRequest } from "./ShareRequest";
import "./post-stage.css";

export interface PostStageProps {
  /** 그림 왼쪽 위의 되돌아가기. */
  readonly back: { readonly to: string; readonly label: string };
  /** 그림 한 장, 또는 그림이 없는 글의 첫 문장. */
  readonly picture: ReactNode;
  /** picture: 그림을 칸에 가득 채운다. words: 글이 그림을 대신해 높이를 스스로 정한다. */
  readonly pictureKind?: "picture" | "words";
  readonly title: string;
  /** 제목 아래 한 줄. 누가, 언제. */
  readonly byline?: ReactNode;
  /** 이 글에서 할 일 하나. 채운 단추는 이것뿐이다. */
  readonly action?: SceneActionSpec;
  /** 새 창으로 여는 바깥 주소처럼 SceneAction으로 못 그리는 할 일. */
  readonly actionNode?: ReactNode;
  /** 할 일 곁의 작은 것 하나(좋아요). */
  readonly aside?: ReactNode;
  readonly moreLabel: string;
  readonly more: readonly MoreItem[];
  /** 있으면 더보기 맨 앞에 공유하기가 생긴다. */
  readonly share?: { readonly label: string; readonly payload: SharePayload };
  /** 넓은 화면에서는 그림 옆, 휴대폰에서는 할 일 아래. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/** 글 하나의 첫 장면: 그림, 제목, 할 일 하나. 나머지 조작과 숫자·꼬리표는 더보기에 있다(더보기가 없으면 그림 귀퉁이 단추). */
export function PostStage({
  back, picture, pictureKind = "picture", title, byline, action, actionNode, aside, moreLabel, more, share, children, className,
}: PostStageProps) {
  const [shareRequest, setShareRequest] = useState(0);
  const extras = usePageExtrasMenu();
  const items: readonly MoreItem[] = share
    ? [{ id: "share", label: share.label, icon: Share2, opensPanel: true, onSelect: () => setShareRequest((count) => count + 1) }, ...more]
    : more;
  return (
    <div className={cn("post-stage", className)} data-kind={pictureKind}>
      <div className="post-stage__art">
        <div className="post-stage__frame">{picture}</div>
        <Link href={back.to} aria-label={back.label} title={back.label} className="post-stage__back">
          <ArrowLeft size={20} aria-hidden="true" />
        </Link>
        <PageExtrasDock control={extras.control} inMenu={items.length > 0} />
      </div>
      <div className="post-stage__text">
        <div className="post-stage__bar">
          <h1 className="post-stage__title scene-head__title">{title}</h1>
          {items.length > 0 ? (
            <MoreMenu label={moreLabel} items={extras.append(items)} icon={MoreHorizontal} className="scene-head__more" />
          ) : null}
        </div>
        {byline ? <div className="post-stage__byline">{byline}</div> : null}
        {action || actionNode || aside ? (
          <div className="post-stage__do">
            {actionNode ?? (action ? <SceneAction {...action} /> : null)}
            {aside}
          </div>
        ) : null}
        {children}
      </div>
      {share ? <ShareRequest request={shareRequest} payload={share.payload} /> : null}
    </div>
  );
}
