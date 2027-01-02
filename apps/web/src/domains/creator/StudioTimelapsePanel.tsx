import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { AlertTriangle, Loader2, Play, Share2, Square, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useStudioDialogFocus } from "./workspace/useStudioDialogFocus";

import { downloadBlob } from "./export/studio-export";
import {
  TIMELAPSE_DURATION_PRESETS,
  TIMELAPSE_RESOLUTION_PRESETS,
  isTimelapseExportCancelled,
  isTimelapseRecordingSupported,
  planTimelapseExport,
  selectTimelapsePageSteps,
  startTimelapseExport,
  timelapseExportFileName,
  type TimelapseCaptureStep,
  type TimelapseExportHandle,
  type TimelapseExportProgress,
  type TimelapseExportResult,
} from "./workspace/timelapse";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";
import { StudioTimelapseShortformPlanner } from "./timelapse-shortform/StudioTimelapseShortformPlanner";
import {
  StudioTimelapseShareDialog,
  type TimelapseShareClipSource,
} from "./timelapse-share/StudioTimelapseShareDialog";
import { captureTimelapseThumbnailDataUrl } from "./timelapse-share/timelapse-share-model";

import { useSession } from "@/domains/auth/public/session/auth-session-store";

import type { MotionCutImage } from "./export/studio-motion-export";
import type { HistorySnapshot } from "./studio-history-labels";

export type StudioTimelapsePanelProps = {
  open: boolean;
  onClose: () => void;
  /** 이 페이지(pageId)의 히스토리만 추린다. */
  pageId: string;
  /** StudioPage의 pagesHistory를 **pagesHi+1까지 slice한 것**을 넘긴다(뒤 redo 가지 제외 —
   * 영상이 "지금 화면에 보이는 상태"로 끝나도록. StudioPage의 commit 계열 함수와 동일한
   * `pagesHistory.slice(0, pagesHi + 1)` 경계를 그대로 재사용). */
  history: readonly HistorySnapshot[];
  /** 파일명에 쓸 작품 제목. */
  title: string;
  /** true면 녹화 불가(마스터 편집 중엔 Stage가 페이지가 아닌 마스터를 그린다). */
  masterEditMode: boolean;
  captureStep: TimelapseCaptureStep;
  /** 캡처 시작 직전/종료 직후(성공·실패·취소 불문) 1회씩 호출 — StudioPage가 pagesHi 저장/
   * 복원과 입력 차단 플래그를 여기서 토글한다. */
  onRecordingStart: () => void;
  onRecordingEnd: () => void;
};

// StudioBackground3D.tsx와 동일한 로컬 스타일 상수(자체완결 모달 컨벤션 · 44×44px 터치 게이트).
const CONTROL_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
const ICON_BUTTON =
  "inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-3 transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatSeconds(sec: number): string {
  if (sec <= 0) return "0초";
  const rounded = Math.round(sec);
  return rounded < 60 ? `${rounded}초` : `${Math.floor(rounded / 60)}분 ${rounded % 60}초`;
}

