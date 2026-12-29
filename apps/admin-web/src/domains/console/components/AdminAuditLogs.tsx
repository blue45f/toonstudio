import { History, Search, FileText } from "lucide-react";
import { useState, useEffect, useCallback } from "react";

import { adminButtonClass, adminFetch, formatDate } from "../../../platform/http/admin-console-client";
import { ReadRequestScope } from "../../../platform/http/web-api";
import { useT } from "../../../shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminDialog, AdminEmptyState, AdminSpinner, LiveAutoRefresh } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminAuditLogs", ko, en);


const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  USER_BAN: "회원 이용 제한",
  USER_UNBAN: "회원 제한 해제",
  IP_BAN: "IP 차단 등록",
  IP_UNBAN: "IP 차단 해제",
  SESSION_REVOKE: "세션 전체 만료",
  REPORT_RESOLVE: "신고 처리 완료",
  REPORT_DISMISS: "신고 기각",
  ASSET_HIDE: "에셋 숨김 처리",
  ASSET_RESTORE: "에셋 복원",
  PLAN_UPDATE: "요금제 정책 변경",
  CONFIG_UPDATE: "운영 설정 변경",
  PROMO_UPDATE: "프로모션 설정 변경",
  CAMPAIGN_UPDATE: "캠페인 설정 변경",
  VERIFICATION_APPROVE: "사업자 인증 승인",
  VERIFICATION_REJECT: "사업자 인증 보완 요청",
  OPERATION_POLICY_APPLY: "운영 모드 정책 적용",
};

const AUDIT_TARGET_LABELS: Readonly<Record<string, string>> = {
  user: "회원 계정",
  member: "회원 계정",
  ip_rule: "IP 차단 규칙",
  session: "로그인 세션",
  report: "신고 내역",
  asset: "에셋",
  resource: "창작 리소스",
  plan: "요금제",
  config: "운영 설정",
  policy: "운영 정책",
  promo: "프로모션",
  campaign: "캠페인",
  verification: "사업자 인증",
  business_inquiry: "비즈니스 문의",
};

function formatAuditAction(action: string): string {
  const normalized = action.trim().toUpperCase().replace(/[.-]+/g, "_");
  return AUDIT_ACTION_LABELS[normalized] ?? action.replace(/[_.-]+/g, " ");
}

function formatAuditTarget(targetType: string): string {
  const normalized = targetType.trim().toLowerCase().replace(/[-.]+/g, "_");
  return AUDIT_TARGET_LABELS[normalized] ?? targetType.replace(/[_.-]+/g, " ");
}

export interface AuditLogItem {
  id: string;
  adminId: string;
  adminEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}
interface AdminAuditLogsProps {
  userId: string;
}

