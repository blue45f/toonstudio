/**
 * AdminIncidentStatus — 서비스 상태·장애 알림 관리자 화면.
 *
 * 한눈에 보이게: 큰 상태 배지, 가동률 막대, 기능별 상태 점,
 * 미해결 장애 목록(확인 버튼), 최근 장애 이력. 가독성과 시각화를 우선한다.
 */
import { useCallback, useEffect, useState } from "react";

import { adminFetch } from "../../../platform/http/admin-console-client";
import { getApiErrorMessage } from "../../../platform/http/web-api";

import { AdminNotice, AdminSpinner } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";


type ServiceStatus = "ok" | "degraded" | "down";
type CapabilityState = "available" | "degraded" | "unavailable";

interface IncidentDto {
  readonly id: string;
  readonly kind: string;
  readonly severity: "critical" | "major" | "minor";
  readonly status: "open" | "acknowledged" | "resolved";
  readonly title: string;
  readonly detail: string;
  readonly failedCapabilities: readonly string[];
  readonly startedAt: string;
  readonly resolvedAt: string | null;
  readonly acknowledgedAt: string | null;
  readonly acknowledgedBy: string | null;
  readonly lastAlertAt: string | null;
  readonly alertCount: number;
}

interface UptimeSummary {
  readonly uptimePercent: number | null;
  readonly totalChecks: number;
  readonly failedChecks: number;
  readonly windowMinutes: number;
}

interface IncidentStatusSnapshot {
  readonly enabled: boolean;
  readonly senderKind: "resend" | "log";
  readonly alertEmailConfigured: boolean;
  readonly status: ServiceStatus;
  readonly summary: string;
  readonly checkedAt: string | null;
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  readonly uptime24h: UptimeSummary;
  readonly uptime7d: UptimeSummary;
  readonly openIncidents: readonly IncidentDto[];
  readonly recentIncidents: readonly IncidentDto[];
}

const CAPABILITY_LABELS: Record<string, string> = {
  publicCatalog: "공개 카탈로그",
  authSession: "로그인 세션",
  communityRead: "커뮤니티 읽기",
  communityWrite: "커뮤니티 쓰기",
  marketplaceRead: "마켓 읽기",
  studioLocalEditing: "스튜디오 로컬 편집",
  studioProjectRead: "스튜디오 프로젝트 읽기",
  studioCloudSave: "스튜디오 클라우드 저장",
  realtimeCollaboration: "실시간 협업",
  publishing: "발행",
  serverAi: "서버 AI",
};

const STATUS_LABEL: Record<ServiceStatus, string> = {
  ok: "정상",
  degraded: "저하",
  down: "장애",
};

const STATUS_COLOR: Record<ServiceStatus, string> = {
  ok: "var(--color-good)",
  degraded: "var(--color-warn)",
  down: "var(--color-bad)",
};

const SEVERITY_LABEL: Record<IncidentDto["severity"], string> = {
  critical: "긴급",
  major: "주요",
  minor: "경미",
};

const SEVERITY_COLOR: Record<IncidentDto["severity"], string> = {
  critical: "var(--color-bad)",
  major: "var(--color-warn)",
  minor: "var(--color-good)",
};

const INCIDENT_STATUS_LABEL: Record<IncidentDto["status"], string> = {
  open: "진행 중",
  acknowledged: "확인됨",
  resolved: "복구됨",
};

const CAPABILITY_DOT: Record<CapabilityState, string> = {
  available: "var(--color-good)",
  degraded: "var(--color-warn)",
  unavailable: "var(--color-bad)",
};

const CAPABILITY_LABEL: Record<CapabilityState, string> = {
  available: "정상",
  degraded: "느림",
  unavailable: "멈춤",
};

const formatDateTime = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString("ko-KR") : "—";

