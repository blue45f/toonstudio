"use no memo";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
}

/** 작은 소품이나 앞사람에게 가려진 인물도 카메라를 돌리지 않고 하나씩 고른다. */
export function StudioStageObjectPicker({ h, busy }: Props) {
  const bt = useBilingual("StudioStageObjectPicker");
  const choose = h.selectSceneEntity;
  const chooseCharacter = h.setSelectedSharedCharacterElementId;
  const clearObjects = h.setSelectedIds;
  const models = (h.customModels ?? []).map((model, index) => ({
    ...model, name: model.name?.trim() || bt("모델 " + (index + 1), "Model " + (index + 1)),
  }));
  const objects = [...models, ...(h.primitives ?? []).map((node, index) => ({
    ...node, name: node.name?.trim() || bt("도형 " + (index + 1), "Shape " + (index + 1)),
  }))].filter(node => node.visible !== false);
  const cast = chooseCharacter && clearObjects ? h.sharedCharacters ?? [] : [];
  const nodes = [
    ...(choose ? objects.map(node => ({ id: node.id, name: node.name, locked: node.locked,
      active: h.selectedIds?.size === 1 && h.selectedIds.has(node.id), choose: () => choose(node.id, false) })) : []),
    ...cast.map(actor => {
      // 외부에서 가져온 물체와 인물의 식별자가 같아도 같은 선택값으로 합치지 않는다.
      let id = "linked:" + actor.elementId;
      while (objects.some(node => node.id === id)) id = ":" + id;
      return { id, name: actor.label + bt(" · 원고 인물", " · Linked character"), locked: actor.locked,
        active: !h.selectedIds?.size && h.effectiveSelectedSharedCharacterElementId === actor.elementId,
        choose: () => {
          clearObjects?.(new Set());
          chooseCharacter?.(actor.elementId);
        } };
    }),
  ];
  if (!nodes.length) return null;
  const active = nodes.findIndex(node => node.active);
  const pick = (id: string) => {
    if (!busy) nodes.find(node => node.id === id)?.choose();
  };
  const cycle = (offset: number) => {
    const start = active < 0 ? (offset > 0 ? -1 : 0) : active;
    const next = nodes[(start + nodes.length + offset) % nodes.length];
    if (next) pick(next.id);
  };
  const navClass = "grid size-11 place-items-center rounded-lg bg-panel text-fg-2 hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1">
      {nodes.length > 1 && <button type="button" aria-label={bt("이전 물체 선택", "Previous object")}
        className={navClass} disabled={busy} onClick={() => cycle(-1)}><ChevronLeft size={17} aria-hidden /></button>}
      <div className="relative min-w-0 flex-1">
        <select aria-label={bt("장면에서 편집할 물체", "Object to edit")} disabled={busy}
          value={nodes[active]?.id ?? ""} onChange={event => pick(event.currentTarget.value)}
          className={"min-h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-line bg-panel pl-2 pr-7 text-sm font-semibold text-fg " + STUDIO_FOCUS_RING}>
          <option value="" disabled>{bt("물체 선택", "Choose an object")}</option>
          {nodes.map(node => (
            <option key={node.id} value={node.id}>{node.name}{node.locked ? bt(" · 잠김", " · Locked") : ""}</option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-fg-2" size={15} />
      </div>
      {nodes.length > 1 && <button type="button" aria-label={bt("다음 물체 선택", "Next object")}
        className={navClass} disabled={busy} onClick={() => cycle(1)}><ChevronRight size={17} aria-hidden /></button>}
    </div>
  );
}
