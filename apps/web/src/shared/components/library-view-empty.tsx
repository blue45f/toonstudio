import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import Link from "@/shared/navigation/router-link";

import { ACTIONABLE_EMPTY_STATE_ART, type ActionableEmptyStateArt } from "./actionable-empty-state-art";
import { buttonClass } from "./ui/button-utils";

/** 빈 서재: 그림 한 장, 한 줄, 할 일 하나. 채우는 방법은 화면 읽기에 함께 들려준다. */
export function EmptyTeach({ icon: Icon, title, desc, cta, art = "library" }: {
  /** 그림을 못 받았을 때 대신 보이는 표식. */
  readonly icon: LucideIcon;
  readonly title: string;
  readonly desc: string;
  readonly cta?: { readonly label: string; readonly href: string; readonly returnFocusKey?: string };
  readonly art?: ActionableEmptyStateArt;
}) {
  const [artFailed, setArtFailed] = useState(false);
  return (
    <div data-slot="empty-state" className="flex flex-col items-center gap-4 py-4 text-center sm:py-6">
      {artFailed ? (
        <span aria-hidden="true" className="grid size-20 place-items-center rounded-2xl bg-raised text-fg-2">
          <Icon size={32} />
        </span>
      ) : (
        <img
          src={ACTIONABLE_EMPTY_STATE_ART[art]}
          alt=""
          width={560}
          height={560}
          decoding="async"
          onError={() => setArtFailed(true)}
          className="size-44 rounded-2xl object-cover"
        />
      )}
      <p className="m-0 text-lg font-bold text-fg [word-break:keep-all]">{title}</p>
      <p className="sr-only">{desc}</p>
      {cta ? (
        <Link href={cta.href} data-route-return-focus={cta.returnFocusKey} className={buttonClass({ className: "min-h-11" })}>
          {cta.label}
        </Link>
      ) : null}
    </div>
  );
}
