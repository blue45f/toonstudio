// 커뮤니티 발행 패널의 불변 릴리스 섹션 — 릴리스 생성·승인·게시(즉시/예약)·
// 게시 취소를 담당한다. CreatorCommunityPublicationPanel의 파일 크기 래칫을
// 넘기지 않기 위해 분리했다. 최신 릴리스 ID는 외부 연재 이력 폼이 쓰도록
// onLatestReleaseId로 부모에 알린다.
import { Archive, Globe2, Plus, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { relativeDate } from "@/shared/lib/utils";

import type { CreatorCommunityReleaseSummary } from "@/shared/lib/creator-community-publication-contract";
import {
  createWorkRelease,
  listWorkReleases,
  type WorkDetail,
} from "@/platform/creator-client";
import {
  decideWorkRelease,
  publishWorkRelease,
  unpublishWork,
} from "@/platform/creator-self-publishing-client";
import { countDrawnStudioDrafts, type StudioDraftExportPage } from "../../export/studio-draft-export";

const RELEASE_STATE_LABEL = {
  review: "승인 검토",
  approved: "게시 준비",
  published: "공개됨",
  superseded: "이전 버전",
  withdrawn: "철회됨",
} as const;

// 릴리스별 승인·게시 액션. 검토 중이면 승인/반려, 게시 준비면 지금 게시와
// 예약 게시를 보여준다. 예약 시간은 로컬 입력값을 UTC ISO로 바꿔 서버에 보낸다.
function ReleasePublishActions({
  release,
  busy,
  onDecide,
  onPublish,
}: {
  release: CreatorCommunityReleaseSummary;
  busy: boolean;
  onDecide: (release: CreatorCommunityReleaseSummary, action: "approve" | "reject") => void;
  onPublish: (release: CreatorCommunityReleaseSummary, scheduledAt?: string) => void;
}) {
  const [scheduledAt, setScheduledAt] = useState("");
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  function publishScheduled() {
    if (!scheduledAt) {
      setScheduleError("예약 시간을 먼저 선택해 주세요.");
      return;
    }
    const parsed = new Date(scheduledAt);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now() + 60_000) {
      setScheduleError("예약 시간은 현재보다 최소 1분 뒤여야 해요.");
      return;
    }
    setScheduleError(null);
    onPublish(release, parsed.toISOString());
  }

  if (release.state === "review") {
    return (
      <div className="flex w-full flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onDecide(release, "approve")}
          disabled={busy}
          className={buttonClass({ size: "sm", variant: "solid", className: "gap-1.5" })}
        >
          <ShieldCheck size={14} /> 승인
        </button>
        <button
          type="button"
          onClick={() => onDecide(release, "reject")}
          disabled={busy}
          className={buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" })}
        >
          반려
        </button>
      </div>
    );
  }
  if (release.state === "approved") {
    return (
      <div className="flex w-full flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onPublish(release)}
          disabled={busy}
          className={buttonClass({ size: "sm", variant: "solid", className: "gap-1.5" })}
        >
          <Globe2 size={14} /> 지금 게시
        </button>
        <label className="flex items-center gap-1.5 text-xs text-fg-3">
          예약
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(event) => setScheduledAt(event.target.value)}
            aria-label={`v${release.releaseNo} 예약 게시 시간`}
            className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg"
          />
        </label>
        <button
          type="button"
          onClick={publishScheduled}
          disabled={busy}
          className={buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" })}
        >
          예약 게시
        </button>
        {scheduleError ? (
          <span className="text-xs text-warn" role="alert">
            {scheduleError}
          </span>
        ) : null}
      </div>
    );
  }
  return null;
}

/** 저장한 그림에 보이는 밑그림 수. 초안 저장은 밑그림을 빼지 않고 찍는다. 게시한 작품은 게시하면서 뺄지 물었다. */
function countDraftsInSavedPictures({ status, doc }: WorkDetail): number {
  const { pagesList, master } = doc as { pagesList?: unknown; master?: { elements?: StudioDraftExportPage["elements"] } };
  if (status !== "draft" || !Array.isArray(pagesList)) return 0;
  const pages = (pagesList as readonly Partial<StudioDraftExportPage>[]).filter((page): page is StudioDraftExportPage => Array.isArray(page?.elements));
  return countDrawnStudioDrafts(pages, Array.isArray(master?.elements) ? master.elements : []);
}

export function CreatorCommunityPublicationReleases({
  work,
  onUpdated,
  onLatestReleaseId,
}: {
  work: WorkDetail;
  onUpdated: (patch: Partial<WorkDetail>) => void;
  onLatestReleaseId?: (releaseId: string | undefined) => void;
}) {
  const t = useT();
  const bt = useBilingual("studio.workReleases");
  const savedDrafts = countDraftsInSavedPictures(work);
  const [releases, setReleases] = useState<CreatorCommunityReleaseSummary[]>([]);
  const [creatingRelease, setCreatingRelease] = useState(false);
  const [busyReleaseId, setBusyReleaseId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lastNotifiedRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const latestId = releases[0]?.id;
    if (latestId !== lastNotifiedRef.current) {
      lastNotifiedRef.current = latestId;
      onLatestReleaseId?.(latestId);
    }
  }, [releases, onLatestReleaseId]);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listWorkReleases(work.id, controller.signal)
      .then((releaseItems) => {
        if (alive) setReleases(releaseItems);
      })
      .catch((caught: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setError(
          caught instanceof Error
            ? caught.message
            : t("studio.panelStatus.communityPublication.loadFailed", "발행 정보를 불러오지 못했어요."),
        );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [work.id, t]);

  async function reloadReleases() {
    try {
      setReleases(await listWorkReleases(work.id));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.panelStatus.communityPublication.loadFailed", "발행 정보를 불러오지 못했어요."),
      );
    }
  }

  async function createRelease() {
    if (creatingRelease) return;
    setCreatingRelease(true);
    setError(null);
    try {
      const created = await createWorkRelease(work.id);
      setReleases((current) => [created, ...current.filter((item) => item.id !== created.id)]);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.panelStatus.communityPublication.releaseCreateFailed", "릴리스를 만들지 못했어요."),
      );
    } finally {
      setCreatingRelease(false);
    }
  }

  // 승인된 릴리스를 지금 바로 게시하거나 예약 시간에 게시한다. 이미 공개된
  // 회차의 새 릴리스를 게시하면 교체(이전 버전은 superseded)된다.
  async function publishRelease(
    release: CreatorCommunityReleaseSummary,
    scheduledAt?: string,
  ) {
    if (busyReleaseId) return;
    setBusyReleaseId(release.id);
    setError(null);
    setNotice(null);
    try {
      const publication = await publishWorkRelease(work.id, release.id, {
        visibility: "public",
        ...(scheduledAt ? { scheduledAt } : {}),
      });
      await reloadReleases();
      if (publication.state === "published") {
        onUpdated({ status: "published" });
        setNotice("릴리스를 공개했어요.");
      } else {
        setNotice("예약 공개를 등록했어요. 예약 시간에 자동으로 공개돼요.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.panelStatus.communityPublication.publishFailed", "릴리스를 게시하지 못했어요."),
      );
    } finally {
      setBusyReleaseId(null);
    }
  }

  async function decideRelease(release: CreatorCommunityReleaseSummary, action: "approve" | "reject") {
    if (busyReleaseId) return;
    setBusyReleaseId(release.id);
    setError(null);
    setNotice(null);
    try {
      const decided = await decideWorkRelease(work.id, release.id, { action });
      setReleases((current) =>
        current.map((item) => (item.id === decided.id ? decided : item)),
      );
      setNotice(action === "approve" ? "릴리스를 승인했어요." : "릴리스를 반려했어요.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.panelStatus.communityPublication.decideFailed", "릴리스 승인 결정을 처리하지 못했어요."),
      );
    } finally {
      setBusyReleaseId(null);
    }
  }

  async function unpublish() {
    if (busyReleaseId) return;
    setBusyReleaseId("unpublish");
    setError(null);
    setNotice(null);
    try {
      await unpublishWork(work.id);
      await reloadReleases();
      onUpdated({ status: "draft" });
      setNotice("공개를 취소하고 비공개 초안으로 전환했어요.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.panelStatus.communityPublication.unpublishFailed", "게시 취소를 처리하지 못했어요."),
      );
    } finally {
      setBusyReleaseId(null);
    }
  }

  return (
    <div className="border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h3 className="text-xs font-semibold text-fg">불변 릴리스</h3>
          <p className="mt-0.5 text-xs text-fg-3">
            현재 저장본을 외부 배포와 검수에 쓸 수 있게 고정해요.
          </p>
        </div>
        <button
          type="button"
          onClick={createRelease}
          disabled={creatingRelease}
          className={buttonClass({ size: "sm", variant: "outline", className: "ml-auto gap-1.5" })}
        >
          <Plus size={14} />
          {creatingRelease
            ? t("studio.panelStatus.communityPublication.creating", "생성 중…")
            : "현재 저장본 릴리스"}
        </button>
      </div>
      {savedDrafts > 0 ? (
        <p role="note" className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {formatI18nTemplate(bt(
            "저장한 그림에 밑그림이 {count}개 보여요. 이대로 릴리스를 만들어 공개하면 독자에게도 보여요. 빼려면 편집기의 레이어 목록에서 «밑그림 숨기기»를 누르고 다시 저장한 뒤 만들어 주세요.",
            "Drafts are visible in the saved pictures ({count}). Readers will see them if you publish a release made from this save. To leave them out, press “Hide drafts” in the editor's layer list, save again, then make the release.",
          ), { count: savedDrafts })}
        </p>
      ) : null}
      {loading ? (
        <div className="skeleton mt-3 h-16 rounded-lg" aria-hidden />
      ) : releases.length > 0 ? (
        <div className="mt-3 space-y-2">
          {releases.slice(0, 6).map((release) => (
            <div
              key={release.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
            >
              <span className="font-semibold text-fg">v{release.releaseNo}</span>
              <span className="text-fg-2">버전 {release.workRevision}</span>
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs text-fg-2">
                {RELEASE_STATE_LABEL[release.state]}
              </span>
              <span className="ml-auto text-xs text-fg-3">
                {relativeDate(release.createdAt)}
              </span>
              <code className="w-full truncate text-xs text-fg-3">
                sha256:{release.fingerprint.slice(0, 16)}…
              </code>
              <ReleasePublishActions
                release={release}
                busy={busyReleaseId === release.id}
                onDecide={decideRelease}
                onPublish={publishRelease}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3">
          {t(
            "studio.panelStatus.communityPublication.releasesEmpty",
            "아직 릴리스가 없어요. 저장을 마친 뒤 현재 저장본을 고정해 보세요.",
          )}
        </p>
      )}
      {work.status === "published" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={unpublish}
            disabled={busyReleaseId === "unpublish"}
            className={buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" })}
          >
            <Archive size={14} />
            {busyReleaseId === "unpublish" ? "처리 중…" : "공개 취소(비공개로 전환)"}
          </button>
          <span className="text-xs text-fg-3">
            공개를 취소하면 비공개 초안으로 돌아가고, 예약된 공개도 함께 취소돼요.
          </span>
        </div>
      )}
      {notice && (
        <p className="mt-3 rounded-lg border border-line bg-raised px-3 py-2 text-xs text-fg-2" role="status">
          {notice}
        </p>
      )}
      {error && <p className="mt-3 text-xs text-bad">{error}</p>}
    </div>
  );
}
