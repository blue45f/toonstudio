import type { EditorCommandContext } from "../commandContext";
import type { EditorCommandMap, EditorCommandResult } from "../commandPayloads";

export type LazyFeatureCommandId =
  | "ai.openAssistant"
  | "ai.openSuperSuite"
  | "bg3d.openEditor"
  | "vrm.openPoser"
  | "export.psd";

export function executeLazyFeatureCommand<K extends LazyFeatureCommandId>(
  ctx: EditorCommandContext,
  id: K,
  payload: EditorCommandMap[K],
): Promise<EditorCommandResult> | EditorCommandResult {
  switch (id) {
    case "ai.openAssistant":
      ctx.lazyFeatures.openAiAssistant((payload as EditorCommandMap["ai.openAssistant"]).tab);
      return { ok: true };
    case "ai.openSuperSuite":
      ctx.lazyFeatures.openAiSuperSuite();
      return { ok: true };
    case "bg3d.openEditor":
      ctx.lazyFeatures.openBg3dEditor((payload as EditorCommandMap["bg3d.openEditor"]).openTarget);
      return { ok: true };
    case "vrm.openPoser":
      ctx.lazyFeatures.openVrmPoser();
      return { ok: true };
    case "export.psd":
      return ctx.lazyFeatures.exportCurrentPageToPsd().then(
        () => ({ ok: true as const }),
        (cause) => ({
          ok: false as const,
          reason: cause instanceof Error ? cause.message : "PSD 내보내기에 실패했어요.",
        }),
      );
  }
}
