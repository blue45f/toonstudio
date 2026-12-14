import { useEffect, useRef, useState } from "react";
import { useStudioBg3dDistanceStyleText } from "./studio-bg3d-distance-style-i18n";
import { parseStudioBg3dToneClipboard, serializeStudioBg3dToneClipboard, studioBg3dTonePastePatch } from "./studio-bg3d-tone-clipboard";
import type { StudioBg3dLineOutputSettings, StudioBg3dToneOutputSettings } from "./studio-bg3d-scene-document-types";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

/** 미완성 숫자는 로컬 초안이다. 드래그·키 조작 종료 또는 blur에서 한 번만 문서와 undo에 제출한다. */
export function StudioBg3dStyleNumber({ id, label, value, min, max, step, unit = "", onCommit, disabled = false }: {
  readonly id: string; readonly label: string; readonly value: number; readonly min: number; readonly max: number;
  readonly step: number; readonly unit?: string; readonly disabled?: boolean; readonly onCommit: (value: number) => void;
}) {
  const [edit, setEdit] = useState<{ readonly source: number; readonly text: string } | null>(null);
  const pending = useRef<{ readonly source: number; readonly text: string } | null>(null);
  const draft = edit?.source === value ? edit.text : String(value);
  const change = (text: string) => { pending.current = { source: value, text }; setEdit(pending.current); };
  const cancel = () => { pending.current = null; setEdit(null); };
  const commit = () => {
    const submitted = pending.current;
    pending.current = null;
    setEdit(null);
    if (!submitted || submitted.source !== value || disabled || !submitted.text.trim()) return;
    const parsed = Number(submitted.text);
    if (!Number.isFinite(parsed)) return;
    const next = Math.min(max, Math.max(min, parsed));
    if (next !== value) onCommit(next);
  };
  return <div className="border-b border-line/60 py-2">
    <label htmlFor={id} className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg">
      <span className="min-w-0 font-semibold">{label}</span><span className="flex shrink-0 items-center gap-1">
        <input id={id} type="number" min={min} max={max} step={step} value={draft} disabled={disabled}
          className="min-h-11 w-24 rounded-lg border border-line bg-card px-2 text-fg"
          onChange={(event) => change(event.target.value)} onBlur={commit}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { commit(); event.currentTarget.blur(); }
            if (event.key === "Escape") { cancel(); event.preventDefault(); } }} />{unit}</span>
    </label>
    <input type="range" aria-label={label} min={min} max={max} step={step} disabled={disabled}
      value={Number.isFinite(Number(draft)) ? Number(draft) : value} className="h-11 w-full accent-accent"
      onChange={(event) => change(event.target.value)} onPointerUp={commit} onPointerCancel={cancel}
      onKeyUp={commit} onBlur={commit} />
  </div>;
}

function Toggle({ checked, disabled, label, onChange }: { readonly checked: boolean; readonly disabled?: boolean; readonly label: string; readonly onChange: (checked: boolean) => void }) {
  return <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg">
    {label}<input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="size-5 accent-accent" />
  </label>;
}

export function StudioBg3dDistanceLineControls({ line, onChange, referenceHeight = 640, disabled = false }: {
  readonly line: StudioBg3dLineOutputSettings; readonly onChange: (patch: Partial<StudioBg3dLineOutputSettings>) => void;
  readonly referenceHeight?: number; readonly disabled?: boolean;
}) {
  const panelText = useStudioBg3dDistanceStyleText();
  const profile = line.distanceWidth;
  const blocked = disabled || !line.enabled;
  return <fieldset disabled={blocked} className="mt-3 rounded-xl border border-line p-3 [word-break:keep-all]">
    <Toggle checked={profile != null} label={panelText("lineDistance")} onChange={(enabled) => onChange({ distanceWidth: enabled
      ? { nearPx: line.widthPx, farPx: 0.75, referenceMeters: 20 } : null })} />
    <p className="text-xs leading-relaxed text-fg-2">{panelText("distanceNote")}</p>
    {profile ? <>
      <StudioBg3dStyleNumber id="bg3d-distance-near-width" label={panelText("nearWidth")} value={profile.nearPx} min={0.25} max={8} step={0.05} unit="px" onCommit={(nearPx) => onChange({ distanceWidth: { ...profile, nearPx } })} />
      <StudioBg3dStyleNumber id="bg3d-distance-far-width" label={panelText("farWidth")} value={profile.farPx} min={0.25} max={8} step={0.05} unit="px" onCommit={(farPx) => onChange({ distanceWidth: { ...profile, farPx } })} />
      <StudioBg3dStyleNumber id="bg3d-line-reference-distance" label={panelText("reference")} value={profile.referenceMeters} min={0.01} max={100_000} step={0.1} unit="m" onCommit={(referenceMeters) => onChange({ distanceWidth: { ...profile, referenceMeters } })} />
    </> : null}
    <Toggle checked={!line.widthReferenceHeight} label={panelText("resolution")} onChange={(enabled) => onChange({ widthReferenceHeight: enabled ? null : Math.min(8192, Math.max(64, Math.round(referenceHeight))) })} />
    <p className="text-xs leading-relaxed text-fg-2">{panelText("resolutionNote")}</p>
    {line.widthReferenceHeight ? <StudioBg3dStyleNumber id="bg3d-line-reference-height" label={panelText("screenHeight")} value={line.widthReferenceHeight} min={64} max={8192} step={1} unit="px" onCommit={(widthReferenceHeight) => onChange({ widthReferenceHeight })} /> : null}
  </fieldset>;
}

