import { useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioMultiObjectPanel } from "../StudioMultiObjectPanel";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioMultiObjectLayoutManager } from "../workspace/multi-object-layout";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { placeStageRoomLayout } from "./studio-stage-room-placement";

export interface StageRoomTarget {
  readonly host: StudioStageSpawnerHostLike;
  readonly refresh: () => void;
  readonly sessionKey?: string;
  readonly readRevision?: () => number | undefined;
  readonly ready?: boolean;
}

interface StageRoomLayoutProps {
  readonly roomPlacement?: StageRoomTarget;
  readonly expanded?: boolean;
  readonly onPendingChange?: (pending: boolean) => void;
  readonly onStatusMessage: (message: string) => void;
  readonly onClose: () => void;
}

export default function StudioStageRoomLayout({
  roomPlacement, expanded = true, onPendingChange, onStatusMessage, onClose,
}: StageRoomLayoutProps) {
  const bt = useBilingual("StudioStageRoomLayout");
  const [manager] = useState(() => new StudioMultiObjectLayoutManager());
  const [objects, setObjects] = useState(() => manager.getAllObjects());
  const [autoArrange, setAutoArrange] = useState(false);
  const [status, setStatus] = useState<"ready" | "placing" | "failed" | "crowded" | "outside" | "fullTable" | "grounded" | "noFloor" | "committed">("ready");
  const pending = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const retryFocus = useRef(false);
  const target = roomPlacement?.ready === false ? undefined : roomPlacement;
  useLayoutEffect(() => {
    if (status !== "placing") return;
    onPendingChange?.(true);
    return () => onPendingChange?.(false);
  }, [status, onPendingChange]);
  useLayoutEffect(() => {
    if (expanded || !pending.current) return;
    // 접은 목록은 수정한 좌표를 보존하되 보이지 않는 곳에서 새로 배치하지 않는다.
    pending.current.abort();
    pending.current = null;
    setStatus("ready");
  }, [expanded]);
  useLayoutEffect(() => {
    if (status === "placing") cancelButton.current?.focus();
    if ((status === "failed" || status === "crowded") && retryFocus.current) {
      const button = applyButton.current;
      // 원고가 잠겨 다시 시도할 수 없어도 삭제 키가 열린 장면에 전달되지 않도록 한다.
      if (button?.disabled) (button.closest("details")?.querySelector("summary")
        ?? button.closest<HTMLElement>('[data-studio-escape-scope="true"]'))?.focus({ preventScroll: true });
      else button?.focus();
    }
  }, [status]);
  useLayoutEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  function sync(change: "edit" | "remove" | "preset" = "edit") {
    const next = manager.getAllObjects();
    // 삭제·복제·추가만으로 세트의 겹침 방지를 끄지 않는다. 직접 바꾼 위치와 방향은 그대로 둔다.
    const moved = next.some(item => {
      const before = objects.find(previous => previous.id === item.id);
      return before && (before.rotation[1] !== item.rotation[1]
        || before.position.some((value, axis) => value !== item.position[axis]));
    });
    const grounded = change === "remove" && moved;
    setAutoArrange(next.length > 0 && (change === "preset" || !objects.length || (autoArrange && (!moved || grounded))));
    setObjects(next);
    setStatus(grounded ? "grounded" : "ready");
  }

  async function apply() {
    if (!expanded || !objects.length || !target || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setStatus("placing");
    const complete = () => {
      if (pending.current !== request || request.signal.aborted) return;
      // 보관함 표기가 늦어져도 이력에 들어간 순간부터는 실행 취소로만 되돌릴 수 있다.
      pending.current = null;
      setStatus("committed");
      target.refresh();
      onStatusMessage(bt(`장면에 소품 ${objects.length}개를 추가했습니다. 한 번에 실행 취소할 수 있습니다.`,
        `Added ${objects.length} props. Undo once to remove them together.`));
      onClose();
    };
    let placed: boolean;
    let crowded = false;
    try {
      // 청크가 준비된 뒤에만 버튼을 보여 준다. 누른 시점의 원고와 선택을 첫 await 전에 확정한다.
      placed = await placeStageRoomLayout(target.host, manager.getPlacementObjects(), request.signal, complete, autoArrange);
    } catch (error) {
      crowded = error instanceof Error && error.name === "StageRoomClearanceError";
      // 모델을 받지 못해도 편집한 목록과 좌표를 그대로 두고 다시 시도할 수 있다.
      placed = false;
    }
    if (pending.current !== request || request.signal.aborted) return;
    if (placed) return complete();
    pending.current = null;
    retryFocus.current = document.activeElement === cancelButton.current;
    setStatus(crowded ? "crowded" : "failed");
  }

  if (status === "committed") return null;
  const placing = status === "placing";
  return (
    <div className={"grid min-w-0 grid-cols-1 items-center gap-3 text-xs leading-relaxed text-fg [word-break:keep-all] " +
      (placing ? "@[900px]/roomplan:grid-cols-[minmax(0,1fr)_14rem_14rem]" : "@[900px]/roomplan:grid-cols-[minmax(0,1fr)_minmax(16rem,0.5fr)]")}
      data-studio-shortcut-boundary="true">
      <fieldset disabled={placing} className="col-span-full min-w-0" aria-busy={placing}>
        <legend className="sr-only">{bt("장면에 더할 소품", "Props to add")}</legend>
        <StudioMultiObjectPanel
          objects={objects}
          onObjectsChange={next => {
            // 상판과 함께 옮긴 소품에 이전 좌표를 다시 덮어쓰지 않는다.
            for (const [index, item] of next.entries()) {
              if (objects[index] === item) continue;
              if (!manager.updateTransform(item.id, item.position, item.rotation[1])) {
                setStatus("outside");
                return;
              }
            }
            sync();
          }}
          hasTabletopProps={id => manager.hasTabletopProps(id)}
          onReleaseTabletopProps={id => { manager.releaseTabletopProps(id); sync(); }}
          onDuplicate={id => {
            if (manager.duplicateObject(id)) sync();
            else setStatus("fullTable");
          }}
          onRemove={id => { if (manager.removeObject(id)) sync("remove"); else setStatus("noFloor"); }}
          onSnapToFloor={id => { manager.snapToFloor(id); sync(); }}
          onApplyRoomPreset={id => { manager.loadPreset(id, { linkTabletop: true }); sync("preset"); }}
          onAddCatalogProp={id => { manager.addCatalogProp(id); sync(); }}
        />
      </fieldset>
      {status === "noFloor" ? (
        <p role="alert">{bt("소품을 내려놓을 자리가 없어 받침을 남겼습니다. 소품을 먼저 옮겨 주세요.",
          "There’s no free space below. Move the props before removing the table.")}</p>
      ) : status === "fullTable" ? (
        <p role="alert" ref={node => { node?.scrollIntoView?.({ block: "nearest" }); }}>
          {bt("상판에 복제할 자리가 없습니다. 다른 소품을 옮기거나 상판 연결을 해제해 주세요.",
            "No room for a copy on this surface. Move another prop or detach the tabletop props.")}
        </p>
      ) : status === "outside" ? (
        <p role="alert">{bt("상판 위 소품이 배치 범위를 벗어납니다. 조금 안쪽으로 옮기거나 연결을 해제해 주세요.",
          "A tabletop prop would move out of bounds. Move the table inward or detach the props.")}</p>
      ) : status === "crowded" ? (
        <p role="alert">{bt("세트가 들어갈 자리가 부족합니다. 소품 위치를 조절하거나 일부를 빼 주세요.",
          "There isn't enough room for the set. Move or remove some props.")}</p>
      ) : status === "failed" ? (
        <p role="alert">{bt("배치하지 못했습니다. 목록을 그대로 두었으니 다시 시도해 주세요.",
          "Couldn't place these props. Your layout is still here. Please try again.")}</p>
      ) : (
        <p role="status">{placing
          ? bt("모델을 확인하고 있습니다. 패널을 닫으면 취소합니다.", "Checking the models. Close this panel to cancel.")
          : !target ? bt("장면을 편집할 수 있을 때 배치할 수 있습니다.", "Available when the scene is editable.")
          : status === "grounded" ? bt("받침 위 소품을 가까운 바닥에 내려놓았습니다.", "Tabletop props moved to the nearest free space on the floor.")
          : autoArrange ? bt("인물이나 소품과 겹치면 세트를 통째로 빈자리로 옮깁니다.", "If the set overlaps a character or prop, it moves together to a free spot.")
          : bt("이 위치에 한 번에 추가합니다. Y는 해당 자리의 바닥에서 잰 높이입니다.",
            "Add at these positions. Y is measured from the floor beneath each prop.")}</p>
      )}
      <button ref={applyButton} type="button" data-testid="stage-layout-apply"
        disabled={!expanded || !target || !objects.length || placing}
        className={"min-h-11 w-full touch-manipulation rounded-lg border border-line bg-accent-soft px-2 py-2 text-sm font-semibold text-fg hover:border-accent disabled:cursor-not-allowed disabled:bg-card disabled:text-fg-2 " + STUDIO_FOCUS_RING}
        onClick={() => void apply()}>
        {placing ? bt("배치 중…", "Placing…") : objects.length
          ? bt(`현재 장면에 ${objects.length}개 배치`, `Add ${objects.length} to this scene`)
          : bt("장면에 배치", "Add to scene")}
      </button>
      {placing && (
        <button ref={cancelButton} type="button" data-testid="stage-layout-cancel"
          className={"min-h-11 w-full touch-manipulation rounded-lg border border-line bg-card px-2 py-2 text-sm font-semibold text-fg hover:border-accent " + STUDIO_FOCUS_RING}
          onKeyDown={event => { if (event.repeat && event.key === "Enter") event.preventDefault(); }}
          onClick={() => {
            if (!pending.current || pending.current.signal.aborted) return;
            pending.current.abort();
            onClose();
          }}>
          {bt("배치 중단 및 닫기", "Stop placing and close")}
        </button>
      )}
    </div>
  );
}
