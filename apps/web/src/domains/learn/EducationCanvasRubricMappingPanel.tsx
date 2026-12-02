import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  deleteEducationCanvasRubricMapping,
  fetchEducationCanvasRubricMappings,
  setEducationCanvasRubricMappings,
  type EducationCanvasRubricMapping,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { FIVE_AXIS_RUBRIC_SPECS } from "./classroom-critique-rubric";

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

interface AxisDraft {
  criterionId: string;
  pointsPossible: string;
}

function emptyDrafts(): Record<string, AxisDraft> {
  return Object.fromEntries(
    FIVE_AXIS_RUBRIC_SPECS.map((spec) => [
      spec.id,
      { criterionId: "", pointsPossible: "5" },
    ]),
  );
}

/**
 * 기관의 Canvas 과제별 루브릭 기준 매핑 관리 패널.
 *
 * ToonStudio 5축 루브릭 축마다 Canvas 루브릭 기준(criterion) ID와
 * 기준 만점을 연결한다. 매핑이 있으면 피드백 전송 때 코멘트와 함께
 * rubric_assessment를 같은 Canvas API 호출로 보내고, 매핑이 없으면
 * 코멘트만 보낸다. 기준 만점이 5면 5점 만점 채점이 그대로 가고,
 * 만점이 다르면 점수를 비율로 환산한다(예: 4/5점 → 만점 10 기준 8점).
 */