export function AdminAuditLogs({ userId }: AdminAuditLogsProps) {
  const [requests] = useState(() => new ReadRequestScope());
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  // Modal detail
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const loadData = useCallback(async () => {
    const request = requests.begin();
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      const queryStr = params.toString() ? `?${params.toString()}` : "";
      const res = await adminFetch<{ items: AuditLogItem[] }>(`/audit-logs${queryStr}`, userId, { signal: request.signal });
      if (!request.isCurrent()) return;
      setLogs(res.items ?? []);
    } catch (err) {
      if (!request.isCurrent()) return;
      setError(err instanceof Error ? err.message : t("admin.auditLogs.loadError"));
    } finally {
      if (request.isCurrent()) setLoading(false);
    }
  }, [userId, search, t, requests]);

  useEffect(() => {
    void loadData();
    return () => requests.cancel();
  }, [loadData, requests]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-line p-6 rounded-2xl">
        <div>
          <h2 className="text-xl font-bold text-fg flex items-center gap-2">
            <History className="w-5 h-5 text-accent" aria-hidden="true" />
            {t("admin.auditLogs.title")}
          </h2>
          <p className="text-sm text-fg-3 mt-1">
            {t("admin.auditLogs.desc")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <LiveAutoRefresh onRefresh={() => void loadData()} loading={loading} />
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-fg-3 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              placeholder={t("admin.auditLogs.searchPlaceholder")}
              aria-label={t("admin.auditLogs.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 w-full pl-9 pr-3 py-2 bg-canvas border border-line rounded-xl text-xs text-fg focus:outline-none focus:border-accent"
            />
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad"
        >
          <span>{error}</span>
          <button
            type="button"
            className={adminButtonClass("ghost")}
            onClick={() => void loadData()}
          >
            {t("admin.ui.retry")}
          </button>
        </div>
      )}

      {loading ? (
        <AdminSpinner />
      ) : error && logs.length === 0 ? null : logs.length === 0 ? (
        <AdminEmptyState
          icon={<History size={20} />}
          title={t("admin.auditLogs.empty")}
        />
      ) : (
        <>
          {(() => {
            let securityCount = 0;
            let moderationCount = 0;
            let configCount = 0;
            for (const log of logs) {
              const norm = log.action.trim().toUpperCase().replace(/[.-]+/g, "_");
              if (norm.includes("BAN") || norm.includes("REVOKE")) securityCount += 1;
              else if (norm.includes("REPORT") || norm.includes("ASSET") || norm.includes("VERIFICATION")) moderationCount += 1;
              else configCount += 1;
            }
            return (
              <AdminConsoleVisualHud
                title={bi("감사 이벤트 유형 분포", "Audit event category mix")}
                alertActive={securityCount > 0}
                segments={[
                  { id: "security", label: bi("보안·제재", "Security & bans"), count: securityCount, tone: "bad" },
                  { id: "moderation", label: bi("신고·검수", "Moderation"), count: moderationCount, tone: "warn" },
                  { id: "config", label: bi("정책·설정", "Policy & config"), count: configCount, tone: "good" },
                ]}
              />
            );
          })()}
          <div className="bg-card border border-line rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-sm text-fg-2">
              <thead className="bg-panel text-fg-3 font-medium uppercase text-xs border-b border-line">
                <tr>
                  <th scope="col" className="p-4">{t("admin.security.thDate")}</th>
                  <th scope="col" className="p-4">{t("admin.auditLogs.thAdmin")}</th>
                  <th scope="col" className="p-4">{t("admin.auditLogs.thAction")}</th>
                  <th scope="col" className="p-4">{t("admin.auditLogs.thTarget")}</th>
                  <th scope="col" className="p-4 text-right">{t("admin.auditLogs.thDetail")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-raised/30 transition-colors">
                    <td className="p-4 text-fg-3 text-xs font-mono">{formatDate(log.createdAt)}</td>
                    <td className="p-4 font-medium text-fg">{log.adminEmail || log.adminId}</td>
                    <td className="p-4">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent/20 text-accent border border-accent/30">
                        {formatAuditAction(log.action)}
                      </span>
                    </td>
                    <td className="p-4 text-fg-2 text-xs">
                      {formatAuditTarget(log.targetType)} {log.targetId ? `(${log.targetId})` : ""}
                    </td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="min-h-11 px-3 py-2 text-accent hover:bg-accent/10 rounded-lg transition-colors inline-flex items-center gap-1 text-xs font-medium"
                      >
                        <FileText className="w-4 h-4" aria-hidden="true" />
                        {t("admin.auditLogs.view")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AdminDialog
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? `${t("admin.auditLogs.modalTitle")} (${selectedLog.id.slice(0, 8)})` : ""}
        closeLabel={t("admin.auditLogs.close")}
        footer={
          <button
            type="button"
            onClick={() => setSelectedLog(null)}
            className={adminButtonClass("ghost")}
          >
            {t("admin.auditLogs.close")}
          </button>
        }
      >
        {selectedLog ? (
          <div className="space-y-2 text-fg-2 bg-canvas p-4 rounded-xl border border-line text-xs">
            <p><span className="font-semibold text-fg-3">수행 작업:</span> {formatAuditAction(selectedLog.action)}</p>
            <p><span className="font-semibold text-fg-3">관리자 이메일:</span> {selectedLog.adminEmail || "—"}</p>
            <p><span className="font-semibold text-fg-3">대상:</span> {formatAuditTarget(selectedLog.targetType)} / {selectedLog.targetId || "—"}</p>
            <p><span className="font-semibold text-fg-3">기록 시각:</span> {formatDate(selectedLog.createdAt)}</p>
            <details className="pt-2">
              <summary className="cursor-pointer font-medium text-fg-3 hover:text-fg">상세 기록 원문 (개발자 참고)</summary>
              <pre className="mt-2 p-3 bg-card rounded-lg text-accent overflow-x-auto border border-line font-mono">
                {JSON.stringify(selectedLog.details, null, 2)}
              </pre>
            </details>
          </div>
        ) : null}
      </AdminDialog>
    </div>
  );
}
