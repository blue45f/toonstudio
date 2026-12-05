import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "@/shared/lib/store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { getApiErrorMessage } from "@/platform/api";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { TeamWorkspaceInvitePreview } from "@toonstudio/contracts/production-workspace";
import { OnboardingPackagePanel } from "./OnboardingPackagePanel";
import { parseProductionRolePresetId, productionRolePreset } from "./production-manuscript-competitive-model";
import { acceptTeamInvite, previewTeamInvite } from "./team-workspace-api";
import {
  clearPendingTeamInvite,
  loadPendingTeamInvite,
  savePendingTeamInvite,
} from "./team-join-pending-invite";
import {
  parseStudioSpatialInviteFragment,
  studioSpatialInviteDestination,
  type StudioSpatialInviteContext,
} from "../virtual-space/studio-spatial-invite-context";

const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/u;
const fieldClass = "min-h-11 rounded-lg border border-line bg-canvas px-3 text-fg";

/** 수락 뒤 도착할 장소를 사람의 말로. 링크 프래그먼트가 알려 주는 입장 안내만으로 확정할 수
 *  있는 정보이며, 워크스페이스 이름·역할 같은 초대 자체의 정보는 미리보기 카드가 맡는다. */
function entryDestinationCopy(context: StudioSpatialInviteContext): { ko: string; en: string } {
  if (context.kind === "project-space") {
    return { ko: "수락하면 초대받은 작품의 협업 공간으로 입장해요.", en: "Accepting takes you to the invited work's collaboration space." };
  }
  if (context.kind === "interview-waiting") {
    return { ko: "수락하면 면접·협업 대기실로 입장해요.", en: "Accepting takes you to the interview & collaboration waiting room." };
  }
  return { ko: "수락하면 내 팀 공간(협업 홈)으로 입장해요.", en: "Accepting takes you to your team space (collaboration home)." };
}

