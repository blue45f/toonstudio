/**
 * 멀티 보드 브리프 동기화 및 최소 권한 원고 격리 컴포넌트 (`CollaborationPostPage.tsx` 탑재).
 */

import { useMemo, useState } from "react";
import { CheckCircle2, GitMerge, Lock, Compass } from "lucide-react";

import {
  evaluateMultiHomingBriefSync,
  type MultiHomedBoardId,
} from "./collaboration-multi-homing-brief-model";

import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function CollaborationMultiHomingBriefSuite({
  postId,
  roleKey,
}: {
  readonly postId: string;
  readonly roleKey: string;
}) {
  const bt = useBilingual("CollaborationMultiHomingBriefSuite");
  const [syncedBoards, setSyncedBoards] = useState<Record<MultiHomedBoardId, boolean>>({
    "board-public-gig": true,
    "board-recruiting-slot": true,
    "board-production-stage": true,
    "board-studio-layer-seat": true,
  });
  const [includeCharacterSheetBlock, setIncludeCharacterSheetBlock] = useState<boolean>(true);
  const [includeEpisodeCutRangeBlock, setIncludeEpisodeCutRangeBlock] = useState<boolean>(true);
  const [enforcePrivateManuscriptIsolation, setEnforcePrivateManuscriptIsolation] =
    useState<boolean>(true);

  const evaluation = useMemo(
    () =>
      evaluateMultiHomingBriefSync({
        postId,
        roleKey,
        syncedBoards,
        includeCharacterSheetBlock,
        includeEpisodeCutRangeBlock,
        enforcePrivateManuscriptIsolation,
      }),
    [
      postId,
      roleKey,
      syncedBoards,
      includeCharacterSheetBlock,
      includeEpisodeCutRangeBlock,
      enforcePrivateManuscriptIsolation,
    ]
  );

  function toggleBoard(id: MultiHomedBoardId) {
    setSyncedBoards((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }

  return (
    <section
      data-testid="collaboration-multi-homing-brief-suite"
      aria-label={bt(
        "멀티 보드 과업 브리프 동기화 및 최소 권한 원고 격리",
        "Multi-Board Task Brief Sync & Least-Privilege Manuscript Isolation"
      )}
      className="rounded-2xl border border-line bg-panel p-6 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-xs font-bold text-accent">
              <Compass className="size-3.5" aria-hidden="true" />
              {bt("멀티 보드 동기화 · 최소 권한 원고 격리", "Multi-Board Sync · Scoped Brief Blocks")}
            </span>
            <span
              data-testid="multi-homing-score-badge"
              className="inline-flex items-center gap-1 rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-semibold text-fg-2"
            >
              <GitMerge className="size-3.5 text-good" aria-hidden="true" />
              {bt(
                `멀티호밍 보드 ${evaluation.syncedBoardCount}/4 · 준비도 ${evaluation.readinessScore}점`,
                `Multi-Homed ${evaluation.syncedBoardCount}/4 · Readiness ${evaluation.readinessScore}/100`
              )}
            </span>
          </div>
          <h2 className="mt-2 text-lg font-bold text-fg">
            {bt(
              "공고 ↔ 채용 ↔ 제작 보드 ↔ 스튜디오 좌석 멀티호밍(Multi-Homing) 브리프 연결",
              "Gig ↔ Recruiting ↔ Production ↔ Studio Seat Multi-Homing Brief Sync"
            )}
          </h2>
          <p className="mt-1 text-xs leading-5 text-fg-2">
            {bt(
              "공고에서 합의된 범위·단가·마감 브리프 블록을 복제 없이 4개 워크스페이스에 동시 귀속(Multi-Home)하되, 지원·합류 시 비공개 전체 원고 대신 담당 레이어 좌석만 최소 권한으로 개방해요.",
              "Multi-homes the agreed gig brief across all 4 workspaces without duplicating cards, while isolating private manuscripts to the assigned layer seat only."
            )}
          </p>
        </div>
      </div>

      {/* 4노드 브리프 동기화 허브 SVG */}
      <div className="mt-4 rounded-xl border border-line bg-raised/35 p-3">
        <svg viewBox="0 0 600 92" className="w-full" aria-hidden="true">
          {[
            { idx: 0, x: 10, label: bt("공고 보드", "Public Gig") },
            { idx: 1, x: 158, label: bt("채용 슬롯", "Recruiting") },
            { idx: 2, x: 306, label: bt("제작 칸반", "Production") },
            { idx: 3, x: 454, label: bt("스튜디오 좌석", "Studio Seat") },
          ].map((node) => {
            const active = evaluation.boards[node.idx]?.synced ?? false;
            const cx = node.x + 68;
            return (
              <g key={node.idx}>
                <path
                  d={`M300 28 C 300 44, ${cx} 36, ${cx} 52`}
                  fill="none"
                  stroke={active ? "var(--color-accent)" : "var(--color-line-strong)"}
                  strokeWidth={active ? "2" : "1.2"}
                  strokeDasharray={active ? undefined : "4 3"}
                />
                <rect
                  x={node.x}
                  y="52"
                  width="136"
                  height="32"
                  rx="8"
                  fill={active ? "var(--color-accent)" : "var(--color-panel)"}
                  fillOpacity={active ? 0.14 : 1}
                  stroke={active ? "var(--color-accent)" : "var(--color-line)"}
                  strokeWidth="1.2"
                />
                <text x={cx} y="72" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">
                  {node.label}
                </text>
              </g>
            );
          })}
          <rect
            x="196"
            y="6"
            width="208"
            height="26"
            rx="13"
            fill={evaluation.isolationSafe ? "var(--color-good)" : "var(--color-warn)"}
            fillOpacity="0.16"
            stroke={evaluation.isolationSafe ? "var(--color-good)" : "var(--color-warn)"}
            strokeWidth="1.4"
          />
          <text x="300" y="23" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">
            {bt("단일 브리프 원장", "Unified Brief Ledger")} ({evaluation.syncedBoardCount}/4)
          </text>
        </svg>
      </div>

      {/* 4대 멀티호밍 보드 카드 */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {evaluation.boards.map((board) => (
          <div
            key={board.id}
            data-testid={`multi-homing-card-${board.id}`}
            className={`flex flex-col justify-between rounded-xl border p-3.5 text-xs ${
              board.synced
                ? "border-accent/45 bg-accent/5"
                : "border-line bg-canvas/50 opacity-75"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-fg">{bt(board.labelKo, board.labelEn)}</span>
                <button
                  type="button"
                  aria-pressed={board.synced}
                  data-testid={`toggle-multi-home-${board.id}`}
                  onClick={() => toggleBoard(board.id)}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    board.synced
                      ? "border-good/40 bg-good/10 text-good"
                      : "border-line bg-panel text-fg-3"
                  }`}
                >
                  {board.synced ? bt("동기화 켜짐", "Synced") : bt("동기화 끔", "Off")}
                </button>
              </div>
              <p className="mt-1.5 text-xs leading-4 text-fg-2">
                <Lock className="mr-1 inline size-3 text-accent" aria-hidden="true" />
                {bt(board.permissionBoundaryKo, board.permissionBoundaryEn)}
              </p>
            </div>
            <div className="mt-2.5 flex items-center justify-between border-t border-line/60 pt-2">
              <span className="text-xs font-medium text-fg-3">{bt(board.destinationLabelKo, board.destinationLabelEn)}</span>
              <Link
                href={board.routePath}
                className="inline-flex min-h-11 items-center text-xs font-bold text-accent hover:underline"
              >
                {bt("보드 열기 →", "Open board →")}
              </Link>
            </div>
          </div>
        ))}
      </div>

      {/* 동기화 브리프 블록 옵션 */}
      <div className="mt-4 flex flex-wrap gap-3 rounded-xl border border-line bg-raised/40 p-3 text-xs text-fg-2">
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={includeCharacterSheetBlock}
            onChange={(event) => setIncludeCharacterSheetBlock(event.target.checked)}
          />
          <span>{bt("캐릭터 설정·브러시 동기화 블록 포함", "Include Synced Character/Brush Block")}</span>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={includeEpisodeCutRangeBlock}
            onChange={(event) => setIncludeEpisodeCutRangeBlock(event.target.checked)}
          />
          <span>{bt("회차 할당 컷 번호 범위 블록 포함", "Include Assigned Cut-Range Block")}</span>
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            data-testid="toggle-manuscript-isolation"
            checked={enforcePrivateManuscriptIsolation}
            onChange={(event) => setEnforcePrivateManuscriptIsolation(event.target.checked)}
          />
          <span>{bt("비공개 원고 전체 열람 차단 (담당 레이어만 개방)", "Enforce Layer-Only Manuscript Isolation")}</span>
        </label>
      </div>

      <div
        aria-live="polite"
        data-testid="multi-homing-status-banner"
        className={`mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
          evaluation.isolationSafe
            ? "border-good/40 bg-good/10 text-fg"
            : "border-warn/40 bg-warn/10 text-fg"
        }`}
      >
        <CheckCircle2 className="size-4 shrink-0 text-good" aria-hidden="true" />
        <span>{bt(evaluation.statusSummaryKo, evaluation.statusSummaryEn)}</span>
      </div>
    </section>
  );
}
