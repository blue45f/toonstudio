import { Settings2 } from "lucide-react";
import { useEffect, useState } from "react";

import { PublishingEmptyArt } from "./PublishingEmptyArt";
import {
  creatorProfileHref,
  showcaseGalleryHref,
} from "./showcase-links";
import { frozenStatus3Text } from "../studio-authoring-tools-status-i18n";

import {
  deleteComment,
  listChallenges,
  listComments,
  listSeries,
  postComment,
  toggleCommentLike,
  updateComment,
  updateWork,
  type ChallengeSummary,
  type SeriesSummary,
  type WorkComment,
  type WorkDetail,
} from "@/platform/creator-client";
import { ThreadedCommentSection } from "@/shared/components/comments/threaded-comment-section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";

const MAX_COMMENT_LENGTH = 700;
// ── 연재·챌린지 설정(작성자 전용) — StudioPage를 건드리지 않는 추가 게시 설정 패널 ──
export function WorkCommunityPanel({
  work,
  onUpdated,
}: {
  work: WorkDetail;
  onUpdated: (patch: Partial<WorkDetail>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mySeries, setMySeries] = useState<SeriesSummary[]>([]);
  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);
  const [seriesId, setSeriesId] = useState(work.seriesId ?? "");
  const [challengeId, setChallengeId] = useState(work.challengeId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = useApp((s) => s.userId);
  const bt = useBilingual("CreateWorkPageSections");

  // 패널을 열 때 내 시리즈 + 진행중 챌린지 목록 로드.
  useEffect(() => {
    if (!open || !userId) return;
    let alive = true;
    const controller = new AbortController();
    listSeries({ userId }, controller.signal)
      .then((result) => {
        if (alive) setMySeries(result.filter((s) => s.isOwner));
      })
      .catch(() => {
        if (alive) setMySeries([]);
      });
    listChallenges(controller.signal)
      .then((result) => {
        if (alive) setChallenges(result.filter((c) => c.state === "ongoing"));
      })
      .catch(() => {
        if (alive) setChallenges([]);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, userId]);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await updateWork(work.id, {
        seriesId: seriesId || null,
        challengeId: challengeId || null,
        ...(work.revision ? { baseRevision: work.revision } : {}),
      });
      onUpdated({
        seriesId: saved.seriesId ?? null,
        episodeNo: saved.episodeNo ?? null,
        seriesTitle: saved.seriesTitle ?? null,
        challengeId: saved.challengeId ?? null,
        challengeTitle: saved.challengeTitle ?? null,
        revision: saved.revision ?? work.revision,
      });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : frozenStatus3Text("studio.frozenStatus3.work.settingsSaveFailed", "설정을 저장하지 못했어요."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-card/50">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-fg-2 transition-colors hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
      >
        <Settings2 size={13} className="text-accent" />
        {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "연재·챌린지 설정")}<span className="ml-auto text-xs text-fg-3">
          {work.seriesTitle ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "시리즈: {v0}"), { v0: String(work.seriesTitle) }) : translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "시리즈 미연결")}
          {" · "}
          {work.challengeTitle ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "챌린지: {v0}"), { v0: String(work.challengeTitle) }) : translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "챌린지 미참여")}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line px-3.5 py-3">
          <label className="flex flex-col gap-1 text-xs text-fg-2 [word-break:keep-all]">
            {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "연재 시리즈 (선택 시 회차 번호 자동 부여)")}<select
              value={seriesId}
              onChange={(event) => setSeriesId(event.target.value)}
              className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg focus:border-accent/50"
            >
              <option value="">{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "시리즈에 연결하지 않음")}</option>
              {mySeries.map((series) => (
                <option key={series.id} value={series.id}>
                  {series.title} ({series.episodes}{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "화)")}</option>
              ))}
            </select>
          </label>
          {mySeries.length === 0 && (
            <div
              data-work-empty-series="true"
              className="flex flex-col items-start gap-3 border-t border-line pt-3 sm:flex-row sm:items-center"
            >
              <PublishingEmptyArt kind="publish" className="w-full max-w-[10rem] shrink-0 sm:w-32" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                  {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "아직 만든 시리즈가 없어요.")}
                </p>
                <Link
                  href={showcaseGalleryHref({ tab: "series" })}
                  className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 [word-break:keep-all]" })}
                >
                  {bt("시리즈 만들기", "Create a series")}
                </Link>
              </div>
            </div>
          )}
          <label className="flex flex-col gap-1 text-xs text-fg-2 [word-break:keep-all]">
            {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "창작 챌린지 참여")}<select
              value={challengeId}
              onChange={(event) => setChallengeId(event.target.value)}
              className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg focus:border-accent/50"
            >
              <option value="">{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "챌린지에 참여하지 않음")}</option>
              {/* 이미 연결된(종료됐을 수도 있는) 챌린지는 유지 옵션으로 노출 */}
              {work.challengeId && !challenges.some((c) => c.id === work.challengeId) && (
                <option value={work.challengeId}>{work.challengeTitle ?? translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "현재 참여 중인 챌린지")}</option>
              )}
              {challenges.map((challenge) => (
                <option key={challenge.id} value={challenge.id}>
                  {challenge.title}
                </option>
              ))}
            </select>
          </label>
          {error && <p className="text-xs text-bad [word-break:keep-all]">{error}</p>}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 [word-break:keep-all]" })}
            >
              {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "설정 저장")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkComments({
  workId,
  anonymous = false,
}: {
  workId: string;
  anonymous?: boolean;
}) {
  const sessionUserId = useApp((state) => state.userId);
  const userId = anonymous ? null : sessionUserId;
  const [comments, setComments] = useState<WorkComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listComments(workId, controller.signal)
      .then((result) => {
        if (alive) setComments(result);
      })
      .catch((cause: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : frozenStatus3Text("studio.frozenStatus3.work.commentsLoadFailed", "댓글을 불러오지 못했어요."));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [workId, userId]);

  return (
    <div className="ux-deferred-section">
      {error ? (
        <p className="mb-3 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <ThreadedCommentSection
        comments={comments}
        setComments={setComments}
        viewerId={userId}
        loading={loading}
        maxLength={MAX_COMMENT_LENGTH}
        maxDepth={4}
        title={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "댓글")}
        description={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "작품 감상과 응원을 나누고, 다른 독자의 댓글에도 답해 보세요.")}
        placeholder={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "응원의 한마디를 남겨 보세요.")}
        draftStorageKey={`creator-work-comment-drafts:${workId}:${userId ?? "guest"}`}
        authorHref={(comment) => comment.author.id ? creatorProfileHref(comment.author.id) : null}
        onCreate={(text, parentId) => postComment(workId, text, parentId)}
        onUpdate={(commentId, text) => updateComment(workId, commentId, text)}
        onDelete={(commentId) => deleteComment(workId, commentId)}
        onToggleLike={(commentId) => toggleCommentLike(workId, commentId)}
      />
    </div>
  );
}

export { WorkInspector } from "./WorkInspector";