export function EducationCanvasRubricMappingPanel({
  institutionId,
}: {
  readonly institutionId: string;
}) {
  const bt = useBilingual("EducationCanvasRubricMappingPanel");
  const [canvasCourseId, setCanvasCourseId] = useState("");
  const [canvasAssignmentId, setCanvasAssignmentId] = useState("");
  const [loadedIds, setLoadedIds] = useState<{
    courseId: string;
    assignmentId: string;
  } | null>(null);
  const [mappings, setMappings] = useState<
    readonly EducationCanvasRubricMapping[]
  >([]);
  const [drafts, setDrafts] = useState<Record<string, AxisDraft>>(emptyDrafts);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMappings = useCallback(
    async (courseId: string, assignmentId: string) => {
      setError(null);
      setBusy(true);
      try {
        const { mappings: found } =
          await fetchEducationCanvasRubricMappings(
            institutionId,
            courseId,
            assignmentId,
          );
        setMappings(found);
        setLoadedIds({ courseId, assignmentId });
        const next = emptyDrafts();
        for (const row of found) {
          next[row.axis] = {
            criterionId: row.criterionId,
            pointsPossible: String(row.pointsPossible),
          };
        }
        setDrafts(next);
      } catch (cause) {
        setError(
          errorMessage(
            cause,
            bt(
              "Canvas 루브릭 매핑을 불러오지 못했어요.",
              "Could not load the Canvas rubric mappings.",
            ),
          ),
        );
      } finally {
        setBusy(false);
      }
    },
    [bt, institutionId],
  );

  useEffect(() => {
    setMappings([]);
    setLoadedIds(null);
    setDrafts(emptyDrafts());
  }, [institutionId]);

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    void loadMappings(canvasCourseId.trim(), canvasAssignmentId.trim());
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loadedIds) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const input = FIVE_AXIS_RUBRIC_SPECS.map((spec) => {
        const draft = drafts[spec.id] ?? {
          criterionId: "",
          pointsPossible: "5",
        };
        const pointsPossible = Number(draft.pointsPossible);
        return {
          axis: spec.id,
          criterionId: draft.criterionId.trim(),
          pointsPossible: Number.isFinite(pointsPossible)
            ? pointsPossible
            : 5,
        };
      });
      const { mappings: saved } = await setEducationCanvasRubricMappings(
        institutionId,
        {
          canvasCourseId: loadedIds.courseId,
          canvasAssignmentId: loadedIds.assignmentId,
          mappings: input,
        },
      );
      setMappings(saved);
      setMessage(
        bt(
          "Canvas 루브릭 매핑을 저장했어요.",
          "Saved the Canvas rubric mappings.",
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "Canvas 루브릭 매핑을 저장하지 못했어요.",
            "Could not save the Canvas rubric mappings.",
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(mappingId: string) {
    if (!loadedIds) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await deleteEducationCanvasRubricMapping(institutionId, mappingId);
      await loadMappings(loadedIds.courseId, loadedIds.assignmentId);
      setMessage(
        bt(
          "Canvas 루브릭 매핑을 지웠어요.",
          "Deleted the Canvas rubric mapping.",
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "Canvas 루브릭 매핑을 지우지 못했어요.",
            "Could not delete the Canvas rubric mapping.",
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="academy-education-canvas-rubric">
      <h4>{bt("Canvas 루브릭 기준 매핑", "Canvas rubric mappings")}</h4>
      <p>
        {bt(
          "Canvas 루브릭 기준 ID를 연결하면 채점 점수가 Canvas 루브릭 평가(rubric_assessment)로 함께 전송돼요. 매핑이 없는 축은 코멘트로만 전송돼요.",
          "Link Canvas rubric criterion IDs to send rubric scores as a Canvas rubric_assessment together with the comment. Axes without a mapping are sent as a comment only.",
        )}
      </p>

      <form onSubmit={handleLookup}>
        <label htmlFor="academy-education-canvas-rubric-course">
          {bt("Canvas 과정 식별자", "Canvas course ID")}
          <input
            id="academy-education-canvas-rubric-course"
            inputMode="numeric"
            value={canvasCourseId}
            onChange={(event) => setCanvasCourseId(event.target.value)}
          />
        </label>
        <label htmlFor="academy-education-canvas-rubric-assignment">
          {bt("Canvas 과제 식별자", "Canvas assignment ID")}
          <input
            id="academy-education-canvas-rubric-assignment"
            inputMode="numeric"
            value={canvasAssignmentId}
            onChange={(event) => setCanvasAssignmentId(event.target.value)}
          />
        </label>
        <button
          className={buttonClass({ variant: "outline" })}
          type="submit"
          disabled={busy || !canvasCourseId.trim() || !canvasAssignmentId.trim()}
        >
          {bt("매핑 불러오기", "Load mappings")}
        </button>
      </form>

      {loadedIds && (
        <form onSubmit={handleSave}>
          <ul>
            {FIVE_AXIS_RUBRIC_SPECS.map((spec) => {
              const draft = drafts[spec.id] ?? {
                criterionId: "",
                pointsPossible: "5",
              };
              const saved = mappings.find((row) => row.axis === spec.id);
              return (
                <li key={spec.id}>
                  <label
                    htmlFor={`academy-education-canvas-rubric-${spec.id}-criterion`}
                  >
                    {bt(spec.labelKo, spec.labelEn)}{" "}
                    {bt("기준 식별자", "Criterion ID")}
                    <input
                      id={`academy-education-canvas-rubric-${spec.id}-criterion`}
                      value={draft.criterionId}
                      onChange={(event) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [spec.id]: {
                            ...draft,
                            criterionId: event.target.value,
                          },
                        }))
                      }
                    />
                  </label>
                  <label
                    htmlFor={`academy-education-canvas-rubric-${spec.id}-points`}
                  >
                    {bt(spec.labelKo, spec.labelEn)}{" "}
                    {bt("기준 만점", "Points possible")}
                    <input
                      id={`academy-education-canvas-rubric-${spec.id}-points`}
                      inputMode="decimal"
                      value={draft.pointsPossible}
                      onChange={(event) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [spec.id]: {
                            ...draft,
                            pointsPossible: event.target.value,
                          },
                        }))
                      }
                    />
                  </label>
                  {saved && (
                    <button
                      className={buttonClass({ variant: "ghost" })}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(saved.id)}
                    >
                      {bt("매핑 지우기", "Delete mapping")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <button
            className={buttonClass({ variant: "solid" })}
            type="submit"
            disabled={busy}
          >
            {bt("매핑 저장", "Save mappings")}
          </button>
        </form>
      )}

      {error && <p role="alert">{error}</p>}
      {message && <p>{message}</p>}
    </section>
  );
}
