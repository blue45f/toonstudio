import type { DivisionStageCode } from "@toonstudio/contracts/production-division";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  fetchDivisionBinaryLocks,
  fetchDivisionPipelineMatrix,
  fetchDivisionRoyaltyLedger,
  type DivisionPipelineCellStatus,
  type DivisionBinaryLock,
  type DivisionPipelineMatrix,
  type DivisionRoyaltyLedger,
} from "./division-server-api";

import { ResponsiveTable } from "@/shared/components/ResponsiveTable";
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

const CELL_STATUS_LABELS: Readonly<Record<DivisionPipelineCellStatus, readonly [string, string]>> = {
  not_started: ["시작 전", "Not started"],
  in_progress: ["작업 중", "In progress"],
  retake: ["리테이크", "Retake"],
  blocked: ["마감 지남", "Overdue"],
  approved: ["승인됨", "Approved"],
  stitched: ["합본됨", "Stitched"],
};

interface DivisionServerInsightsPanelProps {
  readonly projectId: string;
  readonly episodeIds: readonly string[];
  /** 계정 사용자 ID → 표시 이름. 없으면 담당자 지정 여부만 보여준다. */
  readonly partyNamesByUserId: ReadonlyMap<string, string>;
}

/**
 * 서버 파이프라인 매트릭스와 정산 원장을 읽기 전용으로 보여준다.
 * 아래 시뮬레이션 표와 달리 서버 저장값이며, 샘플 프로젝트는 조회하지 않는다.
 * 원장 금액은 입력한 총매출·플랫폼 수수료율로 서버가 계산한 값이다.
 */
