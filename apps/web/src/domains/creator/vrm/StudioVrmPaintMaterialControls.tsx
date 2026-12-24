import { useSurfacePaintText } from "./studio-vrm-surface-paint-i18n";
import type { StudioVrmTexturePaintRuntime, StudioVrmTexturePaintRuntimeSnapshot } from "./studio-vrm-texture-paint-runtime";

export function StudioVrmPaintMaterialControls({ runtime, snapshot, disabled }: {
  readonly runtime: StudioVrmTexturePaintRuntime | null;
  readonly snapshot: StudioVrmTexturePaintRuntimeSnapshot | null;
  readonly disabled: boolean;
}) {
  const text = useSurfacePaintText();
  const materials = snapshot?.materials ?? [];
  const selected = materials.find((material) => material.id === snapshot?.selectedMaterialId);
  if (!runtime || materials.length === 0) return null;
  return <fieldset disabled={disabled} className="min-w-0 space-y-2 disabled:opacity-50">
    <legend className="mb-1 text-xs font-bold">{text("material")}</legend>
    <select aria-label={text("materialLabel")} value={snapshot?.selectedMaterialId ?? ""}
      className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-xs"
      onChange={(event) => runtime.selectMaterial(event.currentTarget.value || null)}>
      <option value="">{text("materialFromSurface")}</option>
      {materials.map((material, index) => {
        const label = material.label || text("materialNumber", { number: index + 1 });
        return <option key={material.id} value={material.id}>{material.visible ? label : text("materialHidden", { material: label })}</option>;
      })}
    </select>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!selected} aria-pressed={snapshot?.soloMaterialId != null}
        className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50"
        onClick={() => runtime.setMaterialSolo(snapshot?.soloMaterialId === null)}>{text("materialSolo")}</button>
      <button type="button" disabled={!selected} aria-pressed={selected ? !selected.visible : false}
        className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50"
        onClick={() => { if (selected) runtime.setMaterialVisible(selected.id, !selected.visible); }}>
        {text(selected?.visible === false ? "materialShow" : "materialHide")}
      </button>
    </div>
    {selected ? <p className="text-xs leading-relaxed text-fg-3">{text("materialNote")}</p> : null}
  </fieldset>;
}
