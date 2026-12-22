import { useEffect, useState } from "react";
import { Lock, UsersRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/platform/api";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import type { FanCafePost } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getCommunityActorKey, useCommunityActorKey } from "./components/community-draft-scope";
import { FanCafePanel } from "./components/fan-cafe-panel";
import { BoardPostLink } from "./components/BoardPostLink";
import type { IncomingFanCafeDraft } from "./components/fan-cafe-incoming-draft-model";
import { clearPostedCreationShareDraft, readCreationShareDraft, type CreationShareDraft } from "./creation-share-draft";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("creationShare", ko, en);
const CREATION_SHARE_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["creation-share"];
interface ShareCafe {
  readonly slug: string;
  readonly name: string;
  readonly visibility: "public" | "private";
  readonly canPost: boolean;
}
function parseCafes(payload: unknown): readonly ShareCafe[] {
  if (typeof payload !== "object" || payload === null || !("items" in payload) || !Array.isArray(payload.items)) {
    throw new Error("invalid cafe response");
  }
  return payload.items.map((item: unknown) => {
    if (typeof item !== "object" || item === null || !("slug" in item) || typeof item.slug !== "string"
      || !("name" in item) || typeof item.name !== "string" || !("visibility" in item)
      || (item.visibility !== "public" && item.visibility !== "private")) throw new Error("invalid cafe response");
    return {
      slug: item.slug, name: item.name, visibility: item.visibility,
      canPost: "viewerCanPost" in item && item.viewerCanPost === true
        && "viewerCanViewContent" in item && item.viewerCanViewContent === true
        && "status" in item && item.status === "active",
    };
  });
}
function loadDraft(id: string, ownerId: string | null, actorKey: string): { draft: CreationShareDraft | null; failed: boolean } {
  if (!id) return { draft: null, failed: false };
  try { return { draft: readCreationShareDraft(id, ownerId, () => getCommunityActorKey() === actorKey), failed: false }; }
  catch { return { draft: null, failed: true }; }
}

export function CreationSharePage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("그룹 보드로 공유", "Share to a group board"));
  const actorKey = useCommunityActorKey();
  const [params] = useSearchParams();
  const draftId = params.get("draft") ?? "";
  return <CreationShareWorkspace key={actorKey + ":" + draftId} actorKey={actorKey} draftId={draftId} />;
}

