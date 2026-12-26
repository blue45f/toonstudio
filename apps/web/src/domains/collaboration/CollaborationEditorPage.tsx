import { JobTile } from "./JobTile";
import { ArrowLeft, Check, CheckCircle2, ChevronDown, FileSpreadsheet, FileText, Link2, LogIn } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_TYPES,
  COLLABORATION_UNITS, collaborationDeadline, validateCollaborationInput,
} from "@toonstudio/contracts/collaboration";

import { collaborationDraftKey, collaborationTemplate, emptyCollaborationDraft, parseCollaborationTemplate, readCollaborationDraft, saveCollaborationDraft, startCollaborationEditor, type CollaborationTemplateKind } from "./collaboration-draft";
import { applyCollaborationQueryPrefill, buildCollaborationDraftSpecCsv } from "./collaboration-draft-spec-csv";
import { CollaborationConflictPanel, isCollaborationConflictError } from "./collaboration-conflict";
import { CollaborationCoauthorRevenueMirrorSuite } from "./CollaborationCoauthorRevenueMirrorSuite";
import { CollabField, CollabNotice, CollaborationCard, collabButton, collabInput } from "./collaboration-ui";

import type { CollaborationDetails, CollaborationInput, CollaborationPost, CollaborationStatus } from "@toonstudio/contracts/collaboration";

import { copyText } from "@/shared/lib/copy-text";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getApiErrorMessage } from "@/platform/api";
import { isNotFoundError } from "@/platform/api-error";
import { collaborationClient } from "@/platform/collaboration-client";
import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { jobArt } from "@/shared/lib/job-art";
import { WriteHead } from "@/domains/community/public/WriteHead";
import { WriteSteps } from "@/domains/community/public/WriteSteps";
import type { WriteStep } from "@/domains/community/public/WriteSteps";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import { useApp } from "@/shared/lib/store";

const SCOPE = "domains.collaboration.CollaborationEditorPage";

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
  "회차": "episode",
  "컷": "cut",
  "프로젝트": "project",
  "시간": "hour",
  "월": "month",
};

