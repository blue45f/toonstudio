import { CheckCircle2, Layers, RefreshCw, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";

import type { EpisodeCutInput } from "./platform-publishing-specs";
import {
  buildStripStitchPackagePlan,
  STRIP_STITCH_PRESETS,
  type StripStitchPresetId,
} from "./strip-stitch-provenance-planner";

export interface StudioStripStitchAndProvenanceCardProps {
  readonly cuts: readonly EpisodeCutInput[];
}

/**
 * 멀티 폭 세로 스트립 스티처(800px 캔버스 / 690px / 720px / 롱 PNG) ·
 * 단일 컷/전체 리롤 예약 · C2PA 출처 표기 정책 검증 카드.
 */
export function StudioStripStitchAndProvenanceCard({
  cuts,
}: StudioStripStitchAndProvenanceCardProps) {
  const [presetId, setPresetId] = useState<StripStitchPresetId>("global-canvas-800");
  const [gutterPx, setGutterPx] = useState<number>(140);
  const [rerollCutIds, setRerollCutIds] = useState<readonly string[]>([]);
  const [humanVerified, setHumanVerified] = useState(true);
  const [preserveC2pa, setPreserveC2pa] = useState(true);
  const [policyReviewed, setPolicyReviewed] = useState(true);

  const plan = useMemo(
    () =>
      buildStripStitchPackagePlan({
        presetId,
        cuts,
        customGutterPx: gutterPx,
        rerollQueuedCutIds: rerollCutIds,
        provenanceChecklist: {
          humanAuthoredDirectionVerified: humanVerified,
          preserveC2paAndWatermarkOnExport: preserveC2pa,
          platformAiPolicyReviewed: policyReviewed,
        },
      }),
    [cuts, gutterPx, humanVerified, policyReviewed, preserveC2pa, presetId, rerollCutIds],
  );

  const previewCuts = useMemo(() => cuts.slice(0, 6), [cuts]);

  const toggleCutReroll = (cutId: string) => {
    setRerollCutIds((prev) =>
      prev.includes(cutId) ? prev.filter((id) => id !== cutId) : [...prev, cutId],
    );
  };

  return (
    <article className="ppf-card" data-testid="ppf-strip-stitch-provenance-card">
      <div className="ppf-header">
        <div>
          <h4 className="ppf-title">
            세로 스트립 스티처 · 800px/690px/720px 슬라이스 · AI 출처(C2PA) 출고 점검
          </h4>
          <p className="ppf-subtitle" data-testid="ppf-strip-stitch-summary">
            {plan.packageSummaryKo}
          </p>
        </div>
        <span
          className={plan.provenanceReady ? "ppf-badge ppf-badge-good" : "ppf-badge ppf-badge-warn"}
          data-testid="ppf-strip-provenance-status"
        >
          {plan.provenanceReady ? (
            <>
              <CheckCircle2 size={13} aria-hidden="true" />
              C2PA 출처 준비됨
            </>
          ) : (
            <>
              <ShieldAlert size={13} aria-hidden="true" />
              출처 점검 {plan.provenanceMissingReasonsKo.length}건
            </>
          )}
        </span>
      </div>

      <div className="ppf-chip-row" role="group" aria-label="세로 스트립 스티칭 폭 및 분할 프리셋">
        {STRIP_STITCH_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ppf-chip"
            aria-pressed={presetId === preset.id}
            data-testid={`ppf-stitch-preset-${preset.id}`}
            onClick={() => {
              setPresetId(preset.id);
              setGutterPx(preset.defaultInterCutGutterPx);
            }}
          >
            <Layers size={13} aria-hidden="true" />
            {preset.labelKo}
          </button>
        ))}
      </div>

      <div className="ppf-kpi-grid">
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">출력 스트립 폭</span>
          <span className="ppf-kpi-value" data-testid="ppf-stitch-width">
            {plan.preset.targetWidthPx}px
          </span>
          <span className="ppf-kpi-meta">{plan.preset.notesKo}</span>
        </div>
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">분할 출력 파일 수</span>
          <span className="ppf-kpi-value" data-testid="ppf-stitch-file-count">
            {plan.totalOutputFiles}장
          </span>
          <span className="ppf-kpi-meta">
            총 높이 {plan.normalizedTotalHeightPx.toLocaleString("ko-KR")}px
          </span>
        </div>
        <div className="ppf-kpi-card">
          <label className="ppf-kpi-label" htmlFor="ppf-stitch-gutter-range">
            컷 사이 여백(거터): {gutterPx}px
          </label>
          <input
            id="ppf-stitch-gutter-range"
            type="range"
            min={0}
            max={400}
            step={20}
            value={gutterPx}
            aria-label="컷 사이 여백 픽셀"
            onChange={(event) => setGutterPx(Number(event.target.value))}
          />
          <span className="ppf-kpi-meta">말풍선·눈높이 안전선 유지</span>
        </div>
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">재생성(리롤) 예약 컷</span>
          <span className="ppf-kpi-value" data-testid="ppf-stitch-reroll-count">
            {plan.rerollQueuedCutIds.length}컷
          </span>
          <span className="ppf-kpi-meta">단일 컷 또는 전체 선택 가능</span>
        </div>
      </div>

      {previewCuts.length > 0 ? (
        <div className="ppf-chip-row" role="group" aria-label="단일 컷 및 전체 페이지 리롤 선택">
          {previewCuts.map((cut) => {
            const queued = plan.rerollQueuedCutIds.includes(cut.cutId);
            return (
              <button
                key={cut.cutId}
                type="button"
                className="ppf-chip"
                aria-pressed={queued}
                data-testid={`ppf-reroll-cut-${cut.order}`}
                onClick={() => toggleCutReroll(cut.cutId)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {cut.order}컷 {queued ? "리롤 예약됨" : "단독 리롤"}
              </button>
            );
          })}
          <button
            type="button"
            className="ppf-btn"
            data-testid="ppf-reroll-whole-episode-btn"
            onClick={() =>
              setRerollCutIds((prev) =>
                prev.length === previewCuts.length ? [] : previewCuts.map((c) => c.cutId),
              )
            }
          >
            {plan.rerollQueuedCutIds.length === previewCuts.length
              ? "리롤 예약 모두 해제"
              : "상위 컷 일괄 리롤 예약"}
          </button>
        </div>
      ) : null}

      <ul className="ppf-list" aria-label="플랫폼 AI 출처 및 C2PA 표기 점검">
        <li className="ppf-list-item">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={humanVerified}
              onChange={(event) => setHumanVerified(event.target.checked)}
            />
            <span>본인 집필 원고·각색 권한 및 작가 직접 연출 기여 확인</span>
          </label>
        </li>
        <li className="ppf-list-item">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={preserveC2pa}
              onChange={(event) => setPreserveC2pa(event.target.checked)}
            />
            <span>내보내기·재저장 시 C2PA 및 생성형 출처 라벨 보존</span>
          </label>
        </li>
        <li className="ppf-list-item">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={policyReviewed}
              onChange={(event) => setPolicyReviewed(event.target.checked)}
            />
            <span>투고 플랫폼별 생성형 AI 표기·제출 규정 사전 확인 완료</span>
          </label>
        </li>
      </ul>
    </article>
  );
}
