/**
 * StudioEmotionBalloonSequencePanel.tsx
 *
 * AI 슈퍼 스위트 탭 5(감정-말풍선 매처) 고도화 패널:
 * 단일 문장 감정 분석에 더해 5대 감정 톤 프리셋, 다중 대사 핑퐁 시퀀스 리듬·가독성(45자 한계) 감사,
 * 콘티 자동 디렉터 대본으로의 원클릭 역전송을 지원한다.
 */
import { ArrowRight, MessageCircle, MessagesSquare } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";
import type { StudioCopyFeedbackStatus } from "../workspace/use-studio-copy-feedback";

import { r44AiStatusText } from "./r44-cat1-status-i18n";
import {
  StudioAiEmotionBubbleMatcher,
  type EmotionBubbleRecommendation,
} from "./studio-ai-emotion-bubble-matcher";
import { PANEL_CARD_CLASS, TEXT_FIELD_CLASS } from "./studio-ai-super-suite-options";
import { StudioAiSuiteInputNeeded, StudioCopyTextButton } from "./StudioAiSuperSuiteControls";

import { cn } from "@/shared/lib/utils";

const EMOTION_TONE_PRESETS = [
  { id: "rage", label: "분노·각성 외침", sample: "절대... 용서하지 않을 거야!!" },
  { id: "shock", label: "충격·경악 반전", sample: "설마... 처음부터 말도 안 돼?!" },
  { id: "whisper", label: "속삭임·은밀한 단서", sample: "쉿... 조용히 해, 들키면 끝이야..." },
  { id: "thought", label: "내면 독백·회상", sample: "(혹시 그때부터 모든 게 어긋난 걸까…)" },
  { id: "romance", label: "설렘·고백 호흡", sample: "솔직히 말하면… 처음 본 순간부터 좋아했어." },
] as const;

const BALLOON_SAFE_CHAR_LIMIT = 45;

export interface StudioEmotionBalloonSequencePanelProps {
  readonly idPrefix: string;
  readonly testDialogue: string;
  readonly onTestDialogueChange: (next: string) => void;
  readonly bubbleRecommendation: EmotionBubbleRecommendation;
  readonly statusForCopy: (id: string) => StudioCopyFeedbackStatus | null;
  readonly onCopy: (id: string, text: string) => void;
  readonly onSendSequenceToStoryboard: (linesText: string) => void;
}

