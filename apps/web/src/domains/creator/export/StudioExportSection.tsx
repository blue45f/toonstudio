import { ChevronDown } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { useLatchedDisclosure } from "./use-latched-disclosure";

interface StudioExportSectionProps {
  id: string;
  title: string;
  description?: string;
  defaultOpen?: boolean;
  detailsRef?: Ref<HTMLDetailsElement>;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

/** 네이티브 접기: 키보드로 열고 닫으며, 접어도 내보내기 설정과 실행 상태를 보존한다. */
export function StudioExportSection({
  id, title, description, defaultOpen = false, detailsRef, onOpenChange, children,
}: StudioExportSectionProps) {
  const { open, onToggle } = useLatchedDisclosure(defaultOpen);
  return (
    <details
      ref={detailsRef}
      data-studio-export-section={id}
      open={open || undefined}
      onToggle={(event) => {
        onToggle(event.currentTarget.open);
        onOpenChange?.(event.currentTarget.open);
      }}
      className="group mt-2 min-w-0 rounded-xl border border-line bg-card/30"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <strong className="block text-xs font-semibold">{title}</strong>
          {description ? <span className="mt-0.5 block text-xs leading-snug text-fg-2">{description}</span> : null}
        </span>
        <ChevronDown size={15} aria-hidden className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="min-w-0 border-t border-line/60 p-2.5">{children}</div>
    </details>
  );
}
