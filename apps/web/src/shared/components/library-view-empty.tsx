import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import Link from "@/shared/navigation/router-link";

import {
  ACTIONABLE_EMPTY_STATE_ART,
  ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS,
  type ActionableEmptyStateArt,
} from "./actionable-empty-state-art";
import { buttonClass } from "./ui/button-utils";

/** 빈 서재: 그림 한 장, 친절한 한 줄 안내, 할 일 하나. */
export function EmptyTeach({ icon: Icon, title, desc, cta, art = "library" }: {
  /** 그림을 못 받았을 때 대신 보이는 표식. */
  readonly icon: LucideIcon;
  readonly title: string;
  readonly desc: string;
  readonly cta?: { readonly label: string; readonly href: string; readonly returnFocusKey?: string };
  readonly art?: ActionableEmptyStateArt;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const artSrc = ACTIONABLE_EMPTY_STATE_ART[art];
  const artSize = ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS[art];
  const isLandscape = artSize.width > artSize.height;
  return (
    <div data-slot="empty-state" className="flex flex-col items-center gap-4 py-6 text-center sm:py-8">
      {failedSrc === artSrc ? (
        <span aria-hidden="true" className="grid size-20 place-items-center rounded-2xl bg-raised text-fg-2">
          <Icon size={32} />
        </span>
      ) : (
        <img
          src={artSrc}
          alt=""
          width={artSize.width}
          height={artSize.height}
          decoding="async"
          onError={() => setFailedSrc(artSrc)}
          className={
            isLandscape
              ? "aspect-[16/9] w-full max-w-sm rounded-2xl border border-line bg-card object-cover"
              : "size-44 rounded-2xl border border-line bg-card object-cover"
          }
        />
      )}
      <div className="space-y-1.5">
        <p className="m-0 text-lg font-bold text-fg [word-break:keep-all]">{title}</p>
        <p className="m-0 max-w-md text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{desc}</p>
      </div>
      {cta ? (
        <Link href={cta.href} data-route-return-focus={cta.returnFocusKey} className={buttonClass({ className: "min-h-11 [word-break:keep-all]" })}>
          {cta.label}
        </Link>
      ) : null}
    </div>
  );
}
