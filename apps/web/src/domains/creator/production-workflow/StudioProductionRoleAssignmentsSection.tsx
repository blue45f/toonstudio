import { Plus, Trash2, Users } from "lucide-react";
import { useMemo, useState } from "react";

import {
  ACCESS_ROLE_LABELS,
  MANUAL_MEMBER_SELECTION,
  ROLE_LABELS,
  createProductionOperationId,
  type StudioProductionRoleCandidate,
} from "./production-operations-constants";
import { applyProductionRoleAssignment } from "./production-role-assignment";
import {
  STUDIO_PRODUCTION_ROLES,
  type ProductionHierarchyNode,
  type ProductionRole,
  type ProductionWorkspace,
} from "./studio-production-workspace-runtime";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export function StudioProductionRoleAssignmentsSection({
  workspace,
  orderedHierarchy,
  canManageRoles,
  roleCandidates,
  onCommit,
}: {
  readonly workspace: ProductionWorkspace;
  readonly orderedHierarchy: readonly {
    readonly node: ProductionHierarchyNode;
    readonly depth: number;
  }[];
  readonly canManageRoles: boolean;
  readonly roleCandidates: readonly StudioProductionRoleCandidate[];
  readonly onCommit: (
    update: (current: ProductionWorkspace) => ProductionWorkspace,
    message: string,
  ) => void;
}) {
  const [memberSelection, setMemberSelection] = useState(MANUAL_MEMBER_SELECTION);
  const [memberName, setMemberName] = useState("");
  const [memberRole, setMemberRole] = useState<ProductionRole>("story");
  const [memberScope, setMemberScope] = useState("");

  const roleCandidateMap = useMemo(
    () => new Map(roleCandidates.map((candidate) => [candidate.memberId, candidate] as const)),
    [roleCandidates],
  );
  const selectedCandidate = memberSelection === MANUAL_MEMBER_SELECTION
    ? null
    : roleCandidateMap.get(memberSelection) ?? null;
  const selectedDisplayName = selectedCandidate?.displayName ?? memberName.trim();
  const recommendedRoles = selectedCandidate?.recommendedRoles ?? [];

  const addRoleAssignment = () => {
    const displayName = selectedDisplayName.trim();
    if (!displayName) return;
    onCommit((current) => applyProductionRoleAssignment(current, {
      assignmentId: createProductionOperationId("role"),
      memberId: selectedCandidate?.memberId ?? null,
      displayName,
      role: memberRole,
      hierarchyNodeId: memberScope || null,
    }), "제작 역할을 배정했어요. 협업 권한은 변경하지 않았어요.");
    if (!selectedCandidate) setMemberName("");
  };

  const removeRoleAssignment = (id: string) => {
    onCommit((current) => ({
      ...current,
      roleAssignments: current.roleAssignments.filter((assignment) => assignment.id !== id),
      tasks: current.tasks.map((task) => ({
        ...task,
        assigneeIds: (task.assigneeIds ?? []).filter((candidate) => candidate !== id),
        reviewerIds: (task.reviewerIds ?? []).filter((candidate) => candidate !== id),
      })),
    }), "제작 역할 배정을 해제했어요.");
  };

  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <div className="flex items-center gap-2">
        <Users className="size-5 text-accent" aria-hidden="true" />
        <h2 className="text-sm font-bold">제작 역할 배정</h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-fg-2">
        제작 직무는 소유자, 편집, 댓글, 보기 같은 협업 권한과 별개예요. 실제 팀원을 연결한 뒤 프로젝트 전체 또는 장면별 책임을 배정하세요.
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <label className="grid gap-1 text-xs font-semibold text-fg-2">
          대상 팀원
          <select
            className="min-h-11 rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            value={memberSelection}
            onChange={(event) => {
              const selection = event.currentTarget.value;
              setMemberSelection(selection);
              const candidate = roleCandidateMap.get(selection);
              if (candidate?.recommendedRoles?.[0]) setMemberRole(candidate.recommendedRoles[0]);
              if (selection === MANUAL_MEMBER_SELECTION) setMemberName("");
            }}
            disabled={!canManageRoles}
          >
            <option value={MANUAL_MEMBER_SELECTION}>이름 직접 입력</option>
            {roleCandidates.map((candidate) => (
              <option key={candidate.memberId} value={candidate.memberId}>
                {candidate.displayName}
                {candidate.isCurrentUser ? " (나)" : ""}
                {candidate.accessRole
                  ? ` · ${ACCESS_ROLE_LABELS[candidate.accessRole] ?? candidate.accessRole}`
                  : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-fg-2">
          표시 이름
          <input
            className="min-h-11 rounded-xl border border-line bg-panel px-3 text-sm text-fg disabled:opacity-70"
            value={selectedCandidate?.displayName ?? memberName}
            onChange={(event) => setMemberName(event.currentTarget.value)}
            maxLength={240}
            placeholder="담당자 이름"
            disabled={!canManageRoles || Boolean(selectedCandidate)}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-fg-2">
          제작 직무
          <select
            className="min-h-11 rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            value={memberRole}
            onChange={(event) => setMemberRole(event.currentTarget.value as ProductionRole)}
            disabled={!canManageRoles}
          >
            {STUDIO_PRODUCTION_ROLES.map((role) => (
              <option key={role} value={role}>{ROLE_LABELS[role]}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-fg-2">
          적용 범위
          <select
            className="min-h-11 rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            value={memberScope}
            onChange={(event) => setMemberScope(event.currentTarget.value)}
            disabled={!canManageRoles}
          >
            <option value="">프로젝트 전체</option>
            {orderedHierarchy.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {`${"· ".repeat(Math.min(depth, 4))}${node.title}`}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={cn(buttonClass({ size: "sm" }), "self-end")}
          onClick={addRoleAssignment}
          disabled={!canManageRoles || !selectedDisplayName}
        >
          <Plus className="size-4" aria-hidden="true" />
          역할 배정
        </button>
      </div>

      {selectedCandidate ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3 text-xs text-fg-2">
          <p>
            협업 권한: <strong className="text-fg">
              {selectedCandidate.accessRole
                ? ACCESS_ROLE_LABELS[selectedCandidate.accessRole] ?? selectedCandidate.accessRole
                : "별도 권한 없음"}
            </strong>
            <span className="ml-2 text-fg-3">제작 직무를 배정해도 이 권한은 바뀌지 않아요.</span>
          </p>
          {recommendedRoles.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="font-bold text-accent">프로필 추천</span>
              {recommendedRoles.map((role) => (
                <button
                  key={role}
                  type="button"
                  aria-pressed={memberRole === role}
                  className={cn(
                    "min-h-8 rounded-full border px-2.5 text-xs font-bold transition-colors",
                    memberRole === role
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:border-accent/40 hover:text-fg",
                  )}
                  onClick={() => setMemberRole(role)}
                  disabled={!canManageRoles}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {workspace.roleAssignments.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-2">
          아직 제작 역할이 배정되지 않았어요.
        </p>
      ) : (
        <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {workspace.roleAssignments.map((assignment) => {
            const scope = assignment.hierarchyNodeId
              ? workspace.hierarchy.find((node) => node.id === assignment.hierarchyNodeId)?.title
              : "프로젝트 전체";
            const linkedCandidate = assignment.memberId
              ? roleCandidateMap.get(assignment.memberId)
              : null;
            return (
              <article key={assignment.id} className="rounded-xl border border-line bg-panel p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold">{assignment.displayName}</h3>
                    <p className="mt-1 text-xs text-fg-2">
                      {assignment.roles.map((role) => ROLE_LABELS[role]).join(" · ")}
                    </p>
                    {linkedCandidate ? (
                      <p className="mt-1 truncate text-xs text-fg-3">
                        협업 권한 · {linkedCandidate.accessRole
                          ? ACCESS_ROLE_LABELS[linkedCandidate.accessRole] ?? linkedCandidate.accessRole
                          : "별도 권한 없음"}
                      </p>
                    ) : assignment.memberId ? (
                      <p className="mt-1 truncate text-xs text-fg-3">연결된 팀 멤버</p>
                    ) : (
                      <p className="mt-1 truncate text-xs text-fg-3">직접 입력한 담당자</p>
                    )}
                    <p className="mt-1 truncate text-xs text-fg-3">{scope}</p>
                  </div>
                  <button
                    type="button"
                    className={buttonClass({ variant: "quiet", size: "icon" })}
                    onClick={() => removeRoleAssignment(assignment.id)}
                    disabled={!canManageRoles}
                    aria-label={`${assignment.displayName} 역할 해제`}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
