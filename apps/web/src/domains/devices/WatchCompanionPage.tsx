/**
 * 아주 작은 화면에서 쓰는 타이머, 컷 세기, 장면 메모(`/watch`).
 *
 * - 모두 이 기기의 브라우저에만 저장한다. 편집기를 조작하거나 다른 기기로 보내지 않는다.
 * - 280px 이하에서는 화면을 꽉 채우고, 넓은 화면에서는 시계 모양 틀 안에 보여 준다.
 * - AppShell이 전역 랜드마크를 단일 소유하므로 이 페이지는 div + section 구조로 구성한다.
 */

import {
  CheckCircle2,
  Circle,
  Clock,
  Download,
  House,
  Laptop,
  Link2,
  Mic,
  Minus,
  NotebookPen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Smartphone,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { toast } from "@/shared/lib/toast-store";
import {
  getCreatorContinuityServerSnapshot,
  getCreatorContinuitySnapshot,
  subscribeCreatorContinuity,
} from "@/shared/lib/creator-continuity-store";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  buildWatchCompanionCsv,
  downloadWatchCompanionCsv,
  readWatchCompanionUrlState,
  syncWatchCompanionUrlState,
  type WatchBezelShape,
  type WatchPanelId,
} from "./watch-companion-csv";
import {
  WATCH_MAX_TARGET_CUTS,
  WATCH_NOTE_TAGS,
  WATCH_POMODORO_SECONDS,
  computeRingStrokeOffset,
  formatWatchTimer,
  persistWatchCutProgress,
  persistWatchTimer,
  readWatchCutProgress,
  readWatchQuickNotes,
  readWatchTimer,
  removeWatchQuickNote,
  saveWatchQuickNote,
  watchTimerSeconds,
  type WatchCutProgress,
  type WatchNoteTag,
  type WatchQuickNote,
  type WatchTimer,
} from "./watch-quick-notes-store";

import "./watch-companion.css";

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly 0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("WatchCompanionPage", ko, en);

const TAG_LABELS: Readonly<Record<WatchNoteTag, readonly [ko: string, en: string]>> = {
  대사: ["대사", "Lines"],
  구도: ["구도", "Framing"],
  배경: ["배경", "BG"],
  수정: ["수정", "Fix"],
};

const TAG_EXAMPLES: Readonly<Record<WatchNoteTag, readonly [ko: string, en: string]>> = {
  대사: ["대사 줄이고 여백 늘리기", "Shorten the line, add space"],
  구도: ["위에서 내려다보는 컷으로", "Switch to a high angle"],
  배경: ["역광 그림자 넣기", "Add backlit shadows"],
  수정: ["표정과 손 다시 보기", "Recheck face and hands"],
};