export function StudioBg3dDistanceToneControls({ tone, onChange, disabled = false, contextKey }: {
  readonly tone: StudioBg3dToneOutputSettings; readonly onChange: (patch: Partial<StudioBg3dToneOutputSettings>) => void; readonly disabled?: boolean;
  readonly contextKey?: object;
}) {
  const panelText = useStudioBg3dDistanceStyleText();
  const profile = tone.distanceDensity;
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const clipboardEpoch = useRef(0);
  useEffect(() => { clipboardEpoch.current += 1; return () => { clipboardEpoch.current += 1; }; }, [tone, disabled, contextKey]);
  const copy = async () => {
    const epoch = ++clipboardEpoch.current;
    const encoded = serializeStudioBg3dToneClipboard(tone); setText(encoded);
    try { await navigator.clipboard.writeText(encoded); if (epoch === clipboardEpoch.current) setNotice(panelText("copied")); }
    catch { if (epoch === clipboardEpoch.current) setNotice(panelText("manualCopy")); }
  };
  const paste = async () => {
    const epoch = ++clipboardEpoch.current;
    let source = text;
    if (!source.trim()) { try { source = await navigator.clipboard.readText(); } catch { if (epoch === clipboardEpoch.current) setNotice(panelText("invalid")); return; } }
    if (epoch !== clipboardEpoch.current || disabled) return;
    const parsed = parseStudioBg3dToneClipboard(source);
    if (!parsed) { setNotice(panelText("invalid")); return; }
    onChange(studioBg3dTonePastePatch(parsed)); setNotice(panelText("pasted"));
  };
  return <section className="mt-3 rounded-xl border border-line p-3 [word-break:keep-all]">
    <fieldset disabled={disabled || tone.mode === "none" || tone.type !== "pattern"}>
      <Toggle checked={profile != null} label={panelText("toneDistance")} onChange={(enabled) => onChange({ distanceDensity: enabled
        ? { nearFrequency: tone.frequency, farFrequency: 30, referenceMeters: 20 } : null })} />
      <p className="text-xs leading-relaxed text-fg-2">{panelText("toneNote")}</p>
      {profile ? <>
        <StudioBg3dStyleNumber id="bg3d-tone-near-density" label={panelText("nearDensity")} value={profile.nearFrequency} min={1} max={200} step={1} onCommit={(nearFrequency) => onChange({ distanceDensity: { ...profile, nearFrequency } })} />
        <StudioBg3dStyleNumber id="bg3d-tone-far-density" label={panelText("farDensity")} value={profile.farFrequency} min={1} max={200} step={1} onCommit={(farFrequency) => onChange({ distanceDensity: { ...profile, farFrequency } })} />
        <StudioBg3dStyleNumber id="bg3d-tone-reference-distance" label={panelText("reference")} value={profile.referenceMeters} min={0.01} max={100_000} step={0.1} unit="m" onCommit={(referenceMeters) => onChange({ distanceDensity: { ...profile, referenceMeters } })} />
      </> : null}
      <StudioBg3dStyleNumber id="bg3d-tone-wave" label={panelText("wave")} value={tone.waveAmount ?? 0} min={0} max={1} step={0.01} onCommit={(waveAmount) => onChange({ waveAmount })} />
      <StudioBg3dStyleNumber id="bg3d-tone-ink" label={panelText("ink")} value={tone.inkStrength ?? 1} min={0} max={1} step={0.01} onCommit={(inkStrength) => onChange({ inkStrength })} />
    </fieldset>
    <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" className={button} disabled={disabled} onClick={() => void copy()}>{panelText("copy")}</button>
      <button type="button" className={button} disabled={disabled} onClick={() => void paste()}>{panelText("paste")}</button></div>
    <label className="mt-2 block text-xs text-fg-2">{panelText("clipboard")}<textarea value={text} disabled={disabled} onChange={(event) => setText(event.target.value)} maxLength={32768}
      className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card p-2 text-xs text-fg" /></label>
    <p role="status" className="mt-2 text-xs leading-relaxed text-fg-2">{notice}</p>
  </section>;
}
