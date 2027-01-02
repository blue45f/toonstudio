import {
  DIVISION_SLICE_STATUSES,
  DIVISION_SLICE_TRANSITIONS,
  DIVISION_STAGE_CODES,
  type DivisionSliceStatus,
  type DivisionStageCode,
} from "@toonstudio/contracts/production-division";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchDivisionServerSlices,
  partitionDivisionServerSlices,
  transitionDivisionServerSlice,
  type DivisionPartitionInput,
  type DivisionServerSlice,
} from "./division-server-api";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const STAGE_LABELS: Readonly<Record<DivisionStageCode, readonly [string, string]>> = {
  script: ["글", "Script"],
  storyboard: ["콘티", "Storyboard"],
  bg3d: ["배경·3D", "Background · 3D"],
  line: ["선화", "Line"],
  flat: ["밑색", "Flat color"],
  shade: ["명암", "Shading"],
  fx: ["효과", "Effects"],
  lettering: ["식자", "Lettering"],
  qa_final: ["최종 검수", "Final QA"],
};

const STATUS_LABELS: Readonly<Record<DivisionSliceStatus, readonly [string, string]>> = {
  assigned: ["배정됨", "Assigned"],
  in_progress: ["작업 중", "In progress"],
  submitted: ["제출됨", "Submitted"],
  in_qa: ["검수 중", "In QA"],
  retake: ["리테이크", "Retake"],
  approved: ["승인됨", "Approved"],
  stitched: ["합본됨", "Stitched"],
};

const TRANSITION_LABELS: Readonly<Record<DivisionSliceStatus, readonly [string, string]>> = {
  assigned: ["배정으로", "Move to assigned"],
  in_progress: ["작업 시작", "Start work"],
  submitted: ["검수 제출", "Submit for QA"],
  in_qa: ["검수 시작", "Start QA"],
  retake: ["리테이크 요청", "Request retake"],
  approved: ["승인", "Approve"],
  stitched: ["합본", "Stitch"],
};

interface DivisionServerSlicesPanelProps {
  readonly projectId: string;
  readonly episodeId: string;
  /** 분할 폼 담당자 후보(계정 연결된 활성 참여자). */
  readonly assigneeOptions?: readonly { readonly userId: string; readonly name: string }[];
  readonly preset?: DivisionPartitionInput["preset"];
  /** 컷 계획 개수 등 총 컷 수 초기 제안값. 확정은 사용자가 입력한다. */
  readonly suggestedTotalCuts?: number;
}

/**
 * 서버에 저장된 실제 컷 슬라이스를 보여주고 상태 전이를 연결한다.
 * 아래 시뮬레이션 작업대와 달리 이 목록의 변경은 서버에 남는다.
 * 샘플 프로젝트는 서버 행이 없어 조회하지 않는다.
 */