function CreationShareWorkspace({ actorKey, draftId }: { readonly actorKey: string; readonly draftId: string }) {
  const ownerId = getAuthUserId();
  const [source] = useState(() => loadDraft(draftId, ownerId, actorKey));
  // 그룹 선택과 별개로 준비 편집본을 보관한다. 계정·인증 세대·원본 ID가 바뀌면 workspace key가 초기화한다.
  const [preparedDraft, setPreparedDraft] = useState<IncomingFanCafeDraft | null>(() => source.draft ? {
    id: source.draft.id, title: source.draft.title, text: source.draft.text, images: source.draft.images,
    composeKind: source.draft.source === "conversation" ? "talk" : "fanart",
  } : null);
  const [cafes, setCafes] = useState<readonly ShareCafe[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [loading, setLoading] = useState(Boolean(ownerId && source.draft));
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [postedId, setPostedId] = useState<string | null>(null);
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const draft = source.draft;
  const selected = cafes.find((cafe) => cafe.slug === selectedSlug);
  useEffect(() => {
    if (!ownerId || !draft) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    api.get<unknown>("/community/cafes", { params: { mine: true, sort: "recent" }, signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted && getCommunityActorKey() === actorKey) setCafes(parseCafes(response));
      })
      .catch(() => {
        if (!controller.signal.aborted && getCommunityActorKey() === actorKey) setFailed(true);
      })
      .finally(() => { if (!controller.signal.aborted && getCommunityActorKey() === actorKey) setLoading(false); });
    return () => controller.abort();
  }, [actorKey, draft, ownerId, retry]);

  function onPreparedDraftChange(next: IncomingFanCafeDraft): void {
    if (getCommunityActorKey() !== actorKey || !draft || postedId || next.id !== draft.id) return;
    setPreparedDraft(next);
  }

  function onPosted(post: FanCafePost): void {
    if (getCommunityActorKey() !== actorKey || !draft) return;
    setPostedId(post.id);
    try { clearPostedCreationShareDraft(draft.id, ownerId, () => getCommunityActorKey() === actorKey); }
    catch { setCleanupFailed(true); }
  }

  return (
    <Container size="wide" className="space-y-5 overflow-x-clip py-6 [word-break:keep-all] sm:py-9">
      <header className="space-y-2">
        <Link href="/community/cafes" className="inline-flex min-h-11 items-center text-sm text-fg-2">
          {bi("그룹 둘러보기", "Browse groups")}
        </Link>
        <h1 className="text-2xl font-bold text-fg">{bi("그룹 보드로 공유", "Share to a group board")}</h1>
      </header>
      <AtelierPageVisualHero
        testId="creation-share-visual-hero"
        imageSrc={CREATION_SHARE_HERO.src}
        imageAlt={bi(CREATION_SHARE_HERO.altKo, CREATION_SHARE_HERO.altEn)}
        eyebrow={bi(CREATION_SHARE_HERO.eyebrowKo, CREATION_SHARE_HERO.eyebrowEn)}
        title={bi(CREATION_SHARE_HERO.titleKo, CREATION_SHARE_HERO.titleEn)}
        subtitle={bi(CREATION_SHARE_HERO.subtitleKo, CREATION_SHARE_HERO.subtitleEn)}
        chips={CREATION_SHARE_HERO.chips.map((chip) => ({
          label: bi(chip.labelKo, chip.labelEn),
          value: bi(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bi("공유 전 확인 · 초안 보존", "Before you post & draft safety")}
        disclosureCount={2}
      >
        <p className="m-0">{bi("그룹과 내용을 확인한 뒤 글 올리기를 눌러야 게시돼요.", "Pick a group and review your draft; nothing is sent until you press Post.")}</p>
        <p className="m-0">{bi("원본 작품과 작업 대화는 변경되지 않으며, 선택한 컷만 그룹 보드에 첨부돼요.", "Your original work and conversation stay untouched; only selected panels attach to the post.")}</p>
      </AtelierPageVisualHero>
      {!ownerId ? (
        <section className="rounded-2xl border border-line bg-panel p-5">
          <p className="text-sm leading-6 text-fg">{bi("그룹에 공유하려면 로그인해 주세요. 로그인 후 원래 작업 화면에서 다시 보내면 해당 계정으로 초안을 준비할 수 있어요.", "Sign in to share with a group. Then send the result again from its original workspace to prepare a draft for that account.")}</p>
          <button type="button" onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "creation-share", mode: "login" })}
            className="mt-4 min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent">{bi("로그인", "Sign in")}</button>
        </section>
      ) : !draft ? (
        <section role={source.failed ? "alert" : "status"} className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="font-semibold text-fg">{bi("공유할 초안을 불러오지 못했어요.", "The draft could not be loaded.")}</h2>
          <p className="mt-2 text-sm leading-6 text-fg-2">{bi("원래 작업 화면에서 다시 보내 주세요. 원본 작품과 대화는 그대로 남아 있어요.", "Send it again from the original workspace. Your original work and conversation are unchanged.")}</p>
          <Link href="/create" className="mt-3 inline-flex min-h-11 items-center text-sm text-accent">{bi("작품 만들기로 이동", "Open your workspace")}</Link>
        </section>
      ) : (
        <>
          {postedId && (<section className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="font-semibold text-fg" aria-live="polite">{bi("그룹 보드에 올렸어요.", "Posted to the group board.")}</h2>
          <BoardPostLink key={postedId} postId={postedId} />
          <Link href={"/community/post/" + encodeURIComponent(postedId)} className="mt-3 inline-flex min-h-11 items-center text-sm text-accent">{bi("게시물 확인", "View post")}</Link>
          {cleanupFailed && <p className="mt-2 text-sm text-fg-2">{bi("게시물은 저장됐고 이 탭의 공유 초안은 남아 있어요.", "The post was saved. A copy of the draft remains in this tab.")}</p>}
        </section>)}
          <section className="space-y-3 rounded-2xl border border-line bg-panel p-4 sm:p-5" aria-label={bi("공유할 그룹", "Destination group")}>
            <h2 className="flex items-center gap-2 text-base font-semibold text-fg"><UsersRound size={18} aria-hidden="true" />{bi("그룹 선택", "Choose a group")}</h2>
            <SurfaceTelemetryAudioHud
              testId="creation-share-telemetry-hud"
              audioButtonTestId="creation-share-audio-btn"
              locale={bi("ko", "en") === "en" ? "en" : "ko"}
              title={bi("공유 대상·첨부 준비 현황", "Share target & draft assets")}
              summaryBadge={selected ? selected.name : bi("그룹 미선택", "No group")}
              segments={[
                { id: "groups", label: bi("게시 가능 그룹", "Postable groups"), value: cafes.filter((c) => c.canPost).length, tone: "good" },
                { id: "images", label: bi("첨부 이미지", "Draft images"), value: (preparedDraft?.images ?? draft.images).length, tone: "accent" },
                { id: "picked", label: bi("대상 지정", "Group picked"), value: selected ? 1 : 0, tone: "cool" },
              ]}
            />
            {loading ? <p role="status" className="text-sm text-fg-2">{bi("내 그룹을 불러오는 중…", "Loading your groups…")}</p>
              : failed ? <div role="alert">
                <p className="text-sm text-fg">{bi("그룹을 불러오지 못했어요. 초안은 그대로 있어요.", "Groups could not be loaded. Your draft is still available.")}</p>
                <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-2 min-h-11 rounded-lg border border-line px-3 text-sm text-fg">{bi("다시 시도", "Retry")}</button>
              </div> : cafes.length === 0 ? <p className="text-sm leading-6 text-fg-2">{bi("참여한 그룹이 없어요. 그룹을 만들거나 초대 링크로 참가한 뒤 이 화면으로 돌아와 주세요.", "You have no groups yet. Create one or join with an invitation, then return here.")}</p>
              : <label className="block space-y-2 text-sm text-fg">
                <span>{bi("게시할 그룹", "Group for this post")}</span>
                <select value={selectedSlug} onChange={(event) => setSelectedSlug(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  <option value="">{bi("그룹을 선택해 주세요", "Select a group")}</option>
                  {cafes.map((cafe) => <option key={cafe.slug} value={cafe.slug}>{cafe.name} · {cafe.visibility === "private" ? bi("회원 공개", "Members only") : bi("전체 공개", "Public")}</option>)}
                </select>
              </label>}
            <div className="flex flex-wrap gap-3">
              <Link href="/community/cafes" className="inline-flex min-h-11 items-center text-sm text-accent">{bi("그룹 만들기·참가하기", "Create or join a group")}</Link>
              <button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-3 text-sm text-fg-2">{bi("그룹 새로고침", "Refresh groups")}</button>
            </div>
            {selected && <p className="flex items-center gap-2 text-sm leading-6 text-fg">
              <Lock size={16} aria-hidden="true" />
              {selected.visibility === "private"
                ? bi("이 그룹의 회원에게 공개돼요.", "Visible to members of this group.")
                : bi("이 그룹에 게시하면 누구나 볼 수 있어요.", "Posts in this group can be viewed publicly.")}
            </p>}
          </section>
          {selected && (selected.canPost ? <FanCafePanel scope="cafe" targetId={selected.slug} targetLabel={selected.name}
            initialKind={draft.source === "conversation" ? "talk" : "fanart"}
            incomingDraft={postedId ? null : preparedDraft}
            onIncomingDraftChange={onPreparedDraftChange}
            onIncomingPostCreated={onPosted} compact />
            : <section role="status" className="rounded-2xl border border-line bg-panel p-5">
              <p className="text-sm text-fg">{bi("이 그룹에는 현재 글을 올릴 수 없어요. 가입 상태와 작성 권한을 확인해 주세요.", "Posting is not currently available in this group. Check your membership and posting permission.")}</p>
              <Link href={"/community/cafes/" + encodeURIComponent(selected.slug)} className="mt-2 inline-flex min-h-11 items-center text-sm text-accent">{bi("그룹 확인", "View group")}</Link>
            </section>)}
        </>
      )}
    </Container>
  );
}