function UptimeBar({ label, summary }: { label: string; summary: UptimeSummary }) {
  const percent = summary.uptimePercent;
  const fillColor =
    percent === null
      ? "var(--color-warn)"
      : percent >= 99
        ? "var(--color-good)"
        : percent >= 95
          ? "var(--color-warn)"
          : "var(--color-bad)";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-fg">{label}</span>
        <span className="text-xs text-fg-3">
          {percent === null
            ? "기록 없음"
            : `가동률 ${percent}% · 점검 ${summary.totalChecks}회 · 실패 ${summary.failedChecks}회`}
        </span>
      </div>
      <div
        className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border border-line bg-panel"
        role="progressbar"
        aria-valuenow={percent ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} 가동률`}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${percent ?? 0}%`, backgroundColor: fillColor }}
        />
      </div>
    </div>
  );
}

export function AdminIncidentStatus({ uid }: { uid: string }) {
  const [snapshot, setSnapshot] = useState<IncidentStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await adminFetch<IncidentStatusSnapshot>(
        "/incident-status",
        uid,
      );
      setSnapshot(next);
    } catch (caught) {
      setError(await getApiErrorMessage(caught, "장애 상태를 불러오지 못했어요."));
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    void load();
  }, [load]);

  const runCheck = async () => {
    if (acting) return;
    setActing(true);
    setActionMessage(null);
    try {
      const result = await adminFetch<{ summary: string }>(
        "/incident-monitor/check",
        uid,
        { method: "POST" },
      );
      setActionMessage(`점검 완료: ${result.summary}`);
      await load();
    } catch (caught) {
      setActionMessage(`점검 실패: ${await getApiErrorMessage(caught, "점검을 마치지 못했어요.")}`);
    } finally {
      setActing(false);
    }
  };

  const sendTestAlert = async () => {
    if (acting) return;
    setActing(true);
    setActionMessage(null);
    try {
      const result = await adminFetch<{ delivered: boolean; reason?: string }>(
        "/incident-monitor/test-alert",
        uid,
        { method: "POST" },
      );
      setActionMessage(
        result.delivered
          ? "테스트 알림을 보냈어요. 대표 메일함을 확인해 주세요."
          : "테스트 알림을 보내지 못했어요. 알림 발송 설정(Resend·대표 메일)을 확인해 주세요.",
      );
    } catch (caught) {
      setActionMessage(`테스트 알림 실패: ${await getApiErrorMessage(caught, "알림을 보내지 못했어요.")}`);
    } finally {
      setActing(false);
    }
  };

  const acknowledge = async (id: string) => {
    if (acting) return;
    setActing(true);
    setActionMessage(null);
    try {
      await adminFetch(`/incidents/${id}/acknowledge`, uid, {
        method: "POST",
      });
      setActionMessage("장애를 확인했어요.");
      await load();
    } catch (caught) {
      setActionMessage(`확인 실패: ${await getApiErrorMessage(caught, "확인 처리를 하지 못했어요.")}`);
    } finally {
      setActing(false);
    }
  };

  if (loading && !snapshot) return <AdminSpinner />;
  if (error && !snapshot) {
    return <AdminNotice title="상태를 불러오지 못했어요." body={error} />;
  }
  if (!snapshot) return null;

  const capabilityEntries = Object.entries(snapshot.capabilities);

  return (
    <div className="flex flex-col gap-4">
      {/* 현재 상태 배너 */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3">
        <span
          aria-hidden
          className="inline-block h-4 w-4 shrink-0 rounded-full"
          style={{ backgroundColor: STATUS_COLOR[snapshot.status] }}
        />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-fg">
            지금 상태: {STATUS_LABEL[snapshot.status]}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {snapshot.summary}
          </p>
        </div>
        <span className="text-xs text-fg-3">
          마지막 점검 {formatDateTime(snapshot.checkedAt)}
        </span>
      </div>

      {/* 가동률 */}
      <div className="flex flex-col gap-3">
        <UptimeBar label="최근 24시간" summary={snapshot.uptime24h} />
        <UptimeBar label="최근 7일" summary={snapshot.uptime7d} />
      </div>

      {capabilityEntries.length > 0 ? (
        <AdminConsoleVisualHud
          title="핵심 서비스 기능 가동 분포"
          alertActive={snapshot.status !== "ok" || snapshot.openIncidents.length > 0}
          segments={[
            {
              id: "available",
              label: "정상",
              count: capabilityEntries.filter(([, s]) => s === "available").length,
              tone: "good",
            },
            {
              id: "degraded",
              label: "느림",
              count: capabilityEntries.filter(([, s]) => s === "degraded").length,
              tone: "warn",
            },
            {
              id: "unavailable",
              label: "멈춤",
              count: capabilityEntries.filter(([, s]) => s === "unavailable").length,
              tone: "bad",
            },
          ]}
        />
      ) : null}

      {/* 기능별 상태 */}
      {capabilityEntries.length > 0 && (
        <div>
          <p className="text-xs font-medium text-fg">기능별 상태</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {capabilityEntries.map(([name, state]) => (
              <li
                key={name}
                className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2"
              >
                <span
                  aria-hidden
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CAPABILITY_DOT[state] }}
                />
                <span className="min-w-0 flex-1 truncate text-xs text-fg">
                  {CAPABILITY_LABELS[name] ?? name}
                </span>
                <span className="text-xs text-fg-3">
                  {CAPABILITY_LABEL[state]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 미해결 장애 */}
      <div>
        <p className="text-xs font-medium text-fg">
          미해결 장애 ({snapshot.openIncidents.length}건)
        </p>
        {snapshot.openIncidents.length === 0 ? (
          <p className="mt-2 text-xs text-fg-3">
            미해결 장애가 없어요.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {snapshot.openIncidents.map((incident) => (
              <li
                key={incident.id}
                className="rounded-lg border border-line bg-panel px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-semibold text-on-scrim"
                    style={{ backgroundColor: SEVERITY_COLOR[incident.severity] }}
                  >
                    {SEVERITY_LABEL[incident.severity]}
                  </span>
                  <span className="text-xs font-medium text-fg">
                    {incident.title}
                  </span>
                  <span className="text-xs text-fg-3">
                    {INCIDENT_STATUS_LABEL[incident.status]} ·{" "}
                    {formatDateTime(incident.startedAt)} 시작 · 알림{" "}
                    {incident.alertCount}회
                  </span>
                </div>
                {incident.failedCapabilities.length > 0 && (
                  <p className="mt-1 text-xs text-fg-3">
                    멈춘 기능: {incident.failedCapabilities.join(", ")}
                  </p>
                )}
                {incident.status === "open" && (
                  <button
                    type="button"
                    onClick={() => void acknowledge(incident.id)}
                    disabled={acting}
                    className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                  >
                    확인했어요
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 최근 장애 이력 */}
      {snapshot.recentIncidents.length > 0 && (
        <div>
          <p className="text-xs font-medium text-fg">최근 장애 이력</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {snapshot.recentIncidents.slice(0, 5).map((incident) => (
              <li key={incident.id} className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
                <span
                  aria-hidden
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: SEVERITY_COLOR[incident.severity] }}
                />
                <span className="text-fg">{incident.title}</span>
                <span>
                  {INCIDENT_STATUS_LABEL[incident.status]} ·{" "}
                  {formatDateTime(incident.startedAt)}
                  {incident.resolvedAt
                    ? ` → ${formatDateTime(incident.resolvedAt)} 복구`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 감시 설정 + 동작 */}
      <p className="text-xs leading-relaxed text-fg-3">
        감시 {snapshot.enabled ? "켜짐" : "꺼짐"} · 발송{" "}
        {snapshot.senderKind === "resend" ? "Resend 메일" : "로그 기록"} · 대표 메일{" "}
        {snapshot.alertEmailConfigured ? "설정됨" : "미설정"}
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={acting}
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-4 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
        >
          지금 점검
        </button>
        <button
          type="button"
          onClick={() => void sendTestAlert()}
          disabled={acting}
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-4 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
        >
          테스트 알림 보내기
        </button>
        <button
          type="button"
          onClick={() => void load()}
          disabled={acting}
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-4 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
        >
          새로고침
        </button>
      </div>

      {actionMessage && (
        <AdminNotice title="알림" body={actionMessage} />
      )}
      {error && snapshot && (
        <AdminNotice title="상태를 새로고침하지 못했어요." body={error} />
      )}
    </div>
  );
}
