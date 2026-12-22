import {
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { ArrowLeft, ChevronDown, ChevronUp, Copy, DoorOpen, Home, Link2, Lock, LogIn, PenLine, Settings, ShieldCheck, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import type { CommunityCafe } from "@/shared/lib/types";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { CafeActivityVisualStrip } from "./CafeActivityVisualStrip";
import { FanCafePanel } from "./components/fan-cafe-panel";
import { openFold } from "./public/open-fold";
import { PostStage } from "./public/PostStage";
import { SceneEmpty } from "./public/SceneEmpty";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { genreArt } from "@/shared/lib/genre-art";
import { toast } from "@/shared/lib/toast-store";
import { Container } from "@/shared/components/section";
import {
  CAFE_JOIN_POLICY_LABEL_KEYS,
  CAFE_KIND_LABEL_KEYS,
  CAFE_POSTING_POLICY_LABEL_KEYS,
  CAFE_ROLE_LABEL_KEYS,
  CAFE_VISIBILITY_LABEL_KEYS,
} from "./community-cafe-labels";
import { resolveApiError, safeParseJson } from "@/shared/lib/http-safe";
import {
  canShareCommunityCafe,
  compactPublicShareDescription,
} from "@/shared/lib/public-share-policy";
import { useApp } from "@/shared/lib/store";
import { relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { api, apiPath, getApiErrorMessage } from "@/platform/api";
import { useCommunityActorKey } from "./components/community-draft-scope";

const tx = (text: string) => translateCurrentStaticSourceText("domains.community.CafeDetailPage", "ko", text);
const COLLAPSED_RULE_LIMIT = 4;

export function CafeDetailPage() {
  const { slug: rawSlug } = useParams();
  const actorKey = useCommunityActorKey();
  const userId = useApp((state) => state.userId);
  const slug = rawSlug ?? "";
  return <CafeDetailWorkspace key={JSON.stringify([actorKey, userId, slug])} slug={slug} />;
}

function CafeDetailWorkspace({ slug }: { readonly slug: string }) {
  useBilingualI18nRevision();
  const t = useT();
  const bt = useBilingual("cafeDetailPage");
  const [searchParams] = useSearchParams();
  const userId = useApp((state) => state.userId);
  const sessionToken = useApp((state) => state.sessionToken);
  const authHeaders = useMemo(
    () => (sessionToken ? { "x-user-id": sessionToken } : undefined),
    [sessionToken],
  );

  const [cafe, setCafe] = useState<CommunityCafe | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [membershipError, setMembershipError] = useState<string | null>(null);
  const [membershipNotice, setMembershipNotice] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [joinMessage, setJoinMessage] = useState("");
  const [inviteCode, setInviteCode] = useState(() => searchParams.get("invite") ?? "");
  const [refreshTick, setRefreshTick] = useState(0);
  const [rulesExpanded, setRulesExpanded] = useState(false);

  const shareable = cafe ? canShareCommunityCafe(cafe) : false;
  const sharePath = slug ? `/community/cafes/${encodeURIComponent(slug)}` : "/community/cafes";
  const shareDescription = compactPublicShareDescription(
    shareable ? cafe?.description : null,
    tx("웹툰 창작자와 독자가 함께 이야기하는 공개 커뮤니티예요."),
  );
  const publicMetaTitle = shareable && cafe ? cafe.name : tx("회원 커뮤니티");
  const publicMetaDescription = shareable
    ? shareDescription
    : tx("웹툰 창작자와 독자가 함께 이야기하는 회원 커뮤니티예요.");

  useDocumentTitle(cafe ? cafe.name : notFound ? tx("커뮤니티를 찾을 수 없어요") : tx("커뮤니티"));
  useMetaDescription(cafe ? publicMetaDescription : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: publicMetaTitle,
    description: publicMetaDescription,
    type: "website",
  });

  useEffect(() => {
    const fromQuery = searchParams.get("invite");
    if (fromQuery) setInviteCode(fromQuery);
  }, [searchParams]);

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setNotFound(false);
    api
      .raw(apiPath(`/community/cafes/${encodeURIComponent(slug)}`), {
        cache: "no-store",
        signal: controller.signal,
        throwHttpErrors: false,
        headers: authHeaders,
      })
      .then(async (response) => {
        if (controller.signal.aborted) return null;
        if (response.status === 404) {
          setNotFound(true);
          return null;
        }
        const data = await safeParseJson<unknown>(response);
        if (!response.ok) throw new Error(resolveApiError(data, tx("커뮤니티 정보를 불러오지 못했어요.")));
        return data as CommunityCafe;
      })
      .then((data) => {
        if (data && !controller.signal.aborted) setCafe(data);
      })
      .catch((caught) => {
        if (!controller.signal.aborted && (caught as Error).name !== "AbortError") setError(tx("커뮤니티 정보를 불러오지 못했어요."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [authHeaders, refreshTick, slug]);

  async function changeMembership(action: "join" | "leave") {
    if (!userId || membershipBusy) return;
    setMembershipBusy(true);
    setMembershipError(null);
    setMembershipNotice(null);
    try {
      const path = `/community/cafes/${encodeURIComponent(slug)}/membership`;
      const data = action === "join"
        ? await api.post<CommunityCafe>(path, { message: joinMessage, inviteCode }, { headers: authHeaders })
        : await api.delete<CommunityCafe>(path, { headers: authHeaders });
      setCafe(data);
      if (data.viewerMembershipState === "member") {
        setJoinMessage("");
        setInviteCode("");
        setMembershipNotice(tx("가입이 완료됐어요. 환영해요!"));
      } else if (data.viewerMembershipState === "pending") {
        setMembershipNotice(tx("가입 요청을 보냈어요. 운영진의 승인을 기다려 주세요."));
      } else if (action === "leave") {
        setMembershipNotice(tx("커뮤니티에서 탈퇴했어요."));
      }
    } catch (caught) {
      setMembershipError(
        await getApiErrorMessage(
          caught,
          action === "join"
            ? tx("가입하지 못했어요.")
            : tx("탈퇴 또는 요청 취소를 처리하지 못했어요."),
        ),
      );
    } finally {
      setMembershipBusy(false);
    }
  }

  async function confirmLeave() {
    await changeMembership("leave");
    setLeaveConfirmOpen(false);
  }

  async function handleCopyCafeLink() {
    if (!shareable) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${sharePath}`);
      toast(tx("링크를 복사했어요."), { tone: "success" });
    } catch {
      toast(tx("복사하지 못했어요."), { tone: "error" });
    }
  }

  async function handleCopyInviteLink() {
    const trimmedInvite = inviteCode.trim();
    if (!trimmedInvite) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${sharePath}?invite=${encodeURIComponent(trimmedInvite)}`,
      );
      toast(tx("초대 링크를 복사했어요."), { tone: "success" });
    } catch {
      toast(tx("복사하지 못했어요."), { tone: "error" });
    }
  }

  async function handleCopyRulesSummary() {
    if (!cafe || cafe.rules.length === 0) return;
    const summary = [
      `[${cafe.name}]`,
      ...cafe.rules.map((rule, index) =>
        rule.description ? `${index + 1}. ${rule.title} — ${rule.description}` : `${index + 1}. ${rule.title}`,
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      toast(tx("규칙을 복사했어요."), { tone: "success" });
    } catch {
      toast(tx("복사하지 못했어요."), { tone: "error" });
    }
  }

  if (loading && !cafe) {
    return (
      <Container size="wide" className="py-5 lg:py-10">
        <div className="post-stage" data-kind="picture" aria-hidden="true">
          <div className="skeleton h-[46svh] w-full rounded-2xl" />
          <div className="space-y-4 pt-3">
            <div className="skeleton h-9 w-4/5 rounded-md" />
            <div className="skeleton h-14 w-full max-w-72 rounded-full" />
          </div>
        </div>
      </Container>
    );
  }

  if (notFound) {
    return (
      <Container size="wide" className="py-10">
        <h1 className="sr-only">{tx("커뮤니티")}</h1>
        <SceneEmpty scene="lost" text={tx("커뮤니티를 찾을 수 없어요")} action={{ label: tx("목록으로"), to: "/community/cafes", icon: ArrowLeft }} />
      </Container>
    );
  }

  if (error || !cafe) {
    return (
      <Container size="wide" className="py-10">
        <h1 className="sr-only">{tx("커뮤니티")}</h1>
        <SceneEmpty scene="lost" role="alert" text={error ?? tx("커뮤니티 정보를 불러오지 못했어요.")} action={{ label: tx("다시 시도"), onSelect: () => setRefreshTick((tick) => tick + 1) }} />
      </Container>
    );
  }

  const isMember = Boolean(cafe.viewerIsMember);
  const isOwner = cafe.viewerRole === "owner";
  const isPending = cafe.viewerMembershipState === "pending";
  const isBanned = cafe.viewerMembershipState === "banned";
  const canManage = Boolean(cafe.viewerCanModerate);
  const canViewContent = Boolean(cafe.viewerCanViewContent);
  const canPost = Boolean(cafe.viewerCanPost);
  const requiresInvite = cafe.joinPolicy === "invite";
  const requiresApproval = cafe.joinPolicy === "approval";
  const visibleRules = rulesExpanded ? cafe.rules : cafe.rules.slice(0, COLLAPSED_RULE_LIMIT);
  const composeLock = canPost
    ? null
    : {
        message: cafe.status === "archived"
          ? tx("보관된 커뮤니티는 읽기 전용이에요.")
          : isMember && cafe.postingPolicy === "staff"
            ? tx("이 커뮤니티는 운영진만 글과 댓글을 작성할 수 있어요.")
            : tx("가입한 회원만 글과 댓글을 작성할 수 있어요."),
      };

  const joinDisabled = membershipBusy || (requiresInvite && !inviteCode.trim());
  const canJoin = Boolean(userId) && !isMember && !isPending && !isBanned;
  const working = tx("처리 중...");
  const action: SceneActionSpec | undefined = !userId ? { label: bt("로그인하고 가입하기", "Sign in to join"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "community-cafe-join", mode: "login" }) }
    : isBanned ? { label: tx("가입할 수 없는 커뮤니티예요."), disabled: true }
      : isPending ? { label: membershipBusy ? working : tx("가입 요청 취소"), icon: DoorOpen, disabled: membershipBusy, onSelect: () => void changeMembership("leave") }
        : canJoin ? { label: membershipBusy ? working : requiresApproval ? tx("가입 요청") : tx("가입하기"), icon: UserPlus, disabled: joinDisabled, onSelect: () => void changeMembership("join") }
          : canPost && canViewContent ? { label: bt("글쓰기", "Write a post"), icon: PenLine, onSelect: () => openFold("fan-cafe-composer") } : undefined;
  const more: MoreItem[] = [
    ...(canManage ? [{ label: tx("운영 관리"), icon: Settings, to: `/community/cafes/${encodeURIComponent(cafe.slug)}/manage` }] : []),
    ...(shareable ? [{ label: tx("커뮤니티 주소 복사"), icon: Link2, onSelect: () => void handleCopyCafeLink() }] : []),
    ...((shareable || canManage) && inviteCode.trim().length > 0 ? [{ label: tx("초대 코드 링크 복사"), icon: Copy, onSelect: () => void handleCopyInviteLink() }] : []),
    { label: bt("커뮤니티 홈", "Community home"), icon: Home, to: "/community" },
    ...(userId && isMember && !isOwner ? [{ label: membershipBusy ? working : tx("탈퇴하기"), icon: DoorOpen, danger: true, disabled: membershipBusy, opensPanel: true, onSelect: () => setLeaveConfirmOpen(true) }] : []),
  ];
  const art = cafe.genre ? genreArt(cafe.genre) : undefined;

  return (
    <Container size="wide" className="relative py-5 lg:py-10">
      <PostStage
        back={{ to: "/community/cafes", label: tx("회원 커뮤니티") }}
        picture={art ? <img src={art} alt="" decoding="async" /> : <ScenePanel scene="cafe" ratio="fill" decorative />}
        title={cafe.name}
        byline={<>
          <span className="inline-flex items-center gap-1 font-semibold text-fg" aria-label={`멤버 ${cafe.memberCount}명`}><Users size={15} aria-hidden /><span className="numeral">{cafe.memberCount}</span></span>
          <span aria-label={`게시글 ${cafe.postCount}개`}>{bt("글", "Posts")} <span className="numeral">{cafe.postCount}</span></span>
          {cafe.visibility === "private" ? <span className="inline-flex items-center gap-1"><Lock size={14} aria-hidden />{tx("비공개")}</span> : null}
          {cafe.status === "archived" ? <span className="text-warn">{tx("보관됨")}</span> : null}
        </>}
        action={action}
        moreLabel={bt("더보기", "More")}
        more={more}
        share={shareable ? { label: tx("커뮤니티 공유"), payload: { title: cafe.name, text: shareDescription, url: sharePath, buttonLabel: tx("커뮤니티 보기") } } : undefined}
      >
        {canJoin && requiresApproval ? <textarea aria-label={tx("가입 인사 또는 참여 목적")} value={joinMessage} onChange={(event) => setJoinMessage(event.target.value.slice(0, 300))} rows={2} placeholder={tx("가입 인사 또는 참여 목적")} className="w-full resize-none rounded-xl border border-line bg-card px-3 py-2 text-base text-fg" /> : null}
        {canJoin && (requiresInvite || inviteCode) ? <input aria-label={tx("초대 코드")} value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} placeholder={tx("초대 코드")} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-base text-fg" /> : null}
        {cafe.description ? <p className="m-0 max-w-[62ch] whitespace-pre-wrap text-base leading-relaxed text-fg-2">{cafe.description}</p> : null}
        {membershipError && <p role="alert" className="m-0 text-sm text-bad">{membershipError}</p>}
        {membershipNotice && <p role="status" className="m-0 text-sm font-semibold text-good">{membershipNotice}</p>}
      </PostStage>

      <PageExtra>
        <div className="flex flex-wrap items-center gap-x-4 text-sm font-semibold text-fg-2">
          {cafe.genre ? (
            <Link href={`/community/cafes?genre=${encodeURIComponent(cafe.genre)}`} data-testid="cafe-genre-filter-link" className="inline-flex min-h-11 items-center hover:underline">{cafe.genre}</Link>
          ) : <span>{tx("자유")}</span>}
          {cafe.tags.map((tag) => (
            <Link key={tag} href={`/community/cafes?q=${encodeURIComponent(tag)}`} data-testid={`cafe-tag-link-${tag}`} className="inline-flex min-h-11 items-center hover:underline">#{tag}</Link>
          ))}
        </div>
      </PageExtra>
      <AtelierPageVisualHero
        testId="hero-cafe-detail"
        imageSrc="/brand/atelier-page-heroes/hero-cafe-detail.webp"
        imageAlt={bt("작품 이야기가 모이는 회원 카페 공간 일러스트", "Illustration of a member café space for discussing works")}
        eyebrow={t(CAFE_KIND_LABEL_KEYS[cafe.kind])}
        title={bt("작품 이야기가 모이는 공간", "A space for talking about works")}
        subtitle={bt("모임 소개를 확인하고 바로 글과 댓글을 나눠요.", "Check the club details and start sharing posts and replies.")}
        chips={[
          { label: bt("멤버", "Members"), value: String(cafe.memberCount) },
          { label: bt("글", "Posts"), value: String(cafe.postCount) },
          { label: bt("규칙", "Rules"), value: String(cafe.rules.length) },
        ]}
        disclosureLabel={bt("모임 소개·운영 정보", "Club overview & policies")}
        disclosureCount={2}
      >
        <p className="m-0 text-xs text-fg-3">
          {t(CAFE_VISIBILITY_LABEL_KEYS[cafe.visibility])} · {t(CAFE_JOIN_POLICY_LABEL_KEYS[cafe.joinPolicy])} · {t(CAFE_POSTING_POLICY_LABEL_KEYS[cafe.postingPolicy])}
        </p>
        <p className="m-0 text-xs text-fg-3">
          {bt("소유자", "Owner")} {cafe.ownerName} · {relativeDate(cafe.createdAt)} {bt("개설", "opened")}
        </p>
        {isOwner ? (
          <p className="m-0 text-xs text-fg-3">{tx("소유권 이전 후 탈퇴할 수 있어요.")}</p>
        ) : null}
        {!userId ? (
          <p className="m-0 text-xs text-fg-3">{tx("로그인하면 가입할 수 있어요.")}</p>
        ) : null}
        {cafe.viewerRole ? (
          <p className="m-0 text-xs text-fg-3">{tx("내 역할: ")}{t(CAFE_ROLE_LABEL_KEYS[cafe.viewerRole])}</p>
        ) : null}
      </AtelierPageVisualHero>
      <PageExtra>
        <CafeActivityVisualStrip
          cafeName={cafe.name}
          memberCount={cafe.memberCount}
          postCount={cafe.postCount}
          ruleCount={cafe.rules.length}
          canPost={canPost}
        />
      </PageExtra>

      <section className="mt-6">
        {canViewContent ? (
          <FanCafePanel scope="cafe" targetId={cafe.slug} targetLabel={cafe.name} composeLock={composeLock} compact />
        ) : (
          <SceneEmpty scene="lock" text={tx("회원 전용 커뮤니티")} />
        )}
      </section>

      {cafe.rules.length > 0 && (
        <SiteDisclosure icon={ShieldCheck} title={tx("커뮤니티 규칙")} badge={<span className="numeral text-sm font-bold text-fg-2">{cafe.rules.length}</span>} className="mt-6">
          <ol className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
            {visibleRules.map((rule, index) => (
              <li key={rule.id}>
                <p className="m-0 text-sm font-bold text-fg">{index + 1}. {rule.title}</p>
                {rule.description ? <p className="mt-1 mb-0 whitespace-pre-wrap text-sm leading-relaxed text-fg-2">{rule.description}</p> : null}
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            {cafe.rules.length > COLLAPSED_RULE_LIMIT && (
              <button
                type="button"
                data-testid="cafe-rules-toggle-btn"
                aria-expanded={rulesExpanded}
                onClick={() => setRulesExpanded((prev) => !prev)}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-fg-2 hover:text-fg"
              >
                {rulesExpanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                {rulesExpanded ? tx("규칙 접기") : tx("전체 규칙 펼치기")}
              </button>
            )}
            <button
              type="button"
              data-testid="cafe-rules-copy-btn"
              onClick={() => void handleCopyRulesSummary()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-fg-2 hover:text-fg"
            >
              <Copy size={15} aria-hidden />
              {tx("규칙 요약 복사")}
            </button>
          </div>
        </SiteDisclosure>
      )}

      <LeaveCafeConfirmDialog
        open={leaveConfirmOpen}
        busy={membershipBusy}
        onCancel={() => setLeaveConfirmOpen(false)}
        onConfirm={() => void confirmLeave()}
      />
    </Container>
  );
}

// ── 카페 탈퇴 확인 다이얼로그 ──────────────────────
// window.confirm 대신 포커스 관리가 되는 인페이지 모달을 사용한다.
// 네이티브 confirm은 자동화된 브라우저·일부 임베드 환경에서 사용자도 모르게
// 해제(dismiss)돼 탈퇴 요청 자체가 나가지 않는 문제가 있었다 (F-B15-1).
function LeaveCafeConfirmDialog({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute("disabled"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open ]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={tx("취소")}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-canvas/80"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cafe-leave-title"
        aria-describedby="cafe-leave-desc"
        className="relative w-full max-w-md rounded-2xl border border-bad/30 bg-panel p-6 shadow-2xl"
      >
        <span className="grid size-11 place-items-center rounded-2xl bg-bad/10 text-bad">
          <DoorOpen size={20} aria-hidden />
        </span>
        <h2 id="cafe-leave-title" className="mt-4 text-lg font-bold text-fg">
          {tx("이 커뮤니티에서 탈퇴할까요?")}
        </h2>
        <p id="cafe-leave-desc" className="mt-2 text-sm leading-6 text-fg-2">
          {tx("탈퇴하면 멤버 자격이 사라져 멤버 전용 글쓰기와 댓글을 이용할 수 없어요. 나중에 다시 가입할 수 있어요.")}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
          >
            {tx("취소")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-bad px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <DoorOpen size={16} aria-hidden />
            {busy
              ? tx("처리 중...")
              : tx("탈퇴하기")}
          </button>
        </div>
      </div>
    </div>
  );
}
