import { ChevronDown, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";

type CameraPanel = typeof import("./StudioShotReverseCameraDropper").StudioShotReverseCameraDropper;

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
  readonly onApplied: () => void;
}

/** 원고를 맞추겠다고 펼친 경우에만 분석기를 불러온다. 접으면 읽던 그림과 미리보기를 버린다. */
export function StudioStageArtworkCamera({ h, busy, onApplied }: Props) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const container = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [Panel, setPanel] = useState<CameraPanel | "failed" | null>(null);

  function loadPanel() {
    setPanel(null);
    void import("./StudioShotReverseCameraDropper").then(
      module => setPanel(() => module.StudioShotReverseCameraDropper),
      () => setPanel("failed"),
    );
  }
  function fold() {
    if (container.current) container.current.open = false;
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return <details ref={container} data-testid="stage-artwork-camera"
    data-studio-shortcut-boundary="true" data-studio-escape-scope={expanded ? "true" : undefined}
    className="group min-w-0 rounded-xl border border-line bg-card text-fg [word-break:keep-all]"
    onToggle={event => {
      if (event.target !== event.currentTarget) return;
      const open = event.currentTarget.open;
      setExpanded(open);
      if (open && !Panel) loadPanel();
    }}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || !expanded) return;
      event.preventDefault();
      event.stopPropagation();
      fold();
    }}>
    <summary ref={trigger} className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <ImagePlus className="text-accent" size={16} aria-hidden />
      <span className="min-w-0 flex-1">{bt("원고에 카메라 맞추기", "Match camera to artwork")}</span>
      <ChevronDown size={16} className="group-open:rotate-180" aria-hidden />
    </summary>
    {expanded && (Panel === "failed" ? (
      <div className="space-y-1 px-3 pb-2 text-xs">
        <p role="alert">{bt("구도 도구를 불러오지 못했어요.", "Could not load the framing tool.")}</p>
        <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3" onClick={loadPanel}>
          {bt("다시 시도", "Retry")}
        </button>
      </div>
    ) : Panel ? (
      <Panel h={h} busy={busy} compact onApplied={() => { fold(); onApplied(); }} />
    ) : <p role="status" className="px-3 pb-2 text-xs">{bt("구도 도구 여는 중…", "Opening framing tools…")}</p>)}
  </details>;
}
