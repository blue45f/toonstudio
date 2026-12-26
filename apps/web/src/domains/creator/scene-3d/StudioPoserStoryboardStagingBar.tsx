/**
 * StudioPoserStoryboardStagingBar.tsx
 *
 * `StudioPoserPage` 내부에 마운트되는 접이식 5-Lens 콘티 연동 바.
 * `loadFreshIdeasBridgeEnvelope()` + `subscribeFreshIdeasBridgeSync`를 통해
 * 유입된 `FreshIdeasThreeCutStoryboardPacket`을 읽고 선택한 컷의 렌즈·솔버·포즈·등신비를
 * `externalCameraRequest`, `externalSolverRequest`, `applyBodyRef`에 원클릭 적용·되돌리기(Undo)한다.
 */
import { Clapperboard, RotateCcw } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { subscribeFreshIdeasBridgeSync } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import {
  loadInboundStoryboardPacketForPoser,
  mapStoryboardCutToPoserStaging,
  type PoserStoryboardCutStagingPlan,
} from "./studio-poser-5lens-staging-bridge";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface PoserStagingUndoSnapshot {
  readonly restore: () => Promise<boolean>;
}

export interface StudioPoserStoryboardStagingBarProps {
  readonly isKo: boolean;
  readonly onCaptureSnapshot: () => PoserStagingUndoSnapshot | null;
  readonly onApplyStaging: (plan: PoserStoryboardCutStagingPlan) => Promise<boolean> | boolean;
}

