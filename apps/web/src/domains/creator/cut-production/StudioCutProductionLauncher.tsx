import { Suspense, useEffect, useState, useSyncExternalStore } from "react";

import {
  getStudioCutProductionOpen,
  subscribeStudioCutProductionOpen,
  takeStudioCutProductionOpen,
  type StudioCutProductionTabId,
} from "./studio-cut-production-open";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const Dialog = lazyRetry(
  () => import("./StudioCutProductionDialog").then((m) => ({ default: m.StudioCutProductionDialog })),
  "StudioCutProductionDialog",
);

const QUICK_TABS: readonly { readonly id: StudioCutProductionTabId; readonly label: string; readonly labelEn: string }[] = [
  { id: "script", label: "대본·소재·화풍", labelEn: "Script, assets & style" },
  { id: "mannequin", label: "3D 마네킹·보조", labelEn: "3D mannequin & assistance" },
  { id: "director", label: "연출·특수효과", labelEn: "Direction & effects" },
  { id: "character", label: "표정·포즈", labelEn: "Expressions & poses" },
  { id: "worldview", label: "시대·변주·위키", labelEn: "Era, variations & wiki" },
  { id: "serial3d", label: "역자산화·3D", labelEn: "Asset extraction & 3D" },
];

const CHIP = "min-h-11 min-w-0 rounded-lg border border-line bg-card/70 px-2 py-1 text-xs font-semibold text-fg-2 [word-break:keep-all] transition-[background-color,border-color,color] duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function StudioCutProductionLauncher({ model }: { readonly model: StudioInspectorAsideModel }) {
  const bt = useBilingual("studio.cutProductionLauncher");
  const [openTab, setOpenTab] = useState<StudioCutProductionTabId | null>(null);
  const request = useSyncExternalStore(subscribeStudioCutProductionOpen, getStudioCutProductionOpen, getStudioCutProductionOpen);
  const disabled = model.masterEditMode || model.activeSurfaceReviewLocked || model.collaborationDocumentLocked;
  useEffect(() => {
    if (!request) return;
    const nextTab = takeStudioCutProductionOpen();
    if (nextTab && !disabled) setOpenTab(nextTab);
  }, [disabled, request]);

  return (
    <div className="space-y-2" data-studio-cut-production-launcher="true">
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpenTab("cut")}
        className="min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
      >
        {bt("5단계 컷 작화 · 3D 재촬영", "5-step panel drawing & 3D reshoot")}
      </button>
      <div role="group" className="grid grid-cols-2 gap-1.5" aria-label={bt("컷 제작실 빠른 열기", "Quick open panel production")}>
        {QUICK_TABS.map((item) => (
          <button key={item.id} type="button" aria-haspopup="dialog" disabled={disabled} onClick={() => setOpenTab(item.id)} className={CHIP}>
            {bt(item.label, item.labelEn)}
          </button>
        ))}
      </div>
      {openTab ? (
        <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("컷 작화 도구를 열고 있어요.", "Opening panel drawing tools…")}</p>}>
          <Dialog model={model} initialTab={openTab} onClose={() => setOpenTab(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}
