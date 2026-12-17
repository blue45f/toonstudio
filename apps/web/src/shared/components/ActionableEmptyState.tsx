import type { LucideIcon } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";
import { LAYOUT_DENSITY, LAYOUT_UI_TYPE, type LayoutDensity } from "./layout/layout-tokens";
import { buttonClass } from "./ui/button-utils";

export interface ActionableEmptyStateAction {
  readonly href: string;
  readonly label: string;
}

/** 빈 상태의 다음 행동을 설명하는 그림. 실제 작품 썸네일과 구분한다. */
export type ActionableEmptyStateArt = "search" | "library" | "notifications" | "team" | "generic";

/** 집중형 도구·기술 오류는 none으로 그림을 생략할 수 있다. */
export type ActionableEmptyStateArtOption = ActionableEmptyStateArt | "none";

const EMPTY_STATE_ART: Readonly<Record<ActionableEmptyStateArt, string>> = {
  search: "/brand/empty-states/empty-no-results.webp",
  library: "/brand/empty-states/empty-library.webp",
  notifications: "/brand/empty-states/empty-no-review.webp",
  team: "/brand/empty-states/empty-no-review.webp",
  generic: "/brand/empty-states/empty-no-works.webp",
};

export function ActionableEmptyState({
  icon: Icon,
  title,
  description,
  primary,
  secondary,
  sample,
  children,
  className,
  art = "generic",
  density = "comfortable",
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  /** 주 동작이 대화상자를 열 때는 링크 대신 그 버튼 자체를 전달한다. */
  readonly primary: ActionableEmptyStateAction | ReactElement;
  readonly secondary?: ActionableEmptyStateAction;
  readonly sample?: ActionableEmptyStateAction;
  readonly children?: ReactNode;
  readonly className?: string;
  /** 실제 콘텐츠가 없는 이유와 다음 행동을 짧은 문구와 그림으로 안내한다. */
  readonly art?: ActionableEmptyStateArtOption;
  /** 패널·인박스처럼 좁은 표면은 compact로 그림과 여백을 줄인다. 주 행동은 그대로 하나다. */
  readonly density?: LayoutDensity;
}) {
  const scale = LAYOUT_DENSITY[density];
  const [artFailed, setArtFailed] = useState(false);
  return (
    <section
      data-slot="empty-state"
      data-actionable-empty-state="true"
      data-density={density}
      className={cn(
        "rounded-2xl border border-line bg-panel text-left",
        scale.surface,
        className,
      )}
    >
      <div className={cn("flex flex-col items-start sm:flex-row sm:items-center", scale.gap)}>
        {art !== "none" && !artFailed ? (
          <img
            src={EMPTY_STATE_ART[art]}
            alt=""
            width={800}
            height={800}
            loading="lazy"
            decoding="async"
            onError={() => setArtFailed(true)}
            className={cn("shrink-0 rounded-2xl border border-line object-cover", scale.art)}
          />
        ) : <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2">
          <Icon size={21} aria-hidden="true" />
        </span>}
        <div className="relative min-w-0 flex-1 bg-panel">
          <h2 className={cn(scale.title, LAYOUT_UI_TYPE.title)}>{title}</h2>
          <p className={cn("mt-1.5 max-w-xl", LAYOUT_UI_TYPE.body)}>{description}</p>
          {children ? <div className="mt-4">{children}</div> : null}
          <div className="mt-5 flex flex-wrap gap-2">
            {"href" in primary ? (
              <Link href={primary.href} className={buttonClass({ size: "sm", className: "min-h-11" })}>{primary.label}</Link>
            ) : primary}
            {secondary ? <Link href={secondary.href} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{secondary.label}</Link> : null}
            {sample ? <Link href={sample.href} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>{sample.label}</Link> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export default ActionableEmptyState;
