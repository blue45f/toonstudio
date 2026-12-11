import { CheckCircle2, Lock, ShieldCheck, UserCog } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import {
  SECURITY_ROLE_CATALOG,
  createSecurityAuditEntry,
  evaluateSecurityPermission,
  resolveEffectivePermissions,
  type RoleAssignmentRecord,
  type SecurityAuditEntry,
  type SecurityPermissionId,
  type SecurityRoleId,
} from "@toonstudio/contracts/studio-security-rbac";

import {
  RBAC_ROLE_LABELS,
  RBAC_SAMPLE_MEMBER_NAMES,
  RBAC_SCOPE_LABELS,
  rbacPermissionLabel,
  type RbacBilingualLabel,
} from "./StudioSecurityRbacPanel.copy";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import { useStudioEcosystemStream } from "@/platform/use-studio-ecosystem-stream";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.collaboration.StudioSecurityRbacPanel";

type Bilingual = (ko: string, en: string) => string;

function pickLabel(bt: Bilingual, label: RbacBilingualLabel | undefined, fallback: string): string {
  return label ? bt(label.ko, label.en) : fallback;
}

function formatRoleLabel(bt: Bilingual, roleId: string): string {
  return pickLabel(bt, RBAC_ROLE_LABELS.get(roleId as SecurityRoleId), roleId);
}

function formatMemberName(bt: Bilingual, member: Pick<RoleAssignmentRecord, "userId" | "displayName">): string {
  const sample = RBAC_SAMPLE_MEMBER_NAMES.get(member.userId);
  return sample && sample.ko === member.displayName ? bt(sample.ko, sample.en) : member.displayName;
}

function formatAuditLogLine(
  bt: Bilingual,
  log: SecurityAuditEntry,
  assignments: readonly RoleAssignmentRecord[],
): string {
  const scopeLabel = pickLabel(bt, RBAC_SCOPE_LABELS[log.scopeType], log.scopeType);
  const target = assignments.find((m) => m.userId === log.targetUserId);
  const targetName = target ? formatMemberName(bt, target) : log.targetUserId;
  const roleChangeMatch = /^role\.changed:([^->]+)->(.+)$/u.exec(log.action);
  if (roleChangeMatch) {
    const prevRole = formatRoleLabel(bt, roleChangeMatch[1] ?? "");
    const nextRole = formatRoleLabel(bt, roleChangeMatch[2] ?? "");
    return bt(
      `[${scopeLabel}] ${targetName} 역할 변경: ${prevRole} → ${nextRole}`,
      `[${scopeLabel}] ${targetName} role changed: ${prevRole} → ${nextRole}`,
    );
  }
  return `[${scopeLabel}] ${targetName} — ${log.action}`;
}

export interface StudioSecurityRbacPanelProps {
  readonly initialAssignments?: readonly RoleAssignmentRecord[];
  readonly onRoleChanged?: (assignment: RoleAssignmentRecord, audit: SecurityAuditEntry) => void;
}

function sampleMemberName(userId: string): string {
  return RBAC_SAMPLE_MEMBER_NAMES.get(userId)?.ko ?? userId;
}

const DEFAULT_ASSIGNMENTS: readonly RoleAssignmentRecord[] = [
  {
    userId: "u-owner",
    displayName: sampleMemberName("u-owner"),
    roleId: "studio_owner",
    scopeType: "studio",
    scopeId: "studio-chronicle",
  },
  {
    userId: "u-line",
    displayName: sampleMemberName("u-line"),
    roleId: "line_assistant",
    scopeType: "work",
    scopeId: "work-gate-breaker",
  },
  {
    userId: "u-guest",
    displayName: sampleMemberName("u-guest"),
    roleId: "guest_reviewer",
    scopeType: "project",
    scopeId: "proj-s2-relaunch",
  },
];

const SIMULATED_PERMISSIONS: readonly SecurityPermissionId[] = [
  "manuscript:read",
  "manuscript:write_assigned_layer",
  "manuscript:write_all",
  "manuscript:export_raw",
  "ip:view_contracts",
  "rbac:manage_roles",
  "mcp:execute_draw",
];

