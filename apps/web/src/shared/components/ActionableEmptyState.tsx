import type { LucideIcon } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";
import { LAYOUT_DENSITY, LAYOUT_UI_TYPE, type LayoutDensity } from "./layout/layout-tokens";
import { buttonClass } from "./ui/button-utils";
import {
  ACTIONABLE_EMPTY_STATE_ART,
  ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS,
  type ActionableEmptyStateArt,
  type ActionableEmptyStateArtOption,
} from "./actionable-empty-state-art";

export type { ActionableEmptyStateArt, ActionableEmptyStateArtOption };

export interface ActionableEmptyStateAction {
  readonly href: string;
  readonly label: string;
}

const LANDSCAPE_ART_SIZE: Readonly<Record<LayoutDensity, string>> = {
  compact: "aspect-[16/9] w-full max-w-[10rem] sm:w-36",
  comfortable: "aspect-[16/9] w-full max-w-[18rem] sm:w-64",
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
  imageLoading = "lazy",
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
  /** 첫 화면에 바로 보이는 대기·빈 상태 그림은 eager로 즉시 표시한다. */
  readonly imageLoading?: "eager" | "lazy";
}) {
  const scale = LAYOUT_DENSITY[density];
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const artSrc = art === "none" ? null : ACTIONABLE_EMPTY_STATE_ART[art];
  const artSize = art === "none" ? null : ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS[art];
  const isLandscape = artSize !== null && artSize.width > artSize.height;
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
        {artSrc && artSize && failedSrc !== artSrc ? (
          <img
            src={artSrc}
            alt=""
            width={artSize.width}
            height={artSize.height}
            loading={imageLoading}
            decoding="async"
            onError={() => setFailedSrc(artSrc)}
            className={cn(
              "shrink-0 rounded-2xl border border-line bg-card object-cover",
              isLandscape ? LANDSCAPE_ART_SIZE[density] : scale.art,
            )}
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
