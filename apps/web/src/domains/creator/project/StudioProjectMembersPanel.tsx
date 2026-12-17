/**
 * 팀 공유 프로젝트 멤버 패널.
 *
 * 소유자는 편집·검토·게스트를 초대하고 철회한다. 초대받은 사람은 여기서
 * 수락·거절하고, 참여 중인 공유 프로젝트로 이동한다. 권한 판정은 서버가
 * 하며 이 화면은 역할 표시와 요청만 맡는다.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  STUDIO_PROJECT_ROLE_LABELS,
  countBillableStudioProjectSeats,
  studioProjectRoleBilling,
  type StudioProjectAssignableRole,
} from "@toonstudio/contracts/studio-project-access";

import {
  createStudioProjectMemberClient,
  type StudioProjectAccessView,
  type StudioProjectMember,
} from "./studio-project-persistence-client";

export interface StudioProjectMembersPanelProps {
  readonly ownerId: string;
  readonly projectId: string;
  readonly currentUserId: string;
}

const buttonClass =
  "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";
const fieldClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg";

const STATUS_LABELS: Readonly<Record<StudioProjectMember["status"], string>> = {
  pending: "초대 대기",
  active: "참여 중",
  declined: "거절함",
  revoked: "철회됨",
};

export function StudioProjectMembersPanel(
  props: StudioProjectMembersPanelProps,
) {
  const client = useMemo(
    () =>
      createStudioProjectMemberClient({
        ownerId: props.ownerId,
        projectId: props.projectId,
      }),
    [props.ownerId, props.projectId],
  );
  const [access, setAccess] = useState<StudioProjectAccessView | null>(null);
  const [members, setMembers] = useState<readonly StudioProjectMember[]>([]);
  const [shared, setShared] = useState<readonly StudioProjectMember[]>([]);
  const [memberId, setMemberId] = useState("");
  const [role, setRole] = useState<StudioProjectAssignableRole>("editor");
  const [guestDays, setGuestDays] = useState(7);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [nextAccess, nextShared] = await Promise.all([
        client.access(),
        client.listSharedProjects(),
      ]);
      setAccess(nextAccess);
      setShared(nextShared);
      setMembers(
        nextAccess.permissions.read ? await client.listMembers() : [],
      );
      setError(null);
    } catch {
      setError("멤버 정보를 불러오지 못했어요.");
    }
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await refresh();
    } catch {
      setError("요청을 처리하지 못했어요. 식별자와 권한을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const invite = () =>
    run(async () => {
      await client.saveMember(memberId.trim(), {
        role,
        expiresAt:
          role === "guest"
            ? new Date(Date.now() + guestDays * 86_400_000).toISOString()
            : null,
      });
      setMemberId("");
      return "초대를 보냈어요. 상대가 수락하면 참여할 수 있어요.";
    });

  const ownInvite = shared.find(
    (member) =>
      member.ownerId === props.ownerId &&
      member.projectId === props.projectId &&
      member.status === "pending",
  );
  const otherShared = shared.filter(
    (member) =>
      member.ownerId !== props.ownerId || member.projectId !== props.projectId,
  );

  return (
    <section
      aria-label="팀 멤버"
      className="space-y-3 rounded-2xl border border-line bg-card p-4 text-fg [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">팀 멤버</h2>
        {access?.role ? (
          <span className="rounded-full border border-line px-2.5 py-1 text-xs font-semibold">
            내 역할 · {STUDIO_PROJECT_ROLE_LABELS[access.role]}
          </span>
        ) : null}
      </header>

      {ownInvite ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3">
          <p className="text-sm">
            {STUDIO_PROJECT_ROLE_LABELS[ownInvite.role]} 초대를 받았어요.
          </p>
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await client.respondInvite(true);
                return "초대를 수락했어요.";
              })
            }
          >
            수락
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await client.respondInvite(false);
                return "초대를 거절했어요.";
              })
            }
          >
            거절
          </button>
        </div>
      ) : null}

      {access?.permissions.manageMembers ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (memberId.trim()) void invite();
          }}
        >
          <label className="min-w-48 flex-1 text-xs font-semibold text-fg-2">
            초대할 계정 식별자
            <input
              className={`${fieldClass} mt-1 w-full`}
              value={memberId}
              onChange={(event) => setMemberId(event.target.value)}
              placeholder="계정 식별자"
              autoComplete="off"
            />
          </label>
          <label className="text-xs font-semibold text-fg-2">
            역할
            <select
              className={`${fieldClass} mt-1 block`}
              value={role}
              onChange={(event) =>
                setRole(event.target.value as StudioProjectAssignableRole)
              }
            >
              <option value="editor">편집 — 문서 작성</option>
              <option value="reviewer">검토 — 승인·수정 요청 · 좌석 무료</option>
              <option value="guest">게스트 — 기간 한정 검토 · 좌석 무료</option>
            </select>
          </label>
          {role === "guest" ? (
            <label className="text-xs font-semibold text-fg-2">
              기간
              <select
                className={`${fieldClass} mt-1 block`}
                value={guestDays}
                onChange={(event) => setGuestDays(Number(event.target.value))}
              >
                <option value={1}>1일</option>
                <option value={7}>7일</option>
                <option value={30}>30일</option>
              </select>
            </label>
          ) : null}
          <button
            type="submit"
            className={`${buttonClass} self-end`}
            disabled={busy || !memberId.trim()}
          >
            초대
          </button>
        </form>
      ) : null}

      <p className="text-xs text-fg-2">
        유료 좌석 {countBillableStudioProjectSeats({ includeOwner: true, members })}석
        · 검토·게스트는 좌석과 생성 크레딧 과금 대상이 아니에요.
      </p>

      {members.length > 0 ? (
        <ul className="space-y-1.5">
          {members.map((member) => (
            <li
              key={member.userId}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm"
            >
              <span className="font-semibold">{member.userId}</span>
              <span className="text-xs text-fg-2">
                {STUDIO_PROJECT_ROLE_LABELS[member.role]} ·{" "}
                {STATUS_LABELS[member.status]}
                {member.expiresAt
                  ? ` · ${new Date(member.expiresAt).toLocaleDateString("ko-KR")}까지`
                  : ""}
                {studioProjectRoleBilling(member.role).billableSeat
                  ? " · 유료 좌석"
                  : " · 좌석 무료"}
              </span>
              {access?.permissions.manageMembers &&
              member.status !== "revoked" ? (
                <button
                  type="button"
                  className={`${buttonClass} ml-auto`}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await client.revokeMember(member.userId);
                      return "멤버 권한을 철회했어요.";
                    })
                  }
                >
                  철회
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : access?.permissions.read ? (
        <p className="text-xs text-fg-2">
          아직 멤버가 없어요. 편집은 문서를 쓰고, 검토는 승인만 합니다.
        </p>
      ) : null}

      {otherShared.length > 0 ? (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold text-fg-2">참여 중인 프로젝트</h3>
          <ul className="flex flex-wrap gap-1.5">
            {otherShared.map((member) => (
              <li key={`${member.ownerId}:${member.projectId}`}>
                <Link
                  className={buttonClass}
                  to={`/studio/p/${encodeURIComponent(member.projectId)}/story?ownerId=${encodeURIComponent(member.ownerId)}`}
                >
                  {member.projectId} · {STUDIO_PROJECT_ROLE_LABELS[member.role]}
                  {member.status === "pending" ? " · 초대 대기" : ""}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="text-sm text-good">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </section>
  );
}
