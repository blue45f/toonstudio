import { AlertTriangle, Check, FlipHorizontal2, ImageUp, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

import {
  StudioVrmPhotoPoseError,
  type StudioVrmPhotoPoseConfidenceSummary,
  type StudioVrmPhotoPoseLandmark,
  type StudioVrmPhotoPoseRotation,
} from "./studio-vrm-photo-pose";
import {
  listStudioVrmPhotoPoseLowConfidenceJoints,
  type StudioVrmPhotoPoseJointKey,
} from "./studio-vrm-photo-pose-confidence";
import { photoPoseErrorNow, usePhotoPoseJointText, usePhotoPoseText } from "./studio-vrm-photo-pose-i18n";
import {
  inferStudioVrmPhotoPoseFromImage,
  waitForStudioVrmPhotoPosePhase,
} from "./studio-vrm-photo-pose-inference";
import {
  StudioVrmPhotoPosePreprocessor,
  type StudioVrmPhotoPosePreprocessJob,
  type StudioVrmPhotoPoseProgressStage,
} from "./studio-vrm-photo-pose-worker-client";
import {
  disposePhotoHandLandmarker,
  disposePhotoPoseLandmarker,
  initPhotoHandLandmarker,
  initPhotoPoseLandmarker,
} from "./studio-vrm-webcam-tracking";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import type {
  StudioVrmPhotoHandDetection,
  StudioVrmPhotoHandInferenceResult,
  StudioVrmPhotoHandSide,
} from "./studio-vrm-photo-hand";
import type { BoneEulerMap } from "./studio-vrm-pose-solver";

/**
 * An image the surrounding surface already asked the creator for. Handing it over means the same
 * photo is not picked twice — `token` is what re-triggers a scan, so re-handing the same File
 * object with a new token rescans, and a re-render alone never does.
 */
export interface StudioVrmPhotoPoseHandoff {
  readonly file: File;
  readonly token: number;
}

export interface StudioVrmPhotoPoseScannerProps {
  readonly disabled?: boolean;
  /**
   * Mannequin scans use hand detections for wrist mapping; finger edits are ignored by the
   * mannequin apply path. VRM scans use both.
   */
  readonly includeHandDetection?: boolean;
  /** Defaults to `low` for backwards-compatible VRM review/apply behavior. */
  readonly minimumApplyQuality?: StudioVrmPhotoPoseConfidenceSummary["quality"];
  readonly handoff?: StudioVrmPhotoPoseHandoff | null;
  readonly onApply: (payload: StudioVrmPhotoPoseApplyPayload) => boolean;
}

export interface StudioVrmPhotoPoseApplyPayload {
  readonly sourceName: string;
  readonly bones: BoneEulerMap;
  /** Absolute poser root height, supplied only by explicit grounding operations. */
  readonly yOffset?: number;
  readonly landmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly worldLandmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly confidence: StudioVrmPhotoPoseConfidenceSummary;
  /**
   * 사용자가 스캐너에서 고른 적용 범위. bones는 이미 이 범위로 걸러져 있지만,
   * 랜드마크에서 관절을 다시 푸는 표면(데생 인형)은 이 값을 받아 같은 범위를
   * 지켜야 한다. 예전 payload처럼 값이 없으면 "full"로 본다.
   */
  readonly applyScope?: StudioVrmPhotoPoseApplyScope;
  readonly fingerEdits: StudioVrmPhotoHandInferenceResult["fingerEdits"];
  readonly detectedHandSides: readonly StudioVrmPhotoHandSide[];
  /**
   * Validated hand detections (world landmarks + avatar side). 데생 인형처럼 손가락 본이
   * 없는 표면은 fingerEdits 대신 이것으로 손목 방향을 매핑한다.
   * includeHandDetection=false 이면 비어 있다.
   */
  readonly handDetections?: readonly StudioVrmPhotoHandDetection[];
}

interface PhotoPoseCandidate {
  readonly sourceName: string;
  readonly bones: BoneEulerMap;
  readonly landmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly worldLandmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly confidence: StudioVrmPhotoPoseConfidenceSummary;
  readonly hands: StudioVrmPhotoHandInferenceResult;
}

const SKELETON_CONNECTIONS = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
] as const;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
] as const;

