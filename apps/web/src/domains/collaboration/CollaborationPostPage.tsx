import { Blocks, Bookmark, CircleDot, Eye, EyeOff, FileSpreadsheet, Flag, Inbox, Link2, ListChecks, MapPin, PenTool, Pencil, Send, ShieldCheck, Trash2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS, COLLABORATION_TYPES, collaborationBudget } from "@toonstudio/contracts/collaboration";
import { ApplicationPanel, ApplicationsPanel } from "./collaboration-application-panel";
import { CollaborationConflictPanel, isCollaborationConflictError } from "./collaboration-conflict";
import { buildCollaborationPostSpecCsv } from "./collaboration-post-spec-csv";
import { ReportForm } from "./collaboration-report-form";
import { CollabNotice, CollaborationSafety, DeadlineRing, PortfolioLink, collabButton } from "./collaboration-ui";
import type { CollaborationDetail } from "@toonstudio/contracts/collaboration";
import type { CollaborationAction } from "./collaboration-application-panel";
import { openFold } from "@/domains/community/public/open-fold";
import { PostStage } from "@/domains/community/public/PostStage";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { jobArt } from "@/shared/lib/job-art";
import { toast } from "@/shared/lib/toast-store";
import Link from "@/shared/navigation/router-link";
import { copyText } from "@/shared/lib/copy-text";
import { getActiveI18nLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { getApiErrorMessage } from "@/platform/api";
import { isNotFoundError } from "@/platform/api-error";
import { collaborationClient } from "@/platform/collaboration-client";
import { Container } from "@/shared/components/section";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import {
  canShareCollaborationPost,
  compactPublicShareDescription,
} from "@/shared/lib/public-share-policy";
import { useApp } from "@/shared/lib/store";

import { HiringPublicPositions } from "./hiring/HiringPositionsPage";

import { HiringPostPanel } from "./hiring/HiringPostPanel";
import { CollaborationMultiHomingBriefSuite } from "./CollaborationMultiHomingBriefSuite";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";

const SCOPE = "domains.collaboration.CollaborationPostPage";

const EN_LABELS: Record<string, string> = {
  "팀원 모집": "Hire teammates",
  "작업 의뢰": "Commission work",
  "작업자 홍보": "Promote yourself",
  "스토리·콘티": "Story · storyboards",
  "러프·스케치": "Roughs · sketches",
  "선화": "Line art",
  "밑색": "Flats",
  "채색·명암": "Coloring · shading",
  "배경": "Backgrounds",
  "3D 모델·소재": "3D models · assets",
  "식자·편집": "Lettering · editing",
  "모션·영상": "Motion · video",
  "기타·복합 작업": "Other · mixed",
  "유료": "Paid",
  "금액 협의": "Negotiable",
  "수익 배분": "Revenue share",
  "자율 무보수 협업": "Unpaid volunteer collab",
  "원격": "Remote",
  "대면": "On-site",
  "혼합": "Hybrid",
  "모집 중": "Open",
  "진행 중": "In progress",
  "마감": "Closed",
};

const APPLICATION = "collaboration-application";
const BOARDS = "collaboration-boards";
const REPORT = "collaboration-report";

export function CollaborationPostPage() {
  const { id = "" } = useParams();
  const userId = useApp((state) => state.userId);
  return <PostContent key={`${id}:${userId || "guest"}`} id={id} userId={userId} />;
}
function PostContent({ id, userId }: { id: string; userId: string | null }) {
  const bt = useBilingual(SCOPE);
  const navigate = useNavigate();
  const [data, setData] = useState<CollaborationDetail | null>(null);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [conflict, setConflict] = useState(false);
  const post = data?.post;
  const shareable = post ? canShareCollaborationPost(post) : false;
  const sharePath = id ? `/collaborate/${encodeURIComponent(id)}` : "/collaborate";
  const shareDescription = compactPublicShareDescription(
    post
      ? `${COLLABORATION_ROLES[post.role]} · ${collaborationBudget(post)} · ${post.details.description}`
      : null,
    bt("웹툰 제작을 함께할 창작자와 작업 의뢰를 찾아보세요.", "Find creators and gigs to build webtoons together."),
  );
  const publicMetaTitle = shareable ? post?.title ?? bt("구인·의뢰 공고", "Gig post") : bt("구인·의뢰 공고", "Gig post");
  const publicMetaDescription = shareable
    ? shareDescription
    : bt("웹툰 제작을 함께할 창작자와 작업 의뢰를 찾는 공간이에요.", "A place to find creators and gigs for building webtoons.");

  useDocumentTitle(post ? `${post.title} · ${bt("구인·의뢰", "Gigs")}` : bt("구인·의뢰 공고", "Gig post"));
  useMetaDescription(post ? publicMetaDescription : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: publicMetaTitle,
    description: publicMetaDescription,
    type: "article",
  });
  useEffect(() => {
    const controller = new AbortController();
    void collaborationClient.detail(id, controller.signal).then((result) => {
      if (!controller.signal.aborted) { setData(result); setError(""); setNotFound(false); }
    }).catch(async (reason) => {
      if (controller.signal.aborted) return;
      // 존재하지 않는 공고 id는 404 전용 화면으로 분리한다(일시 오류와 구분).
      if (isNotFoundError(reason)) {
        setNotFound(true);
        return;
      }
      setError(await getApiErrorMessage(reason, bt("공고를 불러오지 못했어요.", "Couldn't load the post.")));
    });
    return () => controller.abort();
  }, [id, reload, bt]);
  const act: CollaborationAction = async (work, success) => {
    if (busy) return false;
    setBusy(true); setError(""); setConflict(false);
    try { await work(); toast(success, { tone: "success" }); setReload((value) => value + 1); return true; }
    catch (reason) {
      if (isCollaborationConflictError(reason)) { setConflict(true); return false; }
      setError(await getApiErrorMessage(reason, bt("요청을 완료하지 못했어요.", "Couldn't complete the request."))); return false;
    }
    finally { setBusy(false); }
  };
  async function remove() {
    if (busy || !globalThis.confirm(bt("공고를 삭제할까요? 되돌릴 수 없으며, 지원서 내용과 연락처도 삭제돼요.", "Delete this post? This can't be undone, and applications and contacts are deleted too."))) return;
    setBusy(true);
    try { await collaborationClient.remove(id); navigate("/collaborate?view=mine"); }
    catch (reason) { setError(await getApiErrorMessage(reason, bt("공고를 삭제하지 못했어요.", "Couldn't delete the post."))); setBusy(false); }
  }
  async function handleCopyPostLink() {
    const ok = await copyText(`${window.location.origin}${sharePath}`);
    toast(ok ? bt("공고 주소 복사됨", "Post link copied") : bt("주소를 복사하지 못했어요.", "Couldn't copy the link."), { tone: ok ? "success" : "error" });
  }
  function handleExportSpecCsv() {
    if (!post) return;
    const csv = buildCollaborationPostSpecCsv(post);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-collab-post-${post.id}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const label = (ko: string) => bt(ko, EN_LABELS[ko] ?? ko);
  if (notFound) return <NotFoundPage />;
  if (!data || !post) return <Container size="wide" className="py-5 lg:py-10">
    {error
      ? <SceneEmpty scene="lost" role="alert" text={error} action={{ label: bt("다시 불러오기", "Reload"), onSelect: () => { setError(""); setReload((value) => value + 1); } }} />
      : <div role="status" aria-label={bt("공고를 불러오는 중", "Loading the post")}>
        <div className="post-stage" data-kind="picture" aria-hidden="true">
          <div className="skeleton h-[46svh] w-full rounded-2xl" />
          <div className="space-y-4 pt-3"><div className="skeleton h-9 w-4/5 rounded-md" /><div className="skeleton h-8 w-2/5 rounded-md" /><div className="skeleton h-14 w-full max-w-72 rounded-full" /></div>
        </div>
      </div>}
  </Container>;

  const role = COLLABORATION_ROLES[post.role];
  const art = jobArt(role);
  const accepting = post.status === "open" && !post.expired && !post.hidden;
  const applied = Boolean(data.application && data.application.status !== "withdrawn");
  const rolling = bt("상시 접수", "Always open");
  const deadline = post.details.deadline ? bt(`${post.details.deadline} 23:59 (한국)`, `${post.details.deadline} 23:59 (KST)`) : rolling;
  const mode = `${label(COLLABORATION_MODES[post.workMode])}${post.details.location ? ` · ${post.details.location}` : ""}`;
  const openApplication = () => openFold(APPLICATION);
  const action: SceneActionSpec = data.canManage ? { label: bt("받은 지원 보기", "See applications"), icon: Inbox, onSelect: openApplication }
    : applied ? { label: bt("내 지원 확인", "Check my application"), icon: Send, onSelect: openApplication }
      : !accepting ? { label: bt("모집이 끝났어요", "Applications closed"), disabled: true }
        : !userId ? { label: bt("로그인하고 지원하기", "Sign in to apply"), icon: Send, to: "/me" }
          : { label: post.type === "available" ? bt("제안하기", "Make an offer") : bt("지원하기", "Apply"), icon: Send, onSelect: openApplication };
  const statusItems: MoreItem[] = Object.entries(COLLABORATION_STATUS).map(([key, text]) => ({
    id: `status-${key}`, label: label(text), icon: CircleDot, active: post.status === key, disabled: busy || post.status === key,
    onSelect: () => { void act(() => collaborationClient.status(id, key, post.version), bt("모집 상태를 변경했어요.", "Status updated.")); },
  }));
  const more: MoreItem[] = [
    ...(data.canManage ? [{ label: bt("공고 수정", "Edit post"), icon: Pencil, to: `/collaborate/${id}/edit` }, ...statusItems] : []),
    { label: bt("공고 주소 복사", "Copy post link"), icon: Link2, onSelect: () => { void handleCopyPostLink(); } },
    { label: bt("협업 조건 사양서 CSV", "Export post spec CSV"), icon: FileSpreadsheet, onSelect: handleExportSpecCsv },
    { label: bt("제작 보드에 연결", "Connect production boards"), icon: Blocks, opensPanel: true, onSelect: () => openTuckedFold(BOARDS) },
    { label: bt("합의 후 내 작업으로 이동", "Go to my work after agreeing"), icon: PenTool, to: "/studio" },
    ...(userId ? [{ label: bt("문제 공고 신고", "Report this post"), icon: Flag, opensPanel: true, onSelect: () => openTuckedFold(REPORT) }] : []),
    ...(data.canModerate ? [{ label: post.hidden ? bt("공개 복원", "Restore visibility") : bt("공고 비공개", "Hide post"), icon: post.hidden ? Eye : EyeOff, disabled: busy, onSelect: () => { void act(() => collaborationClient.moderate(id, !post.hidden), bt("공개 여부를 변경했어요.", "Visibility updated.")); } }] : []),
    ...(data.canManage ? [{ label: bt("공고 삭제", "Delete post"), icon: Trash2, danger: true, disabled: busy, opensPanel: true, onSelect: () => { void remove(); } }] : []),
  ];
  const terms: readonly (readonly [string, string])[] = [
    [bt("작업 분량·납품물·일정", "Scope · deliverables · schedule"), post.details.deliverables],
    [bt("보수·지급 조건", "Pay & terms"), `${label(COLLABORATION_PAY[post.payType])}\n${post.details.compensation}`],
    [bt("저작권·크레딧·수정 범위", "Rights · credits · revisions"), post.details.terms],
    [bt("모집 마감", "Deadline"), deadline],
    [bt("장르·분위기", "Genre · mood"), post.details.genre],
    [bt("사용 도구", "Tools"), post.details.tools.join(", ")],
  ];

  return <Container size="wide" className="py-5 lg:py-10">
    {error && <div className="mb-4"><CollabNotice error>{error}<button type="button" className={`${collabButton} ml-3`} onClick={() => setReload((value) => value + 1)}>{bt("다시 불러오기", "Reload")}</button></CollabNotice></div>}
    {conflict && <div className="mb-4"><CollaborationConflictPanel busy={busy} onReload={() => { setConflict(false); setReload((value) => value + 1); }} onKeepEditing={() => setConflict(false)} /></div>}
    {post.hidden && <div className="mb-4"><CollabNotice error>{bt("운영자가 비공개 처리한 공고예요.", "This post was hidden by a moderator.")}</CollabNotice></div>}
    <PostStage
      back={{ to: "/collaborate", label: bt("구인·의뢰 목록", "Gigs list") }}
      picture={art ? <img src={art} alt="" decoding="async" /> : <ScenePanel scene="noticeboard" ratio="fill" decorative />}
      title={post.title}
      byline={<>
        <Link href={`/u/${encodeURIComponent(post.author.id)}`} className="inline-flex min-h-11 items-center font-semibold text-fg underline-offset-4 hover:underline">{post.author.name}</Link>
        <span>{label(role)}</span>
        <span>{label(COLLABORATION_TYPES[post.type])}</span>
      </>}
      action={action}
      aside={userId ? <button type="button" disabled={busy} aria-pressed={post.saved} aria-label={post.saved ? bt("저장 취소", "Unsave") : bt("공고 저장", "Save post")} className="grid size-14 shrink-0 place-items-center rounded-2xl border border-line text-fg-2 disabled:opacity-50 aria-pressed:text-accent" onClick={() => { void act(() => collaborationClient.save(id, !post.saved), post.saved ? bt("저장을 취소했어요.", "Removed from saved.") : bt("공고를 저장했어요.", "Post saved.")); }}><Bookmark size={20} aria-hidden="true" fill={post.saved ? "currentColor" : "none"} /></button> : null}
      moreLabel={bt("더보기", "More")}
      more={more}
      share={shareable ? { label: bt("공고 공유", "Share post"), payload: { title: post.title, text: shareDescription, url: sharePath, buttonLabel: bt("공고 보기", "View post") } } : undefined}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <strong className="text-xl font-extrabold text-fg sm:text-2xl">{collaborationBudget(post)}</strong>
        <DeadlineRing deadline={post.details.deadline ?? ""} rolling={rolling} />
        <span className="inline-flex items-center gap-1 text-sm text-fg-2"><MapPin size={16} aria-hidden="true" />{mode}</span>
      </div>
      <p className="m-0 max-w-[62ch] whitespace-pre-wrap break-words text-base leading-relaxed text-fg-2">{post.details.description}</p>
    </PostStage>

    <div className="mt-6 grid items-start gap-3">
      {data.canManage || userId ? <SiteDisclosure id={APPLICATION} icon={data.canManage ? Inbox : Send} title={data.canManage ? bt("받은 지원", "Applications") : applied ? bt("내 지원", "My application") : bt("지원서", "Application")} defaultOpen={window.location.hash === `#${APPLICATION}`} bodyClassName="space-y-4">
        {data.canManage ? <ApplicationsPanel key={reload} id={id} busy={busy} act={act} /> : <ApplicationPanel data={data} userId={userId} busy={busy} act={act} />}
      </SiteDisclosure> : null}
      <SiteDisclosure icon={ListChecks} title={bt("작업 조건", "Terms")}>
        <dl className="m-0 grid gap-5 sm:grid-cols-2">
          {terms.filter(([, text]) => Boolean(text)).map(([name, text]) => <div key={name}><dt className="text-sm font-bold text-fg">{name}</dt><dd className="m-0 mt-1 whitespace-pre-wrap break-words text-sm leading-7 text-fg-2">{text}</dd></div>)}
        </dl>
        <PortfolioLink url={post.details.portfolioUrl} />
      </SiteDisclosure>
      <SiteDisclosure icon={Users} title={bt("분야별 모집", "Open positions")}>
        {userId ? <HiringPostPanel key={`${id}:${reload}`} postId={id} postVersion={post.version} canManage={data.canManage} /> : <HiringPublicPositions postId={id} />}
      </SiteDisclosure>
      <SiteDisclosure icon={ShieldCheck} title={bt("안전하게 함께하기", "Working safely")}><CollaborationSafety /></SiteDisclosure>
      <SiteDisclosure id={BOARDS} icon={Blocks} title={bt("제작 보드에 연결", "Connect production boards")} className={TUCKED_FOLD}><CollaborationMultiHomingBriefSuite postId={id} roleKey={post.role} /></SiteDisclosure>
      {userId && <ReportForm id={id} foldId={REPORT} busy={busy} act={act} />}
    </div>
    <SurfaceTelemetryAudioHud
      testId="collab-post-telemetry-hud"
      audioButtonTestId="collab-post-telemetry-audio-btn"
      locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
      title={bt("협업 공고 명세 완성도", "Collaboration spec telemetry")}
      summaryBadge={post.details.deadline ? bt("마감일 지정", "Dated deadline") : bt("상시 모집", "Rolling open")}
      segments={[
        { id: "sections", label: bt("상세 항목", "Spec sections"), value: [post.details.description, post.details.deliverables, post.details.compensation, post.details.terms].filter((s) => Boolean(s?.trim())).length, tone: "good" },
        { id: "tools", label: bt("사용 도구", "Tools"), value: post.details.tools?.length ?? 0, tone: "accent" },
        { id: "portfolio", label: bt("포트폴리오", "Portfolio"), value: post.details.portfolioUrl ? 1 : 0, tone: "cool" },
      ]}
    />
    <p className="mt-4 text-xs text-fg-3">{new Date(post.createdAt).toLocaleDateString("ko-KR")} {bt("등록", "posted")}</p>
  </Container>;
}
