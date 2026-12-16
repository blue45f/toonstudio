import { useEffect, useState } from "react";
import { ClipboardCheck, ClipboardList } from "lucide-react";
import Link from "@/shared/navigation/router-link";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ModuleOnboardingFor } from "@/shared/components/onboarding/ModuleOnboarding";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioWorkSessionEntry } from "../work-session/StudioWorkSessionEntry";
import { StudioHandoffEnvelopeInbox } from "../handoff-envelope/StudioHandoffEnvelope";
import { loadStudioServerProductionWorkspace, type StudioServerProductionSnapshot } from "../production-workflow/studio-production-server-client";
import { listStudioVirtualSpaceReviewSubjects, studioVirtualSpaceReviewHref, type StudioVirtualSpaceReviewChoices } from "../virtual-space/studio-virtual-space-review-invitation";
import { studioWorkspaceAssignedTasks } from "./studio-workspace-inbox-projection";

const control = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm";
export function StudioWorkspaceInbox({ workId }: { readonly workId: string }) {
  const bt = useBilingual("StudioWorkspaceInbox");
  const session = useSession(), actor = session.data?.user.id;
  return actor ? <InboxForActor key={`${actor}:${workId}:${getAuthSessionRevision()}`} actor={actor} workId={workId} />
    : <p role="status">{bt("로그인 후 이 작품의 검수 요청과 인수인계를 확인할 수 있어요.", "Sign in to view this work's reviews and handoffs.")}</p>;
}
function InboxForActor({ actor, workId }: { readonly actor: string; readonly workId: string }) {
  const bt = useBilingual("StudioWorkspaceInbox");
  const [revision, refresh] = useState(0);
  const [snapshot, setSnapshot] = useState<StudioServerProductionSnapshot | null>(null);
  const [taskFailure, setTaskFailure] = useState(false);
  const [reviews, setReviews] = useState<StudioVirtualSpaceReviewChoices | null>(null);
  const [query, setQuery] = useState("");
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let live = true;
    const abort = new AbortController(), authRevision = getAuthSessionRevision();
    setSnapshot(null); setTaskFailure(false); setReviews(null); setExpired(false);
    const current = () => live && !abort.signal.aborted && getAuthSessionRevision() === authRevision && getAuthUserId() === actor && document.visibilityState !== "hidden";
    const expire = () => { live = false; abort.abort(); setSnapshot(null); setTaskFailure(true); setReviews({ ok: false, reason: "unavailable" }); setExpired(true); };
    const timeout = setTimeout(expire, 15_000);
    listeners.add(expire);
    void loadStudioServerProductionWorkspace(workId, abort.signal).then((value) => {
      if (current()) { if (value.capabilities.view) setSnapshot(value); else setTaskFailure(true); }
    }, () => { if (current()) setTaskFailure(true); });
    void listStudioVirtualSpaceReviewSubjects(workId).then((value) => { if (current()) setReviews(value); }, () => {
      if (current()) setReviews({ ok: false, reason: "unavailable" });
    });
    const invalidate = () => {
      live = false; abort.abort(); setSnapshot(null); setReviews(null);
      if (document.visibilityState !== "hidden" && getAuthUserId() === actor) refresh((value) => value + 1);
    };
    window.addEventListener("focus", invalidate);
    document.addEventListener("visibilitychange", invalidate);
    return () => { live = false; abort.abort(); clearTimeout(timeout); listeners.delete(expire); window.removeEventListener("focus", invalidate); document.removeEventListener("visibilitychange", invalidate); };
  }, [workId, actor, revision]);
  const normalized = query.trim().normalize("NFKC").toLocaleLowerCase();
  const matches = (value: string) => value.normalize("NFKC").toLocaleLowerCase().includes(normalized);
  const tasks = snapshot ? studioWorkspaceAssignedTasks(snapshot.document, actor).filter((task) => matches(task.title)) : [];
  const choices = reviews?.ok ? reviews.choices.filter((choice) => matches(`${choice.title} ${choice.artifactTitle}`)) : [];
  return <div className="space-y-5" data-workspace-inbox="true">
    <ModuleOnboardingFor moduleId="review" />
    <p className="text-sm text-fg-2">{bt("이 작품의 검수와 담당 작업, 인수인계를 함께 확인해요. 열람, 인수, 작업 완료, 승인은 각각 따로 처리해요.", "Review requests, assigned work and handoffs for this work. Viewing, acceptance, completion and approval remain separate.")}</p>
    {expired ? <p role="status" className="text-sm">{bt("권한 확인 시간이 지났어요. 최신 상태를 다시 불러와 주세요.", "The access-check lease has expired. Read the latest state again.")}</p> : null}
    <label className="block text-sm">{bt("검수·담당 작업 찾기", "Find reviews or assigned tasks")}<input type="search" className={`${control} mt-1 w-full`} maxLength={120} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <button type="button" className={control} onClick={() => refresh((value) => value + 1)}>{bt("최신 상태 다시 확인", "Refresh current status")}</button>
    <section aria-label={bt("담당 작업", "Assigned work")}><h3 className="font-semibold">{bt("내 담당 작업", "Assigned to me")}</h3>
      {taskFailure ? <p role="status">{bt("담당 작업을 확인하지 못했어요. 인수인계와 검수 상태는 따로 확인해요.", "Assigned work could not be loaded. Handoffs and reviews have independent status.")}</p>
        : !snapshot ? <p role="status">{bt("담당 작업 확인 중…", "Checking assigned work…")}</p>
          : tasks.length ? <ul className="mt-2 space-y-2">{tasks.map((task) => <li key={task.id} className="rounded-lg border border-line p-3">
            <strong>{task.title}</strong><p className="text-sm">{task.due} · {task.status === "blocked" ? bt("막힘", "Blocked") : task.status === "doing" ? bt("진행 중", "In progress") : bt("시작 전", "To do")}</p>
            {task.blockedReason ? <p className="text-sm">{task.blockedReason}</p> : null}
            <Link className="inline-flex min-h-11 items-center underline" href={task.reviewRef ? studioVirtualSpaceReviewHref(task.reviewRef.subject) : `/studio/p/${encodeURIComponent(workId)}/production`}>
              {task.reviewRef ? bt("연결된 검수본 확인", "Open linked review") : bt("제작 보드에서 확인", "Open production board")}</Link>
          </li>)}</ul> : <ActionableEmptyState
            density="compact"
            icon={ClipboardList}
            title={bt("미완료 담당 작업이 없어요", "No open assigned work")}
            description={bt("현재 조건에 맞는 미완료 담당 작업이 없어요. 새 작업이 배정되면 이곳에 표시돼요.", "No incomplete assigned work matches the current filters. New assignments will appear here.")}
            primary={{ href: `/studio/p/${encodeURIComponent(workId)}/production`, label: bt("제작 보드에서 확인", "Open production board") }}
          />}
    </section>
    <section aria-label={bt("고정 검수 요청", "Pinned review requests")}><h3 className="font-semibold">{bt("이 작품의 열린 검수", "Open reviews in this work")}</h3>
      {!reviews ? <p role="status">{bt("검수 요청 확인 중…", "Checking review requests…")}</p>
        : !reviews.ok ? <p role="status">{bt("볼 수 있는 검수 목록을 불러오지 못했어요. 권한이나 서버 상태를 확인해 주세요.", "Available reviews could not be verified. Check access and server status.")}</p>
          : choices.length ? <ul className="mt-2 space-y-2">{choices.map((choice) => <li key={choice.subject.reviewId} className="rounded-lg border border-line p-3">
            <strong>{choice.title}</strong><p className="break-all text-xs text-fg-3">{choice.artifactTitle} · {choice.subject.revisionId}</p>
            <Link className="inline-flex min-h-11 items-center underline" href={studioVirtualSpaceReviewHref(choice.subject)}>{bt("이 고정 검수본 열기", "Open this pinned review")}</Link>
          </li>)}</ul> : <ActionableEmptyState
            density="compact"
            icon={ClipboardCheck}
            title={bt("열린 검수가 없어요", "No open reviews")}
            description={bt("현재 조건에 맞는 열린 검수가 없어요. 검수 요청이 오면 이곳에서 바로 확인할 수 있어요.", "No open reviews match the current filters. Incoming review requests will appear here.")}
            primary={{ href: `/studio/p/${encodeURIComponent(workId)}/review`, label: bt("검수 작업실 열기", "Open review workspace") }}
          />}
      {reviews?.ok && reviews.truncated ? <p className="text-xs">{bt("최근 검수 일부만 보여 줘요. 나머지는 전체 검수함에서 확인하세요.", "Only a bounded set of recent reviews is shown. Check the review workspace for more.")}</p> : null}
    </section>
    <StudioWorkSessionEntry workId={workId} />
    <StudioHandoffEnvelopeInbox workId={workId} />
    <Link className="inline-flex min-h-11 items-center underline" href={`/studio/p/${encodeURIComponent(workId)}/review`}>{bt("검수 작업실 열기", "Open review workspace")}</Link>
  </div>;
}
