import { Copy, EyeOff, Link2, Scissors, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  getAuthSessionRevision,
  getAuthUserId,
  listeners as sessionListeners,
} from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import type {
  PinnedShareCreate,
  PinnedShareOwnerView,
  PinnedSharePage,
} from "@toonstudio/studio-project-model/pinned-review-share";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { ReviewDeliveryPipelineStrip } from "../export/PublishAndReviewVisualCards";
import type { StudioVirtualSpaceVerifiedReview } from "../../virtual-space/studio-virtual-space-review-invitation";
import {
  createPinnedReviewShare,
  listPinnedReviewShareSources,
  listPinnedReviewShares,
  revokePinnedReviewShare,
} from "./studio-pinned-review-share-client";
import { StudioPinnedShareFeedback } from "./StudioPinnedShareFeedback";
import {
  StudioScopedHandoffDrawer,
  buildScopedHandoffManuscriptFromPinnedPages,
} from "./scoped-handoff";

type Purpose = PinnedShareCreate["purpose"];
type Role = PinnedShareCreate["role"];
/** partial: 앞쪽 공유는 읽었지만 나머지를 읽지 못했다. */
type ShareListState = "loading" | "ready" | "partial" | "failed";
/** 접어 둔 동안 의견 수를 세려고 미리 읽는 공유 수. 나머지는 펼칠 때 읽는다. */
const CLOSED_SHARE_LIMIT = 100;

interface OneTimeLink {
  readonly url: string;
  readonly purpose: Purpose;
  readonly replayed: boolean;
}

const purposeLabel = (purpose: Purpose, ko: boolean) => ({
  "external-review": ko ? "외부 검토" : "External review",
  mentoring: ko ? "멘토링" : "Mentoring",
  showcase: ko ? "공개 전시" : "Public showcase",
})[purpose];

/** 유효 시간 선택지의 사람이 읽는 이름. */
function lifetimeLabel(hours: number, ko: boolean): string {
  if (hours === 24) return ko ? "24시간" : "24 hours";
  if (hours % 24 === 0) return ko ? `${hours / 24}일` : `${hours / 24} days`;
  return ko ? `${hours}시간` : `${hours} hours`;
}

/** 같은 공유는 나중에 읽은 것으로 바꾼다. */
function mergeShares(current: readonly PinnedShareOwnerView[], read: readonly PinnedShareOwnerView[]): readonly PinnedShareOwnerView[] {
  return [...new Map([...current, ...read].map((share) => [share.id, share])).values()];
}

function activeShare(share: PinnedShareOwnerView): boolean {
  return !share.revokedAt && Date.parse(share.expiresAt) > Date.now();
}

