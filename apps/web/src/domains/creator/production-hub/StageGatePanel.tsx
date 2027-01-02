/**
 * 단계 합의 게이트 패널.
 *
 * 서버 번들을 읽어 기획·콘티·스케치 합의 상태를 보여 주고, 리드 지정,
 * 라운드 제출, 판정 기록을 커맨드로 보낸다. 서버가 진실의 원천이며
 * revision이 어긋나면 번들을 다시 읽어 맞추고 그 사실을 알린다.
 * 조용히 덮지 않는다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  StageGateBundle,
  StageGateDecisionValue,
} from "@toonstudio/contracts/production-stage-gate";

import { AppApiError } from "@/platform/api-error";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { executeStageGateCommand, listStageGates } from "./production-api";
import {
  STAGE_GATE_DEFINITIONS,
  buildStageGateView,
  type StageGateStageId,
} from "./stage-consensus-gate-model";
import { mergeStageGateBundle } from "./stage-gate-sync";

export interface StageGatePanelMember {
  readonly userId: string;
  readonly name: string;
}

const DECISION_OPTIONS: readonly {
  readonly value: StageGateDecisionValue;
  readonly ko: string;
  readonly en: string;
}[] = [
  { value: "approve", ko: "합의", en: "Agree" },
  { value: "approve-with-conditions", ko: "조건부 합의", en: "Agree with conditions" },
  { value: "request-changes", ko: "수정 요청", en: "Request changes" },
  { value: "veto", ko: "거부", en: "Veto" },
  { value: "abstain", ko: "기권", en: "Abstain" },
];

const buttonClass =
  "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";
const inputClass =
  "min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-base text-fg";

interface StageGatePanelProps {
  readonly projectId: string;
  readonly episodeId: string;
  readonly members: readonly StageGatePanelMember[];
  readonly canEdit: boolean;
}

export function StageGatePanel(props: StageGatePanelProps) {
  return <EpisodeStageGatePanel key={JSON.stringify([props.projectId, props.episodeId])} {...props} />;
}

function EpisodeStageGatePanel(props: StageGatePanelProps) {
  const { projectId, episodeId, members, canEdit } = props;
  const bt = useBilingual("production.stageGate");
  const [bundle, setBundle] = useState<StageGateBundle | null>(null);
  const [fresh, setFresh] = useState(false);
  const loadSequence = useRef(0);
  const running = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyStage, setBusyStage] = useState<StageGateStageId | null>(null);
  const [leadChoice, setLeadChoice] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<
    Record<string, { value: StageGateDecisionValue; reason: string; conditions: string }>
  >({});

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setFresh(false);
    try {
      const next = await listStageGates(projectId, episodeId);
      if (sequence !== loadSequence.current) return false;
      if (next.projectId !== projectId || next.episodeId !== episodeId) throw new Error("stage_gate_scope_mismatch");
      setBundle(next);
      setFresh(true);
      setNotice(null);
      return true;
    } catch {
      if (sequence === loadSequence.current) setNotice(bt(
        "합의 게이트를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
        "Could not load the consensus gates. Try again shortly.",
      ));
      return false;
    }
  }, [bt, episodeId, projectId]);

  const invalidateLoad = useCallback(() => { ++loadSequence.current; }, []);
  useEffect(() => {
    void load();
    return invalidateLoad;
  }, [invalidateLoad, load]);

  const merged = useMemo(
    () => (bundle ? mergeStageGateBundle([], bundle) : null),
    [bundle],
  );

  const run = useCallback(
    async (
      stageId: StageGateStageId,
      expectedRevision: number,
      command: Parameters<typeof executeStageGateCommand>[4],
    ) => {
      if (running.current || !fresh) return;
      running.current = true;
      setBusyStage(stageId);
      setNotice(null);
      try {
        await executeStageGateCommand(projectId, episodeId, stageId, expectedRevision, command);
        if (!(await load())) setNotice(bt("변경은 접수됐지만 최신 상태를 확인하지 못했어요.", "Change accepted, but the latest state could not be verified."));
      } catch (error) {
        const refreshed = await load();
        if (error instanceof AppApiError && error.kind === "conflict" && refreshed) {
          setNotice(bt("다른 화면에서 먼저 바뀌어 최신 상태로 맞췄어요. 내용을 확인하고 다시 시도해 주세요.",
            "Another screen changed this first, so it was refreshed. Check and try again."));
        } else {
          setNotice(bt("변경 결과를 확인하지 못했어요. 상태를 확인하고 다시 시도해 주세요.",
            "Could not confirm the change. Check the state and try again."));
        }
      } finally {
        running.current = false;
        setBusyStage(null);
      }
    },
    [bt, episodeId, fresh, load, projectId],
  );

  if (!bundle || !merged) {
    return (
      <div className="space-y-2"><p className="text-sm text-fg-2">
        {notice ?? bt("합의 게이트 확인 중…", "Loading consensus gates…")}
      </p>{notice ? <button type="button" className={buttonClass} onClick={() => void load()}>{bt("다시 불러오기", "Reload")}</button> : null}</div>
    );
  }

  return (
    <section
      aria-label={bt("단계 합의 게이트", "Stage consensus gates")}
      className="space-y-3"
    >
      {notice ? (
        <p role="status" className="text-sm text-fg-2">
          {notice}
        </p>
      ) : null}
      {!fresh && notice && busyStage === null ? <button type="button" className={buttonClass} onClick={() => void load()}>{bt("다시 불러오기", "Reload")}</button> : null}
      {STAGE_GATE_DEFINITIONS.map((definition) => {
        const record = bundle.gates.find(
          (gate) => gate.stageId === definition.stageId,
        );
        const snapshot = merged.snapshots.find(
          (entry) => entry.gate.stageId === definition.stageId,
        );
        const view = snapshot ? buildStageGateView(snapshot.gate) : null;
        const revision = record?.revision ?? 0;
        const busy = busyStage !== null || !fresh;
        const draft = decision[definition.stageId] ?? {
          value: "approve" as StageGateDecisionValue,
          reason: "",
          conditions: "",
        };
        const reasonRequired =
          draft.value === "request-changes" || draft.value === "veto";
        const conditionsRequired = draft.value === "approve-with-conditions";
        const decisionInvalid =
          (reasonRequired && draft.reason.trim() === "") ||
          (conditionsRequired && draft.conditions.trim() === "");

        return (
          <article
            key={definition.stageId}
            className="space-y-2 rounded-xl border border-line bg-card p-3"
          >
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg">
                {bt(definition.label.ko, definition.label.en)}
              </h3>
              <span className="text-xs font-semibold text-fg-2">
                {view
                  ? bt(view.statusLabel.ko, view.statusLabel.en)
                  : bt("리드 미지정", "No lead assigned")}
                {view && view.currentRound > 0
                  ? ` · ${view.currentRound}${bt("라운드", " rounds")}`
                  : ""}
              </span>
            </header>
            <p className="text-sm text-fg-2">
              {bt(definition.checkFocus.ko, definition.checkFocus.en)}
            </p>
            {snapshot ? (
              <p className="text-sm text-fg-2">
                {bt("리드", "Lead")}: {snapshot.gate.leadReviewerName}
                {view && view.objectionCount > 0
                  ? ` · ${bt("참여자 반대", "Participant objections")} ${view.objectionCount}`
                  : ""}
              </p>
            ) : null}

            {canEdit ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`stage-gate-lead-${definition.stageId}`}>
                    {bt("리드 선택", "Choose lead")}
                  </label>
                  <select
                    id={`stage-gate-lead-${definition.stageId}`}
                    className="min-h-11 rounded-lg border border-line bg-panel px-3 text-base text-fg"
                    value={leadChoice[definition.stageId] ?? ""}
                    onChange={(event) =>
                      setLeadChoice((prev) => ({
                        ...prev,
                        [definition.stageId]: event.target.value,
                      }))
                    }
                  >
                    <option value="">{bt("리드 선택", "Choose lead")}</option>
                    {members.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy || !leadChoice[definition.stageId]}
                    onClick={() =>
                      void run(definition.stageId, revision, {
                        type: "assign-lead",
                        leadReviewerId: leadChoice[definition.stageId],
                      })
                    }
                  >
                    {bt("리드 지정", "Assign lead")}
                  </button>
                  {snapshot ? (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={() =>
                        void run(definition.stageId, revision, {
                          type: "submit-round",
                          revisionRef: null,
                        })
                      }
                    >
                      {bt("라운드 제출", "Submit round")}
                    </button>
                  ) : null}
                </div>

                {snapshot && view && view.currentRound > 0 ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={bt("판정", "Decision")}>
                      {DECISION_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={draft.value === option.value}
                          className={`${buttonClass} ${draft.value === option.value ? "border-accent font-bold" : ""}`}
                          onClick={() =>
                            setDecision((prev) => ({
                              ...prev,
                              [definition.stageId]: { ...draft, value: option.value },
                            }))
                          }
                        >
                          {bt(option.ko, option.en)}
                        </button>
                      ))}
                    </div>
                    <label className="block text-sm text-fg-2">
                      {bt("사유", "Reason")}
                      {reasonRequired ? ` (${bt("필수", "required")})` : ""}
                      <input
                        className={inputClass}
                        value={draft.reason}
                        onChange={(event) =>
                          setDecision((prev) => ({
                            ...prev,
                            [definition.stageId]: { ...draft, reason: event.target.value },
                          }))
                        }
                      />
                    </label>
                    {conditionsRequired ? (
                      <label className="block text-sm text-fg-2">
                        {bt("조건 (한 줄에 하나)", "Conditions (one per line)")} ({bt("필수", "required")})
                        <textarea
                          className={inputClass}
                          value={draft.conditions}
                          onChange={(event) =>
                            setDecision((prev) => ({
                              ...prev,
                              [definition.stageId]: {
                                ...draft,
                                conditions: event.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                    ) : null}
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy || decisionInvalid}
                      onClick={() =>
                        void run(definition.stageId, revision, {
                          type: "record-decision",
                          round: view.currentRound,
                          value: draft.value,
                          reason: draft.reason.trim(),
                          conditions: draft.conditions
                            .split("\n")
                            .map((line) => line.trim())
                            .filter(Boolean),
                          pinThreadIds: [],
                        })
                      }
                    >
                      {bt("판정 기록", "Record decision")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
