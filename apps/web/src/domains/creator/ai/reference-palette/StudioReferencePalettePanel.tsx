import { ChevronDown, Loader2, Palette, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { useStudioImageFillToolFocus } from "../useStudioImageFillToolFocus";
import {
  addReferencePaletteRegions, applyReferencePalettePrompt, createReferencePaletteRegions,
  parseReferencePalettePrompt, REFERENCE_PALETTE_DEFAULT_REGIONS,
  removeReferencePalettePrompt, serializeReferencePalette,
  type ReferencePaletteError, type ReferencePaletteRegion,
} from "./studio-reference-palette";
import { useReferencePaletteText } from "./studio-reference-palette-i18n";
import { useReferencePaletteImage } from "./useReferencePaletteImage";
import { useReferencePaletteAi } from "./useReferencePaletteAi";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50";
const INPUT = "min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-xs text-fg outline-none focus:border-accent";

function initialRegions(prompt: string): ReferencePaletteRegion[] {
  const parsed = parseReferencePalettePrompt(prompt);
  if (!parsed.ok || !parsed.value.regions.length) return createReferencePaletteRegions();
  const assigned = [...parsed.value.regions];
  const seen = new Set(assigned.map((entry) => entry.region.toLowerCase()));
  for (const entry of createReferencePaletteRegions()) {
    if (assigned.length >= 16) break;
    if (!seen.has(entry.region)) assigned.push(entry);
  }
  return assigned;
}

export function StudioReferencePalettePanel({
  prompt, onPromptChange, busy, onPickColor, referenceTargetKey,
}: {
  readonly prompt: string;
  readonly onPromptChange: (value: string) => void;
  readonly busy: boolean;
  readonly onPickColor?: (color: string) => void;
  readonly referenceTargetKey?: string;
}) {
  const text = useReferencePaletteText();
  const [open, setOpen] = useState(false);
  const rootRef = useStudioImageFillToolFocus<HTMLDivElement>("reference-palette", () => setOpen(true));
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyId = useId();
  const image = useReferencePaletteImage();
  const [regions, setRegions] = useState(() => initialRegions(prompt));
  const [selectedRegion, setSelectedRegion] = useState("hair");
  const [newRegion, setNewRegion] = useState("");
  const [editError, setEditError] = useState<ReferencePaletteError | null>(null);
  const ai = useReferencePaletteAi({
    file: image.image?.file ?? null, regions, targetKey: referenceTargetKey, disabled: busy,
    onResult: (colors) => {
      const detected = new Map(colors.map((entry) => [entry.region.toLowerCase(), entry.color]));
      setRegions((current) => current.map((entry) => detected.has(entry.region.toLowerCase())
        ? { ...entry, color: detected.get(entry.region.toLowerCase()) ?? null } : entry));
      setEditError(null);
    },
  });
  const selected = regions.find((entry) => entry.region === selectedRegion) ?? regions[0] ?? null;
  const parsed = parseReferencePalettePrompt(prompt);
  const serialized = serializeReferencePalette(regions);
  const assignedCount = regions.filter((entry) => entry.color !== null).length;
  const applied = parsed.ok && serialized.ok && parsed.value.block === serialized.value;
  const hasAppliedColors = parsed.ok && parsed.value.regions.length > 0;
  const invalid = editError ?? (parsed.ok ? null : parsed.error) ?? image.error;
  const appliedBlock = parsed.ok ? parsed.value.block : null;
  const previousAppliedBlock = useRef(appliedBlock);
  const draftBlock = serialized.ok ? serialized.value : null;
  const cancelAi = ai.cancel;

  useEffect(() => {
    if (previousAppliedBlock.current === appliedBlock) return;
    previousAppliedBlock.current = appliedBlock;
    if (appliedBlock === null) return;
    if (draftBlock !== appliedBlock) cancelAi();
    // 라이브러리 등 외부에서 불러온 배색을 화면에도 반영한다. 자유 지시 편집은 초안을 바꾸지 않는다.
    setRegions((current) => {
      const currentBlock = serializeReferencePalette(current);
      // 이 패널에서 직접 적용한 경우에는 미지정 사용자 부위와 삭제한 기본 부위도 유지한다.
      return currentBlock.ok && currentBlock.value === appliedBlock ? current : initialRegions(appliedBlock);
    });
    setEditError(null);
  }, [appliedBlock, draftBlock, cancelAi]);

  function regionLabel(region: string) {
    const standard = REFERENCE_PALETTE_DEFAULT_REGIONS.find((value) => value === region);
    return standard ? text(standard) : region;
  }

  function assignColor(color: string | null) {
    if (!selected) return;
    ai.cancel();
    setRegions((current) => current.map((entry) => entry.region === selected.region ? { ...entry, color } : entry));
    setEditError(null);
  }

  function addRegions() {
    ai.cancel();
    const result = addReferencePaletteRegions(regions, newRegion);
    if (!result.ok) { setEditError(result.error); return; }
    setRegions(result.value);
    setNewRegion("");
    setEditError(null);
  }

  function applyColors() {
    const result = applyReferencePalettePrompt(prompt, regions);
    if (!result.ok) { setEditError(result.error); return; }
    onPromptChange(result.value);
    setEditError(null);
  }

  function resetColors() {
    ai.cancel();
    image.reset();
    setRegions(createReferencePaletteRegions());
    setSelectedRegion("hair");
    setNewRegion("");
    setEditError(null);
    onPromptChange(removeReferencePalettePrompt(prompt));
  }

  return (
    <div ref={rootRef} className="min-w-0 rounded-xl border border-line bg-panel/60 [word-break:keep-all]" data-studio-reference-palette="true">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
        className={cn("flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-fg", STUDIO_FOCUS_RING)}
      >
        <Palette size={15} aria-hidden />
        <span className="min-w-0 flex-1">{text("title")}</span>
        <ChevronDown size={14} className={open ? "rotate-180" : undefined} aria-hidden />
      </button>
      {open ? (
        <fieldset id={bodyId} disabled={busy} className="min-w-0 space-y-3 border-0 p-3 pt-0">
          <p className="text-xs leading-relaxed text-fg-2">{text("description")}</p>
          <div
            onDragOver={(event) => { event.preventDefault(); }}
            onDrop={(event) => {
              event.preventDefault();
              if (!busy) { ai.cancel(); image.selectFile(event.dataTransfer.files[0]); }
            }}
            className="space-y-2 rounded-lg border border-dashed border-line p-2"
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              tabIndex={-1}
              aria-label={text("chooseImage")}
              onChange={(event) => {
                ai.cancel();
                image.selectFile(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              data-studio-fill-tool-focus
              onClick={() => inputRef.current?.click()}
              className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}
            >
              <Upload size={14} aria-hidden />{text("chooseImage")}
            </button>
            {image.image ? (
              <>
                <img src={image.image.src} alt={text("imageAlt")} className="h-28 w-full rounded-lg bg-card object-contain" />
                <p className="truncate text-xs text-fg-2" title={image.image.name}>{image.image.name}</p>
                <button type="button" disabled={image.busy} onClick={image.retry} className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}>
                  {image.busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                  {text(image.busy ? "extracting" : "extract")}
                </button>
              </>
            ) : null}
          </div>
          {image.image && !image.busy && !image.error && image.colors.length === 0 ? (
            <p role="status" className="text-xs text-fg-2">{text("noColors")}</p>
          ) : null}
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg-2">
            {text("region")}
            <select value={selected?.region ?? ""} onChange={(event) => setSelectedRegion(event.target.value)} disabled={!regions.length} className={INPUT}>
              {!regions.length ? <option value="">{text("unassigned")}</option> : null}
              {regions.map((entry) => <option key={entry.region} value={entry.region}>{regionLabel(entry.region)}</option>)}
            </select>
          </label>
          {image.colors.length ? (
            <div role="group" aria-label={text("swatches")} className="flex flex-wrap gap-1.5">
              {image.colors.map((color) => (
                <button
                  key={color}
                  type="button"
                  disabled={!selected}
                  aria-label={text("assignSwatch", { color })}
                  title={color}
                  onClick={() => assignColor(color)}
                  className={cn("inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card", STUDIO_FOCUS_RING)}
                >
                  <span className="size-8 rounded-md border border-line" style={{ backgroundColor: color }} aria-hidden />
                </button>
              ))}
            </div>
          ) : null}
          {selected ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={selected.color ?? "#808080"}
                aria-label={text("regionColor")}
                onChange={(event) => assignColor(event.target.value)}
                className={cn("h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-line bg-card p-1", STUDIO_FOCUS_RING)}
              />
              <span className="min-w-0 font-mono text-xs text-fg-2">{selected.color ?? text("unassigned")}</span>
              <button type="button" disabled={!selected.color} onClick={() => assignColor(null)} className={cn(BUTTON, STUDIO_FOCUS_RING)}>{text("clearColor")}</button>
              {onPickColor ? (
                <button type="button" disabled={!selected.color} onClick={() => { if (selected.color) onPickColor(selected.color); }} className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}>
                  {text("brush")}
                </button>
              ) : null}
            </div>
          ) : null}
          <div role="group" aria-label={text("assignedRegions")} className="space-y-1">
            {regions.map((entry) => (
              <div key={entry.region} className="flex min-w-0 items-stretch gap-1">
                <button
                  type="button"
                  aria-pressed={selected?.region === entry.region}
                  aria-label={text("selectRegion", { region: regionLabel(entry.region) })}
                  onClick={() => setSelectedRegion(entry.region)}
                  className={cn(BUTTON, STUDIO_FOCUS_RING, "min-w-0 flex-1 justify-start", selected?.region === entry.region && "border-accent")}
                >
                  <span className="size-5 shrink-0 rounded border border-line" style={{ backgroundColor: entry.color ?? "transparent" }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-left">{regionLabel(entry.region)}</span>
                  <span className="font-mono text-[10px] text-fg-2">{entry.color ?? "—"}</span>
                </button>
                <button
                  type="button"
                  aria-label={text("removeRegion", { region: regionLabel(entry.region) })}
                  onClick={() => { ai.cancel(); setRegions((current) => current.filter((value) => value.region !== entry.region)); setEditError(null); }}
                  className={cn(BUTTON, STUDIO_FOCUS_RING, "shrink-0 px-0")}
                ><X size={14} aria-hidden /></button>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <div className="flex gap-1">
              <input
                type="text"
                value={newRegion}
                aria-label={text("newRegion")}
                placeholder={text("newRegion")}
                maxLength={500}
                onChange={(event) => setNewRegion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter" || event.key === ",") { event.preventDefault(); addRegions(); }
                  if (event.key === "Backspace" && !newRegion) { ai.cancel(); setRegions((current) => current.slice(0, -1)); }
                }}
                className={cn(INPUT, "w-full flex-1")}
              />
              <button type="button" disabled={!newRegion.trim()} onClick={addRegions} className={cn(BUTTON, STUDIO_FOCUS_RING)}>{text("addRegion")}</button>
            </div>
            <p className="text-xs leading-relaxed text-fg-2">{text("regionHint")} · {text("count", { count: regions.length })}</p>
          </div>
          <section aria-label={text("aiTitle")} className="space-y-2 rounded-lg border border-line bg-card/60 p-2">
            <p className="text-xs font-semibold text-fg">{text("aiTitle")}</p>
            <label className="flex flex-col gap-1 text-xs text-fg-2">
              {text("aiConnection")}
              <select value={ai.selectedRouteId} onChange={(event) => ai.chooseRoute(event.target.value)} className={cn(INPUT, "w-full")}>
                <option value="">{text("aiChooseConnection")}</option>
                {ai.routes.map((route) => <option key={route.routeId} value={route.routeId}>
                  {route.managed ? text("aiManagedConnection") : route.label + " · " + route.model}
                </option>)}
              </select>
            </label>
            {!ai.configured ? <p className="text-xs leading-relaxed text-fg-2">{text("aiConnectionRequired")}</p> : null}
            <p className="text-xs leading-relaxed text-fg-2">{text("aiDisclosure")}</p>
            <button type="button" disabled={!image.image || ai.busy || !regions.length} onClick={() => void ai.read()} className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}>
              {ai.busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {text(ai.busy ? "aiReading" : "aiRead")}
            </button>
            {ai.busy ? <button type="button" onClick={ai.cancel} className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}>{text("aiCancel")}</button> : null}
            {ai.state.phase === "done" ? <p role="status" className="break-words text-xs leading-relaxed text-fg-2">
              {text("aiDone", { count: ai.state.count, model: ai.state.model })}
            </p> : null}
            {ai.state.phase === "error" ? <p role="alert" className="text-xs leading-relaxed text-bad">
              {text(ai.state.code)}{ai.state.detail ? " " + ai.state.detail : ""}
            </p> : null}
          </section>
          {invalid ? <p role="alert" className="text-xs leading-relaxed text-bad">{text(invalid)}</p> : null}
          {!applied && (assignedCount > 0 || hasAppliedColors) ? <p role="status" className="text-xs text-fg-2">{text("pending")}</p> : null}
          {applied && assignedCount > 0 ? <p role="status" className="text-xs text-fg-2">{text("applied", { count: assignedCount })}</p> : null}
          <button
            type="button"
            disabled={ai.busy || applied || (!assignedCount && !hasAppliedColors)}
            onClick={applyColors}
            className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full border-accent/40 bg-accent/10")}
          >{text("apply")}</button>
          <button type="button" onClick={resetColors} className={cn(BUTTON, STUDIO_FOCUS_RING, "w-full")}>{text("clear")}</button>
          <p className="text-xs leading-relaxed text-fg-2">{text("privacy")}</p>
        </fieldset>
      ) : null}
    </div>
  );
}
