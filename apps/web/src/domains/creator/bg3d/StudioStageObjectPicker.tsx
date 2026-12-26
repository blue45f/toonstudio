"use no memo";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ListChecks, LockKeyhole, Map as MapIcon, X } from "lucide-react";
import { lazy, Suspense, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { createStageSelectionCheck } from "./studio-stage-selection";
import { stageCharacterIssue } from "./studio-stage-character-readiness";

const StudioStageOverheadPlan = lazy(() => import("./StudioStageOverheadPlan"));

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
}

/** 같은 이름만 앞에 번호를 붙인다. 숨긴 물체가 다시 나타나도 나머지 번호는 유지한다. */
function distinguishNames<T extends { readonly name: string }>(items: readonly T[]) {
  const occupied = new Set<string>();
  const duplicates = new Map<string, number>();
  for (const { name } of items) {
    if (occupied.has(name)) duplicates.set(name, 0);
    occupied.add(name);
  }
  return items.map(item => {
    let number = duplicates.get(item.name);
    if (number === undefined) return item;
    let name: string;
    do {
      number += 1;
      name = number + ". " + item.name;
    } while (occupied.has(name));
    duplicates.set(item.name, number);
    occupied.add(name);
    return { ...item, name };
  });
}

/** 가려진 물체도 목록에서 고른다. 원고 인물은 별도 편집 대상이므로 복수 선택에 넣지 않는다. */
export function StudioStageObjectPicker({ h, busy }: Props) {
  const bt = useBilingual("StudioStageObjectPicker");
  const [expanded, setExpanded] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const picker = useRef<HTMLSelectElement>(null);
  const listId = useId();
  const planId = useId();
  const choose = h.selectSceneEntity;
  const chooseCharacter = h.setSelectedSharedCharacterElementId;
  const clearObjects = h.setSelectedIds;
  const labels = new Map(h.layerListItems?.map(item => [item.id, item.label]));
  const objects = [
    ...(h.customModels ?? []).map((model, index) => ({
      ...model, name: model.name?.trim() || labels.get(model.id) || bt("모델 " + (index + 1), "Model " + (index + 1)),
    })),
    ...(h.primitives ?? []).map((node, index) => ({
      ...node, name: node.name?.trim() || labels.get(node.id) || bt("도형 " + (index + 1), "Shape " + (index + 1)),
    })),
  ];
  const check = createStageSelectionCheck(objects, h.effectivelyVisibleLayerIds);
  const visible = distinguishNames(objects).flatMap(item => {
    const issue = check(item.id);
    return issue === "hidden" || issue === "stale" ? [] : [{ ...item, locked: issue === "locked" }];
  });
  const cast = chooseCharacter && clearObjects ? h.sharedCharacters ?? [] : [];
  const objectCount = h.selectedIds?.size ?? 0;
  const linked = distinguishNames(cast.map(actor => {
    let id = "linked:" + actor.elementId;
    while (objects.some(node => node.id === id)) id = ":" + id;
    return { id, linkedId: actor.elementId, name: actor.label + bt(" · 원고 인물", " · Linked character"), locked: actor.locked,
      active: !objectCount && h.effectiveSelectedSharedCharacterElementId === actor.elementId,
      choose: () => {
        clearObjects?.(new Set());
        chooseCharacter?.(actor.elementId);
      } };
  }));
  const nodes = [
    ...(choose ? visible.map(node => ({ id: node.id, name: node.name, locked: node.locked,
      active: h.selectedIds?.has(node.id), choose: () => choose(node.id, false) })) : []),
    ...linked,
  ];
  const active = objectCount > 1 ? -1 : nodes.findIndex(node => node.active);
  const count = objectCount || (active >= 0 ? 1 : 0);
  const pick = (id: string) => {
    if (!busy) nodes.find(node => node.id === id)?.choose();
  };
  const cycle = (offset: number) => {
    const start = active < 0 ? (offset > 0 ? -1 : 0) : active;
    const next = nodes[(start + nodes.length + offset) % nodes.length];
    if (next) pick(next.id);
  };
  const multiple = Boolean(choose && visible.length > 1);
  const actor = cast.length === 1 && objectCount === 1 && !(multiple && expanded) ? cast[0] : null;
  const shortcut = actor && !actor.locked && !h.frozenCut && h.commitSharedCharacterTransform
    && h.includeSharedCharactersInCapture !== false && h.sharedCharacterCaptureElementIds?.length === 1
    && h.sharedCharacterCaptureElementIds[0] === actor.elementId
    && h.sharedCharacterStatuses?.[actor.runtimeKey] === "ready" && !stageCharacterIssue(actor, h.sharedCharacterStatuses, bt)
    ? linked[0] : null;
  const selected = bt(count + "개 선택", count + " selected");
  const lockedLabel = bt(" · 잠김", " · Locked");
  const emptyLabel = count > 1 ? selected : bt("물체 선택", "Choose an object");
  const objectLabel = (node: (typeof nodes)[number]) => node.name + (node.locked ? lockedLabel : "");
  const navClass = "grid size-11 shrink-0 place-items-center rounded-lg bg-panel text-fg-2 hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;
  return (
    <div className="mt-1 grid min-w-0 gap-1 [word-break:keep-all]">
      {nodes.length > 0 && <div className="flex min-w-0 items-center gap-1">
        {nodes.length > 1 && <button type="button" aria-label={bt("이전 물체 선택", "Previous object")}
          className={navClass} disabled={busy} onClick={() => cycle(-1)}><ChevronLeft size={17} aria-hidden /></button>}
        <div className="relative grid min-w-0 flex-1">
          <select ref={picker} data-select-native aria-label={bt("장면에서 편집할 물체", "Object to edit")} disabled={busy}
            value={nodes[active]?.id ?? ""} onChange={event => pick(event.currentTarget.value)}
            className={"col-start-1 row-start-1 h-full min-h-11 w-full min-w-0 appearance-none rounded-lg border border-line bg-panel pl-2 pr-7 text-sm font-semibold text-fg " + STUDIO_FOCUS_RING}>
            <option value="" disabled>{emptyLabel}</option>
            {nodes.map(node => <option key={node.id} value={node.id}>{objectLabel(node)}</option>)}
          </select>
          {/* 시스템 선택창과 키보드 조작을 유지하고 작은 화면에서도 물체 이름과 잠금 여부를 함께 읽게 한다. */}
          <span aria-hidden data-stage-selected-object
            className="pointer-events-none relative col-start-1 row-start-1 m-px flex min-w-0 items-center rounded-lg bg-panel py-1.5 pl-2 pr-7 text-sm font-semibold leading-snug text-fg [overflow-wrap:anywhere]">
            {nodes[active] ? objectLabel(nodes[active]) : emptyLabel}
          </span>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-fg-2" size={15} />
        </div>
        {nodes.length > 1 && <button type="button" aria-label={bt("다음 물체 선택", "Next object")}
          className={navClass} disabled={busy} onClick={() => cycle(1)}><ChevronRight size={17} aria-hidden /></button>}
      </div>}
      {(nodes.length > 0 || (count > 0 && clearObjects)) && <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs font-semibold">
        {nodes.length > 0 && <button type="button" aria-controls={planId} aria-expanded={planOpen}
          className={"inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-1.5 text-fg hover:bg-raised aria-expanded:bg-accent-soft " + STUDIO_FOCUS_RING}
          onClick={() => { setExpanded(false); setPlanOpen(open => !open); }}>
          <MapIcon size={16} aria-hidden />{bt("위에서 배치", "Overhead plan")}
          <ChevronDown size={14} aria-hidden className={planOpen ? "rotate-180" : undefined} />
        </button>}
        {shortcut && <button type="button" disabled={busy}
          className={"inline-flex min-h-11 min-w-11 items-center rounded-lg bg-accent-soft px-2 text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING}
          onClick={() => {
            pick(shortcut.id);
            picker.current?.focus({ preventScroll: true });
          }}>{bt("내 인물 조정", "Adjust my character")}</button>}
        {multiple && <button type="button" disabled={busy} aria-controls={listId} aria-expanded={expanded}
          className={"inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-1.5 text-fg hover:bg-raised aria-expanded:bg-accent-soft " + STUDIO_FOCUS_RING}
          onClick={() => { setPlanOpen(false); setExpanded(open => !open); }}>
          <ListChecks size={16} aria-hidden />{bt("여러 개 선택", "Select multiple")}
          <ChevronDown size={14} aria-hidden className={expanded ? "rotate-180" : undefined} />
        </button>}
        <span className="sr-only" aria-live="polite" aria-atomic="true">{selected}</span>
        {count > 0 && clearObjects && <button type="button" disabled={busy}
          className={"ml-auto inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-1.5 text-fg-2 hover:bg-raised " + STUDIO_FOCUS_RING}
          onClick={() => {
            clearObjects(new Set());
            chooseCharacter?.(null);
          }}><X size={14} aria-hidden />{bt("선택 해제", "Clear selection")}</button>}
      </div>}
      {nodes.length > 0 && <div id={planId} hidden={!planOpen} className="min-w-0">
        {planOpen && <Suspense fallback={<span role="status" className="text-xs text-fg">{bt("평면도 준비 중…", "Preparing plan…")}</span>}>
          <StudioStageOverheadPlan h={h} nodes={nodes} onPick={pick} busy={busy} />
        </Suspense>}
      </div>}
      {multiple && <div id={listId} hidden={!expanded} role="group" aria-label={bt("함께 편집할 물체", "Objects to edit together")}
        className="max-h-48 overflow-y-auto overscroll-contain rounded-lg bg-panel p-1">
        {expanded && visible.map(node => {
          const checked = h.selectedIds?.has(node.id) ?? false;
          return <button key={node.id} type="button" role="checkbox" aria-checked={checked}
            disabled={busy || (node.locked && !checked)} onClick={() => choose?.(node.id, true)}
            className={"flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-xs font-semibold text-fg hover:bg-raised disabled:text-fg-2 aria-checked:bg-accent-soft " + STUDIO_FOCUS_RING}>
            <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded border border-fg-2">
              {checked ? <Check size={15} /> : node.locked ? <LockKeyhole size={12} /> : null}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{node.name}{node.locked ? lockedLabel : ""}</span>
          </button>;
        })}
      </div>}
    </div>
  );
}
