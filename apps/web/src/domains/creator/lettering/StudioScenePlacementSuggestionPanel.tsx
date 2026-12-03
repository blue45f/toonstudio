/**
 * 씬 배치 제안 패널 — 컷 안 여백(과 호스트가 넘긴 인물 바운즈)을 읽어
 * 말풍선·효과음의 배치 후보를 제안하고, 골라서 미리본 뒤 한 번에 적용/취소한다.
 *
 * 판정·채점은 순수 모듈(studio-scene-placement-suggestion)이 하고, 이
 * 패널은 선택 상태와 미리보기/적용/취소만 담당한다. 실제 요소 이동은
 * 호스트가 onApply로 받은 패치를 자기 커밋 경로에 얹는다(applyScene-
 * PlacementPatches 헬퍼 제공). 취소는 패치를 버리는 것이라 문서에
 * 아무 흔적도 남지 않는다.
 *
 * 상태: 후보가 없는 요청은 그 사실을 알리고 적용 대상에서 제외한다 —
 * 없는 후보를 지어내지 않는다. 감정 매처와 지정 감정이 어긋난 요청은
 * 그 사실을 경고로 드러낸다.
 *
 * 문구: 근거·감정·형상·꼬리 방향·경고는 코드로 받아 studio-scene-placement-i18n의
 * ko/en 키로 번역한다(내부 코드 "rage-shout" 같은 값을 화면에 그대로 내지 않는다).
 */

import { useMemo, useState } from "react";
import { useT } from "@/shared/lib/i18n";

import "../studio-brush-canvas-status-i18n";
import "./studio-scene-placement-i18n";

import type { BubbleShapePreset, SpeechEmotionKind } from "../ai/studio-ai-emotion-bubble-matcher";
import type { BubbleTailDirection } from "./studio-bubble-path";
import {
  buildScenePlacementPatch,
  suggestScenePlacements,
  type ScenePlacementPatch,
  type ScenePlacementReasonCode,
  type ScenePlacementRequest,
  type ScenePlacementScene,
  type ScenePlacementWarning,
} from "./studio-scene-placement-suggestion";

type Translate = ReturnType<typeof useT>;
type LabelEntry = readonly [key: string, fallback: string];

const REASON_LABELS: Record<ScenePlacementReasonCode, LabelEntry> = {
  "near-speaker": ["studio.scenePlacement.reason.nearSpeaker", "화자 가까이"],
  "above-speaker": ["studio.scenePlacement.reason.aboveSpeaker", "화자 위쪽"],
  "clear-of-figures": ["studio.scenePlacement.reason.clearOfFigures", "캐릭터를 가리지 않음"],
  "clear-of-elements": ["studio.scenePlacement.reason.clearOfElements", "다른 요소와 겹치지 않음"],
  "face-overlap": ["studio.scenePlacement.reason.faceOverlap", "얼굴과 겹침"],
  "figure-overlap": ["studio.scenePlacement.reason.figureOverlap", "캐릭터와 겹침"],
  "occupied-overlap": ["studio.scenePlacement.reason.occupiedOverlap", "다른 요소와 겹침"],
  "obstacle-overlap": ["studio.scenePlacement.reason.obstacleOverlap", "배경 요소와 겹침"],
  "wide-clearance": ["studio.scenePlacement.reason.wideClearance", "주변 여유 넉넉"],
  "emotion-room": ["studio.scenePlacement.reason.emotionRoom", "외침 형상에 맞는 여유"],
  "emotion-cramped": ["studio.scenePlacement.reason.emotionCramped", "외침 형상엔 좁음"],
  "near-action": ["studio.scenePlacement.reason.nearAction", "소리 나는 곳 가까이"],
  "panel-edge": ["studio.scenePlacement.reason.panelEdge", "패널 가장자리"],
  "stable-position": ["studio.scenePlacement.reason.stablePosition", "지금 자리와 가까움"],
  "tail-clamped": ["studio.scenePlacement.reason.tailClamped", "꼬리가 최대 길이에 닿음"],
};

const TAIL_LABELS: Record<BubbleTailDirection, LabelEntry> = {
  bottom: ["studio.scenePlacement.tail.bottom", "아래"],
  top: ["studio.scenePlacement.tail.top", "위"],
  left: ["studio.scenePlacement.tail.left", "왼쪽"],
  right: ["studio.scenePlacement.tail.right", "오른쪽"],
};

const EMOTION_LABELS: Record<SpeechEmotionKind, LabelEntry> = {
  "rage-shout": ["studio.scenePlacement.emotionKind.rageShout", "분노·외침"],
  "shock-gasp": ["studio.scenePlacement.emotionKind.shockGasp", "놀람"],
  "whisper-secret": ["studio.scenePlacement.emotionKind.whisperSecret", "속삭임"],
  "thought-monologue": ["studio.scenePlacement.emotionKind.thoughtMonologue", "속마음"],
  "romance-blush": ["studio.scenePlacement.emotionKind.romanceBlush", "설렘"],
  "neutral-calm": ["studio.scenePlacement.emotionKind.neutralCalm", "평온"],
};

