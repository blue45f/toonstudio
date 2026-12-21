import { useMemo, useState } from "react";

import { AdminOperationsPulseBar } from "../../../shared/ui/AdminOperationsPulseBar";

import {
  OPS_CUTOVER_BASELINE_SUMMARY,
  exportOpsCutoverSummaryJson,
  parseOpsCutoverDashboardJson,
  summarizeOpsCutoverReadiness,
  type OpsCutoverSummary,
} from "./ops-cutover-model";

interface OpsCutoverOverviewCardProps {
  readonly compact?: boolean;
  readonly actorLabel?: string;
  readonly initialSummary?: OpsCutoverSummary;
}

interface SecurityAuditBanner {
  readonly strippedKeyCount: number;
  readonly redactedFieldCount: number;
  readonly blockedCategories: readonly string[];
}

function measuredOutcome(count: number | null, complete: boolean): boolean | undefined {
  if (count === null || !Number.isSafeInteger(count) || count < 0 || (count === 0 && !complete)) return undefined;
  return count === 0;
}

export function OpsCutoverOverviewCard({
  compact = false,
  actorLabel,
  initialSummary = OPS_CUTOVER_BASELINE_SUMMARY,
}: OpsCutoverOverviewCardProps) {
  const [summary, setSummary] = useState<OpsCutoverSummary>(initialSummary);
  const [rawInput, setRawInput] = useState("");
  const [importError, setImportError] = useState("");
  const [notice, setNotice] = useState("");
  const [auditBanner, setAuditBanner] = useState<SecurityAuditBanner | null>(null);
  const [exportedPreview, setExportedPreview] = useState<string | null>(null);

  const readiness = useMemo(() => summarizeOpsCutoverReadiness(summary), [summary]);

  function applyImportedJson() {
    setImportError("");
    setNotice("");
    const result = parseOpsCutoverDashboardJson(rawInput);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    setSummary(result.summary);
    // 원본 붙여넣기 입력에 민감 정보가 남지 않도록 반영 즉시 입력창을 비운다.
    setRawInput("");
    setAuditBanner({
      strippedKeyCount: result.strippedKeyCount,
      redactedFieldCount: result.redactedFieldCount,
      blockedCategories: result.blockedCategories,
    });
    setExportedPreview(null);
    setNotice("화이트리스트 검증을 통과한 ops-dashboard 스냅샷을 반영했어요.");
  }

  function resetToBaseline() {
    setSummary(OPS_CUTOVER_BASELINE_SUMMARY);
    setRawInput("");
    setImportError("");
    setAuditBanner(null);
    setExportedPreview(null);
    setNotice("2026-11-23 정본 기준 스냅샷으로 되돌렸어요.");
  }

  function previewWhitelistedExport() {
    try {
      const json = exportOpsCutoverSummaryJson(summary);
      setExportedPreview(json);
      setNotice("화이트리스트 직렬화 검증 완료 — .env 키·내부 호스트·자격증명 0건.");
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "안전 JSON으로 직렬화하지 못했어요.");
    }
  }

  const sourceBadgeText = summary.sourceKind === "imported-ops-dashboard"
    ? `ops-dashboard 실측(${summary.mode})`
    : "정본 기준 스냅샷(2026-11-23)";
  const codeScanningOk = measuredOutcome(
    summary.codeScanning.openAlertsCount,
    summary.codeScanning.status === "ok" && !summary.codeScanning.truncated,
  );
  const mobile3dOk = measuredOutcome(summary.mobile3dAudit.actionableFailedRequests, summary.mobile3dAudit.status === "ok");
  const snapshotVerified = summary.sourceKind === "imported-ops-dashboard"
    && summary.mode === "online"
    && summary.overallStatus === "ok"
    && summary.liveHealth.status === "healthy"
    && summary.liveHealth.total > 0
    && summary.liveHealth.passed === summary.liveHealth.total
    && summary.deploymentLedger.standingApprovalOk
    && codeScanningOk === true
    && mobile3dOk === true;
  const snapshotState = readiness.hasActionableAlert ? "blocked" : snapshotVerified ? "approved" : "unverified";

  return (
    <section
      className={compact ? "policy-card ops-cutover-card" : "operation-policy ops-cutover-card"}
      aria-labelledby="ops-cutover-overview-title"
    >
      <header className="ops-cutover-header">
        <div>
          <p className="admin-eyebrow">ToonStudio / 독립 관리자 컷오버 · 읽기 전용</p>
          <h2 id="ops-cutover-overview-title">운영·배포 원장 · DB 133/133 통합 조회</h2>
          <p>
            배포 원장·DB 정합성·CodeQL·모바일 3D 감사를 화이트리스트 경계 안에서 조회해요.
            {actorLabel ? ` (확인 계정: ${actorLabel})` : ""}
          </p>
        </div>
        <span
          className="policy-review-pill"
          data-state={snapshotState}
        >
          {sourceBadgeText}
        </span>
      </header>

      {importError && (
        <div role="alert" className="policy-alert">
          {importError}
        </div>
      )}
      {notice && (
        <p role="status" className="policy-notice">
          {notice}
        </p>
      )}
      {auditBanner && (
        <p role="status" className="ops-cutover-audit-strip">
          화이트리스트 차단 요약: 미등록·금지 키 {auditBanner.strippedKeyCount}건 제거 · 민감 문자열{" "}
          {auditBanner.redactedFieldCount}건 마스킹 · .env/내부 호스트 유출 0건
        </p>
      )}

      <AdminOperationsPulseBar
        testId="ops-cutover-pulse-bar"
        buttonTestId="ops-cutover-pulse-btn"
        title="컷오버 게이트 · 라이브 헬스 펄스"
        alertActive={readiness.hasActionableAlert || summary.degradedReasons.length > 0}
        className="my-3"
        segments={[
          {
            id: "verified",
            label: "검증 정상 게이트",
            count: [
              readiness.migrationAligned,
              summary.deploymentLedger.standingApprovalOk,
              codeScanningOk === true,
              mobile3dOk === true,
            ].filter(Boolean).length,
            tone: "good",
          },
          {
            id: "alert",
            label: "경보·불일치",
            count:
              (codeScanningOk === false ? 1 : 0) +
              (mobile3dOk === false ? 1 : 0) +
              (!readiness.migrationAligned ? 1 : 0) +
              (!summary.deploymentLedger.standingApprovalOk ? 1 : 0),
            tone: "bad",
          },
          {
            id: "unmeasured",
            label: "실측 대기",
            count: (codeScanningOk === undefined ? 1 : 0) + (mobile3dOk === undefined ? 1 : 0),
            tone: "warn",
          },
          {
            id: "live-health",
            label: "라이브 헬스 통과",
            count: summary.liveHealth.passed,
            tone: "muted",
          },
        ]}
      />

      <svg
        viewBox="0 0 640 84"
        className="my-4 w-full text-fg"
        aria-hidden="true"
      >
        <rect x="4" y="10" width="136" height="64" rx="10" fill="var(--admin-panel, var(--color-panel))" stroke="var(--admin-line, currentColor)" strokeWidth="1.4" />
        <text x="16" y="34" fill="currentColor" fontSize="12" fontWeight="700">1. 코드 기준</text>
        <text x="16" y="54" fill="currentColor" fillOpacity="0.7" fontSize="11">GitHub main · 40자리 SHA</text>
        <path d="M144 42h24m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

        <rect x="172" y="10" width="136" height="64" rx="10" fill="var(--admin-panel, var(--color-panel))" stroke="var(--admin-line, currentColor)" strokeWidth="1.4" />
        <text x="184" y="34" fill="currentColor" fontSize="12" fontWeight="700">2. 빌드 · 컨테이너</text>
        <text x="184" y="54" fill="currentColor" fillOpacity="0.7" fontSize="11">GHCR 불변 이미지</text>
        <path d="M312 42h24m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

        <rect x="340" y="10" width="136" height="64" rx="10" fill="var(--admin-panel, var(--color-panel))" stroke="var(--admin-accent, currentColor)" strokeWidth="1.5" />
        <text x="352" y="34" fill="currentColor" fontSize="12" fontWeight="700">3. 정적 웹 · 엣지</text>
        <text x="352" y="54" fill="currentColor" fillOpacity="0.7" fontSize="11">Cloudflare 정적 호스팅</text>
        <path d="M480 42h24m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

        <rect x="508" y="10" width="128" height="64" rx="10" fill="var(--admin-panel, var(--color-panel))" stroke="var(--admin-good, currentColor)" strokeWidth="1.5" />
        <text x="520" y="34" fill="currentColor" fontSize="12" fontWeight="700">4. API · DB</text>
        <text x="520" y="54" fill="currentColor" fillOpacity="0.7" fontSize="11">서울 onpod · PostgreSQL</text>
      </svg>

      <div className="ops-cutover-metrics" aria-label="핵심 운영·배포 지표">
        <article className="ops-cutover-tile" data-ok={readiness.migrationAligned ? "true" : "false"}>
          <span className="ops-cutover-tile__label">DB 마이그레이션 원장</span>
          <strong className="ops-cutover-tile__value">{readiness.migrationBadge}</strong>
          <small>
            최신: <code>{summary.migrations.latestName ?? "미확인"}</code> · 드리프트{" "}
            {summary.migrations.missingFilesCount + summary.migrations.unregisteredFilesCount}건
          </small>
        </article>

        <article className="ops-cutover-tile" data-ok={summary.deploymentLedger.standingApprovalOk ? "true" : "false"}>
          <span className="ops-cutover-tile__label">배포 원장 · 승인 경계</span>
          <strong className="ops-cutover-tile__value">{readiness.deploymentApprovalLabel}</strong>
          <small>
            웹 {summary.deploymentLedger.webProvider} · API {summary.deploymentLedger.apiProvider}
          </small>
        </article>

        <article className="ops-cutover-tile" data-ok={codeScanningOk}>
          <span className="ops-cutover-tile__label">Code Scanning (CodeQL)</span>
          <strong className="ops-cutover-tile__value">{readiness.codeScanningLabel}</strong>
          <small>라이브 헬스: {readiness.liveHealthLabel}</small>
        </article>

        <article className="ops-cutover-tile" data-ok={mobile3dOk}>
          <span className="ops-cutover-tile__label">모바일 3D 감사</span>
          <strong className="ops-cutover-tile__value">{readiness.mobile3dLabel}</strong>
          <small>
            ERR_ABORTED {summary.mobile3dAudit.abortedRequests ?? "—"} · HTTP 오류{" "}
            {summary.mobile3dAudit.httpErrorCount ?? "—"}
          </small>
        </article>
      </div>

      {summary.degradedReasons.length > 0 && (
        <div role="alert" className="policy-alert">
          <strong>확인 필요 사유</strong>
          <ul>
            {summary.degradedReasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      <details className="rounded-xl border border-line/80 bg-panel/40 px-3.5 py-1" open={!compact}>
        <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-2">
          현역 인프라 원장 및 금지 명령 경계
        </summary>
        <dl className="ops-cutover-ledger-grid pb-2" aria-label="현역 인프라 및 금지 명령 경계">
          <div>
            <dt>현역 웹 / API</dt>
            <dd>
              <code>{summary.deploymentLedger.webUrl}</code> ({summary.deploymentLedger.webResource}) ·{" "}
              <code>{summary.deploymentLedger.apiUrl}</code> ({summary.deploymentLedger.apiResource})
            </dd>
          </div>
          <div>
            <dt>현역 데이터베이스</dt>
            <dd>
              {summary.deploymentLedger.databaseResource} ({summary.deploymentLedger.databaseEngine} · 내부 호스트 비노출)
            </dd>
          </div>
          <div>
            <dt>퇴역 공급자 (재도입 금지)</dt>
            <dd>{summary.deploymentLedger.retiredProviders.join(" · ") || "없음"}</dd>
          </div>
          <div>
            <dt>절대 금지 명령</dt>
            <dd>{summary.deploymentLedger.forbiddenCommands.join(" | ") || "없음"}</dd>
          </div>
        </dl>
      </details>

      <details className="ops-cutover-import" open={!compact}>
        <summary className="min-h-11">ops-dashboard --json 스냅샷 검증·반영 및 화이트리스트 JSON 내보내기</summary>
        <div className="ops-cutover-import__body">
          <p>
            <code>node scripts/ops-dashboard.mjs --json</code> 결과를 화이트리스트 스키마로 필터링해 반영해요.
          </p>
          <label>
            ops-dashboard JSON 입력
            <textarea
              rows={compact ? 4 : 6}
              value={rawInput}
              placeholder='{"schemaVersion":"1.0.0","migrations":{"ok":true,"totalCount":133,"diskCount":133,...}}'
              onChange={(event) => setRawInput(event.target.value)}
            />
          </label>
          <div className="policy-action-row">
            <button type="button" className="min-h-11" onClick={applyImportedJson}>
              화이트리스트 검증 후 반영
            </button>
            <button type="button" className="policy-btn--subtle min-h-11" onClick={previewWhitelistedExport}>
              화이트리스트 JSON 생성
            </button>
            {summary.sourceKind === "imported-ops-dashboard" && (
              <button type="button" className="policy-btn--subtle min-h-11" onClick={resetToBaseline}>
                기준 스냅샷으로 되돌리기
              </button>
            )}
          </div>
          {exportedPreview && (
            <pre className="ops-cutover-preview" aria-label="화이트리스트 검증 완료 JSON">
              {exportedPreview}
            </pre>
          )}
        </div>
      </details>
    </section>
  );
}
