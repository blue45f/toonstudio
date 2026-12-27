import {
  ArrowDown,
  ArrowUp,
  Check,
  Layers3,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useId, useState } from "react";
import { CONTROL_CLASS } from "./StudioHybridDccModifierFields";
import { StudioHybridDccModifierParameters } from "./StudioHybridDccModifierParameters";
import {
  STUDIO_HYBRID_DCC_MODIFIER_KINDS,
  type StudioHybridDccModifierInspectorProps,
  type StudioHybridDccModifierKind,
  type StudioHybridDccModifierMoveDirection,
  type StudioHybridDccModifierPatch,
  type StudioHybridDccModifierView,
} from "./studio-hybrid-dcc-modifier-types";
import { StudioThreeDToggleControl } from "../scene-3d/StudioThreeDToggle";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import { cn } from "@/shared/lib/utils";

export type {
  StudioHybridDccArrayModifierView, StudioHybridDccBevelModifierView,
  StudioHybridDccBooleanModifierView, StudioHybridDccBooleanOperandOption,
  StudioHybridDccDecimateModifierView, StudioHybridDccMirrorModifierView,
  StudioHybridDccModifierAxis, StudioHybridDccModifierBooleanOperation,
  StudioHybridDccModifierInspectorProps, StudioHybridDccModifierKind,
  StudioHybridDccModifierMoveDirection, StudioHybridDccModifierPatch,
  StudioHybridDccModifierStackView, StudioHybridDccModifierView,
  StudioHybridDccSimpleDeformMode, StudioHybridDccSimpleDeformModifierView,
  StudioHybridDccSolidifyModifierView, StudioHybridDccSubdivisionModifierView,
  StudioHybridDccWeldModifierView,
} from "./studio-hybrid-dcc-modifier-types";

const MODIFIER_COPY: Readonly<Record<
  StudioHybridDccModifierKind,
  {
    readonly label: string;
    readonly technical: string;
    readonly description: string;
  }
>> = {
  mirror: {
    label: "대칭 복사",
    technical: "Mirror",
    description: "한쪽 모양을 기준 축 반대편에 복사해요.",
  },
  array: {
    label: "반복 배열",
    technical: "Array",
    description: "같은 모양을 일정한 간격이나 원형으로 반복해요.",
  },
  boolean: {
    label: "형태 합치기·빼기",
    technical: "Boolean",
    description: "다른 오브젝트와 합치거나 겹친 부분을 도려내요.",
  },
  solidify: {
    label: "두께 만들기",
    technical: "Solidify",
    description: "얇은 면에 실제 두께와 가장자리를 만들어요.",
  },
  bevel: {
    label: "모서리 다듬기",
    technical: "Bevel",
    description: "날카로운 모서리를 정확한 한 단계 절삭으로 다듬어요.",
  },
  subdivision: {
    label: "세분화",
    technical: "Subdivision",
    description: "면을 잘게 나누고 부드럽게 만들어 둥근 형태로 다듬어요.",
  },
  weld: {
    label: "버텍스 병합",
    technical: "Weld",
    description: "가까운 꼭짓점을 하나로 합쳐 구멍과 틈을 정리해요.",
  },
  decimate: {
    label: "면수 축소",
    technical: "Decimate",
    description: "삼각형 수를 줄여 장면을 가볍게 만들어요.",
  },
  "simple-deform": {
    label: "변형(비틀기·테이퍼)",
    technical: "Simple Deform",
    description: "오브젝트 축을 따라 비틀거나, 한쪽을 좁히거나, 늘여요.",
  },
};

function modifierInstanceName(kind: StudioHybridDccModifierKind, index: number): string {
  return `${index + 1}단계 ${MODIFIER_COPY[kind].label}`;
}