export function StudioPoserStoryboardStagingBar({
  isKo,
  onCaptureSnapshot,
  onApplyStaging,
}: StudioPoserStoryboardStagingBarProps) {
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const contentId = useId();
  const [expanded, setExpanded] = useState<boolean>(true);
  const [packet, setPacket] = useState<FreshIdeasThreeCutStoryboardPacket | null>(() =>
    loadInboundStoryboardPacketForPoser(),
  );
  const [selectedCutIndex, setSelectedCutIndex] = useState<number>(0);
  const [undoSnapshot, setUndoSnapshot] = useState<PoserStagingUndoSnapshot | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [applying, setApplying] = useState<boolean>(false);

  useEffect(() => {
    const syncInbound = () => {
      const nextPacket = loadInboundStoryboardPacketForPoser();
      setPacket(nextPacket);
      setSelectedCutIndex((prev) =>
        nextPacket && prev < nextPacket.cuts.length ? prev : 0,
      );
    };
    syncInbound();
    return subscribeFreshIdeasBridgeSync(syncInbound);
  }, []);

  const stagingPlan = useMemo(
    () => (packet ? mapStoryboardCutToPoserStaging(packet, selectedCutIndex) : null),
    [packet, selectedCutIndex],
  );

  const handleApplyCut = async () => {
    if (!stagingPlan || applying) return;
    setApplying(true);
    try {
      const before = onCaptureSnapshot();
      if (!before) {
        setStatusMessage(pickLang(
          "편집할 인형과 카메라가 준비된 뒤 다시 시도해 주세요.",
          "Try again when the mannequin and camera are ready to edit.",
        ));
        return;
      }
      // 다른 컷을 이어서 미리 보거나 저장이 실패해도 첫 적용 직전의 원본을 보관한다.
      setUndoSnapshot(undoSnapshot ?? before);
      const applied = await onApplyStaging(stagingPlan);
      setStatusMessage(applied
        ? pickLang(`적용 완료: ${stagingPlan.summaryKo}`, `Applied: ${stagingPlan.summaryEn}`)
        : pickLang("포저 상태를 저장하지 못했어요. 다시 시도하거나 되돌려 주세요.", "Could not save the pose. Retry or undo."));
    } catch {
      setStatusMessage(pickLang("콘티 컷을 적용하지 못했어요. 다시 시도해 주세요.", "Could not apply the cut. Try again."));
    } finally {
      setApplying(false);
    }
  };

  const handleUndo = async () => {
    if (!undoSnapshot || applying) return;
    setApplying(true);
    try {
      const restored = await undoSnapshot.restore();
      if (!restored) {
        setStatusMessage(pickLang(
          "이전 상태를 복원해 저장하지 못했어요. 포저 상태를 확인하고 다시 시도해 주세요.",
          "Could not restore and save the previous pose. Check the poser and retry.",
        ));
        return;
      }
      setUndoSnapshot(null);
      setStatusMessage(pickLang(
        "콘티 적용 전의 체형·포즈·손·카메라를 복원했어요.",
        "Restored the body, pose, hands, and camera from before staging.",
      ));
    } catch {
      setStatusMessage(pickLang("복원을 마치지 못했어요. 다시 시도해 주세요.", "Restore did not finish. Please retry."));
    } finally {
      setApplying(false);
    }
  };

  return (
    <section
      data-testid="studio-poser-5lens-staging-details"
      className="rounded-xl border border-line bg-card text-xs text-fg [word-break:keep-all]"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        data-testid="studio-poser-5lens-staging-summary"
        onClick={() => setExpanded((prev) => !prev)}
        className={`flex min-h-11 w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${MOTION_PRESS}`}
      >
        <span className="inline-flex items-center gap-2">
          <Clapperboard size={15} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span>
            {pickLang("5-Lens 콘티 컷 포즈·카메라 연동", "5-Lens Storyboard Cut Pose & Camera Sync")}
          </span>
        </span>
        <span className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
          {packet
            ? pickLang(
                `유입 ${packet.cuts.length}컷 · ${packet.lensIndexTag}`,
                `${packet.cuts.length} cuts ready · ${packet.lensIndexTag}`,
              )
            : pickLang("유입 패킷 대기", "Waiting for packet")}
        </span>
      </button>

      <div
        id={contentId}
        hidden={!expanded}
        className="flex flex-col gap-2.5 border-t border-line p-3 overscroll-contain"
      >
        {packet && stagingPlan ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="studio-poser-5lens-packet-title"
                className="font-semibold text-fg"
              >
                {packet.sourceTitleKo}
              </span>
              <div
                role="group"
                aria-label={pickLang("연동할 콘티 컷 선택", "Select storyboard cut")}
                className="flex flex-wrap items-center gap-1.5"
              >
                {packet.cuts.map((cut, index) => {
                  const selected = index === stagingPlan.cutIndex;
                  return (
                    <button
                      key={cut.cutNumber}
                      type="button"
                      data-testid={`studio-poser-5lens-cut-${cut.cutNumber}`}
                      aria-pressed={selected}
                      onClick={() => setSelectedCutIndex(index)}
                      className={`min-h-11 min-w-11 rounded-lg border px-2.5 py-1 text-xs tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        selected
                          ? "border-accent bg-accent-soft font-semibold text-accent"
                          : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
                      } ${MOTION_PRESS}`}
                    >
                      {pickLang(
                        `${cut.cutNumber}컷 · ${cut.cameraShotCode}`,
                        `Cut ${cut.cutNumber} · ${cut.cameraShotCode}`,
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <p
              data-testid="studio-poser-5lens-plan-readout"
              className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs tabular-nums text-fg-2"
            >
              {isKo ? stagingPlan.summaryKo : stagingPlan.summaryEn}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={applying}
                  data-testid="studio-poser-5lens-apply-btn"
                  onClick={() => void handleApplyCut()}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
                >
                  <Clapperboard size={14} strokeWidth={1.75} aria-hidden />
                  <span>
                    {pickLang("선택 컷 포즈·카메라 적용", "Apply Cut Pose & Camera")}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!undoSnapshot || applying}
                  data-testid="studio-poser-5lens-undo-btn"
                  onClick={() => void handleUndo()}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
                >
                  <RotateCcw size={14} strokeWidth={1.75} aria-hidden />
                  <span>
                    {pickLang("이전 포즈·카메라 되돌리기 (Undo)", "Undo Pose & Camera")}
                  </span>
                </button>
              </div>

              {statusMessage ? (
                <p
                  role="status"
                  data-testid="studio-poser-5lens-status"
                  className="text-xs text-fg-2"
                >
                  {statusMessage}
                </p>
              ) : null}
            </div>
          </>
        ) : (
          <p
            data-testid="studio-poser-5lens-empty"
            className="text-xs text-fg-3"
          >
            {pickLang(
              "5-Lens 워크벤치에서 3·4컷 콘티 패킷을 생성하면 여기에서 컷별 렌즈(18/35/85mm)·솔버·포즈를 바로 적용할 수 있어요.",
              "Generate a 3- or 4-cut storyboard packet in the 5-Lens workbench to sync cut lenses (18/35/85mm), solvers, and poses here.",
            )}
          </p>
        )}
      </div>
    </section>
  );
}
