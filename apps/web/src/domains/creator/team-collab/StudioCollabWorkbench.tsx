import { useMemo, useState } from "react";

import { StudioSideBySideCompare } from "./StudioSideBySideCompare";
import { StudioProductionWorkflow } from "./StudioProductionWorkflow";
import { createVirtualPeerPair, type VirtualPeerPair } from "./studio-crdt-peer-sync";
import type { CompareCommentAnchor, ComparePair, CompareVersion } from "./studio-side-by-side-compare";
import type { ProductionWorkflowState } from "./studio-production-workflow";

export interface StudioCollabWorkbenchProps {
  comparePair: ComparePair;
  availableVersions?: readonly CompareVersion[];
  initialAnchors?: readonly CompareCommentAnchor[];
  initialWorkflow?: ProductionWorkflowState;
  onActivity?: (action: string, detail: string) => void;
}

type WorkbenchTab = "compare" | "workflow" | "sync";

const TABS: ReadonlyArray<{ id: WorkbenchTab; label: string }> = [
  { id: "compare", label: "나란히 비교" },
  { id: "workflow", label: "제작 흐름" },
  { id: "sync", label: "실시간 동기화" },
];

/**
 * 스튜디오 협업 워크벤치: 나란히 비교 검수 + 직군별 제작 흐름 + 가상 피어 동기화 검증.
 * 제품 정의는 '드로잉 툴'이 아니라 '웹툰 제작 전 과정의 협업 업무툴'이며,
 * 핵심 고객은 분업화된 스튜디오·제작팀이다. 다른 협업 허브와 비교할 때
 * ToonStudio는 제작 도구 자체를 내장한 통합 제작 환경이라는 점이 구분점이다.
 */
export function StudioCollabWorkbench({
  comparePair, availableVersions = [], initialAnchors = [], initialWorkflow, onActivity,
}: StudioCollabWorkbenchProps) {
  const [tab, setTab] = useState<WorkbenchTab>("compare");
  const pair: VirtualPeerPair = useMemo(() => createVirtualPeerPair(), []);
  const [, setSyncVersion] = useState(0);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  function addVirtualWork() {
    pair.a.createOp("stroke", `작가 A 작업 ${pair.a.opCount() + 1}`);
    pair.b.createOp("comment", `작가 B 코멘트 ${pair.b.opCount() + 1}`);
    setSyncNote("작가 A와 작가 B가 동시에 각자 작업을 추가했어요. 동기화해도 순서가 뒤섞이지 않고 똑같이 맞춰져요.");
    setSyncVersion((current) => current + 1);
  }

  function exchangeVirtual() {
    pair.exchange();
    setSyncNote(pair.converged()
      ? "동시 편집 안전성 확인 완료: 작가 A와 작가 B의 화면 기록이 완벽히 똑같이 맞춰졌어요."
      : "아직 동기화가 끝나지 않았어요. 한 번 더 동기화를 실행해 주세요.");
    setSyncVersion((current) => current + 1);
  }

  return (
    <section aria-label="스튜디오 협업 워크벤치" data-testid="studio-collab-workbench" className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="협업 워크벤치" className="flex shrink-0 flex-wrap gap-1.5 border-b border-line bg-card/25 px-3 py-2 sm:px-4">
        {TABS.map((candidate) => (
          <button key={candidate.id} type="button" role="tab" aria-selected={tab === candidate.id}
            onClick={() => setTab(candidate.id)}
            className={`min-h-11 rounded-lg px-3 text-xs font-semibold ${tab === candidate.id ? "bg-panel text-fg shadow-sm" : "text-fg-3 hover:bg-raised"}`}>
            {candidate.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
        {tab === "compare" ? (
          <StudioSideBySideCompare initialPair={comparePair} availableVersions={availableVersions} initialAnchors={initialAnchors} />
        ) : tab === "workflow" ? (
          <StudioProductionWorkflow initial={initialWorkflow} onActivity={onActivity} />
        ) : (
          <div className="space-y-3" aria-label="동시 편집 안전성 확인">
            <p className="rounded-xl border border-line bg-card/30 px-3 py-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              동시 편집 안전성 확인 (작가 A / 작가 B): 두 사람이 동시에 선을 긋거나 댓글을 남겨도 작업 순서가 꼬이지 않고 똑같은 문서 상태로 합쳐지는지 안전하게 시험해요.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={addVirtualWork}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-xs font-semibold text-fg-2 hover:bg-raised">
                양쪽 작가 작업 추가
              </button>
              <button type="button" onClick={exchangeVirtual}
                className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-xs font-bold text-on-accent hover:bg-accent-2">
                동시 편집 결과 맞추기
              </button>
            </div>
            {syncNote ? <p role="status" className="rounded-lg border border-line bg-card/30 px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{syncNote}</p> : null}
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                { label: "작가 A", peer: pair.a },
                { label: "작가 B", peer: pair.b },
              ] as const).map(({ label, peer }) => (
                <div key={label} className="rounded-xl border border-line bg-card/45 p-3">
                  <p className="text-xs font-bold text-fg">{label} · 작업 {peer.opCount()}건</p>
                  <details className="mt-2 text-xs text-fg-3">
                    <summary className="cursor-pointer select-none font-semibold text-fg-2 hover:underline">기술 검증 상세</summary>
                    <p className="mt-1 break-all text-xs text-fg-3">무결성 지문: {peer.digest()}</p>
                    <ol className="mt-1.5 space-y-1">
                      {peer.orderedOps().map((op) => (
                        <li key={op.id} className="rounded-lg bg-panel px-2.5 py-1.5 text-xs text-fg-2">
                          {op.peerId} · lamport {op.lamport} · {op.kind} · {op.payload}
                        </li>
                      ))}
                    </ol>
                  </details>
                </div>
              ))}
            </div>
            <p className="text-xs font-semibold text-fg">
              동기화 안전성 상태: {pair.converged() ? "작가 A / 작가 B 화면 일치" : "동기화 필요"}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