export function StudioTimelapsePanel({
  open,
  onClose,
  pageId,
  history,
  title,
  masterEditMode,
  captureStep,
  onRecordingStart,
  onRecordingEnd,
}: StudioTimelapsePanelProps) {
  const [activeTab, setActiveTab] = useState<"record" | "shortform">("record");
  const [resolutionId, setResolutionId] = useState<string>(TIMELAPSE_RESOLUTION_PRESETS[0].id);
  const [durationId, setDurationId] = useState<string>(TIMELAPSE_DURATION_PRESETS[1].id);
  const [realtime, setRealtime] = useState(false);
  // 공유 클립 워터마크 — 게스트는 항상 표시(체크 해제 불가), 로그인 사용자만 끌 수 있다.
  const [watermarkOn, setWatermarkOn] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<TimelapseExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  // 공유 플로우: 클립 생성 완료 → 게시 다이얼로그 입력(source). null이면 다이얼로그 닫힘.
  const [shareSource, setShareSource] = useState<TimelapseShareClipSource | null>(null);
  const handleRef = useRef<TimelapseExportHandle | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { status } = useSession();
  const isAuthenticated = status === "authenticated";

  // 언마운트 시 진행 중인 녹화를 반드시 중단(트랙 정리) — StudioMotionExportPanel과 동일 규약.
  useEffect(() => {
    return () => {
      handleRef.current?.cancel();
      handleRef.current = null;
    };
  }, []);

  // ESC로 닫기 — StudioBackground3D/StudioVrmPoser 등 이 세션의 다른 모달들과 동일한 관례.
  // 녹화/내보내기 진행 중엔(exporting) 무시해 중간에 잘리는 걸 막는다(닫기 버튼도 이미 disabled).
  // exporting은 이 훅 아래에서 계산되는 파생값이라 여기서는 preparing/progress로 직접 판정한다.
  useStudioDialogFocus({
    open,
    dialogRef,
    onDismiss: () => { if (!preparing && progress == null) onClose(); },
  });

  if (!open) return null;

  const supported = isTimelapseRecordingSupported();
  const steps = selectTimelapsePageSteps(history, pageId);
  const hasContent = steps.some((s) => s.elementCount > 0);
  const resolution =
    TIMELAPSE_RESOLUTION_PRESETS.find((r) => r.id === resolutionId) ?? TIMELAPSE_RESOLUTION_PRESETS[0];
  const duration = TIMELAPSE_DURATION_PRESETS.find((d) => d.id === durationId) ?? TIMELAPSE_DURATION_PRESETS[1];
  const plan = planTimelapseExport(steps, {
    width: resolution.width,
    height: resolution.height,
    targetDurationSec: duration.targetDurationSec,
    realtime,
  });
  const exporting = preparing || progress != null;
  const recordDisabledReason = !supported
    ? panelStatusText("studio.panelStatus.timelapse.unsupported", "이 브라우저는 MediaRecorder/WebM 영상 녹화를 지원하지 않아요.")
    : masterEditMode
      ? "마스터 편집을 종료하면 타임랩스를 만들 수 있어요."
      : !hasContent
        ? "이 페이지에 그린 내용이 생기면 타임랩스를 만들 수 있어요."
        : exporting
          ? "타임랩스 영상을 만드는 중이에요. 완료되거나 취소한 뒤 다시 실행할 수 있어요."
          : undefined;
  const canRecord = recordDisabledReason === undefined;

  async function runExport(withWatermark: boolean): Promise<TimelapseExportResult | null> {
    if (!canRecord) return null;
    setError(null);
    setDoneMsg(null);
    setPreparing(true);
    onRecordingStart();
    try {
      const wrappedCapture: TimelapseCaptureStep = async (historyIndex, targetWidth): Promise<MotionCutImage> =>
        captureStep(historyIndex, targetWidth);
      const handle = startTimelapseExport({
        plan,
        captureStep: wrappedCapture,
        watermark: withWatermark ? { text: "툰스튜디오" } : null,
        onProgress: (p) => {
          setPreparing(false);
          setProgress(p);
        },
      });
      handleRef.current = handle;
      return await handle.done;
    } catch (err) {
      if (!isTimelapseExportCancelled(err)) {
        setError(err instanceof Error ? err.message : panelStatusText("studio.panelStatus.timelapse.exportFailed", "타임랩스 영상을 만들지 못했어요."));
      }
      return null;
    } finally {
      handleRef.current = null;
      setPreparing(false);
      setProgress(null);
      onRecordingEnd();
    }
  }

  async function record() {
    // 다운로드(저장) 플로우는 기존 동작 유지 — 워터마크 없이 녹화한다.
    const result = await runExport(false);
    if (!result) return;
    downloadBlob(result.blob, timelapseExportFileName(title));
    setDoneMsg("타임랩스 영상을 저장했어요.");
  }

  async function share() {
    // 원클릭 공유: WebM 클립 생성(워터마크 오버레이) → 게시 다이얼로그.
    const result = await runExport(watermarkOn);
    if (!result) return;
    const thumbnailDataUrl = captureTimelapseThumbnailDataUrl(
      result.poster,
      (width, height) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
      }
    );
    setShareSource({
      blob: result.blob,
      durationSec: result.durationSec,
      stepCount: result.stepCount,
      width: plan.width,
      height: plan.height,
      resolutionLabel: resolution.label,
      watermark: watermarkOn,
      thumbnailDataUrl,
    });
  }

  const progressPct = Math.round((progress?.ratio ?? 0) * 100);
  const statusLabel =
    preparing || progress?.phase === "capture"
      ? panelStatusText("studio.panelStatus.timelapse.capturing", {"captured": progress?.captured ?? 0, "total": progress?.total ?? steps.length}, "그리기 과정을 캡처하는 중… ({captured}/{total}단계)")
      : progress?.phase === "finalize"
        ? panelStatusText("studio.panelStatus.timelapse.creatingFile", "영상 파일 생성 중…")
        : panelStatusText("studio.panelStatus.timelapse.recording", "영상으로 녹화하는 중…");

  const modal = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      role="dialog"
      aria-labelledby="studio-timelapse-title"
      className="fixed inset-0 z-[80] bg-[oklch(0.08_0.01_70/0.82)] p-2 text-fg sm:p-4"
    >
      <div className="mx-auto flex h-full max-h-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_80px_oklch(0.05_0.01_70/0.55)]">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-1.5 text-accent">
              <Video size={14} aria-hidden /> 타임랩스
            </p>
            <h2 id="studio-timelapse-title" className="mt-1 text-lg font-bold tracking-tight text-fg">그리기 과정 타임랩스</h2>
          </div>
          <button
            type="button"
            aria-label="닫기"
            title={exporting ? "타임랩스 녹화가 끝난 뒤 닫을 수 있어요." : "닫기"}
            data-unavailable-reason={exporting ? "타임랩스 녹화가 끝난 뒤 닫을 수 있어요." : undefined}
            disabled={exporting}
            className={ICON_BUTTON}
            onClick={onClose}
          >
            <X size={17} aria-hidden />
          </button>
        </header>

        <nav
          aria-label="타임랩스 모드 선택"
          className="flex shrink-0 gap-1.5 border-b border-line bg-card/40 px-4 py-2"
        >
          <button
            type="button"
            aria-pressed={activeTab === "record"}
            disabled={exporting}
            title={exporting ? "녹화가 끝난 뒤 탭을 전환할 수 있어요." : undefined}
            data-unavailable-reason={exporting ? "녹화가 끝난 뒤 탭을 전환할 수 있어요." : undefined}
            onClick={() => setActiveTab("record")}
            className={cx(
              CONTROL_BUTTON,
              "flex-1",
              activeTab === "record"
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            그리기 과정 녹화
          </button>
          <button
            type="button"
            aria-pressed={activeTab === "shortform"}
            disabled={exporting}
            title={exporting ? "녹화가 끝난 뒤 탭을 전환할 수 있어요." : undefined}
            data-unavailable-reason={exporting ? "녹화가 끝난 뒤 탭을 전환할 수 있어요." : undefined}
            onClick={() => setActiveTab("shortform")}
            className={cx(
              CONTROL_BUTTON,
              "flex-1",
              activeTab === "shortform"
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            SNS 9:16 숏폼 플래너
          </button>
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {activeTab === "shortform" ? (
            <StudioTimelapseShortformPlanner
              title={title}
              pageId={pageId}
              history={history}
              steps={steps}
            />
          ) : (
            <>
          <p className="mb-3 rounded-lg border border-line bg-card/60 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
            이 페이지를 그린 과정을 빠르게 재생하는 영상(WebM)으로 저장해요. 지금 이 브라우저 탭에서
            작업한 기록만 담겨요 — 새로고침하거나 다른 기기에서 이어작업했다면 그 이전 기록은
            포함되지 않아요.
          </p>

          {masterEditMode && (
            <p className="mb-3 flex items-start gap-2 rounded-lg border border-line bg-card/70 px-2.5 py-2 text-xs text-fg-3">
              <AlertTriangle className="mt-0.5 shrink-0 text-accent" size={14} aria-hidden />
              {panelStatusText("studio.panelStatus.timelapse.masterEditBlocked", "마스터 편집 중에는 타임랩스를 만들 수 없어요. 마스터 편집을 종료한 뒤 다시 시도해주세요.")}
            </p>
          )}
          {!masterEditMode && !hasContent && (
            <p className="mb-3 rounded-lg border border-line bg-card/70 px-2.5 py-2 text-xs text-fg-3">
              {panelStatusText("studio.panelStatus.timelapse.emptyContent", "아직 그린 내용이 없어요. 먼저 그림을 그려보세요.")}
            </p>
          )}

          <label className="mb-3 flex flex-col gap-1 text-xs text-fg-2">
            해상도
            <select
              value={resolutionId}
              onChange={(e) => setResolutionId(e.target.value)}
              disabled={exporting}
              className="h-11 rounded-lg border border-line bg-canvas px-2 text-sm text-fg outline-none focus:border-accent/50 disabled:opacity-50"
            >
              {TIMELAPSE_RESOLUTION_PRESETS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          <label className="mb-3 flex flex-col gap-1 text-xs text-fg-2">
            영상 길이
            <select
              value={durationId}
              onChange={(e) => setDurationId(e.target.value)}
              disabled={exporting}
              className="h-11 rounded-lg border border-line bg-canvas px-2 text-sm text-fg outline-none focus:border-accent/50 disabled:opacity-50"
            >
              {TIMELAPSE_DURATION_PRESETS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <p className="mb-3 text-xs text-fg-3">
            {hasContent ? `${steps.length}단계 · 약 ${formatSeconds(plan.durationSec)}` : "단계 없음"}
          </p>

          <label className="mb-3 flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
            <input
              type="checkbox"
              checked={realtime}
              disabled={exporting}
              onChange={(event) => setRealtime(event.target.checked)}
              className="size-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span>모든 단계 남기기</span>
          </label>

          <label className="mb-3 flex cursor-pointer items-start gap-2 text-xs text-fg-2">
            <input
              type="checkbox"
              checked={watermarkOn}
              disabled={exporting || !isAuthenticated}
              onChange={(e) => setWatermarkOn(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span>
              공유 클립에 툰스튜디오 워터마크 표시
              {!isAuthenticated && (
                <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
                  게스트 공유 클립에는 항상 워터마크가 표시돼요. 로그인하면 끌 수 있어요.
                </span>
              )}
            </span>
          </label>

          {exporting && (
            <div className="rounded-lg border border-line bg-card/40 px-2.5 py-2">
              <div className="flex items-center justify-between text-xs text-fg-2">
                <span aria-live="polite">{statusLabel}</span>
                <span className="numeral">{progressPct}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="타임랩스 녹화 진행률"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised"
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-fg-3">
                {panelStatusText("studio.panelStatus.timelapse.recordingLocked", "녹화 중에는 캔버스를 편집할 수 없어요. 완료될 때까지 잠시만 기다려주세요.")}
              </p>
            </div>
          )}

          {!supported && (
            <p className="mt-3 text-xs text-bad">
              {panelStatusText("studio.panelStatus.timelapse.unsupportedLong", "이 브라우저는 영상 녹화(MediaRecorder/WebM)를 지원하지 않아요. 크롬·엣지·파이어폭스에서 시도해주세요.")}
            </p>
          )}
          {error && <p className="mt-3 text-xs text-bad">{error}</p>}
          {doneMsg && !error && <p className="mt-3 text-xs text-good">{doneMsg}</p>}
            </>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-3">
          {exporting && (
            <button
              type="button"
              onClick={() => handleRef.current?.cancel()}
              disabled={preparing}
              title={preparing ? "초기 캡처 준비가 끝난 뒤 취소할 수 있어요." : "녹화 취소"}
              data-unavailable-reason={preparing ? "초기 캡처 준비가 끝난 뒤 취소할 수 있어요." : undefined}
              className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised")}
            >
              <Square size={13} /> 취소
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            title={exporting ? "타임랩스 녹화가 끝난 뒤 닫을 수 있어요." : undefined}
            data-unavailable-reason={exporting ? "타임랩스 녹화가 끝난 뒤 닫을 수 있어요." : undefined}
            className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised")}
          >
            닫기
          </button>
          <button
            type="button"
            onClick={() => void share()}
            disabled={!canRecord}
            title={recordDisabledReason ?? "클립을 만들고 공유 창을 열어요"}
            data-unavailable-reason={recordDisabledReason}
            className={cx(
              CONTROL_BUTTON,
              "border-accent/60 bg-accent-soft text-accent hover:bg-accent-soft/70"
            )}
          >
            {preparing ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />}
            공유하기
          </button>
          <StudioToolHintTarget
            disabled={Boolean(recordDisabledReason)}
            unavailableReason={recordDisabledReason}
            preferredSide="top"
            hint={{
              id: "timelapse-record",
              title: "타임랩스 영상 만들기",
              description: "현재 페이지의 편집 히스토리를 빠르게 재생해서, 그리는 과정을 WebM 영상으로 저장해요.",
              preview: "timelapse",
              tip: "해상도와 목표 길이를 먼저 고르면 기록 단계가 자동으로 압축되어 영상 길이에 맞춰져요.",
            }}
          >
            <button
              type="button"
              onClick={() => void record()}
              disabled={!canRecord}
              className={cx(CONTROL_BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent/90")}
            >
              {preparing ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              타임랩스 영상 만들기
            </button>
          </StudioToolHintTarget>
        </footer>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      {modal}
      <StudioTimelapseShareDialog
        open={shareSource != null}
        source={shareSource}
        defaultTitle={title}
        onClose={() => setShareSource(null)}
        onPublished={() => setDoneMsg("타임랩스 갤러리에 공유했어요.")}
      />
    </>,
    document.body
  );
}