function absoluteShareUrl(share: PinnedShareOwnerView, token: string | null): string | null {
  if (typeof window === "undefined") return null;
  if (share.input.purpose === "showcase") {
    return new URL(`/showcase/reviews/${encodeURIComponent(share.id)}`, window.location.origin).toString();
  }
  if (!token) return null;
  const url = new URL("/production/pinned-review", window.location.origin);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

export function StudioPinnedReviewShareManager({ verified }: {
  readonly verified: StudioVirtualSpaceVerifiedReview;
}) {
  const actorId = useAuthActorId();
  return <StudioPinnedReviewShareManagerForActor
    key={JSON.stringify([actorId, verified.subject])}
    actorId={actorId}
    verified={verified}
  />;
}

function StudioPinnedReviewShareManagerForActor({ actorId, verified }: {
  readonly actorId: string | null;
  readonly verified: StudioVirtualSpaceVerifiedReview;
}) {
  const bt = useBilingual("StudioPinnedReviewShareManager");
  const key = JSON.stringify(verified.subject);
  const [open, setOpen] = useState(false);
  const [scopedHandoffOpen, setScopedHandoffOpen] = useState(false);
  const [sources, setSources] = useState<PinnedSharePage[]>([]);
  const [sourceOffset, setSourceOffset] = useState<number | null>(0);
  const [sourceApproved, setSourceApproved] = useState(false);
  const [shares, setShares] = useState<readonly PinnedShareOwnerView[]>([]);
  const [shareState, setShareState] = useState<ShareListState>("loading");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [purpose, setPurpose] = useState<Purpose>("external-review");
  const [role, setRole] = useState<Role>("commenter");
  const [title, setTitle] = useState(verified.review.title);
  const [instructions, setInstructions] = useState("");
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [watermark, setWatermark] = useState(true);
  const [downloadBlocked, setDownloadBlocked] = useState(true);
  const [guestDecision, setGuestDecision] = useState(true);
  const [latestOnly, setLatestOnly] = useState(true);
  const [rightsStatement, setRightsStatement] = useState("");
  const [publicationConsent, setPublicationConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [oneTimeLink, setOneTimeLink] = useState<OneTimeLink | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  const [authorityEpoch, setAuthorityEpoch] = useState(0);
  const generation = useRef<object>({});
  const shareGeneration = useRef<object>({});
  const continuedCursor = useRef<string | null>(null);
  const attempted = useRef<{ fingerprint: string; id: string; operationId: string } | null>(null);

  const currentAuthority = useCallback((own: object, sessionRevision: number, owner = generation): boolean => {
    const publishedActor = getAuthUserId();
    return own === owner.current
      && sessionRevision === getAuthSessionRevision()
      && publishedActor === actorId
      && document.visibilityState !== "hidden"
      && (typeof navigator === "undefined" || navigator.onLine !== false);
  }, [actorId]);

  const workId = verified.subject.workId;
  const refreshShares = useCallback(async (cursor: string | null) => {
    const own = shareGeneration.current, sessionRevision = getAuthSessionRevision();
    if (!actorId || !online || document.visibilityState === "hidden") return;
    if (cursor === null) continuedCursor.current = null;
    try {
      const result = await listPinnedReviewShares(workId, cursor);
      if (!currentAuthority(own, sessionRevision, shareGeneration)) return;
      setShares((current) => mergeShares(current, result.items));
      setNextCursor(result.nextCursor);
      setShareState("ready");
    } catch {
      if (currentAuthority(own, sessionRevision, shareGeneration)) setShareState(cursor === null ? "failed" : "partial");
    }
  }, [actorId, currentAuthority, online, workId]);

  // 의견이 왔는지는 접어 둔 채로도 보여야 하므로 공유 목록은 펼치기 전에 읽는다.
  useEffect(() => {
    shareGeneration.current = {};
    setShares([]); setNextCursor(null); setShareState("loading");
    void refreshShares(null);
    return () => { shareGeneration.current = {}; };
  }, [authorityEpoch, refreshShares]);

  // 서버는 공유를 만든 순서가 아니라 식별자 순서로 나눠 준다. 끝까지 읽어야 최근 공유와 그 의견이 빠지지 않는다.
  useEffect(() => {
    if (!nextCursor || shareState !== "ready" || continuedCursor.current === nextCursor || (!open && shares.length >= CLOSED_SHARE_LIMIT)) return;
    continuedCursor.current = nextCursor;
    void refreshShares(nextCursor);
  }, [nextCursor, open, refreshShares, shareState, shares.length]);

  const loadSources = async (offset: number, append = false) => {
    const own = generation.current, sessionRevision = getAuthSessionRevision();
    if (!actorId || !online || document.visibilityState === "hidden") return;
    const result = await listPinnedReviewShareSources(verified.subject.workId, verified.subject, offset);
    if (!currentAuthority(own, sessionRevision)) return;
    setSources((current) => {
      const combined = append ? [...current, ...result.pages] : result.pages;
      return [...new Map(combined.map((page) => [page.ordinal, page])).values()].sort((a, b) => a.ordinal - b.ordinal);
    });
    setSelected((current) => current.length ? current : result.pages.map((page) => page.ordinal));
    setSourceApproved(result.approved);
    setSourceOffset(result.nextOffset);
  };

  useEffect(() => {
    if (!open) {
      generation.current = {};
      return;
    }
    const own = {}, sessionRevision = getAuthSessionRevision();
    generation.current = own;
    setLoading(true); setNotice(""); setOneTimeLink(null); setSources([]); setSelected([]);
    setSourceOffset(0); setSourceApproved(false); setTitle(verified.review.title);
    if (!actorId) {
      setLoading(false);
      setNotice(bt("로그인한 계정으로 공유 권한을 다시 확인해 주세요.", "Sign in and verify share access again."));
      return () => { generation.current = {}; };
    }
    if (!online || document.visibilityState === "hidden") {
      setLoading(false);
      setNotice(bt("연결이 복구되고 화면이 활성화되면 공유 범위를 다시 확인해요.", "Share scope will be checked again after reconnection and focus."));
      return () => { generation.current = {}; };
    }
    void listPinnedReviewShareSources(verified.subject.workId, verified.subject, 0).then((sourceResult) => {
      if (!currentAuthority(own, sessionRevision)) return;
      setSources(sourceResult.pages);
      setSelected(sourceResult.pages.map((page) => page.ordinal));
      setSourceOffset(sourceResult.nextOffset);
      setSourceApproved(sourceResult.approved);
    }).catch(() => {
      if (currentAuthority(own, sessionRevision)) {
        setNotice(bt("공유 가능한 검수본을 불러오지 못했어요.", "Could not load shareable review pages."));
      }
    }).finally(() => {
      if (currentAuthority(own, sessionRevision)) setLoading(false);
    });
    return () => { generation.current = {}; };
  }, [actorId, authorityEpoch, bt, currentAuthority, key, online, open, verified.review.title, verified.subject, verified.subject.workId]);

  useEffect(() => {
    const refreshAuthority = () => setAuthorityEpoch((value) => value + 1);
    const onlineChanged = () => {
      setOnline(typeof navigator === "undefined" || navigator.onLine !== false);
      refreshAuthority();
    };
    const visibilityChanged = () => refreshAuthority();
    sessionListeners.add(refreshAuthority);
    globalThis.addEventListener("focus", refreshAuthority);
    globalThis.addEventListener("online", onlineChanged);
    globalThis.addEventListener("offline", onlineChanged);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      sessionListeners.delete(refreshAuthority);
      globalThis.removeEventListener("focus", refreshAuthority);
      globalThis.removeEventListener("online", onlineChanged);
      globalThis.removeEventListener("offline", onlineChanged);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, []);

  useEffect(() => {
    if (purpose === "showcase") {
      setRole("viewer");
    } else {
      setPublicationConsent(false);
    }
  }, [purpose]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const recentShares = useMemo(() => [...shares].sort((left, right) =>
    Date.parse(right.createdAt) - Date.parse(left.createdAt) || left.id.localeCompare(right.id)), [shares]);
  const receivedCount = shares.reduce((sum, share) => sum + share.feedback.length, 0);
  const scopedManuscript = useMemo(
    () => buildScopedHandoffManuscriptFromPinnedPages({
      workId: verified.subject.workId,
      projectId: verified.subject.projectId,
      episodeLabel: verified.review.title,
      baseRevisionId: verified.revision.id,
      baseRevisionHash: verified.revision.rootGraphHash,
      pages: sources,
    }),
    [sources, verified.review.title, verified.revision.id, verified.revision.rootGraphHash, verified.subject.projectId, verified.subject.workId],
  );
  const showcaseAllowed = sourceApproved && verified.review.status === "approved";
  const canCreate = Boolean(actorId) && online && selected.length > 0 && title.trim().length > 0 && !busy
    && (purpose !== "showcase" || (showcaseAllowed && publicationConsent && rightsStatement.trim().length > 0));

  const togglePage = (ordinal: number) => {
    setSelected((current) => current.includes(ordinal)
      ? current.filter((value) => value !== ordinal)
      : [...current, ordinal].sort((a, b) => a - b));
  };

  const create = async () => {
    if (!canCreate) return;
    const normalizedRole: Role = purpose === "showcase" ? "viewer" : role;
    const inputWithoutIdentity = {
      subject: verified.subject,
      title: title.trim(),
      instructions: instructions.trim(),
      purpose,
      role: normalizedRole,
      pageOrdinals: selected,
      expiresInHours,
      watermark,
      downloadPolicy: downloadBlocked ? "blocked" : "allowed",
      guestDecision:
        purpose === "external-review" && normalizedRole === "commenter" && guestDecision
          ? "approve-or-request-changes"
          : "none",
      versionPolicy: purpose !== "showcase" && latestOnly ? "latest-only" : "pinned",
      rightsStatement: rightsStatement.trim(),
      publicationConsent: purpose === "showcase" && publicationConsent,
    } satisfies Omit<PinnedShareCreate, "id" | "operationId">;
    const fingerprint = JSON.stringify(inputWithoutIdentity);
    if (attempted.current?.fingerprint !== fingerprint) {
      attempted.current = { fingerprint, id: crypto.randomUUID(), operationId: crypto.randomUUID() };
    }
    const identity = attempted.current;
    const own = generation.current, sessionRevision = getAuthSessionRevision();
    setBusy(true); setNotice(""); setOneTimeLink(null);
    try {
      const result = await createPinnedReviewShare(verified.subject.workId, { ...inputWithoutIdentity, ...identity });
      if (!currentAuthority(own, sessionRevision)) return;
      attempted.current = null;
      const url = absoluteShareUrl(result.share, result.token);
      if (url) setOneTimeLink({ url, purpose: result.share.input.purpose, replayed: result.replayed });
      setNotice(result.replayed && !url
        ? bt("이 요청은 이미 처리됐어요. 비공개 토큰은 다시 표시되지 않으므로 새 공유를 만들어 주세요.", "This request was already processed. Private tokens are not shown twice; create a new share if you need another link.")
        : bt("선택한 고정 검수본으로 공유 링크를 만들었어요.", "Created a link for the selected immutable review pages."));
      await refreshShares(null);
    } catch {
      if (currentAuthority(own, sessionRevision)) setNotice(bt("공유 생성 결과를 확인하지 못했어요. 같은 입력으로 다시 시도하면 중복 생성하지 않아요.", "Could not confirm share creation. Retrying the same input will not create a duplicate."));
    } finally {
      if (currentAuthority(own, sessionRevision)) setBusy(false);
    }
  };

  const revoke = async (share: PinnedShareOwnerView) => {
    if (busy || !activeShare(share)) return;
    const own = generation.current, sessionRevision = getAuthSessionRevision();
    setBusy(true); setNotice(""); setOneTimeLink(null);
    try {
      const updated = await revokePinnedReviewShare(verified.subject.workId, share.id);
      if (!currentAuthority(own, sessionRevision)) return;
      setShares((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(bt("공유 링크를 철회했어요.", "Revoked the share link."));
    } catch {
      if (currentAuthority(own, sessionRevision)) setNotice(bt("철회 결과를 확인하지 못했어요. 목록을 새로 확인해 주세요.", "Could not confirm revocation. Refresh the list before retrying."));
    } finally {
      if (currentAuthority(own, sessionRevision)) setBusy(false);
    }
  };

  return <section className="mt-4 rounded-xl border border-line p-3" aria-label={bt("고정 검수본 공유", "Share immutable review")}>
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold">{bt("외부 검토·멘토링·전시 링크", "External review, mentoring and showcase links")}
        {receivedCount > 0 ? <span className="ml-2 inline-flex rounded-full bg-accent-soft px-2 py-0.5 text-xs tabular-nums text-accent">{formatI18nTemplate(bt("받은 의견 {n}", "Comments {n}"), { n: `${receivedCount}${nextCursor ? "+" : ""}` })}</span> : null}
      </summary>
      {open ? <>
      <p className="mt-2 text-sm text-fg-2">{bt("현재 편집본이 아니라 선택한 검수 이미지의 해시와 페이지 범위를 고정해요. 비공개 토큰은 생성 직후 한 번만 표시돼요.", "Pins the selected review images, hashes and page range rather than the current editable work. Private tokens are shown only once after creation.")}</p>
      <div className="mt-3"><ReviewDeliveryPipelineStrip stage="share" /></div>
      {loading ? <p role="status" className="mt-3 text-sm">{bt("공유 범위 확인 중…", "Checking share scope…")}</p> : <>
        <fieldset className="mt-4 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">{bt("공유할 페이지", "Pages to share")}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sources.map((page) => <label key={page.ordinal} className="flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={selectedSet.has(page.ordinal)} disabled={busy} onChange={() => togglePage(page.ordinal)} />
              <span>{bt(`${page.ordinal + 1}페이지`, `Page ${page.ordinal + 1}`)}</span>
              <span className="ml-auto text-xs text-fg-3">{Math.ceil(page.byteLength / 1024)} KB</span>
            </label>)}
          </div>
          {sourceOffset !== null ? <button type="button" className="mt-3 min-h-11 rounded-lg border border-line px-3 text-sm" disabled={busy || !online}
            onClick={() => { setBusy(true); void loadSources(sourceOffset, true).catch(() => setNotice(bt("다음 페이지를 불러오지 못했어요.", "Could not load more pages."))).finally(() => setBusy(false)); }}>
            {bt("페이지 더 불러오기", "Load more pages")}</button> : null}
        </fieldset>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="text-sm font-semibold">{bt("사용 목적", "Purpose")}
            <select className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" value={purpose} disabled={busy}
              onChange={(event) => setPurpose(event.target.value as Purpose)}>
              <option value="external-review">{bt("외부 검토", "External review")}</option>
              <option value="mentoring">{bt("멘토링", "Mentoring")}</option>
              <option value="showcase">{bt("공개 전시", "Public showcase")}</option>
            </select>
          </label>
          <label className="text-sm font-semibold">{bt("권한", "Access")}
            <select className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" value={purpose === "showcase" ? "viewer" : role}
              disabled={busy || purpose === "showcase"} onChange={(event) => setRole(event.target.value as Role)}>
              <option value="viewer">{bt("열람만", "View only")}</option>
              <option value="commenter">{bt("열람·댓글", "View and comment")}</option>
            </select>
          </label>
          <label className="text-sm font-semibold md:col-span-2">{bt("링크 제목", "Link title")}
            <input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" maxLength={160} value={title} disabled={busy}
              onChange={(event) => setTitle(event.target.value)} />
          </label>
        </div>

        {/* 자주 바꾸지 않는 설정은 접어 둔다. 기본값(3일·워터마크 표시)만으로도 바로 링크를 만들 수 있다. */}
        <details className="mt-3 rounded-lg border border-line px-3">
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold">{bt("세부 설정 · 검토 안내, 유효 시간, 워터마크", "More settings · instructions, lifetime, watermark")}</summary>
          <div className="grid gap-3 pb-3 md:grid-cols-2">
            <label className="text-sm font-semibold md:col-span-2">{bt("검토 안내", "Review instructions")}
              <textarea className="mt-1 w-full rounded-lg border border-line bg-card p-3" rows={3} maxLength={2000} value={instructions} disabled={busy}
                onChange={(event) => setInstructions(event.target.value)} />
            </label>
            <label className="text-sm font-semibold">{bt("유효 시간", "Lifetime")}
              <select className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" value={expiresInHours} disabled={busy}
                onChange={(event) => setExpiresInHours(Number(event.target.value))}>
                <option value={24}>{bt("24시간", "24 hours")}</option><option value={72}>{bt("3일", "3 days")}</option>
                <option value={168}>{bt("7일", "7 days")}</option><option value={720}>{bt("30일", "30 days")}</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={watermark} disabled={busy} onChange={(event) => setWatermark(event.target.checked)} />
              {bt("검토 워터마크 표시", "Show review watermark")}
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={downloadBlocked} disabled={busy} onChange={(event) => setDownloadBlocked(event.target.checked)} />
              {bt("앱 내 다운로드 제한", "Restrict in-app downloads")}
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={guestDecision} disabled={busy || purpose !== "external-review" || role !== "commenter"} onChange={(event) => setGuestDecision(event.target.checked)} />
              {bt("게스트 승인·수정 요청 받기", "Accept guest approve / request changes")}
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={latestOnly} disabled={busy || purpose === "showcase"} onChange={(event) => setLatestOnly(event.target.checked)} />
              {bt("최신 버전만 노출", "Show latest version only")}
            </label>
          </div>
          {downloadBlocked ? <p className="mt-2 text-xs text-fg-2">{bt("화면 캡처나 별도 저장까지 막지는 못해요.", "This does not prevent screenshots or saving outside the app.")}</p> : null}
        </details>

        {purpose === "showcase" ? <div className="mt-4 space-y-3 rounded-lg border border-warn/40 bg-warn/10 p-3">
          {!showcaseAllowed ? <p role="alert" className="text-sm">{bt("공개 전시는 승인된 검수본에서만 만들 수 있어요.", "Public showcases require an approved review.")}</p> : null}
          <label className="block text-sm font-semibold">{bt("공개 권리 확인 근거", "Publication rights statement")}
            <textarea className="mt-1 w-full rounded-lg border border-line bg-card p-3" rows={2} maxLength={2000} value={rightsStatement} disabled={busy}
              onChange={(event) => setRightsStatement(event.target.value)} />
          </label>
          <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={publicationConsent} disabled={busy || !showcaseAllowed}
            onChange={(event) => setPublicationConsent(event.target.checked)} />
            <span>{bt("이 고정 검수본을 공개 전시에 게시하는 데 명시적으로 동의해요. 원고 자체의 공개 상태는 바꾸지 않아요.", "I explicitly consent to publishing this immutable review in the showcase. This does not change the manuscript's publication state.")}</span>
          </label>
        </div> : null}

        <p className="mt-4 text-xs leading-5 text-fg-2" data-share-summary="true">
          {bt(
            `${purposeLabel(purpose, true)} · ${purpose === "showcase" || role === "viewer" ? "열람만" : "열람·댓글"} · ${lifetimeLabel(expiresInHours, true)} · ${watermark ? "워터마크 표시" : "워터마크 없음"} · ${downloadBlocked ? "앱 내 다운로드 제한" : "다운로드 허용"} · ${selected.length}페이지`,
            `${purposeLabel(purpose, false)} · ${purpose === "showcase" || role === "viewer" ? "view only" : "view and comment"} · ${lifetimeLabel(expiresInHours, false)} · ${watermark ? "watermarked" : "no watermark"} · ${downloadBlocked ? "in-app downloads restricted" : "downloads allowed"} · ${selected.length} pages`,
          )}
        </p>
        <button type="button" className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-50"
          disabled={!canCreate} onClick={() => { void create(); }}><Link2 size={15} aria-hidden />{busy ? bt("처리 중…", "Working…") : bt("고정 공유 링크 만들기", "Create immutable share link")}</button>

        {oneTimeLink ? <div className="mt-4 rounded-lg border border-good/40 bg-good/10 p-3" role="status">
          <p className="text-sm font-semibold">{bt(purposeLabel(oneTimeLink.purpose, true), purposeLabel(oneTimeLink.purpose, false))} · {bt("지금 한 번만 표시되는 링크", "One-time link")}</p>
          <input aria-label={bt("공유 링크", "Share link")} className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm" readOnly value={oneTimeLink.url} onFocus={(event) => event.currentTarget.select()} />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-sm" onClick={() => {
              void navigator.clipboard?.writeText(oneTimeLink.url).then(() => setNotice(bt("링크를 복사했어요.", "Copied the link."))).catch(() => setNotice(bt("링크 입력란을 선택해 직접 복사해 주세요.", "Select the link field and copy it manually.")));
            }}><Copy size={14} aria-hidden />{bt("링크 복사", "Copy link")}</button>
            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-sm" onClick={() => setOneTimeLink(null)}><EyeOff size={14} aria-hidden />{bt("링크 숨기기", "Hide link")}</button>
          </div>
        </div> : null}

        <div className="mt-5 border-t border-line pt-4">
          <h4 className="font-bold">{bt("만든 공유", "Created shares")}</h4>
          <div className="mt-2 space-y-2">
            {recentShares.map((share) => {
              const active = activeShare(share);
              return <article key={share.id} className="rounded-lg border border-line p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-semibold">{share.input.title}</p><p className="text-xs text-fg-3">{bt(purposeLabel(share.input.purpose, true), purposeLabel(share.input.purpose, false))} · {share.input.pageOrdinals.length}{bt("페이지", " pages")}</p></div>
                  <span className="rounded-full border border-line px-2 py-1 text-xs">{share.revokedAt ? bt("철회됨", "Revoked") : active ? bt("사용 가능", "Active") : bt("만료됨", "Expired")}</span>
                </div>
                <p className="mt-2 text-xs text-fg-3">{bt("만료", "Expires")} · <time dateTime={share.expiresAt}>{new Date(share.expiresAt).toLocaleString()}</time>
                  {" · "}{share.input.downloadPolicy === "blocked" ? bt("앱 내 다운로드 제한", "In-app downloads restricted") : bt("다운로드 허용", "Downloads allowed")}
                  {share.input.versionPolicy === "latest-only" ? ` · ${bt("최신 버전만 노출", "Latest version only")}` : ""}
                  {(share.decisions ?? []).length > 0 ? ` · ${bt("결정", "Decisions")} ${(share.decisions ?? []).length}` : ""}</p>
                {(share.decisions ?? []).map((item) => (
                  <p key={item.id} className="mt-1 text-xs text-fg-2">
                    {item.decision === "approved" ? bt("승인", "Approved") : bt("수정 요청", "Changes requested")}
                    {" · "}{item.reviewerName}{item.note ? ` · ${item.note}` : ""}
                  </p>
                ))}
                <StudioPinnedShareFeedback share={share} defaultOpen={active} />
                {active ? <button type="button" className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/50 px-3 text-sm text-bad" disabled={busy || !online}
                  onClick={() => { void revoke(share); }}><Trash2 size={14} aria-hidden />{bt("링크 철회", "Revoke link")}</button> : null}
              </article>;
            })}
            {!shares.length && shareState === "ready" ? <p className="text-sm text-fg-3">{bt("아직 만든 공유가 없어요.", "No shares have been created yet.")}</p> : null}
          </div>
          {shareState === "loading" && actorId && online ? <p role="status" className="mt-2 text-sm text-fg-3">{bt("공유 목록을 불러오는 중…", "Loading shares…")}</p> : null}
          {shareState === "failed" || shareState === "partial" ? <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span>{shareState === "failed" ? bt("공유 목록을 불러오지 못했어요.", "Could not load the shares.")
              : bt("공유를 모두 불러오지 못했어요. 의견이 빠져 있을 수 있어요.", "Some shares did not load, so comments may be missing.")}</span>
            <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" disabled={busy || !online}
              onClick={() => { setShareState("loading"); void refreshShares(shareState === "failed" ? null : nextCursor); }}>{bt("다시 불러오기", "Try again")}</button>
          </div> : null}
        </div>
      </>}
      {notice ? <p className="mt-3 text-sm" role="status">{notice}</p> : null}
      </> : null}
    </details>
    <div className="mt-2 border-t border-line pt-2">
      <button
        type="button"
        data-testid="open-scoped-cut-handoff-btn"
        onClick={() => setScopedHandoffOpen(true)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-fg transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Scissors size={14} aria-hidden />
        {bt("컷 단위 어시스턴트 전달", "Scoped cut assistant handoff")}
      </button>
    </div>
    <StudioScopedHandoffDrawer
      open={scopedHandoffOpen}
      onClose={() => setScopedHandoffOpen(false)}
      manuscript={scopedManuscript}
    />
  </section>;
}
