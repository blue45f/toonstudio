import { Check, Smartphone } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioLiveCanvasBridge } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { useStudioDocumentGuide } from "./StudioDocumentGuideContext";

/** 미리보기와 배율 메뉴가 같은 원고의 표시 상태를 사용한다. */
export function StudioPhoneGuideButton({ inZoomMenu = false, onDone }: {
  readonly inZoomMenu?: boolean;
  readonly onDone: () => void;
}) {
  const bt = useBilingual("studio.webtoonViewArea");
  const guide = useStudioDocumentGuide();
  const canvas = useStudioLiveCanvasBridge();
  if (!guide || !canvas?.projectId) return null;
  const active = guide.projectId === canvas.projectId;
  return (
    <button type="button" data-studio-phone-guide-toggle="true" aria-pressed={active}
      onClick={() => {
        guide.select(active ? null : canvas.projectId);
        onDone();
      }}
      className={inZoomMenu
        ? "studio-drawing-row-popover-item min-h-11 aria-pressed:bg-accent-soft"
        : "flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-start text-sm font-semibold hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"}
    >
      <span className="inline-flex items-center gap-2">
        <ActionIcon icon={Smartphone} glyph="phone" size={inZoomMenu ? 18 : 22} className="shrink-0" />
        {inZoomMenu ? bt("휴대폰 한 화면", "Phone frame") : bt("원고에 휴대폰 한 화면 표시", "Show a phone frame on the canvas")}
      </span>
      {active && <Check className="ms-auto size-4 shrink-0" aria-hidden="true" />}
    </button>
  );
}