function downloadCollaborationDraftCsv(input: CollaborationInput, fileStem: string) {
  const csv = buildCollaborationDraftSpecCsv(input);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${fileStem}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CollaborationEditorPage() {
  const bt = useBilingual(SCOPE);
  const lang: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";
  const { id } = useParams();
  const userId = useApp((state) => state.userId);
  useDocumentTitle(bt(id ? "구인·의뢰 공고 수정" : "구인·의뢰 공고 등록", id ? "Edit gig post" : "Post a gig"));
  return <Container size="wide" className="max-w-6xl py-6 sm:py-8">
    {userId ? <EditorLoader key={`${id || "new"}:${userId}`} id={id} userId={userId} /> : <>
      <SceneHead scene="baton" size="strip" title={id ? bt("공고 수정", "Edit post") : bt("공고 올리기", "Post a gig")}
        corner={<SiteContextualSubNav pathnameOverride="/collaborate" />}
        action={{ label: bt("로그인", "Log in"), icon: LogIn, to: "/me" }}
        moreLabel={bt("더보기", "More")}
        more={id ? [{ label: bt("공고로 돌아가기", "Back to the post"), icon: ArrowLeft, to: `/collaborate/${id}` }] : undefined} />
      <AtelierPageVisualHero {...resolveAtelierClarityHeroLocale("collab-recruit-draft", lang)} testId="collab-recruit-visual-hero">
        <p className="m-0 [word-break:keep-all]">{bt("작업 범위와 보수, 서로 지킬 약속을 미리 적으면 더 잘 맞는 동료를 만날 수 있어요.", "Write the scope, pay, and shared rules up front and you'll find a better fit.")}</p>
      </AtelierPageVisualHero>
      {id ? null : <div className="mt-5"><GuestTemplatePreview /></div>}
    </>}
  </Container>;
}
const TEMPLATE_CHOICES: readonly { readonly kind: CollaborationTemplateKind; readonly ko: string; readonly en: string; readonly scene: SceneId }[] = [
  { kind: "ink", ko: "선화 보조 의뢰", en: "Line-art help", scene: "draw" },
  { kind: "background", ko: "배경 작업 의뢰", en: "Background work", scene: "harbor" },
  { kind: "team", ko: "팀원 모집", en: "Team hiring", scene: "crew" },
];
/**
 * 로그인 전에는 작성 폼 대신 작성 예시를 미리 보여 준다. 무엇을 적어야 하는지 먼저 알고 로그인하도록 돕는다.
 * 게시판의 "작성 예시로 시작" 링크(?template=)로 들어오면 그 예시를 먼저 고른다. 아무것도 저장하거나 올리지 않는다.
 */
function GuestTemplatePreview() {
  const bt = useBilingual(SCOPE);
  const [searchParams] = useSearchParams();
  const [kind, setKind] = useState<CollaborationTemplateKind>(() => parseCollaborationTemplate(searchParams.get("template")) ?? "ink");
  const narrow = useMediaQuery(SCENE_NARROW);
  const chosen = TEMPLATE_CHOICES.find((choice) => choice.kind === kind) ?? TEMPLATE_CHOICES[0]!;
  const pickerLabel = bt("작성 예시 고르기", "Choose an example");
  const example = collaborationTemplate(kind);
  const rows = [
    [bt("공고 제목", "Post title"), example.title],
    [bt("작품과 작업 소개", "Project and work description"), example.details.description],
    [bt("작업 분량·납품물·일정", "Scope · deliverables · schedule"), example.details.deliverables],
    [bt("보수·지급 조건", "Pay · payment terms"), example.details.compensation],
    [bt("저작권·크레딧·수정 범위", "Rights · credits · revision scope"), example.details.terms],
  ] as const;
  return <section aria-labelledby="guest-template-preview-title">
    <h2 id="guest-template-preview-title" className="sr-only">{bt("작성 예시 미리 보기", "Preview a writing example")}</h2>
    {narrow ? <div className="grid justify-items-start gap-3">
      <MoreMenu label={`${bt(chosen.ko, chosen.en)}, ${pickerLabel}`} text={bt(chosen.ko, chosen.en)}
        items={TEMPLATE_CHOICES.map((choice) => ({ id: choice.kind, label: bt(choice.ko, choice.en), active: kind === choice.kind, onSelect: () => setKind(choice.kind) }))} />
      <ScenePanel scene={chosen.scene} ratio="wide" decorative className="w-full" />
    </div> : <PictureGrid flow="row" min="6rem" label={pickerLabel}>
      {TEMPLATE_CHOICES.map((choice) => <PictureTile key={choice.kind} scene={choice.scene} label={bt(choice.ko, choice.en)} selected={kind === choice.kind} onSelect={() => setKind(choice.kind)} />)}
    </PictureGrid>}
    <SiteDisclosure title={bt("예시 글", "Example post")} icon={FileText} badge={rows.length} className="mt-4" defaultOpen={searchParams.has("template")}>
    <dl className="grid gap-3 text-sm">
      {rows.map(([label, value]) => <div key={label} className="rounded-xl bg-raised/65 p-3"><dt className="text-xs font-semibold text-fg-3 [word-break:keep-all]">{label}</dt><dd className="mt-1 leading-6 text-fg-2 [word-break:keep-all]">{value}</dd></div>)}
    </dl>
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
      <button type="button" data-testid="collab-guest-template-export-csv" className={collabButton} onClick={() => downloadCollaborationDraftCsv(example, `toonstudio-collab-template-${kind}`)}>
        <FileSpreadsheet size={16} aria-hidden="true" />
        {bt("예시 양식 CSV", "Export example CSV")}
      </button>
    </div>
    </SiteDisclosure>
  </section>;
}
function EditorLoader({ id, userId }: { id?: string; userId: string }) {
  const bt = useBilingual(SCOPE);
  const [initial, setInitial] = useState<{ input: CollaborationInput; version: number; status: CollaborationStatus; hidden: boolean } | null>(id ? null : { input: emptyCollaborationDraft(), version: 1, status: "open", hidden: false });
  const [error, setError] = useState(""); const [refresh, setRefresh] = useState(0);
  const [notFound, setNotFound] = useState(false);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void collaborationClient.detail(id, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (!data.canManage) { setError(bt("공고 작성자만 수정할 수 있어요.", "Only the post author can edit it.")); return; }
      setInitial({ input: data.post, version: data.post.version, status: data.post.status, hidden: data.post.hidden }); setError(""); setNotFound(false);
    }).catch(async (reason) => {
      if (controller.signal.aborted) return;
      // 존재하지 않는 공고 id는 404 전용 화면으로 분리한다(일시 오류·권한 오류와 구분).
      if (isNotFoundError(reason)) {
        setNotFound(true);
        return;
      }
      setError(await getApiErrorMessage(reason, bt("공고를 불러오지 못했어요.", "Couldn't load the post.")));
    });
    return () => controller.abort();
  }, [id, refresh, bt]);
  if (notFound) return <NotFoundPage />;
  if (error) return <CollabNotice error>{error}<button type="button" className={`${collabButton} ml-3`} onClick={() => setRefresh((value) => value + 1)}>{bt("다시 불러오기", "Reload")}</button></CollabNotice>;
  if (!initial) return <div role="status" aria-label={bt("공고 작성 폼을 불러오는 중", "Loading the post form")} className="space-y-5"><div className="skeleton h-24 rounded-2xl" /><div className="skeleton h-72 rounded-2xl" /><div className="skeleton h-64 rounded-2xl" /></div>;
  return <CollaborationEditorForm key={`${initial.version}:${refresh}`} id={id} userId={userId} initial={initial.input} version={initial.version} postStatus={initial.status} postHidden={initial.hidden} onReloadLatest={() => setRefresh((value) => value + 1)} />;
}
/**
 * 입력 중인 값을 게시판 카드가 받는 CollaborationPost 모양으로 바꾼다.
 * 서버 필드는 클라이언트가 확정할 수 있는 값만 채운다: 마감 경과는 서버와 같은 규칙
 * (collaborationDeadline, 한국 시간 그날 23:59:59.999)으로 계산하고, 작성자 이름은
 * 게시할 때 서버가 넣으므로 자리 표시로 둔다. 도구 목록은 제출할 때와 같은 정규화
 * (trim 후 빈 값 제거)를 거쳐 빈 칩이 생기지 않게 한다.
 */
