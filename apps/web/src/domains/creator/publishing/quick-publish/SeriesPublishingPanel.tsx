import "../../studio-misc-i18n";
// 시리즈 자체 연재 운영 패널 — 예약 공개 목록·취소, 휴재 전환, 회차별 통계.
// 게시 명령 센터 하단(시리즈 컨텍스트)에 마운트한다. 예약 변경(재예약)은
// 작품 발행 패널에서 다시 예약하는 흐름으로 안내한다.
import { useCallback, useEffect, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn, relativeDate } from "@/shared/lib/utils";
import {
  getSeries,
  updateSeries,
  type SeriesDetail,
} from "@/platform/creator-client";
import {
  cancelScheduledPublication,
  getSeriesStats,
  listScheduledPublications,
  type ScheduledPublicationList,
  type SeriesStats,
} from "@/platform/creator-self-publishing-client";

const SERIES_STATUS_LABEL: Record<string, string> = {
  ongoing: "연재 중",
  hiatus: "휴재 중",
  completed: "완결",
};

function formatScheduledAt(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SeriesPublishingPanel({ seriesId }: { seriesId: string }) {
  const t = useT();
  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledPublicationList | null>(null);
  const [stats, setStats] = useState<SeriesStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [seriesDetail, scheduledList, seriesStats] = await Promise.all([
          getSeries(seriesId, signal),
          listScheduledPublications(seriesId, signal),
          getSeriesStats(seriesId, signal),
        ]);
        setSeries(seriesDetail);
        setScheduled(scheduledList);
        setStats(seriesStats);
      } catch (caught) {
        if (signal?.aborted) return;
        setError(
          caught instanceof Error
            ? caught.message
            : t("studio.publish.series.loadFailed", "연재 운영 정보를 불러오지 못했어요."),
        );
      } finally {
        setLoading(false);
      }
    },
    [seriesId, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function toggleHiatus() {
    if (!series || busy) return;
    const nextStatus = series.status === "hiatus" ? "ongoing" : "hiatus";
    setBusy("hiatus");
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSeries(seriesId, { status: nextStatus });
      setSeries((current) => (current ? { ...current, status: updated.status } : current));
      setNotice(
        nextStatus === "hiatus"
          ? "휴재로 전환했어요. 예약된 공개는 유지되지만 휴재 중에는 공개되지 않아요."
          : "휴재를 해제하고 연재를 재개했어요.",
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.publish.series.hiatusFailed", "휴재 상태를 바꾸지 못했어요."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function cancelScheduled(workId: string) {
    if (busy) return;
    setBusy(`cancel:${workId}`);
    setError(null);
    setNotice(null);
    try {
      await cancelScheduledPublication(workId);
      setScheduled((current) =>
        current
          ? { ...current, items: current.items.filter((item) => item.workId !== workId) }
          : current,
      );
      setNotice("예약 공개를 취소했어요. 다시 예약하려면 작품 발행 패널에서 예약 게시해 주세요.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("studio.publish.series.cancelFailed", "예약 공개를 취소하지 못했어요."),
      );
    } finally {
      setBusy(null);
    }
  }

  const isHiatus = series?.status === "hiatus";
  const isCompleted = series?.status === "completed";

  return (
    <section
      aria-label="연재 운영"
      className="mx-auto mt-4 w-full max-w-5xl rounded-xl border border-line bg-card/50 px-3.5 py-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">연재 운영</h2>
          <p className="mt-0.5 text-xs text-fg-3">
            {series ? `${series.title} · 예약 공개, 휴재, 통계를 한곳에서 관리해요.` : "예약 공개, 휴재, 통계를 한곳에서 관리해요."}
          </p>
        </div>
        {series && (
          <span
            className={cn(
              "ml-auto rounded-full px-2.5 py-1 text-xs font-medium",
              isHiatus ? "bg-warn/15 text-warn" : "bg-raised text-fg-2",
            )}
          >
            {SERIES_STATUS_LABEL[series.status] ?? series.status}
          </span>
        )}
        {series && !isCompleted && (
          <button
            type="button"
            onClick={toggleHiatus}
            disabled={busy === "hiatus"}
            className={buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" })}
          >
            {busy === "hiatus" ? "처리 중…" : isHiatus ? "휴재 해제(연재 재개)" : "휴재로 전환"}
          </button>
        )}
      </div>

      {isHiatus && (
        <p className="mt-3 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2" role="status">
          휴재 중이에요. 예약된 공개는 유지되지만 공개되지 않고, 새 회차 게시도 막혀 있어요.
          휴재를 해제하면 다음 순회 때 예약된 회차가 공개돼요.
        </p>
      )}

      {loading ? (
        <div className="mt-4 space-y-2" aria-hidden>
          <div className="skeleton h-10 rounded-lg" />
          <div className="skeleton h-24 rounded-lg" />
        </div>
      ) : error ? (
        <div className="mt-4 rounded-lg border border-bad/30 bg-bad/10 px-3 py-3 text-xs text-fg-2">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className={buttonClass({ size: "sm", variant: "outline", className: "mt-2" })}
          >
            다시 불러오기
          </button>
        </div>
      ) : (
        <>
          {notice && (
            <p className="mt-3 rounded-lg border border-line bg-raised px-3 py-2 text-xs text-fg-2" role="status">
              {notice}
            </p>
          )}

          <div className="mt-4 border-t border-line pt-4">
            <h3 className="text-xs font-semibold text-fg">예약 공개</h3>
            {scheduled && scheduled.items.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {scheduled.items.map((item) => (
                  <li
                    key={item.workId}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-fg">
                      {item.episodeNo != null ? `${item.episodeNo}화` : "회차 미지정"}
                    </span>
                    <span className="text-fg-2">{item.title}</span>
                    <span className="rounded-full bg-raised px-2 py-0.5 text-xs text-fg-2">
                      {item.source === "release" ? "릴리스 예약" : "기존 예약"}
                    </span>
                    <span className="text-fg-2" title={item.scheduledAt}>
                      {formatScheduledAt(item.scheduledAt)} ({relativeDate(item.scheduledAt)})
                    </span>
                    <button
                      type="button"
                      onClick={() => void cancelScheduled(item.workId)}
                      disabled={busy === `cancel:${item.workId}`}
                      className={buttonClass({
                        size: "sm",
                        variant: "outline",
                        className: "ml-auto gap-1.5",
                      })}
                    >
                      {busy === `cancel:${item.workId}` ? "취소 중…" : "예약 취소"}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3">
                예약된 공개가 없어요. 작품 발행 패널에서 승인된 릴리스를 예약 게시해 보세요.
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-line pt-4">
            <h3 className="text-xs font-semibold text-fg">연재 통계</h3>
            {stats && stats.totals.episodes > 0 ? (
              <>
                <dl className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {[
                    ["회차", stats.totals.episodes],
                    ["조회", stats.totals.views],
                    ["좋아요", stats.totals.likes],
                    ["댓글", stats.totals.comments],
                    ["북마크", stats.totals.bookmarks],
                    ["팔로워", stats.totals.followers],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-line bg-canvas px-3 py-2">
                      <dt className="text-xs text-fg-3">{label}</dt>
                      <dd className="mt-0.5 text-base font-semibold text-fg">
                        {value.toLocaleString("ko-KR")}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[36rem] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-left text-fg-3">
                        <th scope="col" className="py-2 pr-2 font-medium">회차</th>
                        <th scope="col" className="py-2 pr-2 font-medium">제목</th>
                        <th scope="col" className="py-2 pr-2 font-medium">게시일</th>
                        <th scope="col" className="py-2 pr-2 text-right font-medium">조회</th>
                        <th scope="col" className="py-2 pr-2 text-right font-medium">좋아요</th>
                        <th scope="col" className="py-2 pr-2 text-right font-medium">댓글</th>
                        <th scope="col" className="py-2 text-right font-medium">북마크</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.episodes.map((episode) => (
                        <tr key={episode.workId} className="border-b border-line/60 text-fg-2">
                          <td className="py-2 pr-2 font-medium text-fg">
                            {episode.episodeNo != null ? `${episode.episodeNo}화` : "—"}
                          </td>
                          <td className="py-2 pr-2">{episode.title}</td>
                          <td className="py-2 pr-2">{formatScheduledAt(episode.publishedAt)}</td>
                          <td className="py-2 pr-2 text-right">{episode.views.toLocaleString("ko-KR")}</td>
                          <td className="py-2 pr-2 text-right">{episode.likes.toLocaleString("ko-KR")}</td>
                          <td className="py-2 pr-2 text-right">{episode.comments.toLocaleString("ko-KR")}</td>
                          <td className="py-2 text-right">{episode.bookmarks.toLocaleString("ko-KR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3">
                아직 공개된 회차가 없어요. 첫 회차를 게시하면 회차별 통계가 여기에 쌓여요.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
