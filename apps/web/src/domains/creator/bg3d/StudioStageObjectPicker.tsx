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
  if (!choose) return null;
  const models = (h.customModels ?? []).map((model, index) => ({
    ...model, name: model.name?.trim() || bt(`모델 ${index + 1}`, `Model ${index + 1}`),
  }));
  const nodes = [...models, ...(h.primitives ?? []).map((node, index) => ({
    ...node, name: node.name?.trim() || bt(`도형 ${index + 1}`, `Shape ${index + 1}`),
  }))].filter(node => node.visible !== false);
  if (!nodes.length) return null;
  const active = h.selectedIds?.size === 1 ? nodes.findIndex(item => h.selectedIds?.has(item.id)) : -1;
  const pick = (id: string) => {
    if (!busy && nodes.some(node => node.id === id)) choose(id, false);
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
