import { useT } from "@/shared/lib/i18n";
import type { useStoryColorWorkspace } from "./use-story-color-workspace";
import { storyColorSettingsSchema } from "./story-color-model";
import { storyColorAiOutput, storyColorNeedsDepth } from "./story-color-output";
import { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";

type Workspace = ReturnType<typeof useStoryColorWorkspace>;
export function StoryColorAiControls({ model, id, locked, ownerId, consent, onConsent }: {
  readonly model: Pick<Workspace, "settings" | "setSettings"> & { readonly state: Pick<Workspace["state"], "status">; readonly manager: Pick<Workspace["manager"], "refreshStatus"> }; readonly id: string; readonly locked: boolean;
  readonly ownerId: string | null; readonly consent: boolean; readonly onConsent: (value: boolean) => void;
}) {
  const t = useT(), output = storyColorAiOutput(model.settings), depth = storyColorNeedsDepth(output);
  return <div className="min-w-0 space-y-3 rounded-lg border border-line bg-card p-3">
    <p className="text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.aiIntro")}</p>
    <label htmlFor={`${id}-ai-output`} className="block text-xs font-semibold">{t("studio.imageAdjustments.storyColor.aiOutput")}<select id={`${id}-ai-output`} className={STORY_COLOR_FIELD} disabled={locked} value={output} onChange={event => { const next = storyColorSettingsSchema.safeParse({ ...model.settings, aiOutput: event.target.value }); if (next.success) model.setSettings(next.data); }}>
      <option value="composite">{t("studio.imageAdjustments.storyColor.outputComposite")}</option>
      <option value="base">{t("studio.imageAdjustments.storyColor.outputBase")}</option>
      <option value="base-shadow">{t("studio.imageAdjustments.storyColor.outputShadow")}</option>
      <option value="base-shadow-highlight">{t("studio.imageAdjustments.storyColor.outputHighlight")}</option>
    </select></label>
    <p className="text-xs leading-5 text-fg-2">{output === "composite" ? t("studio.imageAdjustments.storyColor.compositeHint") : t("studio.imageAdjustments.storyColor.baseHint")}</p>
    {depth && <p className="text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.depthHint")}</p>}
    <details className="min-w-0 border-t border-line pt-2"><summary className="min-h-11 cursor-pointer content-center text-xs font-semibold">{t("studio.imageAdjustments.storyColor.processingDetails")}</summary>
      <p className="py-2 text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.referenceHint")}</p>
      {depth && <><p className="text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.depthMemory")}</p><p className="pt-2 text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.depthLimit")}</p></>}
    </details>
    <button type="button" className={STORY_COLOR_BUTTON} disabled={locked || !ownerId} onClick={() => { onConsent(false); void model.manager.refreshStatus(); }}>{t("studio.imageAdjustments.storyColor.checkConnection")}</button>
    {!ownerId && <p className="text-xs text-fg-2">{t("studio.imageAdjustments.storyColor.signIn")}</p>}
    {model.state.status && <p className="break-words text-xs leading-5 text-fg-2">{model.state.status.provider} · {model.state.status.model} · {t("studio.imageAdjustments.storyColor.serverTerms")}</p>}
    <label htmlFor={`${id}-instruction`} className="block text-xs">{t("studio.imageAdjustments.storyColor.instruction")}<textarea id={`${id}-instruction`} rows={3} maxLength={800} className={STORY_COLOR_FIELD + " py-2"} disabled={locked} value={model.settings.instruction} onChange={event => model.setSettings({ ...model.settings, instruction: event.target.value })} /></label>
    <label className="flex min-h-11 items-center gap-2 text-xs leading-5"><input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" disabled={locked} checked={model.settings.carryFirstAi === true} onChange={event => model.setSettings({ ...model.settings, carryFirstAi: event.target.checked })} />{t("studio.imageAdjustments.storyColor.carryFirst")}</label>
    {model.settings.carryFirstAi && <p className="text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.carryHint")}</p>}
    <label className="flex min-h-11 items-center gap-2 text-xs leading-5"><input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" disabled={locked || !model.state.status} checked={consent} onChange={event => onConsent(event.target.checked)} />{depth ? t("studio.imageAdjustments.storyColor.consentDepth") : t("studio.imageAdjustments.storyColor.consentBase")}</label>
  </div>;
}
