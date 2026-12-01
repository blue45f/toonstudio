/**
 * VRM ARKit 표정 스냅 · 한국어 바이젬 립싱크 · 페이스락 비율 앵커 점진적 공개(`<details>`) 패널.
 */

import { useId, useMemo, useState, type ReactElement } from "react";

import {
  ARKIT_SAMPLE_EMOTION_PRESETS,
  COMIC_EMOTION_LABELS_KO,
  createFaceLockBlueprint,
  dampGazeTargetVector,
  evaluateFaceLockProportionDrift,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
  type ComicEmotionArchetypeId,
} from "./vrm-lipsync-and-face-lock";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent text-on-accent`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;

const DEFAULT_FACE_LOCK_BLUEPRINT = createFaceLockBlueprint({
  characterId: "char-hana",
  characterName: "주인공 하나",
  canonicalEpisodeNumber: 1,
  ratios: {
    eyeLineRatio: 0.48,
    noseBridgeRatio: 0.24,
    jawWidthRatio: 0.62,
    earHeightRatio: 0.22,
  },
});

const VRM_EMOTION_IDS: readonly ComicEmotionArchetypeId[] = Object.freeze([
  "surprise",
  "anger",
  "smile",
  "determination",
  "sadness",
  "flustered",
  "neutral",
  "wink",
]);

export function VrmFaceLockPreviewDisclosure(): ReactElement {
  const uid = useId();
  const [selectedEmotionPreset, setSelectedEmotionPreset] = useState<ComicEmotionArchetypeId>("surprise");
  const [dialogueLine, setDialogueLine] = useState("잠깐! 거기 멈춰 봐!");
  const [jawDriftMultiplier, setJawDriftMultiplier] = useState(1.03);

  const vrmSnapResult = useMemo(
    () => snapArkitBlendshapesToEmotion(ARKIT_SAMPLE_EMOTION_PRESETS[selectedEmotionPreset]),
    [selectedEmotionPreset],
  );
  const dampedGaze = useMemo(
    () =>
      dampGazeTargetVector(
        { yaw: 0, pitch: 0, depthMeters: 1.5 },
        {
          yaw: selectedEmotionPreset === "flustered" ? 0.65 : selectedEmotionPreset === "wink" ? -0.3 : 0.15,
          pitch: selectedEmotionPreset === "surprise" ? 0.28 : 0.05,
          depthMeters: 1.2,
        },
        0.08,
      ),
    [selectedEmotionPreset],
  );
  const lipsyncTimeline = useMemo(
    () => synthesizeKoreanDialogueVisemes(dialogueLine, 130),
    [dialogueLine],
  );
  const faceLockReport = useMemo(
    () =>
      evaluateFaceLockProportionDrift(
        DEFAULT_FACE_LOCK_BLUEPRINT,
        {
          ...DEFAULT_FACE_LOCK_BLUEPRINT.ratios,
          jawWidthRatio: DEFAULT_FACE_LOCK_BLUEPRINT.ratios.jawWidthRatio * jawDriftMultiplier,
        },
        24,
      ),
    [jawDriftMultiplier],
  );

  return (
    <details className="rounded-2xl border border-line bg-card p-5 shadow-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [word-break:keep-all]">
        <span>VRM 표정 스냅 · 한국어 립싱크 · 페이스락 비율 앵커 미리보기</span>
        <span className="rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2">
          표정 8종 · 편차 {faceLockReport.maxDriftPercent}%
        </span>
      </summary>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
          <h3 className="text-xs font-bold text-fg">ARKit 52-블렌드셰이프 표정 스냅</h3>
          <div className="flex flex-wrap gap-1.5">
            {VRM_EMOTION_IDS.map((emotionId) => (
              <button
                key={emotionId}
                type="button"
                className={selectedEmotionPreset === emotionId ? BTN_ACTIVE : BTN_IDLE}
                onClick={() => setSelectedEmotionPreset(emotionId)}
              >
                {COMIC_EMOTION_LABELS_KO[emotionId]}
              </button>
            ))}
          </div>
          <p className="text-xs tabular-nums text-fg-2 [word-break:keep-all]">
            스냅 결과: <strong className="text-fg">{vrmSnapResult.labelKo}</strong> (신뢰도 {Math.round(vrmSnapResult.confidence * 100)}%) ·
            감쇠 시선({dampedGaze.yaw}, {dampedGaze.pitch})
          </p>
        </div>

        <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
          <label htmlFor={`${uid}-dialogue-input`} className="block text-xs font-bold text-fg">
            한국어 말풍선 바이젬 립싱크
          </label>
          <input
            id={`${uid}-dialogue-input`}
            type="text"
            value={dialogueLine}
            onChange={(event) => setDialogueLine(event.target.value)}
            className={`min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg ${FOCUS_RING}`}
          />
          <div className="flex flex-wrap gap-1.5">
            {lipsyncTimeline.frames.slice(0, 12).map((frame, index) => (
              <span
                key={`${frame.startMs}-${index}`}
                className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] font-medium tabular-nums text-fg-2"
              >
                {frame.char} · {frame.viseme}
              </span>
            ))}
          </div>
          <p className="text-[11px] tabular-nums text-fg-3">
            총 {lipsyncTimeline.frames.length}개 입모양 키프레임 · {lipsyncTimeline.totalDurationMs} ms
          </p>
        </div>

        <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
          <label htmlFor={`${uid}-jaw-drift`} className="flex items-center justify-between text-xs font-bold text-fg">
            <span>페이스락 작화 비율 앵커 ({faceLockReport.characterName})</span>
            <span className="tabular-nums text-fg-2">{faceLockReport.maxDriftPercent}%</span>
          </label>
          <input
            id={`${uid}-jaw-drift`}
            type="range"
            min={0.85}
            max={1.15}
            step={0.01}
            value={jawDriftMultiplier}
            onChange={(event) => setJawDriftMultiplier(Number(event.target.value))}
            className="min-h-11 w-full cursor-pointer accent-accent"
          />
          <p
            className={`rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums [word-break:keep-all] ${
              faceLockReport.status === "safe"
                ? "border-good bg-good-soft text-good"
                : faceLockReport.status === "caution"
                  ? "border-line bg-warning-soft text-warn"
                  : "border-bad bg-bad-soft text-bad"
            }`}
          >
            {faceLockReport.summaryKo}
          </p>
          <p className="text-[11px] leading-relaxed text-fg-2 [word-break:keep-all]">
            {faceLockReport.correctionHintKo}
          </p>
        </div>
      </div>
    </details>
  );
}
