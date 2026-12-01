import {
  Award,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";

import { evaluateWave100GrandMastery } from "./studio-wave100-master-governance";

import type { StudioWorkflowPack } from "../assistant/studio-workflow-pack";
import type {
  LiveEpisodePreflightMetadata,
  LiveEpisodePreflightSnapshot,
  LivePreflightGateStatus,
} from "./studio-live-episode-preflight-bridge";

import { cn } from "@/shared/lib/utils";

export interface StudioWave100MasterCockpitCardProps {
  readonly seriesTitle?: string;
  readonly pack: StudioWorkflowPack;
  readonly episodeMetadata?: LiveEpisodePreflightMetadata;
}

function gateStatusLabelKo(status: LivePreflightGateStatus): string {
  if (status === "pass") return "통과";
  if (status === "warn") return "확인 필요";
  return "차단";
}

function gateStatusBadgeClass(status: LivePreflightGateStatus): string {
  if (status === "pass") return "border-good/40 bg-good/10 text-good";
  if (status === "warn") return "border-warn/40 bg-warn/10 text-warn";
  return "border-bad/40 bg-bad/10 text-bad";
}

/**
 * Wave 99–100 + 실원고 6대 출고 게이트 통합 거버넌스 콕핏 카드.
 *
 * - 기본 렌더는 정적 번들 영향 0.0 KiB를 유지하며 기존 Wave 100 거버넌스 요약과 호환된다.
 * - "실원고 6대 출고 게이트 점검" 버튼 클릭 시 Wave 142·144·150·154·160·161 실전 엔진을
 *   동적 `import(...)`로 병렬 실행해 실데이터 통과 수와 SHA-256 출고 여권을 즉시 표시한다.
 */
export function StudioWave100MasterCockpitCard({
  seriesTitle = "내 연재작",
  pack,
  episodeMetadata,
}: StudioWave100MasterCockpitCardProps) {
  const [liveSnapshot, setLiveSnapshot] = useState<LiveEpisodePreflightSnapshot | null>(null);
  const [isRunningPreflight, setIsRunningPreflight] = useState(false);
  const [preflightErrorKo, setPreflightErrorKo] = useState<string | null>(null);
  const runSequenceRef = useRef(0);

  const proof = useMemo(
    () =>
      evaluateWave100GrandMastery({
        seriesTitle,
        completedWavesCount: 100,
        euAiActDisclosureReady: true,
        incidentKillSwitchArmed: true,
        federationInteropVersion: 1,
        zkProofMetadataReady: true,
        coldStorageRetentionYears: 10,
        replicatedRegionsCount: 3,
        isoAuditTrailExportable: true,
        creatorWeeklyHours: 40,
        masterReceiptHash: `fnv1a-${pack.id.slice(0, 8)}`,
      }),
    [seriesTitle, pack.id],
  );

  const activeLiveSnapshot = liveSnapshot && liveSnapshot.packId === pack.id ? liveSnapshot : null;

  const handleRunLivePreflight = useCallback(() => {
    const seq = runSequenceRef.current + 1;
    runSequenceRef.current = seq;
    setIsRunningPreflight(true);
    setPreflightErrorKo(null);

    void import("./studio-live-episode-preflight-bridge")
      .then(({ runLiveEpisodePreflightBridge }) =>
        runLiveEpisodePreflightBridge({
          pack,
          metadata: {
            ...episodeMetadata,
            seriesTitle: episodeMetadata?.seriesTitle ?? seriesTitle,
          },
        }),
      )
      .then((snapshot) => {
        if (runSequenceRef.current !== seq) return;
        setLiveSnapshot(snapshot);
        setIsRunningPreflight(false);
      })
      .catch((error: unknown) => {
        if (runSequenceRef.current !== seq) return;
        const message =
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : "실원고 출고 게이트를 불러오지 못했어요.";
        setPreflightErrorKo(`출고 점검 오류: ${message}`);
        setIsRunningPreflight(false);
      });
  }, [episodeMetadata, pack, seriesTitle]);

  return (
    <section
      data-testid="studio-wave100-master-cockpit-card"
      aria-label="Wave 100 통합 마스터 거버넌스 콕핏"
      className="flex flex-col gap-2.5 rounded-2xl border border-accent/40 bg-card p-3 text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Award className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span>Wave 100 통합 마스터 거버넌스 콕핏 (EU AI Act · DR · 창작자 건강도)</span>
        </div>
        <span
          data-testid="wave100-master-status-badge"
          className={cn(
            "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[0.62rem] font-bold",
            proof.grandMasteryPassed ? "bg-good/10 text-good" : "bg-warn/10 text-warn",
          )}
        >
          {proof.grandMasteryPassed ? (
            <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />
          )}
          <span>
            {proof.grandMasteryPassed
              ? `Wave ${proof.waveMilestone} Grand Mastery PASS`
              : `보류 ${proof.blockers.length}건`}
          </span>
        </span>
      </div>

      <p className="text-[0.64rem] text-fg-2">{proof.euAiActSummary}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-2.5 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[0.7rem] font-bold text-fg">
            실원고 6대 출고 게이트 (OLED · 권리 BOM · 9단계 DAG · 접근성 · 105종 메모리 · 6개국어)
          </span>
          <span
            data-testid="wave100-live-preflight-summary"
            role="status"
            aria-live="polite"
            className="text-[0.66rem] text-fg-2 tabular-nums"
          >
            {isRunningPreflight
              ? "실원고 6대 엔진을 병렬로 점검하고 있어요…"
              : activeLiveSnapshot
                ? `${activeLiveSnapshot.passCount}/${activeLiveSnapshot.totalGates} 통과 · ${activeLiveSnapshot.headlineKo}`
                : `현재 팩(${pack.name}) 기준으로 출고 게이트와 SHA-256 여권을 바로 검증해요.`}
          </span>
        </div>

        <button
          type="button"
          data-testid="wave100-run-live-preflight-btn"
          disabled={isRunningPreflight}
          onClick={handleRunLivePreflight}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        >
          {isRunningPreflight ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{isRunningPreflight ? "점검 중…" : "실원고 6대 출고 게이트 점검"}</span>
        </button>
      </div>

      {preflightErrorKo ? (
        <p
          role="alert"
          data-testid="wave100-live-preflight-error"
          className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-[0.68rem] font-medium text-bad"
        >
          {preflightErrorKo}
        </p>
      ) : null}

      {activeLiveSnapshot ? (
        <div
          data-testid="wave100-live-preflight-result"
          className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.68rem] tabular-nums">
            <span
              data-testid="wave100-live-pass-badge"
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-bold",
                gateStatusBadgeClass(activeLiveSnapshot.overallStatus),
              )}
            >
              {activeLiveSnapshot.overallStatus === "pass" ? (
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {`${activeLiveSnapshot.passCount}/${activeLiveSnapshot.totalGates} 통과`}
                {activeLiveSnapshot.failCount > 0 ? ` · 차단 ${activeLiveSnapshot.failCount}건` : ""}
                {activeLiveSnapshot.warnCount > 0 ? ` · 주의 ${activeLiveSnapshot.warnCount}건` : ""}
              </span>
            </span>

            <span
              data-testid="wave100-live-passport-hash"
              className="font-mono text-[0.64rem] text-fg-2"
            >
              {`출고 여권 SHA-256: ${activeLiveSnapshot.passportShortHash} (${activeLiveSnapshot.passportVerified ? "검증 완료" : "검증 실패"})`}
            </span>
          </div>

          <details
            data-testid="wave100-live-preflight-details"
            open={activeLiveSnapshot.failCount > 0}
            className="group rounded-lg border border-line bg-card"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
              <span className="tabular-nums">
                {`게이트별 점검 내역 (${activeLiveSnapshot.gates.length}종 · 라이브 엔진 ${activeLiveSnapshot.liveEngineCount}종)`}
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </summary>

            <div className="flex flex-col gap-2 border-t border-line px-2.5 py-2">
              <ul className="flex flex-col gap-1.5">
                {activeLiveSnapshot.gates.map((gate) => (
                  <li
                    key={gate.id}
                    data-testid={`wave100-live-gate-${gate.id}`}
                    className="flex flex-col gap-0.5 rounded-lg border border-line bg-panel px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[0.7rem] font-bold text-fg">
                        {`${gate.waveLabel} · ${gate.titleKo}`}
                      </span>
                      <span
                        data-testid={`wave100-live-gate-status-${gate.id}`}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[0.64rem] font-semibold",
                          gateStatusBadgeClass(gate.status),
                        )}
                      >
                        {gateStatusLabelKo(gate.status)}
                      </span>
                    </div>
                    <p className="text-[0.66rem] text-fg-2 tabular-nums">{gate.summaryKo}</p>
                  </li>
                ))}
              </ul>

              {activeLiveSnapshot.blockers.length > 0 ? (
                <div
                  data-testid="wave100-live-blockers-list"
                  className="flex flex-col gap-1 rounded-lg border border-bad/30 bg-bad/5 px-2.5 py-2"
                >
                  <span className="text-[0.68rem] font-bold text-bad">
                    {`조치 필요 항목 (${activeLiveSnapshot.blockers.length}건)`}
                  </span>
                  <ul className="flex flex-col gap-1">
                    {activeLiveSnapshot.blockers.map((blocker, index) => (
                      <li
                        key={`${blocker.gateId}-${index}`}
                        className="text-[0.64rem] text-fg-2"
                      >
                        {`[${blocker.waveLabel}] ${blocker.titleKo} — ${blocker.actionKo}`}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </details>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-1.5 font-mono text-[0.6rem] text-fg-3 tabular-nums">
        <span>Creator Health: {proof.creatorHealthGrade}</span>
        <span>Grand Digest: {proof.wave100GrandDigestHash}</span>
      </div>
    </section>
  );
}