function ModifierRow({
  modifier,
  index,
  count,
  busy,
  onToggle,
  onMove,
  onRemove,
  onPatch,
}: {
  readonly modifier: StudioHybridDccModifierView;
  readonly index: number;
  readonly count: number;
  readonly busy: boolean;
  readonly onToggle: (id: string) => void;
  readonly onMove: (id: string, direction: StudioHybridDccModifierMoveDirection) => void;
  readonly onRemove: (id: string) => void;
  readonly onPatch: (id: string, patch: StudioHybridDccModifierPatch) => void;
}) {
  const copy = MODIFIER_COPY[modifier.kind];
  const instanceName = modifierInstanceName(modifier.kind, index);
  const parameterId = useId();

  return (
    <li
      className="min-w-0 px-3 py-3"
      data-studio-hybrid-dcc-modifier={modifier.kind}
      data-modifier-id={modifier.id}
    >
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
        <StudioThreeDToggleControl
          checked={modifier.enabled}
          disabled={busy}
          label={(
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-semibold text-fg">{instanceName}</span>
              <span
                aria-hidden="true"
                className="font-[var(--font-display)] text-xs tracking-[0.08em] text-fg-3"
              >
                {copy.technical}
              </span>
            </span>
          )}
          description={copy.description}
          className="min-h-11 min-w-0 flex-1 rounded-lg px-1 py-1 hover:bg-raised"
          labelClassName="text-xs"
          descriptionClassName="text-xs leading-relaxed text-fg-3"
          onChange={() => onToggle(modifier.id)}
        />
        <div className="grid shrink-0 grid-cols-3 gap-1.5 self-end sm:self-start" role="group" aria-label={`${instanceName} 순서와 삭제`}>
          <button
            type="button"
            aria-label={`${instanceName} 위로 이동`}
            title="한 단계 위로"
            disabled={busy || index === 0}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35"
            onClick={() => onMove(modifier.id, "up")}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`${instanceName} 아래로 이동`}
            title="한 단계 아래로"
            disabled={busy || index === count - 1}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35"
            onClick={() => onMove(modifier.id, "down")}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`${instanceName} 삭제`}
            title="변형 삭제"
            disabled={busy}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-3 hover:border-bad/50 hover:bg-bad/10 hover:text-bad focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35"
            onClick={() => onRemove(modifier.id)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <fieldset
        id={parameterId}
        disabled={busy}
        className="mt-3 min-w-0 border-t border-line pt-3"
        aria-label={`${instanceName} 설정`}
      >
        <StudioHybridDccModifierParameters
          modifier={modifier}
          instanceName={instanceName}
          busy={busy}
          onPatch={(patch) => onPatch(modifier.id, patch)}
        />
      </fieldset>

      {modifier.diagnostic ? (
        <p
          role="status"
          className="mt-3 break-words rounded-lg bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn [overflow-wrap:anywhere]"
        >
          {modifier.diagnostic}
        </p>
      ) : null}
    </li>
  );
}