export function DivisionServerSlicesPanel({
  projectId,
  episodeId,
  assigneeOptions = [],
  preset = "studio-9-role",
  suggestedTotalCuts,
}: DivisionServerSlicesPanelProps) {
  const bt = useBilingual("DivisionServerSlicesPanel");
  const isSample = projectId === "sample-project";
  const [slices, setSlices] = useState<readonly DivisionServerSlice[]>([]);
  const [loading, setLoading] = useState(!isSample);
  const [error, setError] = useState<string | null>(null);
  const [busySliceId, setBusySliceId] = useState<string | null>(null);
  const [partitionStage, setPartitionStage] = useState<DivisionStageCode>("line");
  const [totalCutsInput, setTotalCutsInput] = useState(
    suggestedTotalCuts && suggestedTotalCuts > 0 ? String(suggestedTotalCuts) : "",
  );
  const [cutsPerSliceInput, setCutsPerSliceInput] = useState("20");
  const [selectedAssignees, setSelectedAssignees] = useState<readonly string[]>([]);
  const [dueDateInput, setDueDateInput] = useState("");
  const [partitioning, setPartitioning] = useState(false);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    if (isSample) return;
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchDivisionServerSlices(projectId, episodeId);
      if (requestSequence.current === sequence) setSlices(rows);
    } catch {
      if (requestSequence.current === sequence) {
        setError(bt("서버 슬라이스를 불러오지 못했어요.", "Could not load server slices."));
      }
    } finally {
      if (requestSequence.current === sequence) setLoading(false);
    }
  }, [bt, episodeId, isSample, projectId]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [refresh]);

  const counts = useMemo(() => {
    const next = new Map<DivisionSliceStatus, number>();
    for (const slice of slices) next.set(slice.status, (next.get(slice.status) ?? 0) + 1);
    return next;
  }, [slices]);

  async function handleTransition(slice: DivisionServerSlice, toStatus: DivisionSliceStatus) {
    setBusySliceId(slice.id);
    setError(null);
    try {
      const updated = await transitionDivisionServerSlice(slice.id, toStatus);
      setSlices((current) =>
        current.map((row) => (row.id === updated.id ? updated : row)),
      );
    } catch {
      setError(
        bt(
          "상태를 바꾸지 못했어요. 권한이나 현재 상태를 확인하고 다시 불러와 주세요.",
          "Could not change the status. Check permission or the current status, then reload.",
        ),
      );
    } finally {
      setBusySliceId(null);
    }
  }

  const stageHasSlices = slices.some((slice) => slice.stageCode === partitionStage);
  const totalCuts = Number(totalCutsInput);
  const cutsPerSlice = Number(cutsPerSliceInput);
  const partitionReady =
    !stageHasSlices
    && Number.isSafeInteger(totalCuts) && totalCuts >= 1 && totalCuts <= 10_000
    && Number.isSafeInteger(cutsPerSlice) && cutsPerSlice >= 1 && cutsPerSlice <= 1_000
    && selectedAssignees.length > 0;

  async function handlePartition() {
    if (!partitionReady) return;
    setPartitioning(true);
    setError(null);
    try {
      const created = await partitionDivisionServerSlices(episodeId, {
        projectId,
        stageCode: partitionStage,
        totalCuts,
        cutsPerSlice,
        assigneeUserIds: selectedAssignees,
        preset,
        dueAt: dueDateInput ? new Date(`${dueDateInput}T23:59:59`).toISOString() : null,
      });
      setSlices((current) => [...current, ...created]);
    } catch {
      setError(
        bt(
          "분할하지 못했어요. PD·AD 권한이 있는지, 같은 공정 슬라이스와 겹치지 않는지 확인해 주세요.",
          "Could not partition. Check PD/AD permission and overlap with existing slices in this stage.",
        ),
      );
    } finally {
      setPartitioning(false);
    }
  }

  return (
    <section className="divos-card space-y-3" aria-label={bt("서버 컷 슬라이스", "Server cut slices")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
            {bt("서버 컷 슬라이스", "Server cut slices")}
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            {bt(
              "이 목록은 서버 저장값이에요. 상태 변경도 서버에 남아요.",
              "This list comes from the server. Status changes are saved there too.",
            )}
          </p>
        </div>
        {!isSample ? (
          <button
            type="button"
            className="divos-action-btn"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {bt("다시 불러오기", "Reload")}
          </button>
        ) : null}
      </div>

      {isSample ? (
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {bt(
            "샘플 프로젝트에는 서버 슬라이스가 없어요. 실제 프로젝트에서 조회해요.",
            "The sample project has no server slices. Open a real project to load them.",
          )}
        </p>
      ) : null}
      {loading ? (
        <p role="status" className="text-xs text-fg-2">
          {bt("서버 슬라이스를 불러오는 중이에요…", "Loading server slices…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-fg [word-break:keep-all]">
          {error}
        </p>
      ) : null}
      {!isSample && !loading && !error && slices.length === 0 ? (
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {bt(
            "아직 서버에 분할된 슬라이스가 없어요.",
            "No slices have been partitioned on the server yet.",
          )}
        </p>
      ) : null}

      {!isSample && !loading ? (
        <form
          className="space-y-2 rounded-xl border border-line bg-canvas px-3 py-3"
          aria-label={bt("서버 슬라이스 분할", "Partition server slices")}
          onSubmit={(event) => {
            event.preventDefault();
            void handlePartition();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-fg-2">
              {bt("공정", "Stage")}
              <select
                className="mt-1 block min-h-11 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
                value={partitionStage}
                onChange={(event) => setPartitionStage(event.target.value as DivisionStageCode)}
              >
                {DIVISION_STAGE_CODES.map((stage) => (
                  <option key={stage} value={stage}>
                    {bt(...STAGE_LABELS[stage])}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-fg-2">
              {bt("총 컷 수", "Total cuts")}
              <input
                className="mt-1 block min-h-11 w-28 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
                inputMode="numeric"
                value={totalCutsInput}
                onChange={(event) => setTotalCutsInput(event.target.value)}
              />
            </label>
            <label className="text-xs text-fg-2">
              {bt("슬라이스당 컷 수", "Cuts per slice")}
              <input
                className="mt-1 block min-h-11 w-28 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
                inputMode="numeric"
                value={cutsPerSliceInput}
                onChange={(event) => setCutsPerSliceInput(event.target.value)}
              />
            </label>
            <label className="text-xs text-fg-2">
              {bt("마감일(선택)", "Due date (optional)")}
              <input
                type="date"
                className="mt-1 block min-h-11 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
                value={dueDateInput}
                onChange={(event) => setDueDateInput(event.target.value)}
              />
            </label>
          </div>
          <fieldset>
            <legend className="text-xs text-fg-2">
              {bt("담당자 (필수, 순서대로 배정돼요)", "Assignees (required, assigned in order)")}
            </legend>
            {assigneeOptions.length === 0 ? (
              <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
                {bt(
                  "계정이 연결된 참여자가 없어 담당자를 고를 수 없어요. 담당자 없이 분할하면 QA 승인 적립이 생략돼요.",
                  "No account-linked participants to assign. Partitioning without assignees skips QA accrual.",
                )}
              </p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {assigneeOptions.map((option) => {
                  const selected = selectedAssignees.includes(option.userId);
                  return (
                    <button
                      key={option.userId}
                      type="button"
                      className="divos-action-btn"
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedAssignees((current) =>
                          selected
                            ? current.filter((userId) => userId !== option.userId)
                            : [...current, option.userId],
                        )
                      }
                    >
                      {option.name}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
          {stageHasSlices ? (
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {bt(
                "이 공정에는 이미 서버 슬라이스가 있어요. 교체 분할은 여기서 하지 않아요.",
                "This stage already has server slices. Replacement partitioning is not offered here.",
              )}
            </p>
          ) : null}
          <button type="submit" className="divos-action-btn" disabled={!partitionReady || partitioning}>
            {partitioning ? bt("분할 중…", "Partitioning…") : bt("서버에 분할하기", "Partition on server")}
          </button>
        </form>
      ) : null}

      {slices.length > 0 ? (
        <>
          <div className="flex flex-wrap gap-1.5" aria-label={bt("상태별 개수", "Counts by status")}>
            {DIVISION_SLICE_STATUSES.filter((status) => counts.has(status)).map((status) => (
              <span key={status} className="divos-pill">
                {bt(...STATUS_LABELS[status])} {counts.get(status)}
              </span>
            ))}
          </div>
          <ul className="space-y-2">
            {slices.map((slice) => {
              const transitions = DIVISION_SLICE_TRANSITIONS[slice.status].filter(
                (status) => status !== "stitched",
              );
              return (
                <li
                  key={slice.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2"
                >
                  <div className="min-w-0 text-xs text-fg">
                    <span className="font-bold">{bt(...STAGE_LABELS[slice.stageCode])}</span>
                    <span className="divos-num">
                      {formatI18nTemplate(
                        bt(" · {v0}–{v1}컷 · ", " · cuts {v0}–{v1} · "),
                        { v0: slice.cutStart, v1: slice.cutEnd },
                      )}
                    </span>
                    <span>{bt(...STATUS_LABELS[slice.status])}</span>
                    <span className="text-fg-2">
                      {slice.assigneeUserId
                        ? bt(" · 담당자 지정됨", " · Assignee set")
                        : bt(" · 담당자 없음", " · No assignee")}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {transitions.map((status) => (
                      <button
                        key={status}
                        type="button"
                        className="divos-action-btn"
                        disabled={busySliceId !== null}
                        aria-label={formatI18nTemplate(
                          bt("{v0} {v1}–{v2}컷 {v3}", "{v3}: {v0} cuts {v1}–{v2}"),
                          {
                            v0: bt(...STAGE_LABELS[slice.stageCode]),
                            v1: slice.cutStart,
                            v2: slice.cutEnd,
                            v3: bt(...TRANSITION_LABELS[status]),
                          },
                        )}
                        onClick={() => void handleTransition(slice, status)}
                      >
                        {busySliceId === slice.id
                          ? bt("바꾸는 중…", "Updating…")
                          : bt(...TRANSITION_LABELS[status])}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