export function StudioSecurityRbacPanel({
  initialAssignments = DEFAULT_ASSIGNMENTS,
  onRoleChanged,
}: StudioSecurityRbacPanelProps) {
  const bt = useBilingual(SCOPE);
  const headingId = useId();
  const isSampleRoster = initialAssignments === DEFAULT_ASSIGNMENTS;
  const [assignments, setAssignments] = useState<readonly RoleAssignmentRecord[]>(initialAssignments);
  const [selectedUserId, setSelectedUserId] = useState<string>(initialAssignments[1]?.userId ?? initialAssignments[0].userId);
  const [simulatedClientIp, setSimulatedClientIp] = useState("");
  const [auditLogs, setAuditLogs] = useState<SecurityAuditEntry[]>([]);
  const stream = useStudioEcosystemStream(true);
  const latestRbacEventId = useMemo(
    () => stream.events.find((e) => e.type === "rbac.role_assigned")?.id ?? null,
    [stream.events],
  );

  useEffect(() => {
    let active = true;
    void studioEcosystemClient
      .listAuditLogs()
      .then((res) => {
        if (!active || !Array.isArray(res?.items) || res.items.length === 0) return;
        setAuditLogs((prev) => {
          const remoteIds = new Set(res.items.map((item) => item.id));
          return [...res.items, ...prev.filter((item) => !remoteIds.has(item.id))].slice(0, 8);
        });
      })
      .catch(() => {
        // 오프라인/로컬 미리보기 환경에서는 로컬 감사 로그를 유지한다.
      });
    return () => {
      active = false;
    };
  }, [latestRbacEventId]);

  const selectedMember = useMemo(
    () => assignments.find((m) => m.userId === selectedUserId) ?? assignments[0],
    [assignments, selectedUserId],
  );
  const effectivePermissions = useMemo(
    () => resolveEffectivePermissions(selectedMember),
    [selectedMember],
  );
  const clientIp = simulatedClientIp.trim() || undefined;
  const watermarkEnforced = evaluateSecurityPermission(selectedMember, "manuscript:read", clientIp).enforceWatermark;
  const activeCount = effectivePermissions.length;

  const handleRoleUpdate = (nextRole: SecurityRoleId) => {
    const updated: RoleAssignmentRecord = { ...selectedMember, roleId: nextRole };
    setAssignments((prev) => prev.map((m) => (m.userId === updated.userId ? updated : m)));
    const audit = createSecurityAuditEntry({
      actorUserId: "u-owner",
      action: `role.changed:${selectedMember.roleId}->${nextRole}`,
      targetUserId: updated.userId,
      scopeType: updated.scopeType,
      scopeId: updated.scopeId,
    });
    setAuditLogs((prev) => [audit, ...prev].slice(0, 8));
    onRoleChanged?.(updated, audit);
    void studioEcosystemClient
      .assignRole({
        actorUserId: "u-owner",
        targetUserId: updated.userId,
        displayName: updated.displayName,
        roleId: nextRole,
        scopeType: updated.scopeType,
        scopeId: updated.scopeId,
      })
      .catch(() => {
        // 오프라인/로컬 미리보기 환경에서는 낙관적 감사 로그를 유지한다.
      });
  };

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-panel p-4 text-fg [overflow-wrap:break-word] [word-break:keep-all] sm:p-5"
      aria-labelledby={headingId}
    >
      <header className="flex flex-wrap items-center gap-2">
        {/* 보이는 제목은 바깥 펼침 머리가 맡는다. 여기서는 영역 이름만 남긴다. */}
        <h3 id={headingId} className="sr-only">
          {bt("역할별 권한", "Role permissions")}
        </h3>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-xs text-fg-2">
          <Lock className="size-3.5 shrink-0 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
          {stream.status === "connected"
            ? bt("최소 권한 · 워터마크 보호 · 실시간", "Least privilege · Watermark · Live")
            : bt("최소 권한 · 워터마크 보호 · 이 기기", "Least privilege · Watermark · This device")}
        </span>
      </header>

      <div className="grid gap-4 md:grid-cols-[248px_1fr]">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-xs font-medium text-fg-2">
            {isSampleRoster ? bt("예시 멤버와 범위", "Sample members & scope") : bt("멤버와 범위", "Members & scope")}
          </p>
          <div className="flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:flex-col md:overflow-visible md:pb-0">
            {assignments.map((member) => (
              <button
                key={member.userId}
                type="button"
                onClick={() => setSelectedUserId(member.userId)}
                className={`min-h-12 w-52 shrink-0 snap-start rounded-lg border px-3 py-2 text-left text-xs transition-colors duration-150 md:w-auto ${
                  member.userId === selectedMember.userId
                    ? "border-accent bg-accent-soft/60 font-medium text-fg"
                    : "border-line bg-card text-fg-2 hover:border-accent/45"
                }`}
              >
                <div className="truncate">{formatMemberName(bt, member)}</div>
                <div className="mt-0.5 truncate text-xs text-fg-3">
                  {pickLabel(bt, RBAC_SCOPE_LABELS[member.scopeType], member.scopeType)} · {formatRoleLabel(bt, member.roleId)}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-lg bg-card p-3.5 text-xs sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-1.5 font-medium text-fg">
              <UserCog className="size-4 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
              <span className="truncate">{formatMemberName(bt, selectedMember)}</span>
            </div>
            <select
              aria-label={bt("역할 선택", "Choose role")}
              value={selectedMember.roleId}
              onChange={(e) => handleRoleUpdate(e.target.value as SecurityRoleId)}
              className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-xs text-fg sm:w-auto"
            >
              {SECURITY_ROLE_CATALOG.map((role) => (
                <option key={role.id} value={role.id}>
                  {formatRoleLabel(bt, role.id)}
                </option>
              ))}
            </select>
          </div>

          <label className="flex flex-col gap-1 text-fg-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{bt("접속 IP로 확인 (선택)", "Check with a client IP (optional)")}</span>
            <input
              type="text"
              value={simulatedClientIp}
              onChange={(e) => setSimulatedClientIp(e.target.value)}
              placeholder={bt("예: 10.0.1.5", "e.g. 10.0.1.5")}
              className="min-h-11 rounded-lg border border-line bg-panel px-3 font-mono text-xs text-fg [word-break:normal] sm:w-56"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={bt("권한 허용 여부", "Permission results")}>
            {SIMULATED_PERMISSIONS.map((perm) => {
              const evalResult = evaluateSecurityPermission(selectedMember, perm, clientIp);
              const permLabel = rbacPermissionLabel(perm);
              return (
                <div
                  key={perm}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 sm:min-h-10 ${
                    evalResult.allowed
                      ? "border-good/35 bg-good/10 text-fg"
                      : "border-line bg-panel text-fg-3"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {evalResult.allowed ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-good" aria-hidden="true" />
                    ) : (
                      <Lock className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
                    )}
                    <span className="truncate">{bt(permLabel.ko, permLabel.en)}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${evalResult.allowed ? "bg-good/15 text-good" : "bg-raised text-fg-3"}`}>
                    {evalResult.allowed ? bt("허용", "Allowed") : bt("차단", "Blocked")}
                  </span>
                </div>
              );
            })}
          </div>

          <p className="flex items-center gap-1.5 text-xs tabular-nums text-fg-3">
            <ShieldCheck className="size-3.5 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
            {bt(
              `켜진 권한 ${activeCount}개 · 워터마크 ${watermarkEnforced ? "켜짐" : "꺼짐"}`,
              `${activeCount} active ${activeCount === 1 ? "permission" : "permissions"} · Watermark ${watermarkEnforced ? "on" : "off"}`,
            )}
          </p>
        </div>
      </div>

      {auditLogs.length > 0 && (
        <div className="rounded-lg bg-card p-3 text-xs text-fg-3">
          <p className="mb-1.5 font-medium text-fg-2">{bt("최근 감사 기록", "Recent audit log")}</p>
          <ul className="space-y-1 overflow-x-auto text-xs">
            {auditLogs.map((log) => (
              <li key={log.id} className="[word-break:keep-all]">
                {formatAuditLogLine(bt, log, assignments)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