export function DivisionServerInsightsPanel({
  projectId,
  episodeIds,
  partyNamesByUserId,
}: DivisionServerInsightsPanelProps) {
  const bt = useBilingual("DivisionServerInsightsPanel");
  const isSample = projectId === "sample-project";
  const [matrix, setMatrix] = useState<DivisionPipelineMatrix | null>(null);
  const [ledger, setLedger] = useState<DivisionRoyaltyLedger | null>(null);
  const [locks, setLocks] = useState<readonly DivisionBinaryLock[]>([]);
  const [loading, setLoading] = useState(!isSample);
  const [error, setError] = useState<string | null>(null);
  const [grossRevenueInput, setGrossRevenueInput] = useState("0");
  const [platformFeePercentInput, setPlatformFeePercentInput] = useState("35");
  const requestSequence = useRef(0);
  const episodeIdsKey = episodeIds.join(",");

  const refresh = useCallback(async () => {
    if (isSample) return;
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    const grossRevenueKrw = Number(grossRevenueInput.replaceAll(",", ""));
    const platformFeePercent = Number(platformFeePercentInput);
    try {
      const [nextMatrix, nextLedger, nextLocks] = await Promise.all([
        fetchDivisionPipelineMatrix(projectId, episodeIdsKey ? episodeIdsKey.split(",") : []),
        fetchDivisionRoyaltyLedger(projectId, {
          grossRevenueKrw: Number.isFinite(grossRevenueKrw) ? grossRevenueKrw : 0,
          platformFeeBps: Number.isFinite(platformFeePercent) ? platformFeePercent * 100 : 3_500,
        }),
        fetchDivisionBinaryLocks(projectId),
      ]);
      if (requestSequence.current === sequence) {
        setMatrix(nextMatrix);
        setLedger(nextLedger);
        setLocks(nextLocks);
      }
    } catch {
      if (requestSequence.current === sequence) {
        setError(bt("서버 매트릭스와 원장을 불러오지 못했어요.", "Could not load the server matrix and ledger."));
      }
    } finally {
      if (requestSequence.current === sequence) setLoading(false);
    }
  }, [bt, episodeIdsKey, grossRevenueInput, isSample, platformFeePercentInput, projectId]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
    // 입력값 변경만으로 다시 조회하지 않는다. 계산 버튼으로 명시 조회한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeIdsKey, isSample, projectId]);

  const won = (value: number) =>
    formatI18nTemplate(bt("{v0}원", "₩{v0}"), { v0: value.toLocaleString("ko-KR") });

  return (
    <section
      className="divos-card space-y-3"
      aria-label={bt("서버 파이프라인과 정산 원장", "Server pipeline and royalty ledger")}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
            {bt("서버 파이프라인 · 정산 원장", "Server pipeline · royalty ledger")}
          </h3>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            {bt(
              "서버에 저장된 슬라이스와 QA 승인 적립을 그대로 보여줘요.",
              "Shows server slices and QA-approved accruals as stored.",
            )}
          </p>
        </div>
        {!isSample ? (
          <button type="button" className="divos-action-btn" disabled={loading} onClick={() => void refresh()}>
            {bt("다시 불러오기", "Reload")}
          </button>
        ) : null}
      </div>

      {isSample ? (
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {bt(
            "샘플 프로젝트에는 서버 매트릭스와 원장이 없어요. 실제 프로젝트에서 조회해요.",
            "The sample project has no server matrix or ledger. Open a real project to load them.",
          )}
        </p>
      ) : null}
      {loading ? (
        <p role="status" className="text-xs text-fg-2">
          {bt("서버 매트릭스와 원장을 불러오는 중이에요…", "Loading the server matrix and ledger…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-fg [word-break:keep-all]">
          {error}
        </p>
      ) : null}

      {matrix && !loading ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5" aria-label={bt("위험 요약", "Risk summary")}>
            <span className="divos-pill">
              {formatI18nTemplate(bt("슬라이스 {v0}개", "{v0} slices"), { v0: matrix.riskSummary.totalSlices })}
            </span>
            <span className="divos-pill">
              {formatI18nTemplate(bt("마감 지남 {v0}개", "{v0} overdue"), { v0: matrix.riskSummary.overdueSlices })}
            </span>
            <span className="divos-pill">
              {formatI18nTemplate(bt("리테이크 {v0}개", "{v0} retakes"), { v0: matrix.riskSummary.retakeSlices })}
            </span>
            <span className="divos-pill">
              {formatI18nTemplate(bt("활성 락 {v0}개", "{v0} active locks"), { v0: matrix.riskSummary.activeLocksCount })}
            </span>
          </div>
          {matrix.riskSummary.totalSlices === 0 ? (
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {bt("아직 분할된 슬라이스가 없어요.", "No slices have been partitioned yet.")}
            </p>
          ) : (
            <ResponsiveTable
              label={bt("회차별 공정 진행 표", "Episode stage progress table")}
              minWidth="compact"
              wrapperClassName="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              tableClassName="text-xs text-fg"
            >
              <thead>
                  <tr className="text-fg-2">
                    <th scope="col" className="px-2 py-1 font-medium">{bt("회차", "Episode")}</th>
                    {matrix.stages.map((stage) => (
                      <th key={stage} scope="col" className="px-2 py-1 font-medium">
                        {bt(...STAGE_LABELS[stage])}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.episodes.map((row) => (
                    <tr key={row.episodeId} className="border-t border-line">
                      <th scope="row" className="px-2 py-1.5 font-bold">
                        {row.episodeId}
                        <span className="block font-normal text-fg-2">
                          {formatI18nTemplate(bt("완료 {v0}%", "{v0}% complete"), {
                            v0: Math.round(row.completionRate * 100),
                          })}
                        </span>
                      </th>
                      {matrix.stages.map((stage) => {
                        const cell = row.stages.find((entry) => entry.stageCode === stage);
                        if (!cell || cell.sliceCount === 0) {
                          return (
                            <td key={stage} className="px-2 py-1.5 text-fg-3">
                              {bt("—", "—")}
                            </td>
                          );
                        }
                        const names = cell.assigneeUserIds
                          .map((userId) => partyNamesByUserId.get(userId))
                          .filter((name): name is string => Boolean(name));
                        return (
                          <td key={stage} className="px-2 py-1.5">
                            <span className="font-medium">{bt(...CELL_STATUS_LABELS[cell.status])}</span>
                            <span className="block text-fg-2">
                              {formatI18nTemplate(bt("{v0}/{v1}컷", "{v0}/{v1} cuts"), {
                                v0: cell.approvedCuts + cell.stitchedCuts,
                                v1: cell.totalCuts,
                              })}
                            </span>
                            <span className="block text-fg-2">
                              {names.length > 0
                                ? names.join(", ")
                                : cell.assigneeUserIds.length > 0
                                  ? bt("담당자 지정됨", "Assignee set")
                                  : bt("담당자 없음", "No assignee")}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
            </ResponsiveTable>
          )}
        </div>
      ) : null}

      {!isSample && !loading ? (
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-fg">
            {bt("활성 바이너리 잠금", "Active binary locks")}
          </h4>
          {locks.length === 0 ? (
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {bt("지금 잠긴 바이너리 소재가 없어요.", "No binary assets are locked right now.")}
            </p>
          ) : (
            <ul className="space-y-2">
              {locks.map((lock) => (
                <li
                  key={lock.assetKey}
                  className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-fg"
                >
                  <span className="font-bold break-all">{lock.assetKey}</span>
                  <span className="block text-fg-2 [word-break:keep-all]">
                    {partyNamesByUserId.get(lock.holderUserId) ?? bt("보유자 지정됨", "Holder set")}
                    {lock.lockReason ? ` · ${lock.lockReason}` : ""}
                    {formatI18nTemplate(bt(" · 만료 {v0}", " · expires {v0}"), {
                      v0: lock.expiresAt.slice(0, 16).replace("T", " "),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {!isSample ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void refresh();
          }}
        >
          <label className="text-xs text-fg-2">
            {bt("총매출(원)", "Gross revenue (₩)")}
            <input
              className="mt-1 block min-h-11 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
              inputMode="numeric"
              value={grossRevenueInput}
              onChange={(event) => setGrossRevenueInput(event.target.value)}
            />
          </label>
          <label className="text-xs text-fg-2">
            {bt("플랫폼 수수료율(%)", "Platform fee (%)")}
            <input
              className="mt-1 block min-h-11 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
              inputMode="decimal"
              value={platformFeePercentInput}
              onChange={(event) => setPlatformFeePercentInput(event.target.value)}
            />
          </label>
          <button type="submit" className="divos-action-btn" disabled={loading}>
            {bt("원장 다시 계산", "Recalculate ledger")}
          </button>
        </form>
      ) : null}

      {ledger && !loading ? (
        <div className="space-y-2">
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            {ledger.viewerScope === "all"
              ? bt("전체 원장을 보고 있어요.", "You are viewing the full ledger.")
              : bt("본인 원장만 보고 있어요.", "You are viewing only your own ledger entries.")}
          </p>
          {ledger.entries.length === 0 ? (
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {bt("QA 승인 시 원장에 적립돼요.", "Entries accrue when QA approves a slice.")}
            </p>
          ) : (
            <ul className="space-y-2">
              {ledger.entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-fg"
                >
                  <span className="min-w-0">
                    <span className="font-bold">
                      {partyNamesByUserId.get(entry.payeeUserId) ?? bt("수취인 지정됨", "Payee set")}
                    </span>
                    <span className="text-fg-2">
                      {formatI18nTemplate(bt(" · {v0} · 승인 {v1}컷", " · {v0} · {v1} approved cuts"), {
                        v0: entry.episodeId,
                        v1: entry.approvedCuts,
                      })}
                    </span>
                  </span>
                  <span className="divos-num font-medium">
                    {formatI18nTemplate(bt("실지급 {v0}", "Net {v0}"), { v0: won(entry.netPayoutKrw) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs font-medium text-fg">
            {formatI18nTemplate(
              bt("합계 실지급 {v0} · 원천징수 {v1}", "Total net {v0} · withholding {v1}"),
              { v0: won(ledger.summary.totalNetPayoutKrw), v1: won(ledger.summary.totalWithholdingTaxKrw) },
            )}
          </p>
        </div>
      ) : null}
    </section>
  );
}
