import { engagementStatusText } from "./engagement-status-i18n";
import { BookOpenCheck, CalendarDays, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";

import { useEngagement, useEngagementHydrated, type ReadingDiaryInput } from "./engagement-store";
import type { ReadingMood } from "./engagement-model";
import {
  readReaderDiaryDraft, readReaderDiaryIntent, rememberReaderDiaryDraft,
  setReaderDiaryReturnPending, type ReaderDiaryIntent,
} from "./public/reader-diary-intent";
import { useReaderDiaryWork } from "./use-reader-diary-work";

import type { PlatformId, Title } from "@/shared/lib/types";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { PLATFORMS } from "@/shared/lib/platforms";
import { cn } from "@/shared/lib/utils";

const MOODS: readonly { value: ReadingMood; label: string }[] = [
  { value: "excited", label: "신남" },
  { value: "moved", label: "감동" },
  { value: "comforted", label: "힐링" },
  { value: "curious", label: "궁금" },
  { value: "tense", label: "긴장" },
  { value: "mixed", label: "복합" },
];

function localDateInput(date = new Date()): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function dateIso(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

function diaryDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "short", day: "numeric" }).format(date)
    : value;
}

const FEED_PAGE_SIZE = 10;

type LibraryDiaryCatalog = { readonly titlesById: Readonly<Record<string, Title>> };

export function LibraryDiaryTab({ titlesById }: LibraryDiaryCatalog) {
  const { state } = useLocation();
  const hydrated = useEngagementHydrated();
  const ownerId = useEngagement((store) => store.activeOwnerId);
  const actorId = useAuthActorId();
  const appOwner = useApp((app) => app.userId);
  if (!hydrated || ownerId === undefined || ownerId !== actorId || ownerId !== appOwner) {
    return (
      <p role="status" className="rounded-3xl border border-line bg-card p-5 text-sm text-fg-2">
        {engagementStatusText("engagement.status.libraryDiary.loading", "감상 일기를 불러오는 중이에요…")}
      </p>
    );
  }
  const intent = readReaderDiaryIntent(state, ownerId);
  return <DiaryContent key={JSON.stringify([ownerId, intent?.token])} titlesById={titlesById} ownerId={ownerId} intent={intent} />;
}

