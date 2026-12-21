/**
 * 스마트워치 컴패니언 (`/watch`).
 *
 * - Apple Watch / Wear OS / Galaxy Watch (180–260px 원형·라운드 스퀘어 OLED) 전용 손목 UX.
 * - > 320px 일반 브라우저에서는 베젤 프리뷰(라운드 스퀘어 / 원형 전환)와 로컬 동기화 메모 인박스를 함께 제공한다.
 * - AppShell이 전역 랜드마크를 단일 소유하므로 이 페이지는 div + section 구조로 구성한다.
 */

import {
  CheckCircle2,
  Clock,
  Download,
  Laptop,
  Link2,
  Mic,
  NotebookPen,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  Undo2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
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
  WATCH_NOTE_TAGS,
  WATCH_POMODORO_SECONDS,
  WATCH_TAG_PRESET_PROMPTS,
  computeRingStrokeOffset,
  dispatchWatchRemoteCommand,
  formatWatchTimer,
  persistWatchCutProgress,
  readWatchCutProgress,
  readWatchQuickNotes,
  removeWatchQuickNote,
  saveWatchQuickNote,
  type WatchCutProgress,
  type WatchNoteTag,
  type WatchQuickNote,
  type WatchRemoteActionId,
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

function readOnlineStatus(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") return true;
  return navigator.onLine;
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
  const [copiedLink, setCopiedLink] = useState(false);
  const [cutProgress, setCutProgress] = useState<WatchCutProgress>(() => readWatchCutProgress());
  const [notes, setNotes] = useState<readonly WatchQuickNote[]>(() => readWatchQuickNotes());
  const [selectedTag, setSelectedTag] = useState<WatchNoteTag>("대사");
  const [draftNote, setDraftNote] = useState("");
  const [noteStatus, setNoteStatus] = useState<string>("");
  const [dictating, setDictating] = useState(false);

  const [timerSeconds, setTimerSeconds] = useState(WATCH_POMODORO_SECONDS);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerCompleted, setTimerCompleted] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(readOnlineStatus);
  const [remoteFeedback, setRemoteFeedback] = useState<string>("");

  const speechSupported = getSpeechRecognitionCtor() !== null;

  const selectBezelShape = (nextBezel: WatchBezelShape): void => {
    setBezelShape(nextBezel);
    setCopiedLink(false);
    syncWatchCompanionUrlState({ bezel: nextBezel, panel: activePanel });
  };

  const selectActivePanel = (nextPanel: WatchPanelId): void => {
    setActivePanel(nextPanel);
    setCopiedLink(false);
    syncWatchCompanionUrlState({ bezel: bezelShape, panel: nextPanel });
  };

  const handleCopyWatchLink = async (): Promise<void> => {
    const url = syncWatchCompanionUrlState({ bezel: bezelShape, panel: activePanel });
    const ok = await copyText(url || window.location.href);
    setCopiedLink(ok);
  };

  const handleExportWatchCsv = (): void => {
    const csv = buildWatchCompanionCsv(notes, cutProgress, timerSeconds);
    downloadWatchCompanionCsv("toonstudio-watch-companion-notes.csv", csv);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const intervalId = window.setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setTimerCompleted(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1_000);
    return () => window.clearInterval(intervalId);
  }, [timerRunning]);

  const cutRatio = cutProgress.targetCuts > 0 ? cutProgress.completedCuts / cutProgress.targetCuts : 0;
  const timerRatio = timerSeconds / WATCH_POMODORO_SECONDS;
  const showingTimerRing = timerRunning || activePanel === "focus-timer";
  const ringRatio = showingTimerRing ? timerRatio : cutRatio;
  const ringOffset = computeRingStrokeOffset(ringRatio, RING_CIRCUMFERENCE);
  const ringPercent = Math.round(cutRatio * 100);
  const latestRoute = continuity.recent[0]?.href ?? "/studio";

  const handleIncrementCut = (): void => {
    const nextCompleted = cutProgress.completedCuts >= cutProgress.targetCuts ? 0 : cutProgress.completedCuts + 1;
    const saved = persistWatchCutProgress({ ...cutProgress, completedCuts: nextCompleted });
    setCutProgress(saved);
  };

  const handleSendRemoteAction = (action: WatchRemoteActionId): void => {
    const issued = dispatchWatchRemoteCommand(action);
    setRemoteFeedback(`${issued.labelKo} 신호를 열린 스튜디오로 보냈어요.`);
  };

  const handleSaveQuickNote = (tag: WatchNoteTag, rawText?: string): void => {
    const updated = saveWatchQuickNote({ tag, text: rawText });
    setNotes(updated);
    setDraftNote("");
    setNoteStatus(`"${tag}" 메모 저장됨 · PC/태블릿 스튜디오에서 이어 확인`);
  };

  const handleSubmitNoteForm = (event: FormEvent): void => {
    event.preventDefault();
    handleSaveQuickNote(selectedTag, draftNote);
  };

  const handleDeleteNote = (noteId: string): void => {
    setNotes(removeWatchQuickNote(noteId));
  };

  const handleToggleTimer = (): void => {
    selectActivePanel("focus-timer");
    if (timerSeconds === 0) {
      setTimerSeconds(WATCH_POMODORO_SECONDS);
      setTimerCompleted(false);
      setTimerRunning(true);
      return;
    }
    setTimerCompleted(false);
    setTimerRunning((prev) => !prev);
  };

  const handleResetTimer = (): void => {
    setTimerRunning(false);
    setTimerCompleted(false);
    setTimerSeconds(WATCH_POMODORO_SECONDS);
  };

  const handleStartDictation = (): void => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || dictating) return;
    try {
      const recognition = new Ctor();
      recognition.lang = "ko-KR";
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
      <div className="watch-companion-layout">
        <section aria-labelledby={`${uid}-watch-title`}>
          <header className="watch-companion-preview-header watch-companion-preview-chrome">
            <h1 id={`${uid}-watch-title`} className="text-2xl font-bold tracking-tight text-fg sm:text-3xl [text-wrap:balance] [word-break:keep-all]">
              {bi("스마트워치 연결", "Smartwatch")}
            </h1>
            <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
              {bi(
                "Apple Watch, Wear OS, Galaxy Watch에서 장면 메모를 남기고 25분 집중 타이머를 써요. 워치에서 열면 테두리 없이 화면 전체로 보여요.",
                "Leave scene notes and run a 25-minute focus timer on Apple Watch, Wear OS or Galaxy Watch. On a watch, it fills the whole screen.",
              )}
            </p>
            <div className="watch-companion-bezel-controls" role="group" aria-label="워치 화면 모양 미리보기">
              <button
                type="button"
                className="watch-companion-bezel-btn"
                aria-pressed={bezelShape === "rounded-square"}
                onClick={() => selectBezelShape("rounded-square")}
              >
                <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <rect x="4" y="4" width="12" height="12" rx="3.5" />
                  <path d="M8 2h4M8 18h4" strokeLinecap="round" opacity="0.65" />
                </svg>
                <span>사각 화면</span>
              </button>
              <button
                type="button"
                className="watch-companion-bezel-btn"
                aria-pressed={bezelShape === "circular"}
                onClick={() => selectBezelShape("circular")}
              >
                <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <circle cx="10" cy="10" r="6" />
                  <path d="M8 2h4M8 18h4" strokeLinecap="round" opacity="0.65" />
                </svg>
                <span>원형 화면</span>
              </button>
              <SafeAppLink href="/devices" className="watch-companion-bezel-btn">
                <Smartphone size={16} aria-hidden="true" />
                <span>{bi("보조 기기 연결", "Companion devices")}</span>
              </SafeAppLink>
            </div>
          </header>

          <div className="watch-companion-bezel-wrap">
            <div className="watch-companion-bezel" data-bezel-shape={bezelShape} data-watch-surface="true">
              <span className="watch-companion-crown-nub" aria-hidden="true" />
              <div
                className="watch-companion-screen"
                data-watch-screen="true"
                data-watch-timer-running={timerRunning ? "true" : "false"}
              >
                <div className="watch-companion-topbar">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="watch-companion-dot" data-offline={!isOnline ? "true" : "false"} aria-hidden="true" />
                    <span>툰스튜디오</span>
                  </span>
                  <span aria-label="오늘 마감 컷 진행률">
                    {cutProgress.completedCuts}/{cutProgress.targetCuts}컷
                  </span>
                </div>

                <div className="watch-companion-ring-wrap" data-watch-progress-ring="true">
                  {timerRunning ? <span className="watch-companion-pulse-halo" data-watch-pulse-ring="true" aria-hidden="true" /> : null}
                  <svg
                    className="watch-companion-ring-svg"
                    viewBox="0 0 120 120"
                    role="img"
                    aria-label={showingTimerRing ? `집중 타이머 남은 시간 ${formatWatchTimer(timerSeconds)}` : `오늘 원고 컷 진행률 ${ringPercent}%`}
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
                      {showingTimerRing
                        ? timerRunning
                          ? "컷 집중 중"
                          : timerCompleted
                            ? "집중 완료"
                            : "25분 집중"
                        : cutProgress.deadlineLabel.split(" ")[0]}
                    </span>
                  </div>
                </div>

                <div className="watch-companion-actions" role="group" aria-label="워치 빠른 작업">
                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "quick-note"}
                    onClick={() => selectActivePanel("quick-note")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <NotebookPen size={18} aria-hidden="true" />
                      <span>빠른 장면 메모</span>
                    </span>
                    <span className="watch-companion-action-meta">{notes.length}개</span>
                  </button>

                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "focus-timer"}
                    onClick={() => selectActivePanel("focus-timer")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Clock size={18} aria-hidden="true" />
                      <span>마감·작업 타이머</span>
                    </span>
                    <span className="watch-companion-action-meta">{timerRunning ? formatWatchTimer(timerSeconds) : "25:00"}</span>
                  </button>

                  <button
                    type="button"
                    className="watch-companion-action-btn"
                    aria-pressed={activePanel === "studio-status"}
                    onClick={() => selectActivePanel("studio-status")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span>피드백·마감 현황</span>
                    </span>
                    <span className="watch-companion-action-meta">{isOnline ? "안전" : "오프라인"}</span>
                  </button>
                </div>

                {activePanel === "quick-note" ? (
                  <form className="watch-companion-panel" onSubmit={handleSubmitNoteForm} aria-label="빠른 장면 메모 입력">
                    <div className="watch-companion-tag-grid" data-watch-preserve-grid="true" role="group" aria-label="장면 태그 선택">
                      {WATCH_NOTE_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          className="watch-companion-tag-btn"
                          aria-pressed={selectedTag === tag}
                          onClick={() => setSelectedTag(tag)}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>

                    <label htmlFor={`${uid}-watch-note-input`} className="sr-only">짧은 장면 메모</label>
                    <input
                      id={`${uid}-watch-note-input`}
                      type="text"
                      value={draftNote}
                      onChange={(event) => setDraftNote(event.target.value)}
                      placeholder={WATCH_TAG_PRESET_PROMPTS[selectedTag]}
                      maxLength={140}
                      className="watch-companion-input"
                    />

                    <div className="watch-companion-row" data-watch-preserve-grid="true">
                      <button type="submit" data-primary="true" className="watch-companion-action-btn justify-center">
                        <span>메모 저장</span>
                      </button>
                      {speechSupported ? (
                        <button type="button" className="watch-companion-action-btn justify-center" aria-pressed={dictating} onClick={handleStartDictation}>
                          <Mic size={16} aria-hidden="true" />
                          <span>{dictating ? "듣는 중" : "음성"}</span>
                        </button>
                      ) : (
                        <button type="button" className="watch-companion-action-btn justify-center" onClick={() => handleSaveQuickNote(selectedTag)}>
                          <span>1탭 기록</span>
                        </button>
                      )}
                    </div>

                    {noteStatus ? (
                      <p className="watch-companion-status-note" role="status" aria-live="polite">{noteStatus}</p>
                    ) : null}
                  </form>
                ) : null}

                {activePanel === "focus-timer" ? (
                  <div className="watch-companion-panel" aria-label="25분 포모도로 컷 집중 타이머">
                    <div className="watch-companion-row" data-watch-preserve-grid="true">
                      <button type="button" data-primary="true" className="watch-companion-action-btn justify-center" onClick={handleToggleTimer}>
                        {timerRunning ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                        <span>{timerRunning ? "일시정지" : "집중 시작"}</span>
                      </button>
                      <button type="button" className="watch-companion-action-btn justify-center" onClick={handleResetTimer}>
                        <RotateCcw size={16} aria-hidden="true" />
                        <span>초기화</span>
                      </button>
                    </div>
                    <p className="watch-companion-status-note" role="status" aria-live="polite">
                      {timerCompleted
                        ? "25분 컷 집중 완료 · 손목을 가볍게 풀어 주세요."
                        : timerRunning
                          ? "집중 진행 중 · 작업 집중과 휴식 안내용"
                          : "25분 컷 집중 타이머 대기 중"}
                    </p>
                  </div>
                ) : null}

                {activePanel === "studio-status" ? (
                  <div className="watch-companion-panel" aria-label="원고 마감 및 기기 이어하기 현황">
                    <p className="watch-companion-status-note">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {isOnline ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
                        <span>{isOnline ? "로컬 보관 안전 · 동기화 준비" : "오프라인 로컬 안전 모드"}</span>
                      </span>
                    </p>
                    <p className="watch-companion-status-note">마감: {cutProgress.deadlineLabel} · 저장 메모 {notes.length}건</p>
                    <button type="button" className="watch-companion-action-btn justify-center" onClick={handleIncrementCut}>
                      <Plus size={16} aria-hidden="true" />
                      <span>완료 컷 +1 ({cutProgress.completedCuts}/{cutProgress.targetCuts})</span>
                    </button>
                    <div className="watch-companion-row" data-watch-preserve-grid="true" role="group" aria-label="스튜디오 손목 원격 제어">
                      <button type="button" className="watch-companion-action-btn justify-center" onClick={() => handleSendRemoteAction("undo")}>
                        <Undo2 size={16} aria-hidden="true" />
                        <span>되돌리기</span>
                      </button>
                      <button type="button" className="watch-companion-action-btn justify-center" onClick={() => handleSendRemoteAction("save")}>
                        <Save size={16} aria-hidden="true" />
                        <span>저장</span>
                      </button>
                    </div>
                    <button type="button" className="watch-companion-action-btn justify-center" onClick={() => handleSendRemoteAction("quick-palette")}>
                      <Palette size={16} aria-hidden="true" />
                      <span>대표 잉크 팔레트 호출</span>
                    </button>
                    {remoteFeedback ? (
                      <p className="watch-companion-status-note" role="status" aria-live="polite">{remoteFeedback}</p>
                    ) : null}
                    <SafeAppLink href={latestRoute} className="watch-companion-pill-link">
                      <Laptop size={14} aria-hidden="true" />
                      <span>폰·태블릿·PC에서 이어하기</span>
                    </SafeAppLink>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        <aside aria-labelledby={`${uid}-inbox-title`} className="watch-companion-inbox-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id={`${uid}-inbox-title`} className="text-lg font-bold text-fg [word-break:keep-all]">
                워치에서 보낸 빠른 장면 메모
              </h2>
            </div>
            <span className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2">
              {notes.length}건 보관 중
            </span>
          </div>

          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bi(
              "워치 메모는 이 브라우저에 보관되어 스튜디오에서 바로 이어 확인해요.",
              "Watch notes stay in this browser so you can continue directly in Studio.",
            )}
          </p>

          <SurfaceTelemetryAudioHud
            testId="watch-companion-telemetry-hud"
            title={bi("손목 마감·메모 현황", "Wrist cut & note pulse")}
            summaryBadge={bi(`진행률 ${ringPercent}%`, `${ringPercent}% cuts`)}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "done-cuts", label: bi("완료 컷", "Done cuts"), value: cutProgress.completedCuts, tone: "good" },
              { id: "left-cuts", label: bi("남은 컷", "Remaining"), value: Math.max(0, cutProgress.targetCuts - cutProgress.completedCuts), tone: "warn" },
              { id: "notes", label: bi("보관 메모", "Saved notes"), value: notes.length, tone: "accent" },
              { id: "timer", label: bi("타이머(분)", "Timer (m)"), value: Math.ceil(timerSeconds / 60), tone: "cool" },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyWatchLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Link2 size={14} aria-hidden="true" />
              <span>{copiedLink ? bi("워치 뷰 링크 복사됨", "Copied link") : bi("워치 뷰 링크 복사", "Copy watch link")}</span>
            </button>
            <button
              type="button"
              onClick={handleExportWatchCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Download size={14} aria-hidden="true" />
              <span>{bi("장면 메모·진행률 CSV", "Export watch notes CSV")}</span>
            </button>
          </div>

          {notes.length === 0 ? (
            <div className="rounded-xl bg-raised/65 p-4 text-xs text-fg-2 [word-break:keep-all]">
              아직 기록된 워치 메모가 없습니다. 워치 화면에서 태그를 고르고 &ldquo;메모 저장&rdquo;을 눌러 보세요.
            </div>
          ) : (
            <ul className="space-y-2" aria-label="저장된 워치 장면 메모 목록">
              {notes.map((note) => (
                <li key={note.id} className="watch-companion-note-item">
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="inline-flex rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                      {note.tag}
                    </span>
                    <p className="text-sm font-medium text-fg [word-break:keep-all]">{note.text}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`${note.tag} 메모 삭제`}
                    onClick={() => handleDeleteNote(note.id)}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-fg-3 transition-[border-color,background-color,color] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <SafeAppLink
              href="/studio"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-2 active:scale-[0.98]"
            >
              <Laptop size={15} aria-hidden="true" />
              <span>스튜디오에서 원고 이어하기</span>
            </SafeAppLink>
            <SafeAppLink
              href="/home"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-4 py-2 text-xs font-semibold text-fg transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised"
            >
              <span>내 홈으로 이동</span>
            </SafeAppLink>
          </div>
        </aside>
      </div>
    </div>
  );
}