const SHAPE_LABELS: Record<BubbleShapePreset, LabelEntry> = {
  "shout-spiky": ["studio.scenePlacement.shape.shoutSpiky", "가시 외침"],
  "wobbly-distress": ["studio.scenePlacement.shape.wobblyDistress", "떨리는 테두리"],
  "whisper-dashed": ["studio.scenePlacement.shape.whisperDashed", "점선"],
  "cloud-thought": ["studio.scenePlacement.shape.cloudThought", "생각 구름"],
  "soft-blush": ["studio.scenePlacement.shape.softBlush", "부드러운 테두리"],
  "standard-oval": ["studio.scenePlacement.shape.standardOval", "기본 타원"],
};

const label = (t: Translate, [key, fallback]: LabelEntry) => t(key, fallback);

/** 경고 코드를 화면 문구로. "no-fit"은 후보가 없을 때의 안내 문구가 대신 알린다. */
function warningText(t: Translate, warning: ScenePlacementWarning): string | null {
  switch (warning.code) {
    case "speaker-not-found":
      return t("studio.scenePlacement.warning.speakerNotFound", { id: warning.id }, "화자({id})를 컷에서 찾지 못해 여백만 보고 골랐어요. 화자가 맞는지 확인해 주세요.");
    case "anchor-not-found":
      return t("studio.scenePlacement.warning.anchorNotFound", { id: warning.id }, "효과음 대상({id})을 컷에서 찾지 못해 여백만 보고 골랐어요. 대상이 맞는지 확인해 주세요.");
    case "emotion-mismatch": {
      const requested = label(t, EMOTION_LABELS[warning.requested]);
      const detected = label(t, EMOTION_LABELS[warning.detected]);
      return t("studio.scenePlacement.warning.emotionMismatch", { requested, detected }, "지정한 감정({requested})과 대사에서 읽은 감정({detected})이 달라요. 맞는 쪽을 골라 주세요.");
    }
    case "shape-mismatch": {
      const requested = label(t, SHAPE_LABELS[warning.requested]);
      const recommended = label(t, SHAPE_LABELS[warning.recommended]);
      return t("studio.scenePlacement.warning.shapeMismatch", { requested, recommended }, "지정한 형상({requested})과 추천 형상({recommended})이 달라요. 맞는 쪽을 골라 주세요.");
    }
    case "no-fit":
      return null;
  }
}

export interface StudioScenePlacementSuggestionPanelProps {
  readonly scene: ScenePlacementScene;
  readonly requests: readonly ScenePlacementRequest[];
  /** 선택한 패치 일괄 적용 (호스트 커밋 경로로 연결). */
  readonly onApply: (patches: readonly ScenePlacementPatch[]) => void;
  /** 취소 — 미리보기·선택을 버릴 때. 문서에는 아무것도 적용되지 않는다. */
  readonly onCancel?: () => void;
}

