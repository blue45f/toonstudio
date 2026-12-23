import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

/** 이름 한 줄과 내용. 설명은 화면 읽기에만 남긴다. */
export function FeatureCard({
  icon: Icon,
  title,
  description,
  note,
  children,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly note?: string;
  readonly children: ReactNode;
}) {
  useBilingualI18nRevision();
  return (
    <section>
      <div className="flex items-center gap-2">
        <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />
        <h2 className="text-lg font-bold text-fg">{title}</h2>
        {note ? <span className="rounded-md bg-raised px-2 py-1 text-xs font-semibold text-fg-2">{note}</span> : null}
      </div>
      <p className="sr-only">{description}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Metric({ label, value }: { readonly label: string; readonly value: string | number }) {
  useBilingualI18nRevision();
  return (
    <div className="min-w-0 border-s-2 border-line-strong ps-3">
      <p className="truncate text-xs font-semibold text-fg-3">{label}</p>
      <b className="block truncate text-lg tabular-nums text-fg">{value}</b>
    </div>
  );
}
