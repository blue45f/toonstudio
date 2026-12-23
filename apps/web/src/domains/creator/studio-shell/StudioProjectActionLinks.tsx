import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import type { ProjectAction } from "./studio-project-shell-definitions";

/** 이 갈래에서 갈 수 있는 편집 화면들. 첫 칸이 가장 자주 여는 곳이다. */
export function StudioProjectActionLinks({ actions, resolveHref }: {
  readonly actions: readonly ProjectAction[];
  readonly resolveHref: (action: ProjectAction) => string;
}) {
  const bt = useBilingual("StudioProjectActionLinks");
  return (
    <nav aria-label={bt("바로 가기", "Shortcuts")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {actions.map((item, index) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.title.ko}
            href={resolveHref(item)}
            title={bt(item.description.ko, item.description.en)}
            data-studio-project-primary-action={index === 0 ? "true" : undefined}
            className="flex min-h-12 min-w-0 items-center gap-2.5 rounded-xl bg-raised px-3 py-2 text-sm font-semibold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0">{bt(item.title.ko, item.title.en)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