const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function SafeAppLink({
  href,
  className,
  children,
}: {
  readonly href: string;
  readonly className?: string;
  readonly children: ReactElement | string | readonly (ReactElement | string)[];
}): ReactElement {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

export function WatchCompanionPage(): ReactElement {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const uid = useId();
  const continuity = useSyncExternalStore(
    subscribeCreatorContinuity,
    getCreatorContinuitySnapshot,
    getCreatorContinuityServerSnapshot,
  );
  const initialUrlState = readWatchCompanionUrlState(
    typeof window !== "undefined" ? window.location.search : "",
  );
  const [bezelShape, setBezelShape] = useState<WatchBezelShape>(initialUrlState.bezel);
  const [activePanel, setActivePanel] = useState<WatchPanelId>(initialUrlState.panel);
  const [cutProgress, setCutProgress] = useState<WatchCutProgress>(() => readWatchCutProgress());
  const [notes, setNotes] = useState<readonly WatchQuickNote[]>(() => readWatchQuickNotes());
  const [selectedTag, setSelectedTag] = useState<WatchNoteTag>("대사");
  const [draftNote, setDraftNote] = useState("");
  const [noteStatus, setNoteStatus] = useState<string>("");
  const [dictating, setDictating] = useState(false);

  const [timer, setTimer] = useState<WatchTimer>(() => readWatchTimer());
  const [now, setNow] = useState(() => Date.now());
  const timerSeconds = watchTimerSeconds(timer, now);
  const timerRunning = timer.endsAt !== null && timerSeconds > 0;
  const timerCompleted = timerSeconds === 0;

  const speechSupported = getSpeechRecognitionCtor() !== null;

  const selectBezelShape = (nextBezel: WatchBezelShape): void => {
    setBezelShape(nextBezel);
    syncWatchCompanionUrlState({ bezel: nextBezel, panel: activePanel });
  };

  const selectActivePanel = (nextPanel: WatchPanelId): void => {
    setActivePanel(nextPanel);
    syncWatchCompanionUrlState({ bezel: bezelShape, panel: nextPanel });
  };

  const handleCopyWatchLink = async (): Promise<void> => {
    const url = syncWatchCompanionUrlState({ bezel: bezelShape, panel: activePanel });
    const ok = await copyText(url || window.location.href);
    if (ok) toast(bi("주소를 복사했어요", "Link copied"), { tone: "success" });
    else toast(bi("주소 표시줄에서 복사하세요", "Copy it from the address bar"), { tone: "error" });
  };

  const handleExportWatchCsv = (): void => {
    const csv = buildWatchCompanionCsv(notes, cutProgress);
    downloadWatchCompanionCsv("toonstudio-watch-companion-notes.csv", csv);
  };

  useEffect(() => {
    if (!timerRunning) return;
    // 화면이 꺼지거나 탭이 뒤로 가면 브라우저가 간격을 늘린다. 센 횟수가 아니라 끝나는 시각으로 남은 시간을 구한다.
    const tick = (): void => setNow(Date.now());
    const intervalId = window.setInterval(tick, 1_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [timerRunning]);

  const cutRatio = cutProgress.completedCuts / cutProgress.targetCuts;
  const timerRatio = timerSeconds / WATCH_POMODORO_SECONDS;
  const showingTimerRing = timerRunning || activePanel === "focus-timer";
  const ringRatio = showingTimerRing ? timerRatio : cutRatio;
  const ringOffset = computeRingStrokeOffset(ringRatio, RING_CIRCUMFERENCE);
  const ringPercent = Math.round(cutRatio * 100);
  const cutCountLabel = isKo
    ? `${cutProgress.completedCuts}/${cutProgress.targetCuts}컷`
    : `${cutProgress.completedCuts}/${cutProgress.targetCuts} cuts`;
  const latestRoute = continuity.recent[0]?.href ?? "/studio";

  const changeCuts = (patch: Partial<WatchCutProgress>): void => {
    setCutProgress(persistWatchCutProgress({ ...cutProgress, ...patch }));
  };

  const handleSaveQuickNote = (tag: WatchNoteTag, text: string): void => {
    const { notes: stored, saved } = saveWatchQuickNote({ tag, text });
    setNotes(saved ? stored : [...stored.slice(0, 1), ...notes]);
    setDraftNote("");
    setNoteStatus(saved
      ? bi("이 기기에 저장했어요.", "Saved on this device.")
      : bi("브라우저가 막아서 저장하지 못했어요. 화면을 닫으면 메모가 사라져요.", "The browser blocked saving. The note is lost when you close this page."));
  };

  const handleSubmitNoteForm = (event: FormEvent): void => {
    event.preventDefault();
    handleSaveQuickNote(selectedTag, draftNote.trim() || bi(...TAG_EXAMPLES[selectedTag]));
  };

  const handleDeleteNote = (noteId: string): void => {
    setNotes(removeWatchQuickNote(noteId));
  };

  const changeTimer = (remaining: number, running: boolean): void => {
    const at = Date.now();
    setNow(at);
    setTimer(persistWatchTimer({ endsAt: running ? at + remaining * 1_000 : null, remaining }));
  };

  const handleToggleTimer = (): void => {
    const left = watchTimerSeconds(timer, Date.now());
    changeTimer(left || WATCH_POMODORO_SECONDS, left === 0 || !timerRunning);
  };

  const handleStartDictation = (): void => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || dictating) return;
    try {
      const recognition = new Ctor();
      recognition.lang = isKo ? "ko-KR" : "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setDictating(true);
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
        if (transcript) setDraftNote(transcript);
      };
      recognition.onerror = () => setDictating(false);
      recognition.onend = () => setDictating(false);
      recognition.start();
    } catch {
      setDictating(false);
    }
  };

  return (
    <div className="watch-companion-stage" data-watch-companion="true" data-watch-surface="true">
      <div className="watch-companion-preview-chrome watch-companion-head">
        <SceneHead
          scene="wristwatch"
          title={bi("손목 타이머와 메모", "Wrist timer and notes")}
          titleId={`${uid}-watch-title`}
          moreLabel={bi("더보기", "More")}
          more={[
            { id: "watch-square", label: bi("사각 화면", "Square face"), icon: Square, active: bezelShape === "rounded-square", onSelect: () => selectBezelShape("rounded-square") },
            { id: "watch-round", label: bi("원형 화면", "Round face"), icon: Circle, active: bezelShape === "circular", onSelect: () => selectBezelShape("circular") },
            { id: "watch-studio", label: bi("스튜디오", "Studio"), icon: Laptop, href: "/studio" },
            { id: "watch-devices", label: bi("보조 기기 연결", "Companion devices"), icon: Smartphone, href: "/devices" },
            { id: "watch-home", label: bi("내 홈", "My home"), icon: House, href: "/home" },
            { id: "watch-copy", label: bi("주소 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyWatchLink() },
            { id: "watch-csv", label: bi("메모와 컷 수를 CSV로 저장", "Save notes and cut count as CSV"), icon: Download, onSelect: handleExportWatchCsv },
          ]}
        />
        <PageExtra>
          <p>
            {bi(
              "아주 작은 화면에서도 25분 타이머를 켜고, 완성한 컷을 세고, 장면 메모를 적어요. 브라우저가 있는 스마트워치와 휴대폰에서 열 수 있어요.",
              "Run a 25-minute timer, count finished cuts and write scene notes, even on a tiny screen. Works on phones and on watches that have a browser.",
            )}
          </p>
          <p>
            {bi(
              "적은 내용은 이 기기의 브라우저에만 저장돼요. 편집기나 다른 기기에서는 보이지 않으니, 옮기려면 CSV로 저장하세요.",
              "Everything is stored only in this device's browser. The editor and other devices can't see it, so save a CSV to move it.",
            )}
          </p>
          {speechSupported ? (
            <p>
              {bi(
                "음성 입력은 브라우저 기능이에요. 브라우저에 따라 소리를 그 회사 서버로 보내 글자로 바꿔요.",
                "Voice input is a browser feature. Some browsers send the audio to their own servers to turn it into text.",
              )}
            </p>
          ) : null}
        </PageExtra>
      </div>
      <div className="watch-companion-layout">
        <section aria-labelledby={`${uid}-watch-title`}>

          <div className="watch-companion-bezel-wrap">
            <div className="watch-companion-bezel" data-bezel-shape={bezelShape} data-watch-surface="true">
              <span className="watch-companion-crown-nub" aria-hidden="true" />
              <div
                className="watch-companion-screen"
                data-watch-screen="true"
                data-watch-timer-running={timerRunning ? "true" : "false"}
              >
                <div className="watch-companion-topbar">
                  <span>{bi("툰스튜디오", "ToonStudio")}</span>
                  <span>{cutCountLabel}</span>
                </div>

                <div className="watch-companion-ring-wrap" data-watch-progress-ring="true">
                  {timerRunning ? <span className="watch-companion-pulse-halo" data-watch-pulse-ring="true" aria-hidden="true" /> : null}
                  <svg
                    className="watch-companion-ring-svg"
                    viewBox="0 0 120 120"
                    role="img"
                    aria-label={showingTimerRing
                      ? `${bi("남은 시간", "Time left")} ${formatWatchTimer(timerSeconds)}`
                      : `${bi("완성한 컷", "Finished cuts")} ${cutCountLabel}`}
                  >
                    <circle className="watch-companion-ring-track" cx="60" cy="60" r={RING_RADIUS} />
                    <circle
                      className="watch-companion-ring-fill"
                      data-mode={showingTimerRing ? "timer" : "cuts"}
                      cx="60"
                      cy="60"
                      r={RING_RADIUS}
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div className="watch-companion-ring-center">
                    <span className="watch-companion-ring-value" data-testid="watch-ring-readout">
                      {showingTimerRing ? formatWatchTimer(timerSeconds) : `${ringPercent}%`}
                    </span>
                    <span className="watch-companion-ring-label">
                      {!showingTimerRing
                        ? bi("완성한 컷", "Finished cuts")
                        : timerRunning
                          ? bi("집중하는 중", "Focusing")
                          : timerCompleted
                            ? bi("끝났어요", "Done")
                            : bi("25분 타이머", "25 minutes")}
                    </span>
                  </div>
                </div>

                <div className="watch-companion-actions" role="group" aria-label={bi("작업 고르기", "Choose a task")}>
                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "quick-note"}
                    onClick={() => selectActivePanel("quick-note")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <NotebookPen size={18} aria-hidden="true" />
                      <span>{bi("장면 메모", "Quick note")}</span>
                    </span>
                    <span className="watch-companion-action-meta">{notes.length}</span>
                  </button>

                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "focus-timer"}
                    onClick={() => selectActivePanel("focus-timer")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Clock size={18} aria-hidden="true" />
                      <span>{bi("25분 타이머", "25-minute timer")}</span>
                    </span>
                    <span className="watch-companion-action-meta">{formatWatchTimer(timerSeconds)}</span>
                  </button>

                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "studio-status"}
                    onClick={() => selectActivePanel("studio-status")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span>{bi("컷 세기", "Count cuts")}</span>
                    </span>
                    <span className="watch-companion-action-meta">{ringPercent}%</span>
                  </button>
                </div>

                {activePanel === "quick-note" ? (
                  <form className="watch-companion-panel" onSubmit={handleSubmitNoteForm} aria-label={bi("장면 메모 쓰기", "Write a scene note")}>
                    <div className="watch-companion-tag-grid" data-watch-preserve-grid="true" role="group" aria-label={bi("메모 종류", "Note type")}>
                      {WATCH_NOTE_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          className="watch-companion-tag-btn"
                          aria-pressed={selectedTag === tag}
                          onClick={() => setSelectedTag(tag)}
                        >
                          {bi(...TAG_LABELS[tag])}
                        </button>
                      ))}
                    </div>

                    <label htmlFor={`${uid}-watch-note-input`} className="sr-only">{bi("짧은 장면 메모", "Short scene note")}</label>
                    <input
                      id={`${uid}-watch-note-input`}
                      type="text"
                      value={draftNote}
                      onChange={(event) => setDraftNote(event.target.value)}
                      placeholder={bi(...TAG_EXAMPLES[selectedTag])}
                      maxLength={140}
                      className="watch-companion-input"
                    />

                    <div className={speechSupported ? "watch-companion-row" : "grid"} data-watch-preserve-grid="true">
                      <button type="submit" data-primary="true" className="watch-companion-action-btn justify-center">
                        <span>{draftNote.trim() ? bi("메모 저장", "Save note") : bi("예시대로 저장", "Save example")}</span>
                      </button>
                      {speechSupported ? (
                        <button type="button" className="watch-companion-action-btn justify-center" aria-pressed={dictating} onClick={handleStartDictation}>
                          <Mic size={16} aria-hidden="true" />
                          <span>{dictating ? bi("듣는 중", "Listening") : bi("음성", "Voice")}</span>
                        </button>
                      ) : null}
                    </div>

                    {noteStatus ? (
                      <p className="watch-companion-status-note" role="status" aria-live="polite">{noteStatus}</p>
                    ) : null}
                  </form>
                ) : null}

                {activePanel === "focus-timer" ? (
                  <div className="watch-companion-panel" role="group" aria-label={bi("25분 타이머", "25-minute timer")}>
                    <div className="watch-companion-row" data-watch-preserve-grid="true">
                      <button type="button" data-primary="true" className="watch-companion-action-btn justify-center" onClick={handleToggleTimer}>
                        {timerRunning ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                        <span>{timerRunning ? bi("일시정지", "Pause") : bi("집중 시작", "Start")}</span>
                      </button>
                      <button type="button" className="watch-companion-action-btn justify-center" onClick={() => changeTimer(WATCH_POMODORO_SECONDS, false)}>
                        <RotateCcw size={16} aria-hidden="true" />
                        <span>{bi("초기화", "Reset")}</span>
                      </button>
                    </div>
                    <p className="watch-companion-status-note" role="status" aria-live="polite">
                      {timerCompleted
                        ? bi("25분이 지났어요. 잠깐 손목을 풀어 주세요.", "25 minutes are up. Take a moment to rest your wrist.")
                        : timerRunning
                          ? bi("화면을 꺼도 시간은 계속 흘러요. 끝나도 소리는 나지 않아요.", "Time keeps running with the screen off. There is no sound at the end.")
                          : bi("시작을 누르면 25분을 세요.", "Press Start to count 25 minutes.")}
                    </p>
                  </div>
                ) : null}

                {activePanel === "studio-status" ? (
                  <div className="watch-companion-panel" role="group" aria-label={bi("컷 세기", "Count cuts")}>
                    {([
                      [bi("완성", "Done"), cutProgress.completedCuts, "completedCuts", 0, cutProgress.targetCuts,
                        bi("완성한 컷 1개 빼기", "Remove one finished cut"), bi("완성한 컷 1개 더하기", "Add one finished cut")],
                      [bi("목표", "Goal"), cutProgress.targetCuts, "targetCuts", Math.max(1, cutProgress.completedCuts), WATCH_MAX_TARGET_CUTS,
                        bi("목표 1컷 줄이기", "Lower the goal by one"), bi("목표 1컷 늘리기", "Raise the goal by one")],
                    ] as const).map(([label, value, key, minimum, maximum, less, more]) => (
                      <div key={key} className="watch-companion-stepper" data-watch-preserve-grid="true">
                        <button type="button" className="watch-companion-action-btn justify-center" aria-label={less} disabled={value <= minimum} onClick={() => changeCuts({ [key]: value - 1 })}>
                          <Minus size={16} aria-hidden="true" />
                        </button>
                        <span className="watch-companion-stepper-value">{label} <b>{value}</b></span>
                        <button type="button" className="watch-companion-action-btn justify-center" aria-label={more} disabled={value >= maximum} onClick={() => changeCuts({ [key]: value + 1 })}>
                          <Plus size={16} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    <SafeAppLink href={latestRoute} className="watch-companion-pill-link">
                      <Laptop size={14} aria-hidden="true" />
                      <span>{bi("마지막으로 연 화면", "Last page you opened")}</span>
                    </SafeAppLink>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        <aside aria-labelledby={`${uid}-inbox-title`} className="watch-companion-inbox-card">
          <h2 id={`${uid}-inbox-title`} className="flex items-center gap-2 text-lg font-bold text-fg">
            {bi("저장한 메모", "Saved notes")}
            <span className="text-sm font-semibold tabular-nums text-fg-2">{notes.length}</span>
          </h2>

          <SurfaceTelemetryAudioHud
            testId="watch-companion-telemetry-hud"
            title={bi("컷·메모·타이머", "Cuts, notes and timer")}
            summaryBadge={cutCountLabel}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "done-cuts", label: bi("완성한 컷", "Finished cuts"), value: cutProgress.completedCuts, tone: "good" },
              { id: "left-cuts", label: bi("남은 컷", "Remaining"), value: Math.max(0, cutProgress.targetCuts - cutProgress.completedCuts), tone: "warn" },
              { id: "notes", label: bi("메모", "Notes"), value: notes.length, tone: "accent" },
              { id: "timer", label: bi("타이머(분)", "Timer (m)"), value: Math.ceil(timerSeconds / 60), tone: "cool" },
            ]}
          />

          {notes.length === 0 ? (
            <div className="rounded-xl bg-raised/65 p-4 text-xs text-fg-2 [word-break:keep-all]">
              {bi("아직 메모가 없어요", "No notes yet")}
            </div>
          ) : (
            <ul className="space-y-2" aria-label={bi("저장한 메모", "Saved notes")}>
              {notes.map((note) => (
                <li key={note.id} className="watch-companion-note-item">
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="inline-flex rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                      {bi(...TAG_LABELS[note.tag])}
                    </span>
                    <p className="text-sm font-medium text-fg [word-break:keep-all]">{note.text}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={isKo ? `${note.tag} 메모 삭제` : `Delete ${TAG_LABELS[note.tag][1]} note`}
                    onClick={() => handleDeleteNote(note.id)}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-fg-3 transition-[border-color,background-color,color] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
