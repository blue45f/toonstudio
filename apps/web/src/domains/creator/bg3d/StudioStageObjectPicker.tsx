"use no memo";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ListChecks, LockKeyhole, Map as MapIcon, UserRound, UsersRound, X } from "lucide-react";
import { Suspense, useId, useRef, useState, type ReactNode } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStageObjectChoices } from "./studio-stage-object-choices";
import { resolveStageCast, stageDialoguePlacementIssue } from "./studio-stage-dialogue-pair";
import { stageCharacterIssue } from "./studio-stage-character-readiness";

const StudioStageOverheadPlan = lazyRetry(() => import("./StudioStageOverheadPlan"), "StudioStageOverheadPlan");

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
  readonly choices?: ReturnType<typeof readStageObjectChoices>;
  readonly children?: ReactNode;
}

/** 가려진 물체도 목록에서 고른다. 원고 인물은 별도 편집 대상이므로 복수 선택에 넣지 않는다. */
export function StudioStageObjectPicker({ h, busy, choices, children }: Props) {
  const bt = useBilingual("StudioStageObjectPicker");
  const [expanded, setExpanded] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const picker = useRef<HTMLSelectElement>(null);
  const listId = useId();
  const planId = useId();
  const { choose, chooseCharacter, clearObjects, visible, cast, linked, nodes, active, count, objectCount } =
    choices ?? readStageObjectChoices(h, bt);
  const pick = (id: string) => {
    if (!busy) nodes.find(node => node.id === id)?.choose();
  };
  const cycle = (offset: number) => {
    const start = active < 0 ? (offset > 0 ? -1 : 0) : active;
    const next = nodes[(start + nodes.length + offset) % nodes.length];
    if (next) pick(next.id);
  };
  const multiple = Boolean(choose && visible.length > 1);
  const pair = multiple && !h.frozenCut && clearObjects && objectCount > 0 && objectCount <= 2
    ? resolveStageCast(h).actors : [];
  const models = pair.flatMap(person => {
    if (!person.model || person.locked || stageDialoguePlacementIssue(person) || person.status !== "ready"
      || person.model.linkedSourceId || !visible.some(node => node.id === person.model?.id && !node.locked)) return [];
    return [person.model.id];
  });
  const twoPeople = pair.length === 2 && models.length === 2 && models[0] !== models[1]
    && [...(h.selectedIds ?? [])].every(id => models.includes(id));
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
  const actionClass = "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-line bg-panel px-0.5 text-fg "
    + "hover:bg-raised aria-expanded:border-accent aria-expanded:bg-accent-soft disabled:opacity-50 "
    + (shortcut ? "@[352px]:flex-row @[352px]:gap-1 " : "@[288px]:flex-row @[288px]:gap-1 ") + STUDIO_FOCUS_RING;
  const navClass = "grid size-11 shrink-0 place-items-center rounded-lg bg-panel text-fg-2 hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;
  return (
    <div className="@container grid min-w-0 grid-cols-1 gap-1.5 [word-break:keep-all] [overflow-wrap:anywhere]">
      {nodes.length > 0 && <div className="flex min-w-0 items-center gap-1">
        {nodes.length > 1 && <button type="button" aria-label={bt("이전 물체 선택", "Previous object")}
          className={navClass} disabled={busy} onClick={() => cycle(-1)}><ChevronLeft size={17} aria-hidden /></button>}
        <div className="relative grid min-w-0 flex-1 grid-cols-1">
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
      <span className="sr-only" aria-live={planOpen ? "off" : "polite"} aria-atomic="true">
        {nodes[active] ? objectLabel(nodes[active]) : selected}
      </span>
      {children}
      {(nodes.length > 0 || (count > 0 && clearObjects)) && <div
        className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(3.5rem,1fr))] gap-1 text-xs font-semibold">
        {nodes.length > 0 && <button type="button" aria-controls={planId} aria-expanded={planOpen}
          className={actionClass}
          onClick={() => { setExpanded(false); setPlanOpen(open => !open); }}>
          <MapIcon size={16} aria-hidden className="shrink-0" />{bt("위에서 배치", "Overhead plan")}
        </button>}
        {shortcut && <button type="button" disabled={busy}
          className={actionClass}
          onClick={() => {
            pick(shortcut.id);
            picker.current?.focus({ preventScroll: true });
          }}>
          <UserRound size={16} aria-hidden className="shrink-0" />{bt("내 인물 조정", "Adjust my character")}
        </button>}
        {twoPeople && clearObjects && <button type="button" disabled={busy}
          aria-label={objectCount === 2 ? bt("한 명만 선택", "Select one character") : bt("둘 함께 선택", "Select both characters")}
          className={actionClass + " [word-break:keep-all]"}
          onClick={() => {
            setExpanded(false);
            setPlanOpen(false);
            // 먼저 고른 배역을 앞에 두면 다시 한 명을 고를 때 편집하던 손과 표정으로 돌아간다.
            const first = [...(h.selectedIds ?? [])][0];
            if (!first || !models.includes(first)) return;
            if (objectCount === 2) pick(first);
            else clearObjects(new Set([first, ...models]));
          }}>
          {objectCount === 2 ? <UserRound size={16} aria-hidden className="shrink-0" /> : <UsersRound size={16} aria-hidden className="shrink-0" />}
          {objectCount === 2 ? bt("한 명만", "One") : bt("둘 함께", "Both")}
        </button>}
        {multiple && !(twoPeople && visible.length === 2) && <button type="button" disabled={busy} aria-controls={listId} aria-expanded={expanded}
          className={actionClass}
          onClick={() => { setPlanOpen(false); setExpanded(open => !open); }}>
          <ListChecks size={16} aria-hidden className="shrink-0" />{bt("여러 개 선택", "Select multiple")}
        </button>}
        {count > 0 && clearObjects && <button type="button" disabled={busy}
          className={actionClass}
          onClick={() => {
            clearObjects(new Set());
            chooseCharacter?.(null);
          }}><X size={16} aria-hidden className="shrink-0" />{bt("선택 해제", "Clear selection")}</button>}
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
