import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

export interface StudioSurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
}

/**
 * 중첩 카드·장식 그림자를 배제하고 OKLCH 표면 토큰과 동심 곡률(16px / 8px)을 따르는 카드 표면.
 */
export function StudioSurfaceCard({ className, children, ...rest }: StudioSurfaceCardProps) {
  return (
    <div className={cn("studio-surface-card", className)} {...rest}>
      {children}
    </div>
  );
}
