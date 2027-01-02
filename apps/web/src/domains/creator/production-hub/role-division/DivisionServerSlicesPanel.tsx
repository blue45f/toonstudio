import {
  DIVISION_SLICE_STATUSES,
  DIVISION_SLICE_TRANSITIONS,
  type DivisionSliceStatus,
  type DivisionStageCode,
} from "@toonstudio/contracts/production-division";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchDivisionServerSlices,
  transitionDivisionServerSlice,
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
}

/**
 * 서버에 저장된 실제 컷 슬라이스를 보여주고 상태 전이를 연결한다.
 * 아래 시뮬레이션 작업대와 달리 이 목록의 변경은 서버에 남는다.
 * 샘플 프로젝트는 서버 행이 없어 조회하지 않는다.
 */
export function DivisionServerSlicesPanel({
  projectId,
  episodeId,
}: DivisionServerSlicesPanelProps) {
  const bt = useBilingual("DivisionServerSlicesPanel");
  const isSample = projectId === "sample-project";
  const [slices, setSlices] = useState<readonly DivisionServerSlice[]>([]);
  const [loading, setLoading] = useState(!isSample);
  const [error, setError] = useState<string | null>(null);
  const [busySliceId, setBusySliceId] = useState<string | null>(null);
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
