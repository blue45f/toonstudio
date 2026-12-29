import { ChevronDown, Search } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { studioFloorPropId } from "../contracts/studio-floor-prop";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { studioVrmHairClipCopy } from "./studio-vrm-hair-clip-copy";
import { getStudioVrmHairClip } from "./studio-vrm-hair-clips";
import { useStudioVrmBilingual } from "./studio-vrm-i18n";
import { handPropLabel } from "./studio-vrm-prop-hands";
import { isStudioVrmPropSelectable } from "./studio-vrm-prop-quality-policy";
import { PROP_CATEGORY_LABELS, VRM_PROPS, type PropCategory, type PropDef, type PropInstance } from "./studio-vrm-props";
import { isStudioSceneOnlyProp, studioFurnitureSaveNotice } from "./studio-vrm-scene-objects";
import { CatalogButton } from "./StudioVrmPropHands";

import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";

type CatalogCategory = PropCategory | "all" | "scene";
const categories = [
  ["all", "전체", "All"], ["hand", "손", "Hand"], ["head", "머리", "Head"],
  ["body", "몸", "Body"], ["scene", "장면", "Scene"],
] as const;

export interface PendingSceneChoice {
  readonly items: readonly PropInstance[];
  readonly origin: HTMLButtonElement;
  readonly entryId: string;
}

interface ScenePropsOptions {
  readonly vrmReady: boolean;
  readonly items: readonly PropInstance[];
  readonly onPlaceWithProp?: (entryId: string) => void;
  readonly selection: PendingSceneChoice | null;
  readonly onSelectionChange: (choice: PendingSceneChoice | null) => void;
}

interface CatalogProps extends ScenePropsOptions {
  readonly emptyMessage: string;
  readonly onAdd: (definition: PropDef, origin: HTMLButtonElement) => void;
}

function searchKey(text: string) {
  return text.toLocaleLowerCase("ko-KR").replace(/[\s·]+/gu, "");
}

// 검색은 같은 창에서 하되 장면 전용 모델은 원래의 부착 부위로 분류하지 않는다.
const catalog = VRM_PROPS.filter(({ id }) => isStudioVrmPropSelectable(id)).map(definition => {
  const clip = getStudioVrmHairClip(definition.id);
  const scene = isStudioSceneOnlyProp(definition.id);
  const keywords = scene
    ? ["가구", "장면", "배경", "furniture", "scene"]
    : [PROP_CATEGORY_LABELS[definition.category], definition.category];
  if (definition.id === "blender_magic_chest") keywords.push("룬 보물상자", "rune chest", "treasure chest");
  if (definition.id === "blender_mailbox_v8") keywords.push("거리 우편함", "거리 우체통", "street mailbox", "street post mailbox");
  const english = handPropLabel(definition.id, (_, en) => en);
  return {
    definition,
    category: scene ? "scene" as const : definition.category,
    search: [definition.label, english, definition.hint, ...keywords, clip?.labelEn ?? "", clip?.hintEn ?? "",
      ...(clip?.keywords ?? [])].map(searchKey),
  };
});

function ConfirmScenePlacement({ selection, label, onCancel, onPlace }: {
  readonly selection: PendingSceneChoice;
  readonly label: string;
  readonly onCancel: () => void;
  readonly onPlace: (entryId: string) => void;
}) {
  const bt = useStudioVrmBilingual("StudioVrmPropPanel");
  const cancel = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);
  const description = useId();
  useLayoutEffect(() => { cancel.current?.focus(); }, [selection]);

  function close() {
    onCancel();
    selection.origin.focus();
  }

  function escape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || isImeKeyboardEvent(event.nativeEvent)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  return (
    <div role="group" aria-labelledby={description} data-studio-escape-scope="true"
      className="mt-2 space-y-2 rounded-lg border border-accent/50 bg-accent-soft p-2 text-fg">
      <p id={description} className="leading-relaxed">
        <strong className="block">{label}</strong>
        {studioFurnitureSaveNotice(bt)}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" ref={cancel} onClick={close} onKeyDown={escape} aria-describedby={description}
          className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 font-semibold hover:bg-raised", STUDIO_FOCUS_RING)}>
          {bt("취소", "Cancel")}
        </button>
        <button type="button" onKeyDown={escape} aria-describedby={description}
          className={cn("min-h-11 min-w-11 flex-1 rounded-lg bg-accent px-2 py-1 font-bold text-on-accent", STUDIO_FOCUS_RING)}
          onClick={() => {
            if (submitted.current) return;
            submitted.current = true;
            close();
            onPlace(selection.entryId);
          }}>
          {bt("저장하고 장면에 놓기", "Save and place in scene")}
        </button>
      </div>
    </div>
  );
}