function collaborationPreviewPost(
  input: CollaborationInput,
  meta: { postId?: string; userId: string; authorName: string; titlePlaceholder: string; status: CollaborationStatus; hidden: boolean; version: number },
): CollaborationPost {
  const deadlineAt = input.details.deadline ? collaborationDeadline(input.details.deadline) : null;
  const now = new Date().toISOString();
  return {
    ...input,
    title: input.title.trim() ? input.title : meta.titlePlaceholder,
    details: { ...input.details, tools: [...new Set(input.details.tools.map((tool) => tool.trim()).filter(Boolean))] },
    id: meta.postId ?? "preview",
    author: { id: meta.userId, name: meta.authorName },
    status: meta.status,
    version: meta.version,
    hidden: meta.hidden,
    createdAt: now,
    updatedAt: now,
    saved: false,
    expired: deadlineAt !== null && deadlineAt < Date.now(),
  };
}
/**
 * 작성 중인 공고를 게시판 목록의 실제 카드로 실시간 미리 보여 준다.
 * 카드 안의 제목 링크와 저장 버튼은 아직 게시되지 않은 공고라 동작할 수 없어,
 * 클릭의 기본 동작만 막고 카드 내용은 그대로 읽을 수 있게 둔다.
 */
function CollaborationLivePreview({ input, userId, postId, status, hidden, version }: { input: CollaborationInput; userId: string; postId?: string; status: CollaborationStatus; hidden: boolean; version: number }) {
  const bt = useBilingual(SCOPE);
  const post = collaborationPreviewPost(input, {
    postId,
    userId,
    authorName: bt("나", "You"),
    titlePlaceholder: bt("공고 제목", "Post title"),
    status,
    hidden,
    version,
  });
  return <aside className="min-w-0 lg:sticky lg:top-[var(--site-header-sticky-offset,5rem)]">
    <section aria-labelledby="collaboration-live-preview-title" className="rounded-2xl border border-dashed border-line-strong p-4 sm:p-5">
      <h2 id="collaboration-live-preview-title" className="text-sm font-bold text-fg">{bt("공고 미리 보기", "Post preview")}</h2>
      <div className="mt-4" onClickCapture={(event) => event.preventDefault()}>
        <CollaborationCard post={post} onSave={() => undefined} busy />
      </div>
    </section>
  </aside>;
}
function CollaborationEditorForm({ id, userId, initial, version, postStatus, postHidden, onReloadLatest }: { id?: string; userId: string; initial: CollaborationInput; version: number; postStatus: CollaborationStatus; postHidden: boolean; onReloadLatest: () => void }) {
  const bt = useBilingual(SCOPE);
  const lang: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";
  const { activeScreen } = useTaskScreen({ ids: ["write", "preview"] as const, defaultScreen: "write" });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // 게시판의 "작성 예시로 시작" 링크(?template=)는 저장된 초안이 없을 때만 적용한다. 쓰던 초안을 몰래 덮지 않는다.
  const requestedTemplate = id ? null : parseCollaborationTemplate(searchParams.get("template"));
  const [start] = useState(() => {
    if (id) return startCollaborationEditor(null, null, initial);
    let draft: CollaborationInput | null;
    try { draft = readCollaborationDraft(localStorage, userId); } catch { draft = null; }
    const resolved = startCollaborationEditor(draft, requestedTemplate, initial);
    if (!draft && !requestedTemplate) {
      return { ...resolved, input: applyCollaborationQueryPrefill(resolved.input, searchParams) };
    }
    return resolved;
  });
  const [input, setInput] = useState(start.input);
  const [error, setError] = useState(""); const [draftStatus, setDraftStatus] = useState("");
  const [busy, setBusy] = useState(false); const [confirmed, setConfirmed] = useState(false);
  const [conflict, setConflict] = useState(false); const [conflictBusy, setConflictBusy] = useState(false);
  const [copiedStarterLink, setCopiedStarterLink] = useState<"idle" | "copied" | "failed">("idle");
  const submitting = useRef(false);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const optLabel = (ko: string) => bt(ko, EN_LABELS[ko] ?? ko);
  useEffect(() => {
    if (error) errorRef.current?.focus({ preventScroll: true });
  }, [error]);
  useEffect(() => {
    if (id) return;
    const timer = globalThis.setTimeout(() => {
      try { setDraftStatus(saveCollaborationDraft(localStorage, userId, input) ? bt("이 기기에 초안 저장됨 · 아직 공개되지 않았어요", "Draft saved on this device · not published yet") : bt("기기 저장 공간에 접근할 수 없어요. 화면을 닫으면 초안이 사라질 수 있어요.", "Can't access device storage. Your draft may be lost if you close this screen.")); }
      catch { setDraftStatus(bt("이 기기에서는 임시저장을 사용할 수 없어요.", "Autosave isn't available on this device.")); }
    }, 400);
    return () => globalThis.clearTimeout(timer);
  }, [id, input, userId, bt]);
  function detail<K extends keyof CollaborationDetails>(key: K, value: CollaborationDetails[K]) { setInput((current) => ({ ...current, details: { ...current.details, [key]: value } })); }
  function template(kind: CollaborationTemplateKind) {
    if ((input.title || input.details.description) && !globalThis.confirm(bt("현재 작성 중인 내용을 선택한 작성 예시로 바꿀까요?", "Replace what you've written with the selected example?"))) return;
    setInput(collaborationTemplate(kind)); setConfirmed(false); setError("");
  }
  function clearDraft() {
    if (!globalThis.confirm(bt("작성 중인 초안을 모두 비울까요?", "Clear the current draft?"))) return;
    try { localStorage.removeItem(collaborationDraftKey(userId)); } catch { /* ignore */ }
    setInput(emptyCollaborationDraft()); setConfirmed(false); setError("");
    setDraftStatus(bt("초안을 비웠어요.", "Draft cleared."));
  }
  async function handleCopyStarterLink() {
    const qs = new URLSearchParams();
    qs.set("role", input.role);
    qs.set("workMode", input.workMode);
    const ok = await copyText(`${window.location.origin}/collaborate/new?${qs.toString()}`);
    setCopiedStarterLink(ok ? "copied" : "failed");
    if (ok) window.setTimeout(() => setCopiedStarterLink("idle"), 2000);
  }
  async function submit() {
    if (submitting.current) return;
    const candidate = { ...input, details: { ...input.details, tools: input.details.tools.map((tool) => tool.trim()).filter(Boolean) } };
    const parsed = validateCollaborationInput(candidate);
    if (!parsed.value) { setError(parsed.error); setConflict(false); return; }
    if (!confirmed) { setError(bt("공개할 내용과 협업 조건을 확인해 주세요.", "Please confirm the content and collaboration terms.")); setConflict(false); return; }
    submitting.current = true; setBusy(true); setError(""); setConflict(false);
    try {
      let postId = id;
      if (id) await collaborationClient.update(id, parsed.value, version);
      else { const created = await collaborationClient.create(parsed.value); if (!created?.id) throw new Error(bt("등록 결과를 확인하지 못했어요. 내 공고를 먼저 확인해 주세요.", "Couldn't confirm the result. Please check your posts first.")); postId = created.id; }
      if (!id) { try { localStorage.removeItem(collaborationDraftKey(userId)); } catch { /* A successful publication must not be reported as failed because storage is blocked. */ } }
      navigate(`/collaborate/${postId}`);
    } catch (reason) {
      if (isCollaborationConflictError(reason)) { setConflict(true); setError(""); }
      else setError(await getApiErrorMessage(reason, bt("공고를 저장하지 못했어요. 입력 내용은 유지돼요.", "Couldn't save the post. Your input is kept.")));
    }
    finally { submitting.current = false; setBusy(false); }
  }
  const art = jobArt(COLLABORATION_ROLES[input.role]);
  const noAmount = input.payType === "volunteer" || input.payType === "revenue_share";
  const titleLen = input.title.trim().length;
  const descriptionLen = input.details.description.trim().length;
  const toolCount = [...new Set(input.details.tools.map((tool) => tool.trim()).filter(Boolean))].length;
  const requiredDoneCount = [
    titleLen >= 5,
    descriptionLen >= 30,
    input.details.compensation.trim().length >= 5,
    input.details.deliverables.trim().length >= 5,
    input.details.terms.trim().length >= 5,
  ].filter(Boolean).length;
  const steps: readonly [WriteStep, ...WriteStep[]] = [
    { id: "role", label: bt("분야", "Role"), content: <>
      <div>
        <PictureGrid min="5rem" label={bt("작업 분야", "Role")}>
          {(Object.entries(COLLABORATION_ROLES) as [CollaborationInput["role"], string][]).map(([key, name]) => (
            <JobTile key={key} job={name} label={optLabel(name)} selected={input.role === key} onSelect={() => setInput((current) => ({ ...current, role: key }))} />
          ))}
        </PictureGrid>
      </div>
      <CollabField label={bt("공고 유형", "Post type")}><select className={collabInput} value={input.type} onChange={(event) => setInput((current) => ({ ...current, type: event.target.value as CollaborationInput["type"], payType: event.target.value !== "team" && ["volunteer", "revenue_share"].includes(current.payType) ? "negotiable" : current.payType }))}>{Object.entries(COLLABORATION_TYPES).map(([key, label]) => <option key={key} value={key}>{optLabel(label)}</option>)}</select></CollabField>
    </> },
    { id: "intro", label: bt("소개", "About"), content: <>
      <CollabField label={bt("공고 제목", "Post title")} hint={bt(`분야·작업량·일정을 알 수 있는 제목이 좋아요. (${titleLen}/100자 · 최소 5자)`, `Mention the role, workload, and schedule. (${titleLen}/100 chars · min 5)`)}><input className={collabInput} value={input.title} onChange={(event) => setInput({ ...input, title: event.target.value })} required minLength={5} maxLength={100} placeholder={bt("주 1회 연재 웹툰의 채색 보조 작업자를 찾아요", "Looking for a colorist for a weekly webtoon")} /></CollabField>
      <CollabField label={bt("작품과 작업 소개", "Project and work description")} hint={bt(`${descriptionLen < 30 ? `최소 30자 (${30 - descriptionLen}자 더 입력)` : "최소 30자 충족"} · ${input.details.description.length.toLocaleString()}/6,000자 · 연락처와 미공개 원고는 공개 본문에 넣지 마세요.`, `${descriptionLen < 30 ? `Min 30 chars (${30 - descriptionLen} more needed)` : "Min 30 chars met"} · ${input.details.description.length.toLocaleString()}/6,000 chars · keep contacts and unpublished manuscripts out of the public body.`)}><textarea className={collabInput} rows={7} required minLength={30} maxLength={6000} value={input.details.description} onChange={(event) => detail("description", event.target.value)} /></CollabField>
      <SiteDisclosure title={bt("더 적기", "Add more")} badge={2} defaultOpen={Boolean(input.details.genre || input.details.tools.join(""))}>
        <div className="grid gap-5 sm:grid-cols-2"><CollabField label={bt("장르·분위기", "Genre · mood")}><input className={collabInput} maxLength={80} value={input.details.genre} onChange={(event) => detail("genre", event.target.value)} placeholder={bt("로맨스 판타지, 학원 액션 등", "Romance fantasy, school action, …")} /></CollabField><CollabField label={bt("사용 도구", "Tools")} hint={bt(`쉼표로 구분 · ${toolCount}/8개`, `Comma-separated · ${toolCount}/8`)}><input className={collabInput} maxLength={250} value={input.details.tools.join(",")} onChange={(event) => detail("tools", event.target.value.split(","))} placeholder="ToonStudio, Clip Studio, Blender" /></CollabField></div>
      </SiteDisclosure>
    </> },
    { id: "pay", label: bt("보수", "Pay"), content: <>
      <div className="grid gap-5 sm:grid-cols-2"><CollabField label={bt("보수 방식", "Pay model")}><select className={collabInput} value={input.payType} onChange={(event) => { const payType = event.target.value as CollaborationInput["payType"]; setInput((current) => ({ ...current, payType, details: { ...current.details, budgetMin: ["volunteer", "revenue_share"].includes(payType) ? null : current.details.budgetMin, budgetMax: ["volunteer", "revenue_share"].includes(payType) ? null : current.details.budgetMax } })); }}>{Object.entries(COLLABORATION_PAY).filter(([key]) => input.type === "team" || ["paid", "negotiable"].includes(key)).map(([key, label]) => <option key={key} value={key}>{optLabel(label)}</option>)}</select></CollabField><CollabField label={bt("보수 산정 단위", "Rate unit")}><select className={collabInput} value={input.details.budgetUnit} onChange={(event) => detail("budgetUnit", event.target.value as CollaborationDetails["budgetUnit"])}>{Object.entries(COLLABORATION_UNITS).map(([key, label]) => <option key={key} value={key}>{bt(`${optLabel(label)}당`, `per ${optLabel(label)}`)}</option>)}</select></CollabField></div>
      <div className="grid gap-5 sm:grid-cols-2"><CollabField label={bt("최소 보수 (원)", "Minimum pay (KRW)")}><input className={collabInput} type="number" min={1} max={1000000000} step={1} disabled={noAmount} required={input.payType === "paid"} value={input.details.budgetMin ?? ""} onChange={(event) => detail("budgetMin", event.target.value === "" ? null : Number(event.target.value))} /></CollabField><CollabField label={bt("최대 보수 (원, 선택)", "Maximum pay (KRW, optional)")}><input className={collabInput} type="number" min={input.details.budgetMin || 1} max={1000000000} step={1} disabled={noAmount} value={input.details.budgetMax ?? ""} onChange={(event) => detail("budgetMax", event.target.value === "" ? null : Number(event.target.value))} /></CollabField></div>
      {noAmount && <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">{bt("수익 배분·자율 무보수 협업은 금액 입력이 비활성화돼요. 아래 보수·지급 조건에 배분 비율이나 협업 방식을 적어 주세요.", "Amount fields are disabled for revenue share and unpaid collabs. Describe the split or terms below.")}</p>}
      <CollabField label={bt("보수·지급 조건", "Pay · payment terms")} hint={bt("지급일, 정산 방식, 테스트 비용 등을 적어 주세요. 수익 배분·무보수는 조건을 명확히 밝혀 주세요.", "Payment date, settlement method, test fees, etc. State terms clearly for revenue share or unpaid work.")}><textarea className={collabInput} rows={3} required minLength={5} maxLength={1000} value={input.details.compensation} onChange={(event) => detail("compensation", event.target.value)} /></CollabField>
    </> },
    { id: "schedule", label: bt("일정", "Schedule"), content: <>
      <div className="grid gap-5 sm:grid-cols-2"><CollabField label={bt("작업 방식", "Work mode")}><select className={collabInput} value={input.workMode} onChange={(event) => setInput({ ...input, workMode: event.target.value as CollaborationInput["workMode"] })}>{Object.entries(COLLABORATION_MODES).map(([key, label]) => <option key={key} value={key}>{optLabel(label)}</option>)}</select></CollabField><CollabField label={bt("모집 마감일", "Application deadline")} hint={bt("한국 시간 해당 날짜 23:59까지 · 비워두면 상시 접수", "Until 23:59 KST on that day · leave empty for always open")}><input type="date" className={collabInput} value={input.details.deadline} onChange={(event) => detail("deadline", event.target.value)} /></CollabField></div>
      <CollabField label={input.workMode === "remote" ? bt("작업 지역 (선택)", "Work location (optional)") : bt("작업 지역 (필수)", "Work location (required)")} hint={bt("대면·혼합 작업은 필수 · 상세 주소 대신 시·구 수준만 입력하세요.", "Required for on-site/hybrid · city/district level, not street address.")}><input className={collabInput} maxLength={80} required={input.workMode !== "remote"} value={input.details.location} onChange={(event) => detail("location", event.target.value)} /></CollabField>
      <CollabField label={bt("작업 분량·납품물·일정", "Scope · deliverables · schedule")}><textarea className={collabInput} rows={4} minLength={5} maxLength={1000} required value={input.details.deliverables} onChange={(event) => detail("deliverables", event.target.value)} /></CollabField>
    </> },
    { id: "terms", label: bt("약속", "Promises"), content: <>
      <CollabField label={bt("저작권·크레딧·수정 범위", "Rights · credits · revision scope")}><textarea className={collabInput} rows={4} minLength={5} maxLength={1000} required value={input.details.terms} onChange={(event) => detail("terms", event.target.value)} /></CollabField>
      <CollabField label={bt("공개 포트폴리오 주소 (선택)", "Public portfolio URL (optional)")} hint={bt("갤러리 작품 또는 외부 포트폴리오의 http/https 주소", "http/https address of your gallery work or external portfolio")}><input className={collabInput} type="url" maxLength={500} value={input.details.portfolioUrl} onChange={(event) => detail("portfolioUrl", event.target.value)} placeholder="https://" /></CollabField>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-7 text-fg-2 [word-break:keep-all]"><input className="mt-1.5 size-5 shrink-0" type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{bt("공개할 내용과 보수·권리 조건을 확인했어요. 개인정보·타인의 미공개 자료를 게시하지 않으며, 실제 계약과 대금 지급은 당사자끼리 별도로 합의해요.", "I've reviewed the content and pay/rights terms. I won't post personal data or others' unpublished materials; the actual contract and payment are agreed separately between the parties.")}</span></label>
    </> },
  ];
  return <>
    <WriteHead title={id ? bt("공고 수정", "Edit post") : bt("공고 올리기", "Post a gig")}
      views={<TaskScreenNavigation label={bt("공고 작성 화면", "Gig authoring screen")} items={[{ id: "write", label: bt("공고 작성", "Write post") }, { id: "preview", label: bt("게시 전 미리보기", "Preview before publishing") }]} activeScreen={activeScreen} defaultScreen="write" />}
      moreLabel={bt("더보기", "More")}
      more={id ? [{ label: bt("공고로 돌아가기", "Back to the post"), icon: ArrowLeft, to: `/collaborate/${id}` }] : []} />
    <AtelierPageVisualHero {...resolveAtelierClarityHeroLocale("collab-recruit-draft", lang)} testId="collab-recruit-visual-hero">
      <p className="m-0 [word-break:keep-all]">{bt("작업 범위와 보수, 서로 지킬 약속을 미리 적으면 더 잘 맞는 동료를 만날 수 있어요.", "Write the scope, pay, and shared rules up front and you'll find a better fit.")}</p>
    </AtelierPageVisualHero>
    <div
      role="status"
      aria-live="polite"
      data-testid="collab-editor-required-progress"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/60 px-4 py-2.5 text-sm [word-break:keep-all]"
    >
      <span className="font-semibold text-fg tabular-nums">
        {bt(`필수 5항목 진행 (${requiredDoneCount}/5)`, `Required items (${requiredDoneCount}/5)`)}
      </span>
      <div className="flex items-center gap-2.5">
        <span className="text-xs text-fg-2 tabular-nums">
          {requiredDoneCount === 5
            ? bt("필수 항목을 채운 뒤에도 보수·장소·동의 조건을 확인해야 올릴 수 있어요", "After the required items, pay, location, and consent still need checking before publishing")
            : bt(`${5 - requiredDoneCount}개 남았어요`, `${5 - requiredDoneCount} left`)}
        </span>
        <span aria-hidden="true" className="block h-2 w-24 overflow-hidden rounded-full bg-raised">
          <span
            className="block h-full rounded-full bg-accent transition-transform duration-150 motion-reduce:transition-none"
            style={{ width: "100%", transform: `scaleX(${requiredDoneCount / 5})`, transformOrigin: "left center" }}
          />
        </span>
      </div>
    </div>
    {error && <div ref={errorRef} tabIndex={-1} className="outline-none"><CollabNotice error>{error}</CollabNotice></div>}
    {conflict && <CollaborationConflictPanel inputWarning busy={conflictBusy} onReload={() => { setConflictBusy(true); onReloadLatest(); }} onKeepEditing={() => setConflict(false)} />}
    <form hidden={activeScreen !== "write"} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={busy} className="min-w-0"><legend className="sr-only">{bt("공고 작성", "Write post")}</legend>
        {!id && start.templateSkipped && <p role="status" className="mb-4 rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-xs leading-6 text-fg-2 [word-break:keep-all]">{bt("이 기기에 쓰던 초안이 있어 초안을 먼저 열었어요. 예시로 바꾸려면 아래 버튼을 눌러 주세요.", "You had a draft on this device, so we opened it first. Pick an example below to replace it.")}</p>}
        <WriteSteps
          steps={steps}
          corner={<SiteContextualSubNav pathnameOverride="/collaborate" />}
          picture={<figure aria-hidden="true">
            {art ? <img src={art} alt="" decoding="async" /> : null}
            <figcaption><span>{input.title.trim() || optLabel(COLLABORATION_ROLES[input.role])}</span><span>{optLabel(COLLABORATION_PAY[input.payType])}</span></figcaption>
          </figure>}
          submitLabel={busy ? bt("저장 중…", "Saving…") : id ? bt("수정 내용 저장", "Save changes") : bt("공고 공개 등록", "Publish post")}
          submitIcon={CheckCircle2}
          submitDisabled={busy}
          status={<div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className="[word-break:keep-all]">{id ? bt("수정한 내용은 저장 버튼을 눌러야 반영돼요.", "You must press save for edits to apply.") : draftStatus || bt("초안 임시저장 준비 중", "Preparing draft autosave")}</p>{!id && <button type="button" className={collabButton} disabled={busy} onClick={clearDraft}>{bt("초안 비우기", "Clear draft")}</button>}</div>}
        />
      </fieldset>
    </form>
    <div hidden={activeScreen !== "preview"} className="max-w-2xl">
    <CollaborationLivePreview input={input} userId={userId} postId={id} status={postStatus} hidden={postHidden} version={version} />
    </div>
    <details
      data-testid="collab-editor-reference-details"
      open={!id && start.templateSkipped ? true : undefined}
      className="mt-6 rounded-2xl border border-line bg-panel/40 px-4 py-1"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent motion-reduce:transition-none [word-break:keep-all]">
        <span className="inline-flex items-center gap-2">
          <FileText size={16} aria-hidden="true" className="text-fg-3" />
          <span>{bt("상세 참고 · 예시 보기", "Reference details & examples")}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3" />
      </summary>
      <div className="space-y-4 border-t border-line/60 pb-4 pt-3">
        <div className="flex flex-wrap gap-2">
          {!id && <>
          <button type="button" className={collabButton} onClick={() => template("ink")}>{bt("선화 보조 의뢰", "Line-art help example")}</button>
          <button type="button" className={collabButton} onClick={() => template("background")}>{bt("배경 작업 의뢰", "Background example")}</button>
          <button type="button" className={collabButton} onClick={() => template("team")}>{bt("팀원 모집", "Team hiring example")}</button>
          <button type="button" data-testid="collab-editor-copy-template-link" className={collabButton} onClick={() => { void handleCopyStarterLink(); }}>{copiedStarterLink === "copied" ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}{copiedStarterLink === "copied" ? bt("시작 조건 링크 복사됨", "Starter link copied") : copiedStarterLink === "failed" ? bt("링크 복사 실패 · 다시 시도", "Copy failed · Retry") : bt("시작 조건 링크 복사", "Copy starter link")}</button>
          </>}
          <button type="button" data-testid="collab-editor-export-csv" disabled={busy} className={collabButton} onClick={() => downloadCollaborationDraftCsv(input, `toonstudio-collab-draft-${id || "new"}`)}><FileSpreadsheet size={16} aria-hidden="true" />{bt("초안 사양서 CSV", "Export draft CSV")}</button>
        </div>
        {copiedStarterLink === "failed" && <p role="status" className="text-xs text-bad [word-break:keep-all]">{bt("클립보드에 복사하지 못했어요. 브라우저 권한을 확인하거나 다시 눌러 주세요.", "Couldn't copy to clipboard. Check browser permissions or try again.")}</p>}
        <div className="border-t border-line/60 pt-4">
          <CollaborationCoauthorRevenueMirrorSuite />
        </div>
      </div>
    </details>
  </>;
}
