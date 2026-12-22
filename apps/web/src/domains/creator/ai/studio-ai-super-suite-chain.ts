/**
 * studio-ai-super-suite-chain.ts
 *
 * AI 슈퍼 스위트 모달 내부 5개 전문 도구 간 크로스 탭 작업 문맥 빌더 및
 * 실무 세로 스크롤 콘티 연출표 마크다운(.md) 포매터.
 */
import type { Dispatch, SetStateAction } from "react";

import { CUT_CAMERA_ANGLE_LABELS, CUT_EMOTION_LABELS, CUT_SHOT_SCALE_LABELS } from "../assistant/webtoon-cut-vocabulary";
import { readScriptCuts } from "./assist/script-cut-lines";
import { readCutLines, type StoryboardCutLine, type StoryboardDirectingResult } from "./studio-ai-storyboard-director";
import type { AiSuperSuiteTab } from "./studio-ai-super-suite-options";

export interface SuperSuiteChainAction {
  readonly id: string;
  readonly label: string;
  readonly targetTab: AiSuperSuiteTab;
  readonly onTrigger: () => void;
}

export interface SuperSuiteChainBuildParams {
  readonly activeTab: AiSuperSuiteTab;
  readonly userConceptPrompt: string;
  readonly shadingPromptInstruction: string;
  readonly rawPromptInput: string;
  readonly rawPromptReady: boolean;
  readonly enhancedPositivePrompt: string;
  readonly scriptInput: string;
  readonly testDialogue: string;
  readonly setActiveTab: Dispatch<SetStateAction<AiSuperSuiteTab>>;
  readonly setUserConceptPrompt: Dispatch<SetStateAction<string>>;
  readonly setRawPromptInput: Dispatch<SetStateAction<string>>;
  readonly setScriptInput: Dispatch<SetStateAction<string>>;
  readonly setTestDialogue: Dispatch<SetStateAction<string>>;
  readonly setLastRelaySummary: Dispatch<SetStateAction<string | null>>;
}

export function buildSuperSuiteChainActions(
  params: SuperSuiteChainBuildParams,
): readonly SuperSuiteChainAction[] {
  const {
    activeTab,
    userConceptPrompt,
    shadingPromptInstruction,
    rawPromptInput,
    rawPromptReady,
    enhancedPositivePrompt,
    scriptInput,
    testDialogue,
    setActiveTab,
    setUserConceptPrompt,
    setRawPromptInput,
    setScriptInput,
    setTestDialogue,
    setLastRelaySummary,
  } = params;

  if (activeTab === "style-filter") {
    return [
      {
        id: "chain-style-to-enhancer",
        label: "장면 원문을 프롬프트 증강기로 넘기기",
        targetTab: "prompt-enhancer",
        onTrigger: () => {
          if (userConceptPrompt.trim()) setRawPromptInput(userConceptPrompt.trim());
          setActiveTab("prompt-enhancer");
          setLastRelaySummary("화풍 장면 원문을 프롬프트 증강기로 전달했어요.");
        },
      },
      {
        id: "chain-style-to-conti",
        label: "장면을 콘티 자동 디렉터에 추가",
        targetTab: "storyboard-director",
        onTrigger: () => {
          const line = userConceptPrompt.trim();
          if (line) setScriptInput((prev) => (prev.trim() ? `${prev.trim()}\n${line}` : line));
          setActiveTab("storyboard-director");
          setLastRelaySummary("화풍 장면을 콘티 자동 디렉터 대본에 추가했어요.");
        },
      },
    ];
  }
  if (activeTab === "shading-assist") {
    return [
      {
        id: "chain-shading-to-style",
        label: "광원 지시문을 화풍 장면에 결합",
        targetTab: "style-filter",
        onTrigger: () => {
          const hint = shadingPromptInstruction.trim();
          setUserConceptPrompt((prev) =>
            prev.includes(hint) ? prev : `${prev.trim()} (${hint})`.trim(),
          );
          setActiveTab("style-filter");
          setLastRelaySummary("광원·림라이트 지시문을 화풍 프롬프트에 결합했어요.");
        },
      },
    ];
  }
  if (activeTab === "prompt-enhancer") {
    return [
      {
        id: "chain-enhancer-to-style",
        label: "증강 프롬프트를 화풍 툰필터로 넘기기",
        targetTab: "style-filter",
        onTrigger: () => {
          if (rawPromptReady) setUserConceptPrompt(enhancedPositivePrompt);
          setActiveTab("style-filter");
          setLastRelaySummary("증강된 프롬프트를 화풍 변환 툰필터로 전달했어요.");
        },
      },
      {
        id: "chain-enhancer-to-conti",
        label: "아이디어를 콘티 디렉터 대본에 추가",
        targetTab: "storyboard-director",
        onTrigger: () => {
          const line = rawPromptInput.trim();
          if (line) setScriptInput((prev) => (prev.trim() ? `${prev.trim()}\n${line}` : line));
          setActiveTab("storyboard-director");
          setLastRelaySummary("아이디어 원문을 콘티 자동 디렉터 대본에 추가했어요.");
        },
      },
    ];
  }
  if (activeTab === "storyboard-director") {
    return [
      {
        id: "chain-conti-to-emotion",
        label: "콘티 대사를 감정 말풍선 매처로 넘기기",
        targetTab: "emotion-bubble",
        onTrigger: () => {
          const cuts = readScriptCuts(scriptInput);
          const quoted = /["“]([^"”]+)["”]/u.exec(cuts.join("\n"));
          const firstLine = cuts[0] ?? "";
          const nextLine = (quoted?.[1] ?? firstLine).trim();
          if (nextLine) setTestDialogue(nextLine);
          setActiveTab("emotion-bubble");
          setLastRelaySummary("콘티 대사를 감정-말풍선 매처로 전달했어요.");
        },
      },
    ];
  }
  if (activeTab === "emotion-bubble") {
    return [
      {
        id: "chain-emotion-to-conti",
        label: "테스트 대사를 콘티 마지막 컷에 추가",
        targetTab: "storyboard-director",
        onTrigger: () => {
          const line = testDialogue.trim();
          if (line) {
            const formatted = `주인공: "${line}"`;
            setScriptInput((prev) => (prev.trim() ? `${prev.trim()}\n${formatted}` : formatted));
          }
          setActiveTab("storyboard-director");
          setLastRelaySummary("감정 테스트 대사를 콘티 디렉터 대본에 추가했어요.");
        },
      },
    ];
  }
  return [
    {
      id: "chain-director-to-conti",
      label: "콘티 자동 디렉터 열기",
      targetTab: "storyboard-director",
      onTrigger: () => {
        setActiveTab("storyboard-director");
        setLastRelaySummary("4대 원라인 연출에서 콘티 자동 디렉터로 이동했어요.");
      },
    },
  ];
}