export function StudioEmotionBalloonSequencePanel({
  idPrefix,
  testDialogue,
  onTestDialogueChange,
  bubbleRecommendation,
  statusForCopy,
  onCopy,
  onSendSequenceToStoryboard,
}: StudioEmotionBalloonSequencePanelProps): ReactElement {
  const matcher = useMemo(() => new StudioAiEmotionBubbleMatcher(), []);
  const [sequenceText, setSequenceText] = useState(
    `이안: "설마... 그 봉인을 직접 풀겠다는 거야?!"\n서윤: "쉿... 조용히 해, 뒤에서 인기척이 들려..."\n이안: (지금 멈추지 않으면 돌이킬 수 없다.)`,
  );

  const dialogueReady = testDialogue.trim().length > 0;

  const parsedSequenceLines = useMemo(() => {
    return sequenceText
      .split(/\n+/u)
      .map((raw) => raw.trim())
      .filter((raw) => raw.length > 0)
      .slice(0, 8)
      .map((raw) => {
        const speakerMatch = /^([^:：]{1,16})[:：]\s*(.+)$/u.exec(raw);
        const speaker = speakerMatch ? speakerMatch[1]!.trim() : "";
        const cleanBody = (speakerMatch ? speakerMatch[2]! : raw)
          .replace(/^["“]|["”]$/gu, "")
          .trim();
        return {
          raw,
          speaker,
          cleanBody,
        };
      });
  }, [sequenceText]);

  const sequenceRecommendations = useMemo(() => {
    return matcher.matchMany(parsedSequenceLines.map((item) => item.cleanBody));
  }, [matcher, parsedSequenceLines]);

  const overLimitCount = parsedSequenceLines.filter(
    (item) => item.cleanBody.length > BALLOON_SAFE_CHAR_LIMIT,
  ).length;

  const sequenceSpecSummary = useMemo(() => {
    return sequenceRecommendations
      .map((rec, idx) => {
        const meta = parsedSequenceLines[idx];
        const prefix = meta?.speaker ? `${meta.speaker}: ` : "";
        return `#${idx + 1} [${rec.recommendedBubbleShape} · ${rec.detectedEmotion} · 선 ${rec.strokeWidthPx}px] ${prefix}${rec.dialogue}`;
      })
      .join("\n");
  }, [parsedSequenceLines, sequenceRecommendations]);

  return (
    <div className="flex flex-col gap-4">
      <div className={PANEL_CARD_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`${idPrefix}-dialogue`}
            className="text-xs font-bold text-fg"
          >
            대사 문장 입력 및 감정 테스트
          </label>
          <span className="font-mono text-xs tabular-nums text-fg-3">
            글자 수 {testDialogue.trim().length}/{BALLOON_SAFE_CHAR_LIMIT}자 권장
          </span>
        </div>
        <input
          id={`${idPrefix}-dialogue`}
          type="text"
          value={testDialogue}
          onChange={(e) => onTestDialogueChange(e.target.value)}
          placeholder="예: 닥쳐! 절대 용서 못 해!!"
          aria-invalid={!dialogueReady}
          aria-describedby={dialogueReady ? undefined : `${idPrefix}-dialogue-error`}
          className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
        />
        <div
          className="flex flex-wrap gap-1.5 pt-1"
          role="group"
          aria-label="감정 대사 빠른 프리셋"
        >
          {EMOTION_TONE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`emotion-preset-${preset.id}`}
              onClick={() => onTestDialogueChange(preset.sample)}
              className={cn(
                "rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                STUDIO_TOUCH_TARGET,
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {!dialogueReady && (
          <p
            id={`${idPrefix}-dialogue-error`}
            className="rounded-md border border-bad/35 bg-bad/10 px-2 py-1 text-xs font-semibold text-bad"
          >
            {r44AiStatusText(
              "r44cat1.ai.superSuite.dialogueRequired",
              "대사를 입력해 주세요. 빈 문장에는 감정이 없어 기본 말풍선만 나와요.",
            )}
          </p>
        )}
      </div>

      {dialogueReady ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-card/80 p-4 text-center shadow-inner sm:p-6">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-bold tabular-nums text-accent">
              감정 분석: {bubbleRecommendation.detectedEmotion} (신뢰도{" "}
              {bubbleRecommendation.confidenceScore}%)
            </span>
            <span className="rounded-full bg-raised px-3 py-1 text-xs font-bold text-fg">
              추천 말풍선: {bubbleRecommendation.recommendedBubbleShape}
            </span>
          </div>

          <div
            className="my-5 max-w-sm rounded-2xl p-5 text-center shadow-md [word-break:keep-all]"
            style={{
              backgroundColor: bubbleRecommendation.fillColor,
              borderColor: bubbleRecommendation.strokeColor,
              borderWidth: `${bubbleRecommendation.strokeWidthPx}px`,
              borderStyle: bubbleRecommendation.isDashedBorder ? "dashed" : "solid",
            }}
          >
            <p
              className="text-base"
              style={{
                color: bubbleRecommendation.textColor,
                fontWeight: bubbleRecommendation.recommendedFontWeight,
              }}
            >
              {bubbleRecommendation.dialogue}
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs tabular-nums text-fg-3">
            <span>선 두께: {bubbleRecommendation.strokeWidthPx}px</span>
            <span>폰트 굵기: {bubbleRecommendation.recommendedFontWeight}</span>
            <span>아이콘: {bubbleRecommendation.suggestedEmoteIcon}</span>
          </div>
        </div>
      ) : (
        <StudioAiSuiteInputNeeded
          icon={<MessageCircle size={20} aria-hidden />}
          description="대사를 입력하면 감정을 읽고 말풍선 모양, 선 두께, 폰트 굵기를 추천해 드려요."
        />
      )}

      {/* 다중 대사 핑퐁 시퀀스 리듬 실험실 */}
      <div
        data-testid="emotion-balloon-sequence-lab"
        className={PANEL_CARD_CLASS}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <MessagesSquare size={14} className="text-accent" aria-hidden="true" />
            다중 말풍선 핑퐁 리듬 &amp; 식자 가독성 시뮬레이터
          </span>
          <span className="font-mono text-xs tabular-nums text-fg-3">
            총 {sequenceRecommendations.length}말풍선 ·{" "}
            {overLimitCount > 0 ? `45자 초과 ${overLimitCount}건 주의` : "전 구간 한눈 가독성 양호"}
          </span>
        </div>

        <label htmlFor={`${idPrefix}-dialogue-sequence`} className="sr-only">
          다중 대사 핑퐁 시퀀스 입력
        </label>
        <textarea
          id={`${idPrefix}-dialogue-sequence`}
          aria-label="다중 대사 핑퐁 시퀀스 입력"
          rows={3}
          value={sequenceText}
          onChange={(e) => setSequenceText(e.target.value)}
          placeholder="한 줄에 말풍선 하나씩 적어 대사 호흡과 감정 변화를 점검해 보세요."
          className={cn(TEXT_FIELD_CLASS, "resize-y font-mono")}
        />

        {sequenceRecommendations.length > 0 ? (
          <>
            <ol className="grid gap-2 sm:grid-cols-2">
              {sequenceRecommendations.map((rec, idx) => {
                const lineMeta = parsedSequenceLines[idx];
                const charLen = lineMeta?.cleanBody.length ?? rec.dialogue.length;
                const overLimit = charLen > BALLOON_SAFE_CHAR_LIMIT;
                return (
                  <li
                    key={`${idx}-${rec.dialogue}`}
                    className="flex flex-col justify-between gap-1.5 rounded-xl border border-line bg-card p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-bold text-accent">
                        #{idx + 1} {lineMeta?.speaker ? `${lineMeta.speaker} · ` : ""}
                        {rec.recommendedBubbleShape}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono tabular-nums",
                          overLimit ? "bg-warn/15 font-bold text-warn" : "bg-raised text-fg-3",
                        )}
                      >
                        {charLen}자 · {rec.detectedEmotion}
                      </span>
                    </div>
                    <p className="text-fg [word-break:keep-all]">{rec.dialogue}</p>
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <StudioCopyTextButton
                copyKey="emotion-sequence-spec"
                label="말풍선 식자 스펙"
                text={sequenceSpecSummary}
                statusFor={statusForCopy}
                onCopy={onCopy}
                variant="quiet"
              />
              <button
                type="button"
                data-testid="send-dialogue-sequence-to-conti-btn"
                onClick={() =>
                  onSendSequenceToStoryboard(parsedSequenceLines.map((l) => l.raw).join("\n"))
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent hover:bg-raised",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                  STUDIO_TOUCH_TARGET,
                )}
              >
                <span>이 대사 핑퐁을 콘티 자동 디렉터 대본으로 보내기</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