const STUDIO_VRM_PHOTO_POSE_SCAN_TIMEOUT_MS = 45_000;
const STUDIO_VRM_PHOTO_HAND_INIT_BUDGET_MS = 8_000;

type StudioVrmPhotoPoseStepStatus = "idle" | "active" | "done" | "error";

interface StudioVrmPhotoPoseStep {
  readonly id: "upload" | "inference" | "review";
  readonly status: StudioVrmPhotoPoseStepStatus;
}

function PhotoPoseStepIndicator({ steps }: { readonly steps: readonly StudioVrmPhotoPoseStep[] }) {
  const text = usePhotoPoseText();
  return (
    <ol className="mb-2 flex items-center gap-1" aria-label={text("steps")}>
      {steps.map((step, index) => (
        <li
          key={step.id}
          className="flex min-w-0 flex-1 items-center gap-1"
          aria-current={step.status === "active" ? "step" : undefined}
        >
          <span
            aria-hidden
            className={`grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
              step.status === "done"
                ? "bg-accent text-on-accent"
                : step.status === "active"
                  ? "bg-accent-soft text-accent"
                  : step.status === "error"
                    ? "bg-danger-soft text-danger"
                    : "bg-raised text-fg-3"
            }`}
          >
            {step.status === "done" ? (
              <Check size={11} />
            ) : step.status === "active" ? (
              <Loader2 size={11} className="animate-spin motion-reduce:animate-none" />
            ) : step.status === "error" ? (
              <AlertTriangle size={11} />
            ) : (
              index + 1
            )}
          </span>
          <span className={`truncate text-xs font-bold ${step.status === "idle" ? "text-fg-3" : "text-fg"}`}>
            {text(`step.${step.id}`)}
          </span>
          <span className="sr-only">{text(`stepStatus.${step.status}`)}</span>
          {index < steps.length - 1 ? (
            <span aria-hidden className="mx-0.5 h-px min-w-2 flex-1 bg-line" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function LowConfidenceJointList({
  candidate,
}: {
  readonly candidate: PhotoPoseCandidate;
}) {
  const text = usePhotoPoseText();
  const jointText = usePhotoPoseJointText();
  const joints: readonly StudioVrmPhotoPoseJointKey[] =
    listStudioVrmPhotoPoseLowConfidenceJoints(candidate.confidence);
  if (joints.length === 0) return null;
  return (
    <div className="rounded-lg border border-warning/40 bg-warning/10 p-2">
      <p className="flex items-center gap-1 text-xs font-bold text-warning">
        <AlertTriangle size={11} aria-hidden /> {text("lowJoints", { count: joints.length })}
      </p>
      <ul className="mt-1 space-y-0.5">
        {joints.map((joint) => (
          <li key={joint} className="flex items-center justify-between text-xs text-fg-2">
            <span>{jointText(joint)}</span>
            <span className="numeral">{Math.round(candidate.confidence.joints[joint] * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">
        {text("lowJointsHint")}
      </p>
    </div>
  );
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value * 100));
}

const PHOTO_POSE_QUALITY_RANK: Readonly<
  Record<StudioVrmPhotoPoseConfidenceSummary["quality"], number>
> = Object.freeze({ low: 0, medium: 1, high: 2 });

export type StudioVrmPhotoPoseApplyScope = "full" | "upper" | "arms";

const PHOTO_POSE_APPLY_SCOPES: readonly StudioVrmPhotoPoseApplyScope[] = ["full", "upper", "arms"];

function filterPhotoPoseBones(
  bones: BoneEulerMap,
  scope: StudioVrmPhotoPoseApplyScope,
): BoneEulerMap {
  if (scope === "full") return bones;
  const upperPattern = /head|neck|spine|chest|shoulder|arm|hand/i;
  const armPattern = /shoulder|arm|hand/i;
  const pattern = scope === "upper" ? upperPattern : armPattern;
  return Object.fromEntries(
    Object.entries(bones).filter(([bone]) => pattern.test(bone)),
  ) as BoneEulerMap;
}

function doesStudioVrmPhotoPoseConfidenceMeetMinimum(
  confidence: StudioVrmPhotoPoseConfidenceSummary,
  minimumQuality: StudioVrmPhotoPoseConfidenceSummary["quality"],
): boolean {
  return PHOTO_POSE_QUALITY_RANK[confidence.quality] >= PHOTO_POSE_QUALITY_RANK[minimumQuality];
}

function waitForOptionalPhotoHandDetector(
  phase: PromiseLike<Awaited<ReturnType<typeof initPhotoHandLandmarker>>>,
  signal: AbortSignal,
): Promise<Awaited<ReturnType<typeof initPhotoHandLandmarker>> | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (detector: Awaited<ReturnType<typeof initPhotoHandLandmarker>> | null) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeout);
      signal.removeEventListener("abort", handleAbort);
      resolve(detector);
    };
    const handleAbort = () => finish(null);
    const timeout = globalThis.setTimeout(
      () => finish(null),
      STUDIO_VRM_PHOTO_HAND_INIT_BUDGET_MS,
    );
    signal.addEventListener("abort", handleAbort, { once: true });
    if (signal.aborted) {
      finish(null);
      return;
    }
    void Promise.resolve(phase).then(
      (detector) => finish(signal.aborted ? null : detector),
      () => finish(null),
    );
  });
}

function handStatusLabel(
  hands: StudioVrmPhotoHandInferenceResult,
  text: ReturnType<typeof usePhotoPoseText>,
): string {
  if (hands.status === "unavailable") return text("handsUnavailable");
  if (hands.detectedSides.length === 0) return text("handsNone");
  return text("handsDetected", {
    hands: hands.detectedSides.map((side) => text(`hand.${side}`)).join(" · "),
  });
}

function HandSkeleton({ detection }: { readonly detection: StudioVrmPhotoHandDetection }) {
  const tone = detection.side === "left" ? "text-accent" : "text-warning";
  return (
    <g className={tone}>
      {HAND_CONNECTIONS.map(([fromIndex, toIndex]) => {
        const from = detection.normalizedLandmarks[fromIndex];
        const to = detection.normalizedLandmarks[toIndex];
        if (!from || !to) return null;
        return (
          <line
            key={`${detection.side}-${fromIndex}-${toIndex}`}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.15"
            x1={clampPercent(from.x)}
            x2={clampPercent(to.x)}
            y1={clampPercent(from.y)}
            y2={clampPercent(to.y)}
          />
        );
      })}
      {detection.normalizedLandmarks.map((landmark, index) => (
        <circle
          key={`${detection.side}-${index}`}
          cx={clampPercent(landmark.x)}
          cy={clampPercent(landmark.y)}
          fill="currentColor"
          r="1.15"
        />
      ))}
    </g>
  );
}

function SkeletonPreview({
  landmarks,
  hands,
  imageUrl,
}: {
  readonly landmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly hands: StudioVrmPhotoHandInferenceResult;
  readonly imageUrl: string;
}) {
  const text = usePhotoPoseText();
  return (
    <svg
      aria-label={text("skeletonPreview")}
      className="h-32 w-full rounded-lg border border-line bg-[linear-gradient(180deg,oklch(0.22_0.02_250/0.75),oklch(0.12_0.015_250/0.9))]"
      role="img"
      viewBox="0 0 100 100"
    >
      {imageUrl ? (
        <>
          <image href={imageUrl} width="100" height="100" preserveAspectRatio="xMidYMid slice" />
          <rect width="100" height="100" fill="var(--color-reader-canvas)" fillOpacity="0.28" />
        </>
      ) : null}
      {SKELETON_CONNECTIONS.map(([fromIndex, toIndex]) => {
        const from = landmarks[fromIndex];
        const to = landmarks[toIndex];
        if (!from || !to) return null;
        const opacity = Math.max(0.2, Math.min(from.visibility ?? 1, to.visibility ?? 1));
        return (
          <line
            key={`${fromIndex}-${toIndex}`}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
            style={{ opacity }}
            x1={clampPercent(from.x)}
            x2={clampPercent(to.x)}
            y1={clampPercent(from.y)}
            y2={clampPercent(to.y)}
          />
        );
      })}
      {landmarks.map((landmark, index) => {
        if (![11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].includes(index)) return null;
        return (
          <circle
            key={index}
            cx={clampPercent(landmark.x)}
            cy={clampPercent(landmark.y)}
            fill="currentColor"
            r="2.1"
            style={{ opacity: Math.max(0.25, landmark.visibility ?? 1) }}
          />
        );
      })}
      {hands.detections.map((detection) => (
        <HandSkeleton key={detection.side} detection={detection} />
      ))}
    </svg>
  );
}

export function StudioVrmPhotoPoseScanner({
  disabled = false,
  includeHandDetection = true,
  minimumApplyQuality = "low",
  handoff = null,
  onApply,
}: StudioVrmPhotoPoseScannerProps) {
  const text = usePhotoPoseText();
  const inputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const lastScannedFileRef = useRef<File | null>(null);
  const preprocessorRef = useRef<StudioVrmPhotoPosePreprocessor | null>(null);
  const jobRef = useRef<StudioVrmPhotoPosePreprocessJob | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const [rotation, setRotation] = useState<StudioVrmPhotoPoseRotation>(0);
  const [mirrorHorizontal, setMirrorHorizontal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressStage, setProgressStage] = useState<StudioVrmPhotoPoseProgressStage | "inference">("admission");
  const [error, setError] = useState("");
  const [candidate, setCandidate] = useState<PhotoPoseCandidate | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [applyScope, setApplyScope] = useState<StudioVrmPhotoPoseApplyScope>("full");
  const [includeFingerEdits, setIncludeFingerEdits] = useState(true);
  const [applyFailed, setApplyFailed] = useState(false);

  const replacePreviewUrl = (file: File | null) => {
    if (previewUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    // Preview hrefs come only from the browser's blob URL registry, never file
    // names, imported text or HTML. Keep this provenance when changing previews.
    const next = file && typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(file)
      : "";
    previewUrlRef.current = next || null;
    setPreviewUrl(next);
  };

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      scanAbortRef.current?.abort();
      scanAbortRef.current = null;
      jobRef.current?.cancel();
      jobRef.current = null;
      preprocessorRef.current?.dispose();
      preprocessorRef.current = null;
      if (previewUrlRef.current && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = null;
      disposePhotoHandLandmarker();
      disposePhotoPoseLandmarker();
    };
  }, []);

  // 넘겨받은 사진을 스캔한다. 스캔 함수는 매 렌더 새로 만들어지므로 ref로 최신본만 들고 있고,
  // 실제 트리거는 토큰이다 — 같은 File을 다시 넘기려면 토큰을 올리면 되고, 리렌더만으로는
  // 사용자가 이미 본 결과를 지우고 다시 읽는 일이 없다.
  const scanRef = useRef<(file: File) => void>(() => {});
  useEffect(() => {
    scanRef.current = (file: File) => {
      void scanPhotoFile(file);
    };
  });

  const handledHandoffRef = useRef<number | null>(null);
  useEffect(() => {
    if (!handoff || disabled) return;
    if (handledHandoffRef.current === handoff.token) return;
    handledHandoffRef.current = handoff.token;
    scanRef.current(handoff.file);
  }, [handoff, disabled]);

  function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void scanPhotoFile(file);
  }

  async function scanPhotoFile(file: File) {
    if (disabled) return;

    lastScannedFileRef.current = file;
    replacePreviewUrl(file);
    setBusy(true);
    setCandidate(null);
    setIncludeFingerEdits(true);
    setApplyFailed(false);
    setError("");
    setProgress(0);
    setProgressStage("admission");
    scanAbortRef.current?.abort();
    const scanController = new AbortController();
    scanAbortRef.current = scanController;
    let timedOut = false;
    const timeout = globalThis.setTimeout(() => {
      timedOut = true;
      scanController.abort();
    }, STUDIO_VRM_PHOTO_POSE_SCAN_TIMEOUT_MS);
    let bitmap: ImageBitmap | null = null;
    let generationId: number;
    try {
      const preprocessor = preprocessorRef.current ?? new StudioVrmPhotoPosePreprocessor();
      preprocessorRef.current = preprocessor;
      const job = preprocessor.start(
        file,
        { exifMode: "apply", rotation, mirrorHorizontal },
        {
          signal: scanController.signal,
          onProgress: (next) => {
            if (
              !aliveRef.current ||
              scanController.signal.aborted ||
              scanAbortRef.current !== scanController ||
              next.generationId !== preprocessor.currentGenerationId
            ) return;
            setProgress(next.progress);
            setProgressStage(next.stage);
          },
        },
      );
      jobRef.current = job;
      generationId = job.generationId;
      const preprocessed = await job.result;
      bitmap = preprocessed.bitmap;
      if (
        !aliveRef.current ||
        scanController.signal.aborted ||
        scanAbortRef.current !== scanController ||
        generationId !== preprocessor.currentGenerationId
      ) {
        throw new StudioVrmPhotoPoseError("stale-generation");
      }

      setProgress(0.94);
      setProgressStage("inference");
      const handPhase = includeHandDetection
        ? waitForOptionalPhotoHandDetector(
            initPhotoHandLandmarker(),
            scanController.signal,
          )
        : Promise.resolve(null);
      const landmarker = await waitForStudioVrmPhotoPosePhase(
        initPhotoPoseLandmarker(),
        scanController.signal,
      );
      const handDetector = await handPhase;
      if (scanController.signal.aborted) throw new StudioVrmPhotoPoseError("aborted");
      if (
        !aliveRef.current ||
        scanAbortRef.current !== scanController ||
        generationId !== preprocessor.currentGenerationId
      ) {
        throw new StudioVrmPhotoPoseError("stale-generation");
      }
      await waitForStudioVrmPhotoPosePhase(
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
        scanController.signal,
      );
      // Ownership of the transferred bitmap moves into the inference boundary, which closes it in
      // every success/error path after copying numeric landmarks.
      bitmap = null;
      const scan = inferStudioVrmPhotoPoseFromImage(preprocessed, landmarker, {
        expectedGenerationId: generationId,
        isGenerationCurrent: (candidateGenerationId) =>
          aliveRef.current &&
          scanAbortRef.current === scanController &&
          candidateGenerationId === preprocessor.currentGenerationId,
        signal: scanController.signal,
        mirrorPose: false,
        minimumVisibility: 0.35,
        handDetector,
        minimumHandednessConfidence: 0.5,
      });
      const inference = scan.inference;
      if (
        !aliveRef.current ||
        scanController.signal.aborted ||
        scanAbortRef.current !== scanController ||
        generationId !== preprocessor.currentGenerationId
      ) {
        throw new StudioVrmPhotoPoseError("stale-generation");
      }
      setCandidate({
        sourceName: file.name,
        bones: inference.bones,
        landmarks: inference.normalizedLandmarks,
        worldLandmarks: inference.worldLandmarks,
        confidence: inference.confidence,
        hands: scan.hands,
      });
      setProgress(1);
    } catch (caughtError: unknown) {
      if (!aliveRef.current) return;
      const displayedError = timedOut
        ? new StudioVrmPhotoPoseError("timeout")
        : caughtError;
      setError(displayedError instanceof StudioVrmPhotoPoseError ? photoPoseErrorNow(displayedError.code) : displayedError instanceof Error ? displayedError.message : frozenStatus5Text("studio.frozenStatus5.photoPose.recognizeFailed", "사진 포즈를 인식하지 못했어요."));
    } finally {
      globalThis.clearTimeout(timeout);
      bitmap?.close();
      if (aliveRef.current && scanAbortRef.current === scanController) {
        setBusy(false);
        jobRef.current = null;
        scanAbortRef.current = null;
      }
    }
  }

  function cancelScan() {
    scanAbortRef.current?.abort();
    jobRef.current?.cancel();
  }

  const candidateMeetsMinimum = candidate
    ? doesStudioVrmPhotoPoseConfidenceMeetMinimum(candidate.confidence, minimumApplyQuality)
    : true;

  const steps: readonly StudioVrmPhotoPoseStep[] = [
    { id: "upload", status: previewUrl ? "done" : "idle" },
    {
      id: "inference",
      status: busy ? "active" : candidate ? "done" : error ? "error" : "idle",
    },
    {
      id: "review",
      status: applyFailed ? "error" : candidate ? "active" : "idle",
    },
  ];

  function retryScan() {
    const file = lastScannedFileRef.current;
    if (!file || busy) return;
    void scanPhotoFile(file);
  }

  function handleApply() {
    if (disabled || !candidate || !candidateMeetsMinimum) return;
    const applied = onApply({
      sourceName: candidate.sourceName,
      bones: filterPhotoPoseBones(candidate.bones, applyScope),
      applyScope,
      landmarks: candidate.landmarks,
      worldLandmarks: candidate.worldLandmarks,
      confidence: candidate.confidence,
      fingerEdits: includeHandDetection && includeFingerEdits
        ? candidate.hands.fingerEdits
        : {},
      detectedHandSides: includeHandDetection && includeFingerEdits
        ? candidate.hands.detectedSides
        : [],
      handDetections: includeHandDetection ? candidate.hands.detections : [],
    });
    setApplyFailed(!applied);
    if (applied) setCandidate(null);
    if (applied) replacePreviewUrl(null);
  }

  return (
    <section className="mb-3 rounded-xl border border-line bg-card/45 p-3" aria-label={text("scanner")}>
      <PhotoPoseStepIndicator steps={steps} />
      <input
        ref={inputRef}
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        className="sr-only"
        disabled={disabled || busy}
        onChange={handlePhotoSelected}
        type="file"
      />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <ImageUp size={13} className="text-accent" aria-hidden /> {text("title")}
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {text(includeHandDetection ? "introBodyAndHands" : "introBody")}
          </p>
        </div>
        {busy ? (
          <button
            type="button"
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line px-3 py-1 text-xs font-bold text-fg-2 hover:bg-raised"
            onClick={cancelScan}
          >
            <X size={11} aria-hidden /> {text("cancel")}
          </button>
        ) : (
          <button
            type="button"
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-accent/50 bg-accent-soft px-3 py-1 text-xs font-bold text-accent hover:bg-accent-soft/80 disabled:opacity-45"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <ImageUp size={11} aria-hidden /> {text("choosePhoto")}
          </button>
        )}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-fg-2">
          <span className="mb-1 flex items-center gap-1"><RotateCcw size={10} aria-hidden /> {text("rotation")}</span>
          <select
            aria-label={text("photoRotation")}
            className="h-11 w-full rounded-md border border-line bg-panel px-2 text-xs text-fg"
            disabled={busy || disabled}
            value={rotation}
            onChange={(event) => setRotation(Number(event.target.value) as StudioVrmPhotoPoseRotation)}
          >
            <option value={0}>{text("rotationAuto")}</option>
            <option value={90}>{text("rotationRight")}</option>
            <option value={180}>180°</option>
            <option value={270}>{text("rotationLeft")}</option>
          </select>
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line bg-panel px-2 py-1.5 text-xs font-semibold text-fg-2">
          <input
            type="checkbox"
            checked={mirrorHorizontal}
            disabled={busy || disabled}
            onChange={(event) => setMirrorHorizontal(event.target.checked)}
            className="size-3.5 accent-accent"
          />
          <span className="inline-flex items-center gap-1"><FlipHorizontal2 size={10} aria-hidden /> {text("mirror")}</span>
        </label>
      </div>

      {busy ? (
        <div className="mt-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between text-xs text-fg-3">
            <span className="inline-flex items-center gap-1"><Loader2 size={11} className="animate-spin motion-reduce:animate-none" aria-hidden /> {text(`progress.${progressStage}`)}</span>
            <span className="numeral">{Math.round(progress * 100)}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="mt-2">
          <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft p-2 text-xs text-danger">{error}</p>
          {lastScannedFileRef.current && !busy ? (
            <button
              type="button"
              className="mt-1.5 inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 py-1 text-xs font-bold text-fg-2 hover:bg-raised"
              onClick={retryScan}
            >
              <RotateCcw size={11} aria-hidden /> {text("retry")}
            </button>
          ) : null}
        </div>
      ) : null}

      {candidate ? (
        <div className="mt-3 grid gap-2">
          <SkeletonPreview landmarks={candidate.landmarks} hands={candidate.hands} imageUrl={previewUrl} />
          <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
            <span className="min-w-0 truncate" title={candidate.sourceName}>{candidate.sourceName}</span>
            <span className="shrink-0 font-bold">
              {text(`confidence.${candidate.confidence.quality}`, { percent: Math.round(candidate.confidence.overall * 100) })}
            </span>
          </div>
          {candidate.confidence.lowConfidenceGroups.length > 0 ? (
            <p className="text-xs leading-relaxed text-warning">
              {text("checkGroups", { groups: candidate.confidence.lowConfidenceGroups.map((group) => text(`group.${group}`)).join(", ") })}
            </p>
          ) : null}
          <LowConfidenceJointList candidate={candidate} />
          {!candidateMeetsMinimum ? (
            <p role="alert" className="text-xs leading-relaxed text-danger">
              {text("belowMinimum")}
            </p>
          ) : null}
          {includeHandDetection ? (
            <p className="text-xs font-semibold text-fg-2" aria-live="polite">
              {handStatusLabel(candidate.hands, text)}
            </p>
          ) : null}
          {includeHandDetection ? candidate.hands.warnings.map((warning) => (
            <p key={warning} className="text-xs leading-relaxed text-warning">
              {text(`handWarning.${warning}`)}
            </p>
          )) : null}
          {includeHandDetection && candidate.hands.detectedSides.length > 0 ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={includeFingerEdits}
                onChange={(event) => setIncludeFingerEdits(event.target.checked)}
                className="size-4 accent-accent"
              />
              {text("includeFingers")}
            </label>
          ) : null}
          <fieldset className="rounded-lg border border-line bg-panel/60 p-2">
            <legend className="px-1 text-xs font-bold text-fg-2">{text("applyScope")}</legend>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label={text("photoApplyScope")}>
              {PHOTO_POSE_APPLY_SCOPES.map((scope) => (
                <button
                  key={scope}
                  type="button"
                  role="radio"
                  aria-checked={applyScope === scope}
                  tabIndex={applyScope === scope ? 0 : -1}
                  disabled={busy || disabled}
                  title={text(`scopeHint.${scope}`)}
                  className={`min-h-11 rounded-lg border px-1 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    applyScope === scope
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg"
                  }`}
                  onKeyDown={(event) => {
                    if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
                    const index = PHOTO_POSE_APPLY_SCOPES.indexOf(scope);
                    const count = PHOTO_POSE_APPLY_SCOPES.length;
                    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? count - 1
                      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + count - 1) % count
                      : event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % count : -1;
                    const next = PHOTO_POSE_APPLY_SCOPES[nextIndex];
                    if (!next) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setApplyScope(next);
                    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[nextIndex]?.focus();
                  }}
                  onClick={() => setApplyScope(scope)}
                >
                  {text(`scope.${scope}`)}
                </button>
              ))}
            </div>
          </fieldset>
          {applyFailed ? (
            <p role="alert" className="text-xs leading-relaxed text-danger">{frozenStatus5Text("studio.frozenStatus5.photoPose.applyFailed", "포즈를 캐릭터에 적용하지 못했어요. 다시 시도해 주세요.")}</p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="min-h-11 rounded-lg border border-line bg-card px-2 py-1.5 text-xs font-bold text-fg-2 hover:bg-raised"
              onClick={() => {
                setCandidate(null);
                replacePreviewUrl(null);
              }}
            >
              {text("chooseAgain")}
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-accent/60 bg-accent px-2 py-1.5 text-xs font-bold text-on-accent hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-45"
              disabled={disabled || !candidateMeetsMinimum}
              onClick={handleApply}
            >
              <Check size={11} aria-hidden /> {text("apply")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
