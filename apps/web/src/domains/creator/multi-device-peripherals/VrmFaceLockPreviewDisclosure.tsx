/**
 * VRM ARKit 표정 스냅 · 한국어 바이젬 립싱크 · 페이스락 비율 앵커 점진적 공개(`<details>`) 패널.
 */

import { useEffect, useId, useMemo, useState, type ReactElement } from "react";

import {
  ARKIT_SAMPLE_EMOTION_PRESETS,
  COMIC_EMOTION_LABELS_KO,
  createFaceLockBlueprint,
  dampGazeTargetVector,
  evaluateFaceLockProportionDrift,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
  type ComicEmotionArchetypeId,
  type KoreanVisemeShape,
} from "./vrm-lipsync-and-face-lock";

const VISEME_LABELS_KO: Readonly<Record<KoreanVisemeShape, string>> = Object.freeze({
  closed: "다묾",
  aa: "아",
  ih: "이",
  ee: "에",
  oh: "오",
  ou: "우",
});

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

export function VrmFaceLockPreviewDisclosure({
  forceOpen = false,
}: {
  readonly forceOpen?: boolean;
} = {}): ReactElement {
  const uid = useId();
  const [disclosureOpen, setDisclosureOpen] = useState(forceOpen);
  useEffect(() => {
    if (forceOpen) setDisclosureOpen(true);
  }, [forceOpen]);
  const [selectedEmotionPreset, setSelectedEmotionPreset] = useState<ComicEmotionArchetypeId>("surprise");
  const [dialogueLine, setDialogueLine] = useState("잠깐! 거기 멈춰 봐!");
  const [selectedVisemeIdx, setSelectedVisemeIdx] = useState(0);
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

  const activeFrame = lipsyncTimeline.frames[Math.min(selectedVisemeIdx, Math.max(0, lipsyncTimeline.frames.length - 1))] ?? null;
  const activeViseme = activeFrame?.viseme ?? "closed";
  const gazeOffsetX = Math.max(-4.5, Math.min(4.5, dampedGaze.yaw * 7));
  const gazeOffsetY = Math.max(-3.5, Math.min(3.5, -dampedGaze.pitch * 6));
  const jawHalfWidth = Math.round(32 * jawDriftMultiplier);
  const proportionStrokeClass = faceLockReport.status === "safe"
    ? "stroke-good"
    : faceLockReport.status === "caution"
      ? "stroke-warn"
      : "stroke-bad";

  return (
    <details
      open={disclosureOpen}
      onToggle={(event) => setDisclosureOpen(event.currentTarget.open)}
      className={`rounded-2xl border bg-card p-5 shadow-sm ${
        forceOpen ? "border-accent" : "border-line"
      }`}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [word-break:keep-all]">
        <span>표정 프리셋 · 대사 입모양 · 작화 비율 미리보기</span>
        <span className="rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2">
          표정 8종 · 편차 {faceLockReport.maxDriftPercent}%
        </span>
      </summary>

      <div className="mt-4 grid gap-4 lg:grid-cols-[200px_1fr]">
        <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-panel p-3 text-center">
          <svg
            role="img"
            aria-label={`${vrmSnapResult.labelKo} 표정 · ${activeViseme} 입모양 미리보기`}
            data-testid="vrm-facelock-live-svg"
            viewBox="0 0 180 180"
            className="size-36 shrink-0"
          >
            <rect x="4" y="4" width="172" height="172" rx="22" className="fill-card stroke-line" strokeWidth="1.5" />
            <line x1={90 - jawHalfWidth - 10} y1="84" x2={90 + jawHalfWidth + 10} y2="84" strokeDasharray="3 3" className={`${proportionStrokeClass} opacity-60`} strokeWidth="1.2" />
            <path
              d={`M ${90 - 40} 68 Q ${90 - 42} 36 90 36 Q ${90 + 42} 36 ${90 + 40} 68 Q ${90 + jawHalfWidth + 4} 118 90 144 Q ${90 - jawHalfWidth - 4} 118 ${90 - 40} 68 Z`}
              className="fill-panel stroke-fg"
              strokeWidth="2.2"
            />
            {selectedEmotionPreset === "flustered" ? (
              <>
                <ellipse cx="62" cy="100" rx="9" ry="4.5" className="fill-accent-soft opacity-80" />
                <ellipse cx="118" cy="100" rx="9" ry="4.5" className="fill-accent-soft opacity-80" />
              </>
            ) : null}
            <path
              d={selectedEmotionPreset === "anger" ? "M 55 72 L 77 77" : selectedEmotionPreset === "sadness" ? "M 55 77 Q 66 73 77 70" : selectedEmotionPreset === "surprise" ? "M 55 68 Q 66 61 77 68" : "M 55 72 Q 66 68 77 72"}
              fill="none"
              className="stroke-fg"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d={selectedEmotionPreset === "anger" ? "M 103 77 L 125 72" : selectedEmotionPreset === "sadness" ? "M 103 70 Q 114 73 125 77" : selectedEmotionPreset === "surprise" ? "M 103 68 Q 114 61 125 68" : "M 103 72 Q 114 68 125 72"}
              fill="none"
              className="stroke-fg"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <ellipse cx="66" cy="88" rx="9" ry={selectedEmotionPreset === "surprise" ? 10 : selectedEmotionPreset === "smile" ? 5 : 7.5} className="fill-card stroke-fg" strokeWidth="2" />
            <circle cx={66 + gazeOffsetX} cy={88 + gazeOffsetY} r={selectedEmotionPreset === "surprise" ? 4.2 : 5} className="fill-fg" />
            {selectedEmotionPreset === "wink" ? (
              <path d="M 105 88 Q 114 82 123 88" fill="none" className="stroke-fg" strokeWidth="2.5" strokeLinecap="round" />
            ) : (
              <>
                <ellipse cx="114" cy="88" rx="9" ry={selectedEmotionPreset === "surprise" ? 10 : selectedEmotionPreset === "smile" ? 5 : 7.5} className="fill-card stroke-fg" strokeWidth="2" />
                <circle cx={114 + gazeOffsetX} cy={88 + gazeOffsetY} r={selectedEmotionPreset === "surprise" ? 4.2 : 5} className="fill-fg" />
              </>
            )}
            <path d="M 90 95 L 88 106 L 92 107" fill="none" className="stroke-fg-3" strokeWidth="1.6" strokeLinecap="round" />
            {activeViseme === "aa" ? (
              <ellipse cx="90" cy="122" rx="10" ry="8" className="fill-fg stroke-fg" />
            ) : activeViseme === "oh" || activeViseme === "ou" ? (
              <ellipse cx="90" cy="122" rx="6.5" ry="7.5" className="fill-fg stroke-fg" />
            ) : activeViseme === "ih" || activeViseme === "ee" ? (
              <rect x="78" y="118" width="24" height="7" rx="3.5" className="fill-card stroke-fg" strokeWidth="2" />
            ) : selectedEmotionPreset === "smile" ? (
              <path d="M 79 119 Q 90 127 101 119" fill="none" className="stroke-fg" strokeWidth="2.4" strokeLinecap="round" />
            ) : (
              <line x1="80" y1="121" x2="100" y2="121" className="stroke-fg" strokeWidth="2.4" strokeLinecap="round" />
            )}
            <path d={`M ${90 - jawHalfWidth} 112 L ${90 - jawHalfWidth} 126 M ${90 + jawHalfWidth} 112 L ${90 + jawHalfWidth} 126`} className={proportionStrokeClass} strokeWidth="2" strokeLinecap="round" />
          </svg>
          <p className="mt-2 text-xs font-semibold text-fg">{vrmSnapResult.labelKo}</p>
          <p className="text-xs text-fg-3">입모양 · {VISEME_LABELS_KO[activeViseme]} ({activeFrame?.char ?? "-"})</p>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
            <h3 className="text-xs font-bold text-fg">표정 프리셋</h3>
            <div className="flex flex-wrap gap-1.5">
              {VRM_EMOTION_IDS.map((emotionId) => (
                <button key={emotionId} type="button" className={selectedEmotionPreset === emotionId ? BTN_ACTIVE : BTN_IDLE} onClick={() => setSelectedEmotionPreset(emotionId)}>
                  {COMIC_EMOTION_LABELS_KO[emotionId]}
                </button>
              ))}
            </div>
            <p className="text-xs tabular-nums text-fg-2 [word-break:keep-all]">
              스냅 결과: <strong className="text-fg">{vrmSnapResult.labelKo}</strong> (일치도 {Math.round(vrmSnapResult.confidence * 100)}%) · 시선 자연스럽게 따라가기({dampedGaze.yaw}, {dampedGaze.pitch})
            </p>
          </div>

          <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
            <label htmlFor={`${uid}-dialogue-input`} className="block text-xs font-bold text-fg">
              대사 입모양 미리보기
            </label>
            <input
              id={`${uid}-dialogue-input`}
              type="text"
              value={dialogueLine}
              onChange={(event) => {
                setDialogueLine(event.target.value);
                setSelectedVisemeIdx(0);
              }}
              className={`min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg ${FOCUS_RING}`}
            />
            <div className="flex flex-wrap gap-1.5">
              {lipsyncTimeline.frames.slice(0, 12).map((frame, index) => (
                <button
                  key={`${frame.startMs}-${index}`}
                  type="button"
                  aria-pressed={index === selectedVisemeIdx}
                  onClick={() => setSelectedVisemeIdx(index)}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums ${FOCUS_RING} ${
                    index === selectedVisemeIdx
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  }`}
                >
                  {frame.char} · {VISEME_LABELS_KO[frame.viseme]}
                </button>
              ))}
            </div>
            <p className="text-xs tabular-nums text-fg-3">
              총 {lipsyncTimeline.frames.length}개 입모양 키프레임 · {lipsyncTimeline.totalDurationMs} ms
            </p>
          </div>

          <div className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
            <label htmlFor={`${uid}-jaw-drift`} className="flex items-center justify-between text-xs font-bold text-fg">
              <span>작화 비율 유지 점검 ({faceLockReport.characterName})</span>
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
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {faceLockReport.correctionHintKo}
            </p>
          </div>
        </div>
      </div>
    </details>
  );
}