export function StudioScenePlacementSuggestionPanel(
  props: StudioScenePlacementSuggestionPanelProps,
) {
  const t = useT();
  const suggestions = useMemo(
    () => suggestScenePlacements(props.requests, props.scene),
    [props.requests, props.scene],
  );
  const [selections, setSelections] = useState<Readonly<Record<string, number>>>({});
  const [previewing, setPreviewing] = useState(false);

  const patches = useMemo(() => {
    const out: ScenePlacementPatch[] = [];
    for (const suggestion of suggestions) {
      const patch = buildScenePlacementPatch(
        suggestion,
        selections[suggestion.requestId] ?? 0,
      );
      if (patch) out.push(patch);
    }
    return out;
  }, [suggestions, selections]);

  const requestLabel = (id: string) => {
    const request = props.requests.find((r) => r.id === id);
    return request?.label ?? id;
  };

  const reset = () => {
    setSelections({});
    setPreviewing(false);
  };

  const sectionLabel = t("studio.scenePlacement.sectionAria", "씬 배치 제안");

  if (props.requests.length === 0) {
    return (
      <section aria-label={sectionLabel} className="flex flex-col gap-3">
        <p className="text-sm text-fg-3">
          {t("studio.scenePlacement.emptyRequests", "배치할 말풍선이나 효과음을 먼저 선택해 주세요. 컷 안 여백을 읽어 어울리는 자리를 제안해 드려요.")}
        </p>
      </section>
    );
  }

  return (
    <section aria-label={sectionLabel} className="flex flex-col gap-4">
      <p className="text-sm font-bold text-fg">
        {t("studio.scenePlacement.heading", "컷 안 여백을 읽어 배치 후보를 골랐어요")}
      </p>
      {suggestions.map((suggestion) => {
        const selected = selections[suggestion.requestId] ?? 0;
        const kindLabel = suggestion.kind === "balloon"
          ? t("studio.scenePlacement.kind.balloon", "말풍선")
          : t("studio.scenePlacement.kind.sfx", "효과음");
        const emotion = suggestion.emotion;
        const emotionLine = emotion
          ? t("studio.scenePlacement.emotion", { emotion: label(t, EMOTION_LABELS[emotion.detectedEmotion]), shape: label(t, SHAPE_LABELS[emotion.recommendedBubbleShape]) }, "읽힌 감정: {emotion} (추천 형상 {shape})")
          : null;
        const warnings = suggestion.warningDetails
          .map((warning) => warningText(t, warning))
          .filter((text): text is string => text !== null);
        return (
          <div key={suggestion.requestId} className="flex flex-col gap-2">
            <p className="text-xs font-bold text-fg-3">
              {kindLabel} · {requestLabel(suggestion.requestId)}
              {emotionLine ? ` — ${emotionLine}` : null}
              {emotion?.needsHumanReview
                ? ` · ${t("studio.scenePlacement.emotionReview", "근거가 약해 확인이 필요해요")}`
                : null}
            </p>
            {warnings.map((warning) => (
              <p key={warning} className="text-xs text-fg-3" role="note">
                {warning}
              </p>
            ))}
            {suggestion.candidates.length === 0 ? (
              <p className="text-sm text-fg-3">
                {t("studio.scenePlacement.noRoom", "이 컷에는 들어갈 자리가 없어 적용 대상에서 뺐어요. 요소 크기를 줄이거나 컷을 넓혀 보세요.")}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {suggestion.candidates.map((candidate, index) => (
                  <button
                    key={`${candidate.x},${candidate.y}`}
                    type="button"
                    aria-pressed={index === selected}
                    onClick={() =>
                      setSelections((prev) => ({
                        ...prev,
                        [suggestion.requestId]: index,
                      }))
                    }
                    className={
                      index === selected
                        ? "rounded-2xl border border-accent bg-panel px-3 py-2 text-left text-xs text-fg"
                        : "rounded-2xl border border-line bg-panel px-3 py-2 text-left text-xs text-fg-2"
                    }
                  >
                    {t("studio.scenePlacement.candidate", { rank: index + 1, score: candidate.score, x: candidate.x, y: candidate.y }, "{rank}순위 · {score}점 · ({x}, {y})")}
                    {candidate.tail
                      ? ` · ${t("studio.scenePlacement.candidateTail", { direction: label(t, TAIL_LABELS[candidate.tail.tailDirection]) }, "꼬리 {direction}")}`
                      : null}
                    <br />
                    {candidate.reasons
                      .map((code) => label(t, REASON_LABELS[code]))
                      .join(" · ")}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {previewing ? (
        <div aria-live="polite" className="flex flex-col gap-1">
          <p className="text-xs font-bold text-fg-3">
            {t("studio.scenePlacement.previewHeading", "미리보기 — 적용될 위치")}
          </p>
          {patches.map((patch) => (
            <p key={patch.id} className="text-xs text-fg-2">
              {requestLabel(patch.id)}: ({patch.x}, {patch.y})
              {patch.tail
                ? ` · ${t("studio.scenePlacement.previewTail", { direction: label(t, TAIL_LABELS[patch.tail.tailDirection]), height: patch.tail.tailHeight }, "꼬리 {direction}/{height}px")}`
                : null}
            </p>
          ))}
          {patches.length === 0 ? (
            <p className="text-xs text-fg-3">{t("studio.brushCanvasStatus.lettering.scenePlacementNoCandidates", "적용할 후보가 없어요.")}</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={previewing}
          onClick={() => setPreviewing((v) => !v)}
          className="rounded-2xl border border-line bg-panel px-4 py-2 text-sm text-fg"
        >
          {previewing
            ? t("studio.scenePlacement.previewOff", "미리보기 끄기")
            : t("studio.scenePlacement.preview", "미리보기")}
        </button>
        <button
          type="button"
          disabled={patches.length === 0}
          onClick={() => {
            props.onApply(patches);
            reset();
          }}
          className="rounded-2xl border border-accent bg-panel px-4 py-2 text-sm font-bold text-fg disabled:opacity-50"
        >
          {t("studio.scenePlacement.apply", "선택한 배치 한 번에 적용")}
        </button>
        <button
          type="button"
          onClick={() => {
            reset();
            props.onCancel?.();
          }}
          className="rounded-2xl border border-line bg-panel px-4 py-2 text-sm text-fg-2"
        >
          {t("studio.scenePlacement.cancel", "취소")}
        </button>
      </div>
    </section>
  );
}
