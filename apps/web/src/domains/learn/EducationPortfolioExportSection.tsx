import { CheckSquare, Download, FolderArchive, GraduationCap } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  downloadEducationPortfolioExport,
  fetchEducationPortfolioExports,
  requestEducationPortfolioExport,
  saveEducationPortfolioFile,
  type EducationPortfolioExport,
  type EducationPortfolioExportKind,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * 포트폴리오 서버 내보내기 섹션.
 *
 * 제출물·피드백·성적을 서버에서 ZIP으로 묶는다. 요청하면 pending 작업이
 * 만들어지고 3초마다 상태를 다시 확인한다. 준비되면 24시간 안에
 * 내려받을 수 있고, 기한이 지나면 만료된다.
 * 학생은 자기 포트폴리오만 요청할 수 있고, 반 전체 내보내기는 강사·기관
 * 소유자만 요청할 수 있다. 권한은 서버가 최종적으로 가린다.
 */
export function EducationPortfolioExportSection({
  classId,
  isStudent,
}: {
  readonly classId: string;
  readonly isStudent: boolean;
}) {
  const bt = useBilingual("EducationPortfolioExportSection");
  const [exports, setExports] = useState<readonly EducationPortfolioExport[]>(
    [],
  );
  const [exportKind, setExportKind] =
    useState<EducationPortfolioExportKind>("personal");
  const [exportFromWeek, setExportFromWeek] = useState("");
  const [exportToWeek, setExportToWeek] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshExports = useCallback(async () => {
    try {
      const list = await fetchEducationPortfolioExports(classId);
      setExports(list.items);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "내보내기 목록을 불러오지 못했어요.",
            "Could not load portfolio exports.",
          ),
        ),
      );
    }
  }, [bt, classId]);

  useEffect(() => {
    setLoading(true);
    void refreshExports().finally(() => setLoading(false));
  }, [refreshExports]);

  const hasPendingExport = exports.some((job) => job.status === "pending");

  useEffect(() => {
    if (!hasPendingExport) return undefined;
    const timer = setInterval(() => {
      void refreshExports();
    }, 3_000);
    return () => clearInterval(timer);
  }, [hasPendingExport, refreshExports]);

  function portfolioStatusLabel(
    status: EducationPortfolioExport["status"],
  ): string {
    if (status === "pending") return bt("만드는 중", "Building");
    if (status === "ready") return bt("준비됨", "Ready");
    if (status === "failed") return bt("실패", "Failed");
    return bt("기한 만료", "Expired");
  }

  async function handleRequestExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const fromWeek = exportFromWeek === "" ? undefined : Number(exportFromWeek);
    const toWeek = exportToWeek === "" ? undefined : Number(exportToWeek);
    if (
      (fromWeek !== undefined && (fromWeek < 1 || fromWeek > 24)) ||
      (toWeek !== undefined && (toWeek < 1 || toWeek > 24))
    ) {
      setError(
        bt(
          "주차는 1–24주 사이로 입력해 주세요.",
          "Weeks must be between 1 and 24.",
        ),
      );
      return;
    }
    if (fromWeek !== undefined && toWeek !== undefined && fromWeek > toWeek) {
      setError(
        bt(
          "시작 주차가 끝 주차보다 늦어요.",
          "The start week is after the end week.",
        ),
      );
      return;
    }
    setBusyId("portfolio-export");
    try {
      const { export: job } = await requestEducationPortfolioExport(classId, {
        kind: isStudent ? "personal" : exportKind,
        fromWeek,
        toWeek,
      });
      setExports((current) => [job, ...current]);
      setMessage(
        bt(
          "포트폴리오를 만드는 중이에요. 완료되면 내려받을 수 있어요.",
          "Building the portfolio. You can download it when it is ready.",
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "포트폴리오 내보내기를 요청하지 못했어요.",
            "Could not request the portfolio export.",
          ),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownloadExport(job: EducationPortfolioExport) {
    setError(null);
    setMessage(null);
    setBusyId(job.id);
    try {
      const { fileName, blob } = await downloadEducationPortfolioExport(job.id);
      saveEducationPortfolioFile(fileName, blob);
      setMessage(
        bt("포트폴리오 ZIP을 내려받았어요.", "Downloaded the portfolio ZIP."),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "포트폴리오를 내려받지 못했어요.",
            "Could not download the portfolio.",
          ),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="academy-education-plan-sync">
      <h4 className="inline-flex items-center gap-2">
        <FolderArchive size={16} className="text-accent" aria-hidden="true" />
        <span>{bt("포트폴리오 서버 내보내기", "Portfolio server export")}</span>
      </h4>
      <p className="learn-small">
        {bt(
          "제출물·피드백·성적을 서버에서 ZIP으로 묶어요. 만드는 데 잠시 걸리고, 준비되면 24시간 안에 내려받을 수 있어요.",
          "The server bundles submissions, feedback, and grades into a ZIP. It takes a moment to build, and you can download it within 24 hours once ready.",
        )}
      </p>
      <ol className="my-2.5 grid gap-2 sm:grid-cols-3">
        {[
          { icon: CheckSquare, label: bt("1. 범위·주차 선택", "1. Pick scope & weeks") },
          { icon: FolderArchive, label: bt("2. 서버 ZIP 패키징", "2. Server ZIP bundle") },
          { icon: GraduationCap, label: bt("3. 24시간 내 수령", "3. Download in 24h") },
        ].map(({ icon: StepIcon, label }) => (
          <li key={label} className="flex items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <StepIcon size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{label}</span>
          </li>
        ))}
      </ol>
      {error && (
        <p className="learn-caution" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="learn-small" role="status">
          {message}
        </p>
      )}
      <form className="academy-assignment-form" onSubmit={handleRequestExport}>
        <div className="academy-assignment-row">
          <label htmlFor="academy-education-export-kind">
            {bt("내보내기 범위", "Export scope")}
            <select
              id="academy-education-export-kind"
              value={exportKind}
              onChange={(event) =>
                setExportKind(
                  event.currentTarget.value as EducationPortfolioExportKind,
                )
              }
            >
              <option value="personal">
                {bt("내 포트폴리오", "My portfolio")}
              </option>
              {!isStudent && (
                <option value="class">{bt("반 전체", "Whole class")}</option>
              )}
            </select>
          </label>
          <label htmlFor="academy-education-export-from-week">
            {bt("시작 주차", "Start week")}
            <input
              id="academy-education-export-from-week"
              type="number"
              min={1}
              max={24}
              value={exportFromWeek}
              placeholder={bt("전체", "All")}
              onChange={(event) => setExportFromWeek(event.currentTarget.value)}
            />
          </label>
          <label htmlFor="academy-education-export-to-week">
            {bt("끝 주차", "End week")}
            <input
              id="academy-education-export-to-week"
              type="number"
              min={1}
              max={24}
              value={exportToWeek}
              placeholder={bt("전체", "All")}
              onChange={(event) => setExportToWeek(event.currentTarget.value)}
            />
          </label>
        </div>
        <button
          type="submit"
          className={buttonClass({ variant: "solid" })}
          disabled={busyId === "portfolio-export"}
        >
          {bt("포트폴리오 내보내기 요청", "Request portfolio export")}
        </button>
      </form>

      {loading && (
        <p className="learn-small" role="status">
          {bt("불러오는 중…", "Loading…")}
        </p>
      )}
      {exports.length === 0 && !loading && (
        <p className="learn-small">
          {bt("아직 내보낸 포트폴리오가 없어요.", "No portfolio exports yet.")}
        </p>
      )}
      <ul className="academy-education-submission-list">
        {exports.map((job) => (
          <li key={job.id} className="academy-assignment-card">
            <div>
              <span>
                {job.kind === "class"
                  ? bt("반 전체", "Whole class")
                  : bt("내 포트폴리오", "My portfolio")}
                {" · "}
                {portfolioStatusLabel(job.status)}
                {` · ${job.createdAt.slice(0, 10)}`}
                {job.status === "ready" && job.expiresAt
                  ? ` · ${bt("다운로드 기한", "Download until")} ${job.expiresAt.slice(0, 10)}`
                  : ""}
                {job.status === "failed" && job.error ? ` · ${job.error}` : ""}
              </span>
              <span className="academy-assignment-top-actions">
                {job.status === "ready" && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5"
                    disabled={busyId === job.id}
                    onClick={() => void handleDownloadExport(job)}
                  >
                    <Download size={14} aria-hidden="true" />
                    {bt("ZIP 내려받기", "Download ZIP")}
                  </button>
                )}
                {job.status === "pending" && (
                  <span role="status">{bt("만드는 중…", "Building…")}</span>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
