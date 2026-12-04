import { ArrowRight, BookOpen } from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";

interface FriendlyQuickGuideProps {
  readonly title: string;
  readonly description: string;
  readonly steps: readonly string[];
  readonly actionLabel?: string;
  readonly actionHref?: string;
  readonly defaultOpen?: boolean;
  readonly className?: string;
}

export function FriendlyQuickGuide({
  title,
  description,
  steps,
  actionLabel,
  actionHref,
  defaultOpen = false,
  className,
}: FriendlyQuickGuideProps) {
  return (
    <details
      open={defaultOpen || undefined}
      className={cn("group overflow-hidden rounded-2xl border border-line/75 bg-panel/55", className)}
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-accent/25 bg-accent-soft text-accent">
          <BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 [word-break:keep-all]">
          <strong className="block text-sm font-semibold text-fg">{title}</strong>
          <span className="mt-0.5 block text-xs leading-5 text-fg-3">{description}</span>
        </span>
        <span aria-hidden="true" className="text-xs font-semibold text-accent transition-transform duration-150 group-open:rotate-90">›</span>
      </summary>
      <div className="border-t border-line/70 px-4 py-4">
        <ol className="grid gap-2 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step} className="flex items-start gap-2 rounded-xl bg-card/65 p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[0.65rem] font-semibold text-on-accent tabular-nums">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {actionHref && actionLabel ? (
          <Link href={actionHref} className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-accent [word-break:keep-all] transition-colors duration-150 hover:border-accent/40 hover:bg-raised">
            {actionLabel}<ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </details>
  );
}
