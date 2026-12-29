import { MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { MoreMenu } from "./MoreMenu";
import type { MoreItem } from "./MoreMenu";
import { PageExtrasDock } from "./PageExtras";
import { SceneAction } from "./SceneAction";
import type { SceneActionSpec } from "./SceneAction";
import { ScenePanel } from "./ScenePanel";
import type { SceneId } from "./scene-media";
import { usePageExtrasMenu } from "./use-page-extras-menu";
import "./scene.css";

export interface SceneHeadProps {
  readonly scene: SceneId;
  /** 짧은 화면 제목. 긴 작품명은 자연스럽게 줄을 바꾼다. */
  readonly title: string;
  readonly action?: SceneActionSpec;
  readonly more?: readonly MoreItem[];
  readonly moreLabel?: string;
  /** hero는 큰 원화, strip은 낮은 원화, compact는 편집 중 원고를 가리지 않는 도구 모음이다. */
  readonly size?: "hero" | "strip" | "compact";
  readonly priority?: boolean;
  readonly titleId?: string;
  /** 단추 곁에 둘 작은 것 하나(검색, 진행 고리). */
  readonly children?: ReactNode;
  /** 그림 왼쪽 위에 얹는 이웃 화면 이름표(SceneSwitch) 하나. */
  readonly corner?: ReactNode;
  readonly className?: string;
}

/** 쪽 머리: 장면 한 장, 제목 하나, 할 일 하나. 나머지 할 일과 소개·소리·숫자는 더보기에 있다(더보기가 없으면 그림 귀퉁이 단추). */
export function SceneHead({
  scene, title, action, more, moreLabel, size = "hero", priority = true, titleId, children, corner, className,
}: SceneHeadProps) {
  const bt = useBilingual("SceneHead");
  const extras = usePageExtrasMenu();
  const hasMore = Boolean(more && more.length > 0);
  return (
    <header className={cn("scene-head", className)} data-layout={size === "compact" ? "compact" : "split"} data-size={size}>
      {size !== "compact" && <ScenePanel scene={scene} ratio="banner" priority={priority} className="scene-head__scene" />}
      {corner ? <div className="scene-head__corner">{corner}</div> : null}
      <div className="scene-head__bar">
        <h1 id={titleId} className="scene-head__title">{title}</h1>
        {children ? <div className="scene-head__aside">{children}</div> : null}
        {action ? <SceneAction {...action} /> : null}
        {more && hasMore ? (
          <MoreMenu label={moreLabel ?? bt("더보기", "More")} items={extras.append(more)} icon={MoreHorizontal} className="scene-head__more" />
        ) : null}
      </div>
      <PageExtrasDock control={extras.control} inMenu={hasMore} />
    </header>
  );
}
