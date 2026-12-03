/**
 * 회차 간 시간·장소 연속성 타임라인 장착 표면.
 *
 * 프로젝트별 회차 시간·장소 태그를 Studio 로컬 SQLite/OPFS 저장소에 영속하고,
 * StudioEpisodeContinuityTimeline 으로 시간 역행·겹침·동시간 다른 장소 후보를 점검한다.
 */
import { useEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioStoryLocation } from "../studio-story-bible";
import { StudioEpisodeContinuityTimeline } from "./StudioEpisodeContinuityTimeline";
import type {
  ContinuityEpisodeRef,
  EpisodeTimePlaceTag,
} from "./studio-episode-continuity-timeline";

const CONTINUITY_KV_NAMESPACE = "studio-episode-continuity-v1";

function parseContinuityTags(raw: string | null): readonly EpisodeTimePlaceTag[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EpisodeTimePlaceTag =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as EpisodeTimePlaceTag).episodeId === "string" &&
        Array.isArray((item as EpisodeTimePlaceTag).locationIds),
    );
  } catch {
    return [];
  }
}

async function readContinuityTags(projectId: string): Promise<readonly EpisodeTimePlaceTag[]> {
  if (typeof window === "undefined") return [];
  try {
    const { acquireStudioLocalDatabase } = await import("../studio-local-database-runtime");
    const database = await acquireStudioLocalDatabase();
    return parseContinuityTags(await database.kvGet(CONTINUITY_KV_NAMESPACE, projectId));
  } catch {
    return [];
  }
}

function writeContinuityTags(
  projectId: string,
  tags: readonly EpisodeTimePlaceTag[],
): void {
  if (typeof window === "undefined") return;
  void import("../studio-local-database-runtime")
    .then(({ acquireStudioLocalDatabase }) => acquireStudioLocalDatabase())
    .then((database) =>
      database.kvSet(CONTINUITY_KV_NAMESPACE, projectId, JSON.stringify(tags)),
    )
    .catch(() => {
      // 로컬 SQLite/OPFS를 사용할 수 없는 환경에서는 화면 상태만 유지한다.
    });
}

export interface StudioEpisodeContinuitySurfaceProps {
  readonly projectId: string;
  readonly episodes: readonly ContinuityEpisodeRef[];
  readonly locations: readonly StudioStoryLocation[];
  readonly onOpenEpisode?: (episodeId: string) => void;
}

export function StudioEpisodeContinuitySurface({
  projectId,
  episodes,
  locations,
  onOpenEpisode,
}: StudioEpisodeContinuitySurfaceProps) {
  const t = useBilingual("StudioProjectStoryPlanning.continuityTimeline");
  const [open, setOpen] = useState(false);
  const [tags, setTags] = useState<readonly EpisodeTimePlaceTag[]>([]);
  const [targetEpisodeId, setTargetEpisodeId] = useState<string>(
    episodes[0]?.episodeId ?? "",
  );
  const [dayStartText, setDayStartText] = useState("");
  const [dayEndText, setDayEndText] = useState("");
  const [locationId, setLocationId] = useState("");
  const [timeLabel, setTimeLabel] = useState("");

  useEffect(() => {
    let cancelled = false;
    setTags([]);
    setTargetEpisodeId(episodes[0]?.episodeId ?? "");
    void readContinuityTags(projectId).then((loaded) => {
      if (!cancelled) setTags(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, episodes]);

  const effectiveEpisodeId =
    episodes.some((ep) => ep.episodeId === targetEpisodeId)
      ? targetEpisodeId
      : (episodes[0]?.episodeId ?? "");

  const handleSaveTag = () => {
    if (!effectiveEpisodeId) return;
    const parsedStart = dayStartText.trim() === "" ? null : Number(dayStartText.trim());
    const parsedEnd = dayEndText.trim() === "" ? null : Number(dayEndText.trim());
    const nextTag: EpisodeTimePlaceTag = {
      episodeId: effectiveEpisodeId,
      storyDayStart: parsedStart !== null && Number.isFinite(parsedStart) ? parsedStart : null,
      storyDayEnd: parsedEnd !== null && Number.isFinite(parsedEnd) ? parsedEnd : null,
      locationIds: locationId ? [locationId] : [],
      timeLabel: timeLabel.trim() || null,
    };
    const next = [
      ...tags.filter((item) => item.episodeId !== effectiveEpisodeId),
      nextTag,
    ];
    setTags(next);
    writeContinuityTags(projectId, next);
  };

  const handleClearTag = () => {
    if (!effectiveEpisodeId) return;
    const next = tags.filter((item) => item.episodeId !== effectiveEpisodeId);
    setTags(next);
    writeContinuityTags(projectId, next);
    setDayStartText("");
    setDayEndText("");
    setLocationId("");
    setTimeLabel("");
  };

  return (
    <details
      data-testid="timeline-episode-continuity-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpen(true);
      }}
      className="rounded-xl border border-line bg-panel p-3"
    >
      <summary
        onClick={() => setOpen(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span>{t("회차 시간·장소 연속성 검사", "Episode time & location continuity check")}</span>
        <span className="font-mono text-xs tabular-nums text-fg-3">
          {t(`기록 ${tags.length}/${episodes.length}화`, `${tags.length}/${episodes.length} tagged`)}
        </span>
      </summary>
      {open ? (
        <div className="mt-3 space-y-4 border-t border-line pt-3">
          {episodes.length > 0 ? (
            <div className="grid gap-2.5 rounded-xl border border-line bg-card p-3 sm:grid-cols-5">
              <label className="text-xs font-semibold text-fg-2">
                {t("회차", "Episode")}
                <select
                  value={effectiveEpisodeId}
                  onChange={(event) => setTargetEpisodeId(event.target.value)}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                >
                  {episodes.map((ep) => (
                    <option key={ep.episodeId} value={ep.episodeId}>
                      {ep.episodeNumber}화 · {ep.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {t("시작 일차", "Start day")}
                <input
                  type="number"
                  min={1}
                  value={dayStartText}
                  onChange={(event) => setDayStartText(event.target.value)}
                  placeholder="1"
                  className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                />
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {t("종료 일차", "End day")}
                <input
                  type="number"
                  min={1}
                  value={dayEndText}
                  onChange={(event) => setDayEndText(event.target.value)}
                  placeholder="1"
                  className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                />
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {t("주 장소", "Main location")}
                <select
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                >
                  <option value="">{t("미지정", "Unspecified")}</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {t("시간대 메모", "Time label")}
                <input
                  type="text"
                  value={timeLabel}
                  onChange={(event) => setTimeLabel(event.target.value)}
                  placeholder={t("예: 자정", "e.g. Midnight")}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-5">
                <button
                  type="button"
                  onClick={handleSaveTag}
                  className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {t("회차 시간 태그 기록", "Save episode time tag")}
                </button>
                <button
                  type="button"
                  onClick={handleClearTag}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {t("선택 회차 태그 비우기", "Clear selected tag")}
                </button>
              </div>
            </div>
          ) : null}
          <StudioEpisodeContinuityTimeline
            episodes={episodes}
            tags={tags}
            locations={locations}
            onOpenEpisode={onOpenEpisode}
          />
        </div>
      ) : null}
    </details>
  );
}
