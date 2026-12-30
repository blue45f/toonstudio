import { ChevronRight } from "lucide-react";
import { Suspense, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-bubble-style-section.css";

// 지연 로딩한 본문이 나타난 뒤 도구 제목과 첫 선택지를 함께 보여 준다.
function alignOpenSection(marker: HTMLSpanElement | null) {
  const section = marker?.closest("details");
  if (section?.open && section.closest("[data-studio-bubble-library]")) {
    section.scrollIntoView?.({ block: "start", inline: "nearest", behavior: "instant" });
  }
}

/** 처음 펼칠 때만 편집기를 불러온다. 잠깐 접거나 다른 탭을 봐도 고른 모양과 대사는 남는다. */
export function StudioBubbleStyleSection({ kind, title, hint, icon, onOpenChange, children }: {
  readonly kind: "emotion" | "vector" | "presets";
  readonly title: string;
  readonly hint: string;
  readonly icon: ReactNode;
  readonly onOpenChange?: (open: boolean) => void;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("studio.bubble");
  const [expanded, setExpanded] = useState<boolean | null>(null);
  return (
    <details className="mx-2.5 mt-2.5 rounded-2xl border border-line/60 bg-card/70 p-2 bubble-style-section"
      data-bubble-style={kind} data-studio-parametric-emotion-bubble={kind === "emotion" ? "true" : undefined}
      onToggle={event => {
        const open = event.currentTarget.open;
        setExpanded(open);
        onOpenChange?.(open);
      }}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raised">
        <span className="bubble-style-icon" aria-hidden="true">{icon}</span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm font-semibold text-fg">{title}</strong>
          <span className="text-xs text-fg-2">{hint}</span>
        </span>
        <ChevronRight size={18} className="bubble-style-arrow shrink-0 text-fg-2" aria-hidden />
      </summary>
      {expanded !== null && <Suspense fallback={<p className="p-2 text-sm text-fg-2" role="status">{bt("도구를 불러오는 중…", "Loading tools…")}</p>}>
        {children}
        {expanded && <span hidden ref={alignOpenSection} />}
      </Suspense>}
    </details>
  );
}
