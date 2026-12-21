import { PlugZap, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { api, getApiErrorMessage } from "../../../platform/http/web-api";
import { useI18n } from "../../../shared/lib/i18n";
import { adminRestStatusText } from "../admin-i18n-loader";

import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

interface RuntimeProvider {
  id: string;
  name: string;
  category: string;
  status: "ready" | "manual" | "configuration-required" | "approval-required";
  executable: boolean;
  statusReason: string;
}

const PROVIDER_CATEGORY_LABELS: Readonly<Record<string, { ko: string; en: string }>> = {
  ai: { ko: "AI 연동", en: "AI" },
  automation: { ko: "자동화", en: "Automation" },
  analytics: { ko: "통계·분석", en: "Analytics" },
  auth: { ko: "인증·계정", en: "Auth" },
  collab: { ko: "협업", en: "Collaboration" },
  commerce: { ko: "상거래", en: "Commerce" },
  community: { ko: "커뮤니티", en: "Community" },
  email: { ko: "이메일", en: "Email" },
  legal: { ko: "저작권·법무", en: "Legal" },
  media: { ko: "미디어·생성", en: "Media" },
  ops: { ko: "운영·인프라", en: "Operations" },
  payment: { ko: "결제·정산", en: "Payments" },
  publish: { ko: "연재·발행", en: "Publishing" },
  publishing: { ko: "연재·발행", en: "Publishing" },
  reference: { ko: "참고 자료", en: "Reference" },
  resources: { ko: "창작 자료", en: "Resources" },
  search: { ko: "검색", en: "Search" },
  storage: { ko: "저장소", en: "Storage" },
};

function formatProviderCategory(category: string, ko: boolean): string {
  const key = category.trim().toLowerCase();
  const mapped = PROVIDER_CATEGORY_LABELS[key];
  if (mapped) return ko ? mapped.ko : mapped.en;
  return category.replace(/[-_]+/g, " ");
}

/** 상태 코드를 그대로 보여 주지 않고 운영자 언어로 바꾼다. */
const PROVIDER_STATUS_LABELS: Record<RuntimeProvider["status"], { ko: string; en: string }> = {
  ready: { ko: "준비됨", en: "Ready" },
  manual: { ko: "수동 처리", en: "Manual" },
  "configuration-required": { ko: "설정 필요", en: "Configuration required" },
  "approval-required": { ko: "승인 필요", en: "Approval required" },
};

interface RuntimeResponse {
  generatedAt: string;
  totalProviders: number;
  ready: number;
  manual: number;
  configurationRequired: number;
  approvalRequired: number;
  providers: readonly RuntimeProvider[];
}

export function AdminIntegrations() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const [runtime, setRuntime] = useState<RuntimeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void api.get<RuntimeResponse>("/integrations/runtime")
      .then((response) => { if (!cancelled) setRuntime(response); })
      .catch(async (reason: unknown) => {
        if (!cancelled) setError(await getApiErrorMessage(reason, adminRestStatusText("adminRest.status.integrations.loadFailed", "연동 운영 상태를 불러오지 못했어요.")));
      });
    return () => { cancelled = true; };
  }, [refreshKey]);

  return (
    <section id="integrations" className="rounded-2xl border border-line bg-card p-5" aria-labelledby="admin-integrations-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-accent"><PlugZap size={14} aria-hidden /> {ko ? "연동 운영 현황" : "Integration runtime"}</p>
          <h2 id="admin-integrations-title" className="mt-1 text-xl font-bold text-fg">{ko ? "외부 연동 운영 콘솔" : "External integration operations"}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
            {ko ? "공급자별 설정·승인 상태를 확인해요(비밀 값 미포함)." : "Inspect provider configuration and approval states (no secret values returned)."}
          </p>
        </div>
        <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-fg-2">
          <RefreshCw size={15} aria-hidden /> {ko ? "새로고침" : "Refresh"}
        </button>
      </div>

      {error ? <p className="mt-5 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger">{error}</p> : null}
      {!runtime && !error ? <p className="mt-5 text-sm text-fg-2" aria-busy="true">{ko ? "상태 확인 중" : "Loading status"}</p> : null}
      {runtime ? (
        <>
          <AdminConsoleVisualHud
            className="mt-4"
            title={ko ? "외부 공급자 준비·대기 분포" : "External provider readiness mix"}
            alertActive={runtime.configurationRequired + runtime.approvalRequired > 0}
            segments={[
              { id: "ready", label: ko ? "준비됨" : "Ready", count: runtime.ready, tone: "good" },
              { id: "manual", label: ko ? "수동" : "Manual", count: runtime.manual, tone: "muted" },
              { id: "config", label: ko ? "설정 필요" : "Config", count: runtime.configurationRequired, tone: "warn" },
              { id: "approval", label: ko ? "승인 필요" : "Approval", count: runtime.approvalRequired, tone: "bad" },
            ]}
          />
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              [ko ? "전체" : "Total", runtime.totalProviders],
              [ko ? "준비됨" : "Ready", runtime.ready],
              [ko ? "수동" : "Manual", runtime.manual],
              [ko ? "설정 필요" : "Config", runtime.configurationRequired],
              [ko ? "승인 필요" : "Approval", runtime.approvalRequired],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-line bg-panel/50 p-3">
                <p className="text-xs text-fg-3">{label}</p><p className="mt-1 text-2xl font-bold text-fg">{value}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 overflow-x-auto rounded-xl border border-line">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-panel text-xs tracking-wide text-fg-3">
                <tr>
                  <th scope="col" className="px-3 py-3">{ko ? "공급자" : "Provider"}</th>
                  <th scope="col" className="px-3 py-3">{ko ? "분류" : "Category"}</th>
                  <th scope="col" className="px-3 py-3">{ko ? "상태" : "Status"}</th>
                  <th scope="col" className="px-3 py-3">{ko ? "사유" : "Reason"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runtime.providers.map((provider) => (
                  <tr key={provider.id}>
                    <td className="px-3 py-3 font-semibold text-fg">{provider.name}</td>
                    <td className="px-3 py-3 text-fg-2">{formatProviderCategory(provider.category, ko)}</td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${provider.executable ? "bg-good/10 text-good" : "bg-warn/10 text-warn"}`}>
                        {PROVIDER_STATUS_LABELS[provider.status]
                          ? (ko ? PROVIDER_STATUS_LABELS[provider.status].ko : PROVIDER_STATUS_LABELS[provider.status].en)
                          : provider.status}
                      </span>
                    </td>
                    <td className="max-w-xl px-3 py-3 text-xs leading-5 text-fg-3">{provider.statusReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-fg-3">{ko ? "마지막 계산" : "Last calculated"}: {new Date(runtime.generatedAt).toLocaleString()}</p>
        </>
      ) : null}
    </section>
  );
}
