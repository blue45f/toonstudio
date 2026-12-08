import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Container } from "@/shared/components/section";

/** 기본 마켓에서는 실제 소재가 먼저 보이고, 다른 목적은 필요할 때 펼친다. */
export function MarketHomeOptionalSection({
  id,
  label,
  icon: Icon,
  collapsed,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly collapsed: boolean;
  readonly children: ReactNode;
}) {
  if (!collapsed) return children;
  return (
    <Container size="wide">
      <details className="group border-t border-line" data-market-disclosure={id}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-2 py-3 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <Icon size={21} aria-hidden="true" className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 [word-break:keep-all]">{label}</span>
          <ChevronDown size={17} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="min-w-0 pb-5">{children}</div>
      </details>
    </Container>
  );
}
