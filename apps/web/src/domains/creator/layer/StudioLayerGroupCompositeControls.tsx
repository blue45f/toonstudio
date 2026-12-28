import { Layers2 } from "lucide-react";
import { useState } from "react";

import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { studioBlendModeName } from "./studio-blend-mode-names";
import { studioCompositePathOf } from "./studio-clip-base";
import { studioCompositeFolderLabel, type StudioCompositeChange } from "./studio-composite-folders";

import type { LayerGroup } from "./layers";
import type { ReactElement } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const PASS_THROUGH = "pass-through";

export interface StudioLayerGroupCompositeControlsProps {
  readonly group: LayerGroup;
  /** 페이지의 모든 그룹. 같은 폴더를 적은 그룹이 더 있는지 센다. */
  readonly groups: readonly LayerGroup[];
  readonly disabled: boolean;
  readonly controlClassName: string;
  readonly selectClassName: string;
  /** 고친 폴더의 id와 바꿀 것. 폴더가 없던 그룹이면 id가 `null`이고, 통과로 되돌리면 바꿀 것이 `null`이다. */
  readonly onChange: (folderId: string | null, change: StudioCompositeChange | null) => void;
}

/** 그룹 작업 창에서 폴더를 한 장으로 합쳐 얹는 방법을 고른다. */
export function StudioLayerGroupCompositeControls({
  group, groups, disabled, controlClassName, selectClassName, onChange,
}: StudioLayerGroupCompositeControlsProps): ReactElement {
  const bt = useBilingual("studio.layerFolder");
  const path = studioCompositePathOf(group) ?? [];
  /** 여러 겹이면 고칠 폴더. 고르지 않았으면 가장 안쪽이다. */
  const [chosenId, setChosenId] = useState<string | null>(null);
  const folder = path.find(({ id }) => id === chosenId) ?? path.at(-1) ?? null;
  const committed = Math.round((folder?.opacity ?? 1) * 100);
  /** 끄는 동안의 값. 놓을 때 한 번만 문서에 적어 되돌리기도 한 번으로 남긴다. */
  const [dragged, setDragged] = useState<number | null>(null);
  const opacity = dragged ?? committed;
  const mode = folder === null ? PASS_THROUGH : folder.blendMode ?? "source-over";
  const isListed = mode === PASS_THROUGH || STUDIO_LAYER_BLEND_MODE_OPTIONS.some(({ id }) => id === mode);
  const sharing = groups.filter((other) => (
    other.id !== group.id && studioCompositePathOf(other)?.some(({ id }) => id === folder?.id)
  )).length;

  const change = (next: StudioCompositeChange | null) => onChange(folder?.id ?? null, next);
  const commitOpacity = () => {
    if (dragged !== null && dragged !== committed) change({ opacity: dragged / 100 });
    setDragged(null);
  };

  return (
    <div role="group" aria-label={formatI18nTemplate(bt("{name} 폴더 합성", "Folder blending for {name}"), { name: group.name })} className="col-span-2 grid grid-cols-2 gap-1.5 rounded-md border border-line/60 p-2">
      {folder !== null && path.length > 1 ? (
        <label className="col-span-2 text-xs font-semibold text-fg-3">
          {bt("고칠 폴더", "Folder to change")}
          <select value={folder.id} onChange={({ target: { value } }) => setChosenId(value)} className={selectClassName}>
            {path.map((entry, index) => (
              <option key={entry.id} value={entry.id}>
                {formatI18nTemplate(
                  index === 0
                    ? bt("{level}단계(바깥) · {folder}", "Level {level} (outer) · {folder}")
                    : index === path.length - 1
                      ? bt("{level}단계(안쪽) · {folder}", "Level {level} (inner) · {folder}")
                      : bt("{level}단계 · {folder}", "Level {level} · {folder}"),
                  { level: index + 1, folder: studioCompositeFolderLabel(entry, bt) },
                )}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="col-span-2 text-xs font-semibold text-fg-3">
        {bt("폴더 혼합 모드", "Folder blend mode")}
        <select
          value={mode}
          disabled={disabled}
          onChange={({ target: { value } }) => change(value === PASS_THROUGH ? null : { blendMode: value })}
          className={selectClassName}
        >
          <option value={PASS_THROUGH}>{bt("통과 (Pass Through)", "Pass Through")}</option>
          {STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{studioBlendModeName(bt, id, label)}</option>)}
          {isListed ? null : <option value={mode}>{studioBlendModeName(bt, mode)}</option>}
        </select>
      </label>
      <label className="text-xs font-semibold tabular-nums text-fg-2">
        {bt("폴더 불투명도", "Folder opacity")} {opacity}%
        <input
          type="range"
          aria-label={bt("폴더 불투명도", "Folder opacity")}
          aria-valuetext={`${opacity}%`}
          min={0}
          max={100}
          step={1}
          value={opacity}
          disabled={disabled}
          onChange={({ target }) => setDragged(Number(target.value))}
          onPointerUp={commitOpacity}
          onKeyUp={commitOpacity}
          onBlur={commitOpacity}
          className="mt-1 min-h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
        />
      </label>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={folder?.clipBelow === true}
        onClick={() => change({ clipBelow: folder?.clipBelow !== true })}
        className={cn(controlClassName, "self-end", folder?.clipBelow && "border-accent bg-accent-soft text-accent")}
      >
        <Layers2 size={13} /> {bt("폴더 클리핑", "Clip folder")}
      </button>
      <p className="col-span-2 text-xs leading-relaxed text-fg-3">
        {folder === null
          ? bt("레이어를 하나씩 아래 그림에 얹어요. 혼합 모드를 고르면 폴더를 한 장으로 합친 뒤 얹어요.", "Layers blend one by one with the picture below. Pick a blend mode to flatten the folder first, then blend it.")
          : `${bt("폴더를 한 장으로 합친 뒤 얹어요.", "The folder is flattened, then blended.")}${sharing > 0 ? ` ${formatI18nTemplate(bt("같은 폴더에 든 다른 그룹 {count}개도 함께 바뀌어요.", "Other groups in the same folder change too: {count}."), { count: sharing })}` : ""}`}
      </p>
    </div>
  );
}
