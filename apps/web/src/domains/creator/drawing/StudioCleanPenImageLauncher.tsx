import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import { STUDIO_CLEAN_PEN_IMAGE_COPY } from "./studio-clean-pen-image-copy";
import { useStudioCleanPenImageEdit } from "./useStudioCleanPenImageEdit";
import { StudioCleanPenImageDialog } from "./StudioCleanPenImageDialog";

export function StudioCleanPenImageLauncher({ model }: { readonly model: StudioInspectorAsideModel }) {
  const lang = useI18n(state => state.lang.startsWith("ko") ? "ko" : "en");
  const copy = STUDIO_CLEAN_PEN_IMAGE_COPY[lang];
  const edit = useStudioCleanPenImageEdit(model, copy.resultName);
  return (
    <div className="space-y-2">
      <button type="button" data-studio-clean-pen-launch="true" disabled={Boolean(edit.refusal)}
        className={buttonClass({ variant: "quiet", size: "md", className: "min-h-11 w-full" })}
        onClick={edit.open}>{copy.launch}</button>
      {edit.refusal ? <p className="text-xs text-fg-2">{copy[edit.refusal]}</p> : null}
      {edit.state ? <StudioCleanPenImageDialog state={edit.state} copy={copy} onClose={edit.close}
        onStroke={edit.addStroke} onUndoStroke={edit.undoStroke} onReset={edit.reset} onRetry={edit.retry} onApply={edit.apply} /> : null}
    </div>
  );
}
