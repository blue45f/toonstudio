import { Palette } from "lucide-react";
import { useState } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { requestStudioImageFillToolOpen, studioImageFillToolRouteNoticeKey } from "./studio-image-fill-tools-open-request";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./studio-ai-queue-route-i18n";

/** 키도 로그인도 없이 되는 채색으로 가는 길. «채우기·선화» 탭의 자동 채색 힌트를 연다. */
export function StudioKeylessColorLauncher() {
  const bt = useBilingual("studio.keylessColor");
  const t = useT();
  const [notice, setNotice] = useState<string | null>(null);
  const open = () => {
    const { outcome, reason } = requestStudioImageFillToolOpen("auto-color");
    const [key, ko] = studioImageFillToolRouteNoticeKey("auto-color", outcome);
    setNotice(outcome === "opened" ? null : t(key, { reason: reason ?? "" }, ko));
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3">
      <p className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Palette size={14} className="text-accent" aria-hidden />
        {bt("키 없이 채색", "Color without a key")}
      </p>
      <p className="text-xs leading-relaxed text-fg-2">
        {bt("선 안쪽에 색을 찍어 두면 그 영역을 채워 새 채색 레이어로 만들어요. 이 기기에서 계산해서 그림이 밖으로 나가지 않아요.", "Dab a color inside the lines, and that area is filled on a new color layer. It runs on this device, so your image never leaves it.")}
      </p>
      <button
        type="button"
        onClick={open}
        className={cn("min-h-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2 hover:border-accent/40 hover:text-fg", STUDIO_EASE, STUDIO_FOCUS_RING)}
      >
        {bt("자동 채색 힌트 열기", "Open auto color hints")}
      </button>
      {notice ? <p role="status" className="text-xs leading-relaxed text-fg-2">{notice}</p> : null}
    </div>
  );
}