function StepItem({ index, title, description, state }: {
  readonly index: number;
  readonly title: string;
  readonly description: string;
  readonly state: "done" | "current" | "todo";
}) {
  return <li aria-current={state === "current" ? "step" : undefined} className={`flex gap-3 rounded-xl border p-3 ${state === "current" ? "border-accent/50 bg-accent-soft/50" : "border-line"}`}>
    <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${state === "done" ? "bg-accent text-on-accent" : "bg-raised text-fg-2"}`}>{state === "done" ? "✓" : index}</span>
    <span><strong className="block text-sm">{title}</strong><span className="mt-0.5 block text-sm leading-6 text-fg-2">{description}</span></span>
  </li>;
}

/**
 * 합류 시트 — 모든 합류 진입점(초대 링크·초대 코드·구인 확정 후 초대)의 유일한 종착 화면.
 * 초대 링크 프래그먼트(#invite=)와 레거시 쿼리(?token=)를 모두 받아 코드를 미리 채우고,
 * 비밀은 읽는 즉시 주소창에서 지운다. 무엇에 합류하는지(입장 안내)·어떤 권한을 받는지·
 * 수락 뒤 무엇이 일어나는지를 수락 전에 같은 화면에서 보여 준다. 로그인했고 코드가
 * 완성되면 서버 미리보기로 워크스페이스 이름·부여 역할·초대자·만료도 수락 전에 확인한다
 * (미리보기는 초대받은 이메일과 로그인 이메일이 일치할 때만 열리고, 실패해도 수락은 막지 않는다).
 * 초대 링크가 온보딩 패키지 프리셋(pkg=)을 싣고 있으면 역할 규칙·참조 컷·일정 규칙을 같은 화면에서
 * 수락 전에 열람할 수 있다(모르는 프리셋이면 패키지를 숨기고 기존 흐름만 보여 준다).
 * 완성된 코드는 이 탭 세션(sessionStorage)에만 30분 임시 보관한다 — 이메일 인증 등으로
 * 화면을 떠나도 같은 탭으로 돌아오면(인증 복귀가 이 화면 경로로 착지하면) 코드가 복원돼
 * 다시 찾을 필요가 없다. 탭을 닫으면 사라지고 영속 저장소·URL에는 남지 않는다
 * (트레이드오프 상세: team-join-pending-invite 모듈 주석).
 */
export function TeamWorkspaceJoinPage() {
  const bt = useBilingual("TeamWorkspaceJoinPage");
  const userId = useApp((state) => state.userId);
  const navigate = useNavigate();
  const [token, setToken] = useState("");
  const [fromLink, setFromLink] = useState(false);
  const [restored, setRestored] = useState(false);
  const [entryContext, setEntryContext] = useState<StudioSpatialInviteContext>({ kind: "team-lobby" });
  // 초대 링크 프래그먼트(pkg=)가 실어 온 온보딩 패키지 프리셋 힌트. 권한·입장 판정에는 쓰지 않는 표시 전용 값이다.
  const [packagePresetHint, setPackagePresetHint] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [previewState, setPreviewState] = useState<
    | { readonly kind: "idle" }
    | { readonly kind: "loading" }
    | { readonly kind: "ready"; readonly preview: TeamWorkspaceInvitePreview }
    | { readonly kind: "unavailable" }
  >({ kind: "idle" });
  useEffect(() => {
    const parsed = parseStudioSpatialInviteFragment(window.location.hash);
    let resolved = parsed.token;
    const url = new URL(window.location.href);
    const queryToken = url.searchParams.get("token");
    if (!resolved && queryToken && INVITE_TOKEN.test(queryToken.trim())) resolved = queryToken.trim();
    if (resolved) { setToken(resolved); setFromLink(true); setEntryContext(parsed.context); setPackagePresetHint(parsed.packagePresetId); }
    else {
      // 링크 없이 다시 착지한 경우(인증 메일 확인 등 전체 이동 후 이 화면 경로로 복귀):
      // 이 탭 세션에 임시 보관해 둔 코드가 있으면 복원한다. URL 토큰이 항상 우선한다.
      const pending = loadPendingTeamInvite();
      if (pending) { setToken(pending.token); setEntryContext(pending.context); setRestored(true); }
      else setEntryContext(parsed.context);
    }
    // 비밀(프래그먼트·토큰 쿼리)은 읽는 즉시 주소창에서 제거해 기록·공유로 새지 않게 한다.
    if (window.location.hash || url.searchParams.has("token")) {
      url.hash = "";
      url.searchParams.delete("token");
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }, []);
  // 완성된 코드는 이 탭 세션에만 임시 보관해 이탈·복귀 왕복에서 복원할 수 있게 한다.
  useEffect(() => {
    if (INVITE_TOKEN.test(token.trim())) savePendingTeamInvite(token.trim(), entryContext);
  }, [token, entryContext]);
  // 코드가 완성되고 로그인했으면 수락 전에 초대 내용을 서버에서 미리 확인한다.
  // 미리보기가 실패해도(이메일 불일치·만료 등) 수락 경로는 그대로 열어 둔다.
  useEffect(() => {
    if (!userId || !INVITE_TOKEN.test(token.trim())) { setPreviewState({ kind: "idle" }); return; }
    let cancelled = false;
    setPreviewState({ kind: "loading" });
    void previewTeamInvite(token.trim())
      .then((preview) => { if (!cancelled) setPreviewState({ kind: "ready", preview }); })
      .catch(() => { if (!cancelled) setPreviewState({ kind: "unavailable" }); });
    return () => { cancelled = true; };
  }, [token, userId]);
  const tokenReady = INVITE_TOKEN.test(token.trim());
  const preview = previewState.kind === "ready" ? previewState.preview : null;
  const previewRoleLabel = preview
    ? preview.role === "admin" ? bt("관리자", "admin") : preview.role === "guest" ? bt("게스트", "guest") : bt("구성원", "member")
    : "";
  const previewExpiresLabel = preview
    ? new Date(preview.expiresAt).toLocaleDateString(bt("ko-KR", "en-US"), { year: "numeric", month: "long", day: "numeric" })
    : "";
  const destination = entryDestinationCopy(entryContext);
  // 모르는 프리셋 힌트는 패키지를 숨기고 기존 흐름만 보여 준다(조작된 값이 화면을 바꾸지 못하게 한다).
  const onboardingPresetId = parseProductionRolePresetId(packagePresetHint);
  const onboardingPreset = onboardingPresetId ? productionRolePreset(onboardingPresetId) : null;
  const branches = [
    { href: "/collaborate/positions", title: bt("모집 자리 찾기", "Find open positions"), description: bt("역할, 도구, 보수를 보고 공개 모집 자리를 찾아 지원해 보세요. 지원이 확정되면 팀 초대가 와요.", "Search public openings by role, tools, and pay, then apply. Once accepted, a team invite follows.") },
    { href: "/collaborate", title: bt("구인·의뢰 게시판", "Gigs board"), description: bt("공개 모집 글과 함께할 작업자를 둘러보세요.", "Browse public gig posts and the creators behind them.") },
    { href: "/team/people", title: bt("내 팀·사람 권한", "My teams & people"), description: bt("이미 소속된 팀이 있다면 팀 공간과 내 권한을 확인하세요.", "If you already belong to a team, open your team space and check your access.") },
  ];
  return <div data-creator-workflow="team-join" data-route-ready="team-workspace-join" className="min-h-dvh bg-canvas px-4 py-6 text-fg"><div className="mx-auto max-w-3xl space-y-5">
    <TeamAreaNavigation />
    <section aria-labelledby="team-join-title" className="rounded-3xl border border-accent/30 bg-gradient-to-br from-accent-soft via-card to-card p-5 sm:p-6">
      <p className="eyebrow text-accent">TEAM · JOIN</p>
      <h1 id="team-join-title" className="mt-2 text-2xl font-bold">{bt("팀 합류", "Join a team")}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-2">{bt("초대받은 팀에 합류하면 팀 공간에서 함께 만들기를 시작할 수 있어요. 어느 문으로 들어왔든 합류는 이 한 화면에서 끝나요.", "Join the team you were invited to and start creating together in the team space. Whichever door you came through, joining ends on this one sheet.")}</p>
      {fromLink && <p role="status" className="mt-3 rounded-xl border border-accent/40 bg-panel px-3 py-2 text-sm font-semibold">{bt("초대 링크를 확인했어요. 초대 코드가 자동으로 입력됐어요.", "Invite link recognized. Your invite code was filled in automatically.")}</p>}
      {restored && !fromLink && <p role="status" className="mt-3 rounded-xl border border-accent/40 bg-panel px-3 py-2 text-sm font-semibold">{bt("떠나기 전에 입력한 초대 코드를 복원했어요. 코드는 이 탭에만 임시로 보관돼요.", "Restored the invite code you entered before leaving. It's kept only in this tab, temporarily.")}{" "}
        <button type="button" className="font-semibold underline" onClick={() => { clearPendingTeamInvite(); setRestored(false); setToken(""); }}>{bt("코드 지우기", "Discard code")}</button></p>}
      <p className="mt-3 text-sm font-semibold text-fg">{bt(destination.ko, destination.en)}</p>
    </section>
    <section aria-labelledby="team-join-steps-title" className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <h2 id="team-join-steps-title" className="mb-4 text-lg font-bold">{bt("합류는 이렇게 진행돼요", "How joining works")}</h2>
      <ol className="space-y-3">
        <StepItem index={1} state={tokenReady ? "done" : "current"}
          title={bt("초대 확인", "Check the invite")}
          description={tokenReady ? bt("초대 코드가 준비됐어요.", "Your invite code is ready.") : bt("받은 초대 코드를 아래에 입력하세요. 초대 링크로 왔다면 자동으로 채워져요.", "Enter the invite code you received below. Invite links fill it in automatically.")} />
        <StepItem index={2} state={userId ? "done" : tokenReady ? "current" : "todo"}
          title={bt("로그인 확인", "Verify sign-in")}
          description={userId ? bt("로그인되어 있어요.", "You're signed in.") : bt("초대받은 이메일로 로그인하고 이메일 인증을 완료해 주세요.", "Sign in with the invited email and finish email verification.")} />
        <StepItem index={3} state={tokenReady && userId ? "current" : "todo"}
          title={bt("합류하고 입장", "Join & enter")}
          description={bt("수락하면 팀 소속이 생기고, 안내된 공간으로 바로 이동해요.", "Accepting joins you to the team and takes you straight to the guided space.")} />
      </ol>
    </section>
    <section aria-labelledby="team-join-form-title" className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <h2 id="team-join-form-title" className="mb-4 text-lg font-bold">{bt("초대 코드로 합류", "Join with an invite code")}</h2>
      {error && <p role="alert" className="mb-4 rounded-xl border border-bad p-3 text-sm">{error}</p>}
      {!userId && <p className="mb-4 text-sm leading-6 text-fg-2">{fromLink
        ? bt("로그인하면 입력된 코드로 바로 수락할 수 있어요.", "Sign in to accept with the code already filled in.")
        : bt("로그인 후 원래 초대 링크를 다시 열거나 초대 코드를 입력해 주세요.", "After signing in, reopen the original invite link or enter the invite code.")}{" "}
        <button type="button" className="font-semibold underline" onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "team-workspace-invite", mode: "login" })}>{bt("로그인", "Sign in")}</button>
        {tokenReady && <span className="mt-2 block">{bt("이메일 인증을 확인하러 이 화면을 떠나도 괜찮아요. 같은 탭으로 돌아오면 입력한 코드가 그대로 복원돼요. 코드는 탭을 닫으면 사라지고 주소창이나 기기에 저장되지 않아요.", "It's fine to leave this sheet to check your verification email. Come back to this same tab and your code will be restored as-is. The code disappears when the tab closes and is never stored in the address bar or on your device.")}</span>}</p>}
      {previewState.kind === "loading" && <p role="status" className="mb-4 rounded-xl border border-line bg-raised px-3 py-2 text-sm text-fg-2">{bt("초대 정보를 확인하고 있어요…", "Checking your invite…")}</p>}
      {preview && !preview.alreadyMember && <div role="status" className="mb-4 rounded-xl border border-accent/40 bg-accent-soft/40 p-3">
        <p className="text-sm font-bold">{bt(`${preview.workspaceName} 팀에 ${previewRoleLabel} 역할로 초대받았어요`, `You're invited to ${preview.workspaceName} as a ${previewRoleLabel}`)}</p>
        <p className="mt-1 text-sm leading-6 text-fg-2">{bt(`${preview.inviterName}님이 보낸 초대예요. ${previewExpiresLabel}까지 수락할 수 있어요.`, `Invited by ${preview.inviterName}. You can accept until ${previewExpiresLabel}.`)}</p>
      </div>}
      {preview && preview.alreadyMember && <div role="status" className="mb-4 rounded-xl border border-accent/40 bg-accent-soft/40 p-3">
        <p className="text-sm font-bold">{bt(`이미 ${preview.workspaceName} 팀에 합류해 있어요`, `You're already a member of ${preview.workspaceName}`)}</p>
        <p className="mt-1 text-sm leading-6 text-fg-2">{bt("다시 수락할 필요 없이 팀 공간으로 바로 이동할 수 있어요.", "No need to accept again — you can go straight to the team space.")}{" "}
          <Link className="font-semibold underline" to={studioSpatialInviteDestination(entryContext, preview.workspaceId)}>{bt("팀 공간으로 이동", "Open the team space")}</Link></p>
      </div>}
      {previewState.kind === "unavailable" && <p role="status" className="mb-4 rounded-xl border border-line bg-raised px-3 py-2 text-sm leading-6 text-fg-2">{bt("이 코드는 미리보기를 열 수 없어요. 초대받은 이메일로 로그인했는지, 코드가 만료되지 않았는지 확인해 주세요. 코드가 맞다면 아래에서 그대로 수락할 수 있어요.", "This code can't be previewed. Check that you're signed in with the invited email and that the code hasn't expired. If the code is right, you can still accept it below.")}</p>}
      {onboardingPreset && <div className="mb-4"><OnboardingPackagePanel preset={onboardingPreset} /></div>}
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); setBusy(true); setError("");
        void acceptTeamInvite(token.trim()).then((result) => {
          clearPendingTeamInvite();
          setToken("");
          navigate(studioSpatialInviteDestination(entryContext, result.workspaceId), { replace: true });
        })
          .catch(async (cause: unknown) => setError(await getApiErrorMessage(cause, bt("초대를 수락하지 못했어요. 코드를 확인하고 다시 시도해 주세요.", "Couldn't accept the invite.")))).finally(() => setBusy(false)); }}>
        <label className="flex flex-col gap-2">{bt("초대 코드", "Invite code")}<input className={fieldClass} value={token} onChange={(event) => { const next = event.target.value; setToken(next); if (!next.trim()) { clearPendingTeamInvite(); setRestored(false); } }} autoComplete="off" spellCheck={false} maxLength={43} /></label>
        <div className="rounded-xl border border-line bg-raised p-3">
          <h3 className="text-sm font-bold">{bt("합류하면 받는 권한", "What you get when you join")}</h3>
          <p className="mt-1 text-sm leading-6 text-fg-2">{bt("역할(관리자, 구성원, 게스트)은 초대한 팀이 정해 두고, 수락하면 바로 적용돼요. 이 초대의 정확한 역할은 코드가 확인되면 이 화면 위쪽 미리보기에서 먼저 볼 수 있고, 합류 뒤에는 사람·권한 화면에서도 확인할 수 있어요. 작품별 접근 권한은 팀 합류와 별도로 주어지며, 팀 소속만으로 비공개 원고가 열리지는 않아요.", "Your role (admin, member, or guest) is set by the inviting team and applies as soon as you accept. Once your code checks out, the preview above shows this invite's exact role before you accept, and you can check it afterwards under People & access too. Per-work access is granted separately — team membership alone never opens private manuscripts.")}</p>
        </div>
        <button disabled={!userId || busy || !tokenReady} className={buttonClass()} type="submit">{bt("초대 수락하기", "Accept invite")}</button>
      </form>
    </section>
    <section aria-labelledby="team-join-branches-title" className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <h2 id="team-join-branches-title" className="mb-1 text-lg font-bold">{bt("아직 초대가 없나요?", "No invite yet?")}</h2>
      <p className="mb-4 text-sm leading-6 text-fg-2">{bt("초대는 팀 관리자만 보낼 수 있어요. 합류할 팀을 찾는 중이라면 아래에서 시작하세요.", "Only team managers can send invites. If you're still looking for a team to join, start below.")}</p>
      <div className="grid gap-3 sm:grid-cols-3">{branches.map((branch) => <Link key={branch.href} to={branch.href} className="rounded-xl border border-line p-4 hover:bg-raised">
        <strong className="block text-sm">{branch.title}</strong><span className="mt-1 block text-sm leading-6 text-fg-2">{branch.description}</span></Link>)}</div>
    </section>
    <p className="flex flex-wrap items-center gap-1 text-sm"><Link to="/team/people" className="inline-flex min-h-11 items-center rounded-lg px-2.5 underline hover:bg-raised">{bt("팀 목록으로", "Back to teams")}</Link><span aria-hidden="true">·</span><Link to="/team" className="inline-flex min-h-11 items-center rounded-lg px-2.5 underline hover:bg-raised">{bt("협업 홈", "Collaboration home")}</Link></p>
  </div></div>;
}
