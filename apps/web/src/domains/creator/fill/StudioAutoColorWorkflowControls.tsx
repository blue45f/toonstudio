import { useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { studioAutoColorWorkflowCopy } from "./studio-auto-color-workflow-ui-copy";
import type { StudioAutoColorWorkflowPort, StudioAutoColorWorkflowPrepared } from "./studio-auto-color-workflow-contract";
import type { StudioAutoColorWorkflowSelection } from "./studio-auto-color-workflow-selection";

export function StudioAutoColorWorkflowControls(props: {
  readonly selection: StudioAutoColorWorkflowSelection;
  readonly sources: StudioAutoColorWorkflowPort["sourceOptions"];
  readonly selectedLayerId: string | null | undefined;
  readonly onChange: (next: StudioAutoColorWorkflowSelection) => void;
  readonly onSelectSource: () => void;
  readonly automatic: boolean;
  readonly running: boolean;
  readonly queued: boolean;
  readonly onAutomaticChange: (enabled: boolean) => void;
  readonly unavailableReason: string | null;
  readonly automaticUnavailableReason?: string | null;
  readonly backgroundStatus: StudioAutoColorWorkflowPrepared["backgroundStatus"] | null;
  readonly status: string | null;
}) {
  const id = useId();
  const bt = useBilingual("studio.autoColorWorkflow");
  const copy = (key: Parameters<typeof studioAutoColorWorkflowCopy>[0]) => studioAutoColorWorkflowCopy(key, bt);
  const source = props.sources.find(option => option.id === props.selection.sourceLayerId);
  const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const options = (excluded: readonly string[]) => props.sources.map(option => (
    <option key={option.id} value={option.id} disabled={Boolean(option.unavailableReason) || excluded.includes(option.id)}>
      {option.name}{option.hidden ? " · " + copy("hidden") : ""}
    </option>
  ));
  const characterId = props.selection.characterKind === "image" ? props.selection.characterLayerId : "";
  const backgroundId = props.selection.splitBackground ? props.selection.backgroundLayerId : "";
  const backgroundCopy = props.backgroundStatus === "separated" ? "backgroundSeparated"
    : props.backgroundStatus === "empty" ? "backgroundEmpty"
      : props.backgroundStatus === "missing" ? "backgroundMissing" : "backgroundDisabled";
  return (
    <fieldset data-studio-auto-color-workflow="true" className="min-w-0 space-y-3 rounded-lg border border-line bg-card/40 p-3 [word-break:keep-all]">
      <legend className="px-1 text-sm font-semibold text-fg">{copy("inputs")}</legend>
      <label htmlFor={id + "-source"} className="block space-y-1 text-xs font-semibold text-fg-2">
        <span id={id + "-source-label"}>{copy("source")}</span>
        <select id={id + "-source"} aria-labelledby={id + "-source-label"} className={fieldClass} value={props.selection.sourceLayerId}
          onChange={event => props.onChange({ ...props.selection, sourceLayerId: event.target.value })}>
          <option value="">{copy("chooseSource")}</option>
          {options([characterId, backgroundId])}
        </select>
      </label>
      {source ? <p className="break-words text-xs text-fg-2">{copy("sourcePinned")}: {source.name}</p> : null}
      {source && props.selection.characterKind === "strokes" && props.selectedLayerId !== source.id ? (
        <div className="space-y-1">
          <p className="text-xs text-fg-3">{copy("sourceSelectHelp")}</p>
          <button type="button" onClick={props.onSelectSource} className={fieldClass}>{copy("sourceSelect")}</button>
        </div>
      ) : null}
      <label htmlFor={id + "-kind"} className="block space-y-1 text-xs font-semibold text-fg-2">
        <span id={id + "-kind-label"}>{copy("characterKind")}</span>
        <select id={id + "-kind"} aria-labelledby={id + "-kind-label"} className={fieldClass} value={props.selection.characterKind}
          onChange={event => props.onChange({ ...props.selection, characterKind: event.target.value === "image" ? "image" : "strokes" })}>
          <option value="strokes">{copy("strokes")}</option>
          <option value="image">{copy("image")}</option>
        </select>
      </label>
      {props.selection.characterKind === "image" ? (
        <label htmlFor={id + "-character"} className="block space-y-1 text-xs font-semibold text-fg-2">
          <span id={id + "-character-label"}>{copy("characterImage")}</span>
          <select id={id + "-character"} aria-labelledby={id + "-character-label"} className={fieldClass} value={props.selection.characterLayerId}
            onChange={event => props.onChange({ ...props.selection, characterLayerId: event.target.value })}>
            <option value="">{copy("chooseCharacter")}</option>
            {options([props.selection.sourceLayerId, backgroundId])}
          </select>
          <span className="block font-normal text-fg-3">{copy("imageHelp")}</span>
        </label>
      ) : null}
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg-2">
        <input type="checkbox" checked={props.selection.splitBackground}
          onChange={event => props.onChange({ ...props.selection, splitBackground: event.target.checked })} />
        <span>{copy("splitBackground")}</span>
      </label>
      {props.selection.splitBackground ? (
        <label htmlFor={id + "-background"} className="block space-y-1 text-xs font-semibold text-fg-2">
          <span id={id + "-background-label"}>{copy("backgroundImage")}</span>
          <select id={id + "-background"} aria-labelledby={id + "-background-label"} className={fieldClass} value={props.selection.backgroundLayerId}
            onChange={event => props.onChange({ ...props.selection, backgroundLayerId: event.target.value })}>
            <option value="">{copy("noBackground")}</option>
            {options([props.selection.sourceLayerId, characterId])}
          </select>
          <span className="block font-normal text-fg-3">{copy("imageHelp")} {copy("backgroundHelp")}</span>
        </label>
      ) : null}
      <label className="flex min-h-11 items-start gap-2 rounded-lg border border-line p-2 text-sm text-fg-2">
        <input type="checkbox" className="mt-1" checked={props.automatic}
          disabled={!props.automatic && Boolean(props.automaticUnavailableReason || props.unavailableReason)}
          onChange={event => props.onAutomaticChange(event.target.checked)} />
        <span className="font-semibold">{copy("automatic")}
          <span className="mt-1 block text-xs font-normal leading-relaxed text-fg-3">{copy("automaticHelp")}</span></span>
      </label>
      {props.automaticUnavailableReason || props.unavailableReason ? <p role="status" className="text-xs text-fg-3">{props.automaticUnavailableReason || props.unavailableReason}</p> : null}
      <output aria-live="polite" aria-busy={props.running} data-studio-auto-color-workflow-status="true"
        data-auto={props.automatic ? "on" : "off"} data-phase={props.queued ? "queued" : props.running ? "running" : "idle"}
        className="block space-y-1 text-xs leading-relaxed text-fg-2">
        <span className="block">{props.queued ? copy("queued") : props.running ? copy("running") : props.status ?? copy(props.automatic ? "waiting" : "automaticOff")}</span>
        {props.backgroundStatus ? <span className="block">{copy(backgroundCopy)}</span> : null}
      </output>
    </fieldset>
  );
}
