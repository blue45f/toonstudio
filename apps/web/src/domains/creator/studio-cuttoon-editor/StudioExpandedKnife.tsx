import { ChevronDown } from "lucide-react";
import { Suspense, useId, useLayoutEffect, useRef, useState } from "react";

import { groupOfItem, isEffectivelyLocked } from "../layer/layers";
import { createSampleKnifeFrame } from "./studio-expanded-tool-ui-samples";

import type { StudioPanelKnifeControlSectionProps } from "../comic/StudioPanelKnifeControlSection";
import type { PanelKnifeCommitResult, PanelKnifeFrameEl } from "../comic/studio-panel-knife-pointer";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

export type StudioExpandedKnifeTarget = Pick<
  StudioPanelKnifeControlSectionProps,
  "frame" | "panelGutter" | "panelSplitRatio" | "elements" | "groups"
> & {
  readonly readOnly?: boolean;
  readonly onCommitKnifeSplit: (result: PanelKnifeCommitResult) => Promise<boolean>;
};

interface DrawerProps {
  readonly onCloseDrawer?: (() => void) | undefined;
}

const BUTTON = "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const KnifeSection = lazyRetry(
  () => import("../comic/StudioPanelKnifeControlSection").then(
    ({ StudioPanelKnifeControlSection }) => ({ default: StudioPanelKnifeControlSection }),
  ),
  "StudioPanelKnifeControlSection",
);

function KnifeControls(props: StudioPanelKnifeControlSectionProps) {
  const bt = useBilingual("studio.expandedKnife");
  return (
    <Suspense fallback={<p role="status">{bt("컷 나누기를 불러오는 중…", "Loading cut controls…")}</p>}>
      <KnifeSection compact {...props} />
    </Suspense>
  );
}

function SelectedKnife({ target, onCloseDrawer }: DrawerProps & { readonly target: StudioExpandedKnifeTarget }) {
  const bt = useBilingual("studio.expandedKnife");
  const { panelGutter, panelSplitRatio, elements = [], groups = [] } = target;
  const frame: PanelKnifeFrameEl = target.frame;
  const locked = Boolean(target.readOnly || isEffectivelyLocked(frame, groups));
  const previewFrame: PanelKnifeFrameEl = locked && !frame.locked ? { ...frame, locked: true } : frame;
  const [phase, setPhase] = useState<"ready" | "pending" | "failed">("ready");
  const pending = phase === "pending";
  const committing = useRef(false);

  // 다른 컷을 고르거나 패널을 닫으면 이전 요청의 응답으로 새 화면을 닫지 않는다.
  useLayoutEffect(() => () => { committing.current = false; }, []);

  async function apply(result: PanelKnifeCommitResult): Promise<boolean> {
    if (locked || committing.current || result.targetFrameId !== frame.id) return false;
    committing.current = true;
    setPhase("pending");
    let accepted: boolean;
    try {
      accepted = await target.onCommitKnifeSplit(result);
    } catch {
      accepted = false;
    }
    if (!committing.current) return false;
    committing.current = false;
    setPhase(accepted ? "ready" : "failed");
    if (accepted) onCloseDrawer?.();
    return accepted;
  }

  return (
    <div className="min-w-0 space-y-2 text-xs text-fg [word-break:keep-all]">
      <p className="flex flex-wrap items-baseline justify-between gap-1">
        <strong className="min-w-0 [overflow-wrap:anywhere]">{frame.name?.trim() || bt("선택한 컷", "Selected cut")}</strong>
        <span className="tabular-nums text-fg-2">{Math.round(frame.width)} × {Math.round(frame.height)} px</span>
      </p>
      {target.readOnly ? (
        <p role="status">{bt("검토 잠금을 풀거나 녹화를 마친 뒤 나눌 수 있어요.", "Unlock the review or stop recording to split this cut.")}</p>
      ) : locked ? (
        <p role="status">
          {groupOfItem(frame, groups)?.locked
            ? bt("레이어에서 이 컷이 있는 폴더의 잠금을 풀어 주세요.", "Unlock the folder containing this cut in Layers.")
            : bt("레이어에서 이 컷의 잠금을 풀어 주세요.", "Unlock this cut in Layers.")}
        </p>
      ) : pending ? (
        <p role="status">{bt("원고에 반영하는 중…", "Applying the split to your page…")}</p>
      ) : phase === "failed" ? (
        <p role="alert">{bt("선택한 컷을 확인하고 다시 시도해 주세요.", "Check the selected cut and try again.")}</p>
      ) : null}
      <div aria-busy={pending} inert={pending}>
        <KnifeControls
          frame={previewFrame}
          panelGutter={panelGutter}
          panelSplitRatio={panelSplitRatio}
          elements={elements}
          groups={groups}
          {...(locked || pending ? {} : { onCommitKnifeSplit: apply })}
        />
      </div>
    </div>
  );
}

function KnifePractice() {
  const bt = useBilingual("studio.expandedKnife");
  const frame = createSampleKnifeFrame();
  const [parts, setParts] = useState<PanelKnifeCommitResult["frames"] | null>(null);
  return (
    <div className="space-y-2">
      <p>{bt("예시 컷에서만 연습해요. 원고는 바뀌지 않아요.", "This is a sample cut. Your page won’t change.")}</p>
      {parts ? (
        <>
          <svg
            role="img"
            aria-label={bt("예시 컷을 둘로 나눈 모습", "Sample split into two cuts")}
            viewBox={`0 0 ${frame.width + 2 * frame.x} ${frame.height + 2 * frame.y}`}
            className="h-40 w-full rounded-lg border border-line bg-canvas fill-accent/10 stroke-accent"
            strokeWidth={frame.strokeWidth}
          >
            {parts.map((part) => part.points
              ? <polygon key={part.id} transform={`translate(${part.x} ${part.y})`} points={part.points.join(" ")} />
              : <rect key={part.id} x={part.x} y={part.y} width={part.width} height={part.height} />)}
          </svg>
          <button type="button" className={BUTTON} onClick={() => setParts(null)}>
            {bt("다시 연습하기", "Try again")}
          </button>
        </>
      ) : (
        <KnifeControls frame={frame} panelGutter={32} panelSplitRatio={50} onCommitKnifeSplit={(result) => setParts(result.frames)} />
      )}
    </div>
  );
}

function ChooseCut({ onCloseDrawer }: DrawerProps) {
  const bt = useBilingual("studio.expandedKnife");
  const [open, setOpen] = useState(false);
  const practiceId = useId();
  return (
    <div className="min-w-0 space-y-3 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <p className="font-semibold">{bt("나눌 컷을 먼저 선택하세요.", "Select a cut first.")}</p>
      {onCloseDrawer && (
        <button type="button" className={BUTTON} onClick={onCloseDrawer}>
          {bt("원고로 돌아가기", "Back to the canvas")}
        </button>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={practiceId}
        className={BUTTON}
        onClick={() => setOpen((value) => !value)}
      >
        {bt("예시 컷으로 연습하기", "Practice on a sample cut")}
        <ChevronDown aria-hidden="true" size={16} className={open ? "rotate-180" : undefined} />
      </button>
      <div id={practiceId} hidden={!open}>{open && <KnifePractice />}</div>
    </div>
  );
}

export function StudioExpandedKnife({ target, onCloseDrawer }: DrawerProps & { readonly target?: StudioExpandedKnifeTarget | undefined }) {
  return target
    ? <SelectedKnife key={target.frame.id} target={target} onCloseDrawer={onCloseDrawer} />
    : <ChooseCut onCloseDrawer={onCloseDrawer} />;
}