export function StudioHybridDccModifierInspector({
  stack,
  busy = false,
  error = null,
  className,
  onAdd,
  onToggle,
  onMove,
  onRemove,
  onPatch,
  onApply,
}: StudioHybridDccModifierInspectorProps) {
  const titleId = useId();
  const applyDescriptionId = useId();
  const [addKind, setAddKind] = useState<StudioHybridDccModifierKind>("mirror");
  const modifiers = stack.modifiers;
  const empty = modifiers.length === 0;

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={busy}
      data-studio-hybrid-dcc-modifier-inspector="true"
      className={cn("w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-line bg-panel text-fg", className)}
    >
      <header className="min-w-0 px-3 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden="true">
            <Layers3 size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="break-words text-sm font-semibold tracking-tight [overflow-wrap:anywhere]">
              비파괴 변형 스택
            </h3>
            <p className="mt-1 break-words text-xs leading-relaxed text-fg-3 [overflow-wrap:anywhere]">
              위에서 아래 순서로 결과를 겹쳐 미리 봐요. 적용하기 전에는 원본 메시를 바꾸지 않아요.
            </p>
          </div>
          <span className="inline-flex min-h-7 shrink-0 items-center rounded-full border border-good/35 bg-good/10 px-2 text-xs font-bold text-good">
            확정 전 원본 보존
          </span>
        </div>

        <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 min-[360px]:grid-cols-[minmax(0,1fr)_auto]">
          <label className="min-w-0">
            <span className="sr-only">추가할 변형 종류</span>
            <select
              aria-label="추가할 변형 종류"
              value={addKind}
              disabled={busy}
              className={CONTROL_CLASS}
              onChange={(event) => setAddKind(event.currentTarget.value as StudioHybridDccModifierKind)}
            >
              {STUDIO_HYBRID_DCC_MODIFIER_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {MODIFIER_COPY[kind].label} · {MODIFIER_COPY[kind].technical}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy}
            className="inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-xs font-semibold text-fg hover:border-accent/45 hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => onAdd(addKind)}
          >
            <Plus size={16} aria-hidden="true" />
            변형 추가
          </button>
        </div>
      </header>

      {busy ? (
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex min-h-11 items-center gap-2 border-t border-line bg-cool/10 px-3 py-2 text-xs leading-relaxed text-cool"
        >
          <span className="size-2 shrink-0 rounded-full bg-cool motion-reduce:animate-none" aria-hidden="true" />
          변형 미리보기를 계산하고 있어요. 현재 설정은 그대로 보존돼요.
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="min-w-0 border-t border-bad/35 bg-bad/10 px-3 py-3 text-bad"
        >
          <p className="flex items-center gap-2 text-xs font-semibold">
            <TriangleAlert size={16} className="shrink-0" aria-hidden="true" />
            {frozenStatus5Text("studio.frozenStatus5.hybridModifier.previewFailed", "미리보기를 계산하지 못했어요")}
          </p>
          <p className="mt-1 break-words text-xs leading-relaxed [overflow-wrap:anywhere]">
            {error} 설정을 수정하거나 문제가 된 변형을 잠시 끈 뒤 다시 확인해 주세요.
          </p>
        </div>
      ) : null}

      {empty ? (
        <div className="border-y border-line px-4 py-7 text-center" data-studio-hybrid-dcc-modifier-empty="true">
          <p className="text-sm font-semibold text-fg">{frozenStatus5Text("studio.frozenStatus5.hybridModifier.modifiersEmpty", "아직 쌓인 변형이 없어요")}</p>
          <p className="mx-auto mt-1 max-w-[32ch] text-xs leading-relaxed text-fg-3">
            대칭, 반복, 두께 같은 작업을 추가하면 원본을 지키면서 결과를 비교할 수 있어요.
          </p>
        </div>
      ) : (
        <ol className="min-w-0 divide-y divide-line border-y border-line" aria-label="비파괴 변형 순서">
          {modifiers.map((modifier, index) => (
            <ModifierRow
              key={modifier.id}
              modifier={modifier}
              index={index}
              count={modifiers.length}
              busy={busy}
              onToggle={onToggle}
              onMove={onMove}
              onRemove={onRemove}
              onPatch={onPatch}
            />
          ))}
        </ol>
      )}

      <footer className="min-w-0 px-3 py-3">
        <p
          id={applyDescriptionId}
          className="break-words text-xs leading-relaxed text-fg-3 [overflow-wrap:anywhere]"
        >
          확정 전에는 설정을 언제든 바꿀 수 있어요. 확정하면 지금 보이는 결과가 새 원본 메시가 되고 목록은 정리되며, 이후에는 ‘되돌리기’로 이전 변형 목록을 복구할 수 있어요.
        </p>
        <button
          type="button"
          disabled={busy || empty}
          aria-describedby={applyDescriptionId}
          className="mt-3 inline-flex min-h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent shadow-[0_5px_16px_oklch(0.08_0.008_70/0.28)] transition-[background-color,transform] duration-150 hover:bg-accent-2 active:translate-y-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          onClick={onApply}
        >
          <Check size={17} aria-hidden="true" />
          적용해 원본 메시로 확정
        </button>
      </footer>
    </section>
  );
}