export function formatStoryboardDirectionMarkdown(
  result: StoryboardDirectingResult,
  genre: string,
  translation?: { readonly language: string; readonly translated: ReadonlyMap<string, string> },
): string {
  /** 번역해 둔 줄이면 원문 바로 아래에 번역도 적는다. */
  const formatLine = ({ kind, text, speaker }: StoryboardCutLine) => {
    const label = kind === "dialogue" ? "대사" : "나레이션";
    const wrap = (line: string) => (kind === "dialogue" ? `"${line}"` : `(${line})`);
    const translated = translation?.translated.get(text);
    return [
      `- ${label}${speaker ? `(${speaker})` : ""}: ${wrap(text)}`,
      ...(translation && translated ? [`- ${label} 번역(${translation.language}): ${wrap(translated)}`] : []),
    ];
  };
  const header = [
    `# 웹툰 세로 스크롤 콘티 연출표${genre ? ` (${genre})` : ""}`,
    "",
    `- 총 컷 수: ${result.totalCuts}컷`,
    `- 예상 모바일 완독 시간: 약 ${result.estimatedEpisodeReadingSec}초`,
    "",
  ];
  const body = result.cuts.flatMap((cut) => [
    `## 컷 #${cut.cutNumber} — ${CUT_SHOT_SCALE_LABELS[cut.shotScale].ko} · ${CUT_CAMERA_ANGLE_LABELS[cut.cameraAngle].ko} (${CUT_EMOTION_LABELS[cut.emotion].ko})`,
    `- 장면 연출: ${cut.summary}`,
    ...readCutLines(cut).flatMap(formatLine),
    ...(cut.suggestedSfx ? [`- 추천 효과음: ${cut.suggestedSfx}`] : []),
    `- 하단 스크롤 호흡 여백: ${cut.scrollGapAfterPx}px`,
    `- 작화/배경 프롬프트: \`${cut.artistStylePrompt ?? cut.backgroundPrompt}\``,
    "",
  ]);
  const notes = result.notes.length > 0 ? ["## 작업 메모", ...result.notes.map((note) => `- ${note}`)] : [];
  return [...header, ...body, ...notes].join("\n").trim();
}