function SceneProps({ definitions, showNames, items, vrmReady, onPlaceWithProp, selection, onSelectionChange }: ScenePropsOptions & {
  readonly definitions: readonly PropDef[];
  readonly showNames: boolean;
}) {
  const bt = useStudioVrmBilingual("StudioVrmPropPanel");
  const heading = useId();
  const options = definitions.flatMap(({ id }) => {
    const entryId = onPlaceWithProp && studioFloorPropId(id);
    if (!entryId) return [];
    const attached = items.some(item => studioFloorPropId(item.propId) === entryId);
    return [{ entryId, label: handPropLabel(id, bt), attached }];
  });
  const selected = options.find(option => option.entryId === selection?.entryId && !option.attached);
  const other = definitions.filter(({ id }) => !onPlaceWithProp || !studioFloorPropId(id));

  return (
    <section aria-labelledby={heading}
      className="mt-3 min-w-0 space-y-2 rounded-xl border border-line bg-panel/45 p-3 text-xs text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
      <h4 id={heading} className="font-bold">{bt("장면에 놓을 소품", "Scene props")}</h4>
      {options.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-1.5">
          {options.map(({ entryId, label, attached }) => (
            <button key={entryId} type="button" aria-pressed={selected?.entryId === entryId} disabled={!vrmReady || attached}
              className={cn("min-h-11 min-w-11 rounded-lg border px-2 py-1.5 font-semibold disabled:opacity-50", STUDIO_FOCUS_RING,
                selected?.entryId === entryId ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised")}
              onClick={event => onSelectionChange(selected?.entryId === entryId ? null : { items, origin: event.currentTarget, entryId })}>
              {label}
            </button>
          ))}
        </div>
      )}
      {options.some(option => option.attached) && (
        <p className="leading-relaxed text-fg-2">
          {bt("이미 장착된 가구는 위 목록에서 편집하거나 해제할 수 있어요.", "You can edit or remove equipped furniture in the list above.")}
        </p>
      )}
      {onPlaceWithProp && vrmReady && selection && selected && (
        <ConfirmScenePlacement key={selected.entryId} selection={selection} label={selected.label}
          onCancel={() => onSelectionChange(null)} onPlace={onPlaceWithProp} />
      )}
      {other.length > 0 && (
        <div className="leading-relaxed text-fg-2">
          <p>{bt("3D 배경 > 소품 또는 원고의 ‘요소’에서 이름으로 검색해 인물과 따로 놓으세요.",
            "Search by name in 3D Background > Props or in Elements to place these objects separately from the character.")}</p>
          {showNames && (
            <ul className="mt-1.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-x-2 gap-y-1 font-semibold">
              {other.map(({ id }) => <li key={id}>{handPropLabel(id, bt)}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function StudioVrmPropCatalog({ onAdd, emptyMessage, ...scene }: CatalogProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropPanel");
  const catalogContentId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CatalogCategory>("all");
  const key = searchKey(query);
  const matches = catalog.filter(item => (category === "all" || category === item.category)
    && (!key || item.search.some(text => text.includes(key)) || searchKey(handPropLabel(item.definition.id, bt)).includes(key)));
  const wearables = matches.filter(item => item.category !== "scene");
  const scenery = matches.filter(item => item.category === "scene").map(item => item.definition);

  function resetSearch() {
    setQuery("");
    setCategory("all");
    if (scene.selection) scene.onSelectionChange(null);
  }

  return (
    <>
      <details className="group mt-4 rounded-xl border border-line bg-panel/45"
        onToggle={event => { if (!event.currentTarget.open) resetSearch(); }}>
        <summary
          aria-controls={catalogContentId}
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-bold text-fg [&::-webkit-details-marker]:hidden",
            STUDIO_FOCUS_RING
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Search size={14} className="shrink-0 text-accent" aria-hidden />
            {bt("전체 소품 찾기", "Find props")}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-normal tabular-nums text-fg-3">
            {bt("{n}종", "{n}").replace("{n}", String(catalog.length))}
            <ChevronDown size={14} aria-hidden
              className="transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <div id={catalogContentId} className="border-t border-line/70 px-3 py-3">
          <label htmlFor={catalogContentId + "-search"} className="sr-only">{bt("소품 검색", "Search props")}</label>
          <div className="relative">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
            <input id={catalogContentId + "-search"} type="search" value={query}
              placeholder={bt("이름·용도·가구 검색", "Name, use or furniture")}
              className={cn("min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-9 pr-3 text-xs text-fg placeholder:text-fg-3", STUDIO_FOCUS_RING)}
              onChange={event => {
                setQuery(event.target.value);
                if (scene.selection) scene.onSelectionChange(null);
              }} />
          </div>
          <div role="group" aria-label={bt("소품 카테고리", "Prop categories")} className="mt-2 flex flex-wrap gap-1">
            {categories.map(([id, ko, en]) => (
              <button key={id} type="button" aria-pressed={category === id}
                className={cn("min-h-11 min-w-11 flex-1 rounded-lg border px-1 text-xs font-bold", STUDIO_FOCUS_RING,
                  category === id ? "border-accent/55 bg-accent-soft text-fg" : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg")}
                onClick={() => {
                  setCategory(id);
                  if (scene.selection) scene.onSelectionChange(null);
                }}>
                {bt(ko, en)}
              </button>
            ))}
          </div>
          <p className="my-2 text-xs font-semibold tabular-nums text-fg-3" role="status" aria-live="polite">
            {bt("검색 결과 {n}종", "Results ({n})").replace("{n}", String(matches.length))}
          </p>
          {matches.length === 0 && (
            <div className="rounded-lg border border-dashed border-line px-3 py-5 text-center">
              <p className="text-xs font-semibold text-fg-2">{emptyMessage}</p>
              <button type="button" onClick={resetSearch}
                className={cn("mt-2 min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}>
                {bt("검색 초기화", "Clear search")}
              </button>
            </div>
          )}
          {wearables.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.25rem),1fr))] gap-1.5">
              {wearables.map(({ definition }) => (
                <CatalogButton key={definition.id} bt={bt} clip={studioVrmHairClipCopy(definition.id, bt)}
                  definition={definition} disabled={!scene.vrmReady} onAdd={onAdd} />
              ))}
            </div>
          )}
        </div>
      </details>
      {scenery.length > 0 && <SceneProps {...scene} definitions={scenery} showNames={Boolean(key) || category === "scene"} />}
    </>
  );
}