function DiaryContent({ titlesById, ownerId, intent }: LibraryDiaryCatalog & {
  readonly ownerId: string | null;
  readonly intent: ReaderDiaryIntent | null;
}) {
  const bt = useBilingual("LibraryDiary");
  const diaryEntries = useEngagement((state) => state.diaryEntries);
  const saveDiaryEntry = useEngagement((state) => state.saveDiaryEntry);
  const deleteDiaryEntry = useEngagement((state) => state.deleteDiaryEntry);
  const setRead = useApp((state) => state.setRead);
  const linked = useReaderDiaryWork(intent);
  const linkedWork = linked.work;
  const titles = useMemo(() => Object.values(linkedWork ? { ...titlesById, [linkedWork.id]: linkedWork } : titlesById)
    .sort((left, right) => left.title.localeCompare(right.title, "ko-KR")), [titlesById, linkedWork]);
  const [initialDraft] = useState(() => readReaderDiaryDraft(intent));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleChoice, setTitleChoice] = useState(initialDraft?.titleChoice);
  const [episode, setEpisode] = useState(initialDraft?.episode ?? "");
  const [readAt, setReadAt] = useState(() => initialDraft?.readAt ?? localDateInput());
  const [mood, setMood] = useState<ReadingMood>(initialDraft?.mood ?? "curious");
  const [note, setNote] = useState(initialDraft?.note ?? "");
  const [spoiler, setSpoiler] = useState(initialDraft?.spoiler ?? false);
  const [reread, setReread] = useState(initialDraft?.reread ?? false);
  const [platformId, setPlatformId] = useState<PlatformId | "">(initialDraft?.platformId ?? "");
  const [visibleCount, setVisibleCount] = useState(FEED_PAGE_SIZE);
  /** 이번 세션에 저장된 항목 id. 새 항목 표시용. */
  const [newEntryIds, setNewEntryIds] = useState<readonly string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const titleId = titleChoice ?? linkedWork?.id ?? "";
  const selectedTitle = linkedWork && linkedWork.id === titleId ? linkedWork : titlesById[titleId];

  useEffect(() => {
    if (intent) setReaderDiaryReturnPending(intent, true);
  }, [intent]);

  useEffect(() => {
    if (!intent || editingId || getAuthUserId() !== ownerId || useApp.getState().userId !== ownerId) return;
    rememberReaderDiaryDraft(intent, { titleChoice, episode, readAt, mood, note, spoiler, reread, platformId });
  }, [intent, editingId, ownerId, titleChoice, episode, readAt, mood, note, spoiler, reread, platformId]);

  const matchesCurrentOwner = () => getAuthUserId() === ownerId
    && useApp.getState().userId === ownerId && useEngagement.getState().activeOwnerId === ownerId;

  const sortedEntries = useMemo(() => [...diaryEntries]
    .sort((left, right) => Date.parse(right.readAt) - Date.parse(left.readAt)), [diaryEntries]);
  const visibleEntries = sortedEntries.slice(0, visibleCount);
  const remainingEntries = sortedEntries.length - visibleEntries.length;

  const reset = () => {
    setEditingId(null);
    setTitleChoice("");
    setEpisode("");
    setReadAt(localDateInput());
    setMood("curious");
    setNote("");
    setSpoiler(false);
    setReread(false);
    setPlatformId("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!matchesCurrentOwner() || !selectedTitle) return;
    const parsedEpisode = Number(episode);
    const totalEpisodes = selectedTitle.totalEpisodes ?? null;
    const input: ReadingDiaryInput = {
      id: editingId ?? undefined,
      titleId: selectedTitle.id,
      episode: Number.isSafeInteger(parsedEpisode) && parsedEpisode > 0 ? parsedEpisode : null,
      totalEpisodes,
      readAt: dateIso(readAt),
      mood,
      note,
      spoiler,
      reread,
      platformId: platformId || null,
    };
    const saved = saveDiaryEntry(input);
    if (!saved) return;
    if (input.episode && totalEpisodes && input.episode >= totalEpisodes) setRead(selectedTitle.id, "done");
    else setRead(selectedTitle.id, "reading");
    setNewEntryIds((ids) => ids.includes(saved) ? ids : [...ids, saved]);
    setVisibleCount(FEED_PAGE_SIZE);
    setAnnouncement(editingId ? "감상 기록을 수정했어요." : "감상 기록을 저장했어요.");
    reset();
  };

  const remove = (id: string) => {
    if (!matchesCurrentOwner()) return;
    if (!window.confirm("이 감상 기록을 삭제할까요? 메모까지 지워지고 되돌릴 수 없어요.")) return;
    deleteDiaryEntry(id);
    setNewEntryIds((ids) => ids.filter((candidate) => candidate !== id));
    setAnnouncement("감상 기록을 삭제했어요.");
  };

  const edit = (entry: (typeof diaryEntries)[number]) => {
    setEditingId(entry.id);
    setTitleChoice(entry.titleId);
    setEpisode(entry.episode ? String(entry.episode) : "");
    setReadAt(localDateInput(new Date(entry.readAt)));
    setMood(entry.mood);
    setNote(entry.note);
    setSpoiler(entry.spoiler);
    setReread(entry.reread);
    setPlatformId(entry.platformId ?? "");
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
      <form onSubmit={submit} className="rounded-3xl border border-line bg-card p-5 xl:sticky xl:top-[var(--site-header-sticky-offset,5rem)] xl:self-start">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">
            <BookOpenCheck size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-bold text-fg">{editingId ? "감상 기록 수정" : "오늘의 감상 기록"}</h2>
            <p className="text-xs text-fg-3">회차와 감정을 남겨 다음에 이어 보세요.</p>
          </div>
        </div>

        {intent ? (
          <div className="mt-4 rounded-xl border border-line bg-panel p-3 text-sm text-fg-2">
            <p role="status">
              {linked.status === "loading" ? bt("안내에서 온 작품을 확인하고 있어요.", "Checking the title from the reading guide.")
                : linked.status === "ready" && linkedWork ? (intent.confirmedEpisode !== null
                  ? formatI18nTemplate(bt("회차 안내에서 연결한 작품 · {v0} · {v1}화", "Title from the episode guide · {v0} · Episode {v1}"), {
                    v0: linkedWork.title, v1: String(intent.confirmedEpisode),
                  })
                  : formatI18nTemplate(bt("안내에서 연결한 작품 · {v0}", "Title from the reading guide · {v0}"), { v0: linkedWork.title }))
                  : linked.status === "missing"
                    ? bt("연결한 작품을 확인할 수 없어요. 직접 선택해 주세요.", "This title could not be confirmed. Choose a title yourself.")
                    : bt("작품 확인에 실패했어요. 다시 시도하거나 직접 선택해 주세요.", "We couldn't check the title. Retry or choose a title yourself.")}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {linked.status === "error" ? (
                <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={linked.retry}>
                  {bt("다시 시도", "Retry")}
                </button>
              ) : null}
              <RouterLink to={intent.readerHref} state={{ readerDiaryIntent: intent.token }}
                className="inline-flex min-h-11 items-center rounded-md font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                {bt("감상 안내로 돌아가기", "Return to the reading guide")}
              </RouterLink>
            </div>
          </div>
        ) : null}

        <label className="mt-5 block text-xs font-bold text-fg-2">
          작품
          <select
            required
            value={titleId}
            onChange={(event) => {
              setTitleChoice(event.target.value);
              setPlatformId("");
            }}
            className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
          >
            <option value="">작품 선택</option>
            {titles.map((title) => <option key={title.id} value={title.id}>{title.title}</option>)}
          </select>
        </label>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="text-xs font-bold text-fg-2">
            읽은 회차
            <input
              type="number"
              min="1"
              max={selectedTitle?.totalEpisodes ?? 100_000}
              value={episode}
              onChange={(event) => setEpisode(event.target.value)}
              placeholder={selectedTitle?.totalEpisodes ? `전체 ${selectedTitle.totalEpisodes}` : "선택"}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            />
          </label>
          <label className="text-xs font-bold text-fg-2">
            읽은 날
            <input
              type="date"
              required
              value={readAt}
              onChange={(event) => setReadAt(event.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            />
          </label>
        </div>

        {selectedTitle?.availability.length ? (
          <label className="mt-3 block text-xs font-bold text-fg-2">
            이용한 플랫폼
            <select
              value={platformId}
              onChange={(event) => setPlatformId(event.target.value as PlatformId | "")}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg"
            >
              <option value="">기록하지 않음</option>
              {selectedTitle.availability.map((item) => (
                <option key={item.platformId} value={item.platformId}>
                  {PLATFORMS[item.platformId]?.name ?? item.platformId}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <fieldset className="mt-4">
          <legend className="text-xs font-bold text-fg-2">오늘의 감정</legend>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {MOODS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={mood === item.value}
                onClick={() => setMood(item.value)}
                className={cn(
                  "min-h-11 rounded-lg border text-xs font-bold transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  mood === item.value
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-3",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="mt-4 block text-xs font-bold text-fg-2">
          메모
          <textarea
            maxLength={2_000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="좋았던 장면, 다음에 이어 볼 지점, 떠오른 생각"
            className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-line bg-panel px-3 py-2 text-sm leading-6 text-fg"
          />
        </label>

        <div className="mt-3 flex flex-wrap gap-4 text-xs text-fg-2">
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={spoiler} onChange={(event) => setSpoiler(event.target.checked)} className="size-4 accent-[var(--color-accent)]" /> 스포일러 포함</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={reread} onChange={(event) => setReread(event.target.checked)} className="size-4 accent-[var(--color-accent)]" /> 재독</label>
        </div>

        <div className="mt-5 flex gap-2">
          <button type="submit" disabled={!selectedTitle} className={buttonClass({ className: "flex-1 gap-1.5" })}>
            <Plus size={15} aria-hidden="true" /> {editingId ? "수정 저장" : "기록 저장"}
          </button>
          {editingId ? (
            <button type="button" onClick={reset} className={buttonClass({ variant: "outline", className: "gap-1.5" })}>
              <RotateCcw size={14} aria-hidden="true" /> 취소
            </button>
          ) : null}
        </div>
      </form>

      <section aria-label="감상 일기 목록">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow text-accent">감상 일기</p>
            <h2 className="mt-1 text-xl font-bold text-fg">감상 일기 {diaryEntries.length}</h2>
          </div>
          <p className="hidden max-w-md text-right text-xs leading-5 text-fg-3 sm:block">기록은 내 서재 데이터와 따로 보관되고, 스포일러 메모는 공개 리스트에 들어가지 않아요.</p>
        </div>

        <p className="sr-only" role="status">{announcement}</p>

        {sortedEntries.length === 0 ? (
          <div className="mt-4 rounded-3xl border border-dashed border-line bg-card/50 p-10 text-center">
            <CalendarDays className="mx-auto size-9 text-fg-3" aria-hidden="true" />
            <h3 className="mt-3 font-bold text-fg">첫 감상을 기록해 보세요</h3>
            <p className="mt-1 text-sm text-fg-3">현재 회차를 남기면 다음 방문에 이어 보기 쉬워요.</p>
          </div>
        ) : (
          <>
            <ol className="mt-4 space-y-3">
              {visibleEntries.map((entry) => {
                const title = titlesById[entry.titleId];
                const platform = entry.platformId ? PLATFORMS[entry.platformId]?.name : null;
                const moodLabel = MOODS.find((item) => item.value === entry.mood)?.label ?? entry.mood;
                const isNew = newEntryIds.includes(entry.id);
                return (
                  <li key={entry.id}>
                    <article className={cn(
                      "rounded-2xl border bg-card p-4 transition-colors sm:p-5",
                      isNew ? "border-accent/45 ring-1 ring-accent/25" : "border-line",
                    )}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
                            <time dateTime={entry.readAt}>{diaryDate(entry.readAt)}</time>
                            <span className="rounded-full border border-line bg-panel px-2 py-0.5">{moodLabel}</span>
                            {isNew ? <span className="rounded-full bg-accent px-2 py-0.5 font-bold text-on-accent">새 기록</span> : null}
                            {entry.reread ? <span className="rounded-full border border-cool/30 bg-cool/10 px-2 py-0.5 text-cool">재독</span> : null}
                            {entry.spoiler ? <span className="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-warn">스포일러</span> : null}
                          </div>
                          <h3 className="mt-2 truncate text-base font-bold text-fg">{title?.title ?? "불러올 수 없는 작품"}</h3>
                          <p className="mt-1 text-xs text-fg-3">
                            {entry.episode ? `${entry.episode}화` : "회차 미기록"}
                            {entry.totalEpisodes ? ` / ${entry.totalEpisodes}화` : ""}
                            {platform ? ` · ${platform}` : ""}
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => edit(entry)} aria-label="감상 기록 수정" className="grid size-11 place-items-center rounded-lg border border-line text-fg-3 transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><Pencil size={14} aria-hidden="true" /></button>
                          <button type="button" onClick={() => remove(entry.id)} aria-label="감상 기록 삭제" className="grid size-11 place-items-center rounded-lg border border-line text-fg-3 transition-colors hover:border-bad/40 hover:text-bad focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><Trash2 size={14} aria-hidden="true" /></button>
                        </div>
                      </div>
                      {entry.note ? (
                        <p className={cn("mt-4 whitespace-pre-wrap rounded-xl bg-panel p-3 text-sm leading-6 text-fg-2", entry.spoiler && "border border-warn/20")}>{entry.note}</p>
                      ) : null}
                    </article>
                  </li>
                );
              })}
            </ol>
            {remainingEntries > 0 ? (
              <div className="mt-5 text-center">
                <p className="text-xs text-fg-3">전체 {sortedEntries.length}개 중 {visibleEntries.length}개 표시</p>
                <button
                  type="button"
                  onClick={() => setVisibleCount((count) => count + FEED_PAGE_SIZE)}
                  className={buttonClass({ variant: "outline", className: "mt-2 gap-1.5" })}
                >
                  더 보기 <span className="text-fg-3">남은 {remainingEntries}개</span>
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
