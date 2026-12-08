import {
  CAMERA_LABELS_KO,
  MOOD_LABELS_KO,
  TIME_LABELS_KO,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";
import { Camera, Clapperboard, Image, MessageSquare, Send, Sparkles, Users } from "lucide-react";
import type { JSX } from "react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioDetailSection } from "../components/StudioDetailSection";

export interface LastChatMutationSummary {
  readonly mutatedSceneNumber: number;
  readonly untouchedSceneNumbers: readonly number[];
  readonly instruction: string;
}

interface ScenarioNodeCanvasViewProps {
  readonly graph: ScenarioNodeGraphDocument;
  readonly selectedSceneNumber: number;
  readonly onSelectScene: (sceneNumber: number) => void;
  readonly onApplyChatInstruction: (instruction: string) => void;
  readonly lastMutation: LastChatMutationSummary | null;
  readonly contiImageOverrides?: Readonly<Record<string, string>>;
}

const QUICK_CHAT_PRESETS = [
  { ko: "3씬 · 밤", en: "Scene 3 · Night", instruction: "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로" },
  { ko: "2씬 · 노을", en: "Scene 2 · Sunset", instruction: "2씬 배경 노을로 바꾸고 클로즈업으로 전환해줘, 대사는 그대로" },
  { ko: "1씬 · 액션", en: "Scene 1 · Action", instruction: "1씬 분위기 역동적인 액션 톤으로 바꾸고 로우앵글로 잡아줘" },
] as const;

export function ScenarioNodeCanvasView({
  graph,
  selectedSceneNumber,
  onSelectScene,
  onApplyChatInstruction,
  lastMutation,
  contiImageOverrides = {},
}: ScenarioNodeCanvasViewProps): JSX.Element {
  const bt = useBilingual("ScenarioNodeCanvasView");
  const inputId = useId();
  const [chatText, setChatText] = useState("");
  const trimmedChat = chatText.trim();
  const submitChat = (): void => {
    if (!trimmedChat) return;
    onApplyChatInstruction(trimmedChat);
    setChatText("");
  };

  return (
    <div className="min-w-0 space-y-4 break-keep" data-testid="scenario-node-canvas-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-fg">{bt("장면 고르기", "Choose a scene")}</h3>
        <p className="text-xs tabular-nums text-fg-2">
          {graph.scenes.length}{bt("장면", " scenes")} · {graph.characters.length}{bt("인물", " characters")}
        </p>
      </div>
      <div role="list" aria-label={bt("시나리오 서사 노드 그래프", "Story scene graph")} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {graph.scenes.map((scene) => {
          const isSelected = scene.sceneNumber === selectedSceneNumber;
          const cut = scene.cuts[0];
          const shot = scene.shots[0];
          const activeRetake = shot?.retakes[shot.activeRetakeIndex] ?? shot?.retakes[0];
          const castNames = graph.characters.filter((character) => scene.characterIds.includes(character.id)).map((character) => character.name).join(", ");
          const image = cut ? contiImageOverrides[cut.id] : undefined;
          return (
            <div key={scene.id} role="listitem" data-testid={`scenario-scene-node-${scene.sceneNumber}`}
              className={cn("min-w-0 overflow-hidden rounded-xl bg-panel", isSelected && "ring-2 ring-accent")}>
              <button type="button" onClick={() => onSelectScene(scene.sceneNumber)} aria-pressed={isSelected}
                data-testid={`select-scene-node-${scene.sceneNumber}`}
                className="group block min-h-11 w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                {image ? <img src={image} alt="" loading="lazy" className="aspect-video w-full bg-canvas object-contain" />
                  : <span className="flex aspect-[3/1] items-center justify-center gap-3 bg-canvas text-fg-3">
                    <Clapperboard size={28} aria-hidden="true" />
                    <span className="text-xs">{bt("이미지 생성 전", "No generated image yet")}</span>
                  </span>}
                <span className="flex min-h-11 items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 text-sm font-semibold text-fg">{bt("씬", "Scene")} {scene.sceneNumber} · {scene.locationName}</span>
                  <span className="shrink-0 text-xs text-fg-2">{TIME_LABELS_KO[scene.timeOfDay]}</span>
                </span>
                <span className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 text-xs text-fg-2">
                  <span data-testid={`scene-node-mood-${scene.sceneNumber}`}>{MOOD_LABELS_KO[scene.mood]}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums"><Image size={13} aria-hidden="true" />{scene.cuts.length}{bt("컷", " cuts")}</span>
                </span>
              </button>
              <div hidden={!isSelected} className="space-y-3 border-t border-line px-3 pb-3 pt-2">
                <p className="flex items-center gap-1.5 text-xs text-fg-2"><Users size={14} aria-hidden="true" />{castNames || bt("주연", "Main cast")}</p>
                <p data-testid={`scene-node-dialogue-${scene.sceneNumber}`} className="text-sm leading-6 text-fg">
                  {scene.dialogues[0] ? `${scene.dialogues[0].speaker}: “${scene.dialogues[0].line}”` : scene.actionLines[0]}
                </p>
                <StudioDetailSection title={bt("연출 계획", "Direction plan")} icon={<Camera size={15} />}>
                  <dl className="space-y-2 text-xs text-fg-2">
                    <div><dt className="font-semibold text-fg">{bt("구도", "Framing")}</dt><dd>{cut ? CAMERA_LABELS_KO[cut.cameraRule] : bt("기본 구도", "Default framing")}</dd></div>
                    <div><dt className="font-semibold text-fg">{bt("프롬프트 지침", "Prompt guidance")}</dt><dd>{cut ? `${Math.round(cut.consistencyScore * 100)}% · ` : ""}{bt("실제 이미지 미평가", "Image quality has not been assessed")}</dd></div>
                    <div><dt className="font-semibold text-fg">{bt("영상", "Video")}</dt><dd>{shot?.generationMode ?? "I2V"} · {activeRetake?.cameraMotion ?? "zoom-in"}</dd></div>
                    <div><dt className="font-semibold text-fg">{bt("테이크", "Take")}</dt><dd>{(shot?.activeRetakeIndex ?? 0) + 1} / {shot?.retakes.length ?? 1}</dd></div>
                  </dl>
                </StudioDetailSection>
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg"><MessageSquare size={16} aria-hidden="true" />{bt("선택 장면 다듬기", "Refine this scene")}</h3>
          <span className="text-xs font-semibold tabular-nums text-fg-2">{bt("선택", "Selected")} · {bt("씬", "Scene")} {selectedSceneNumber}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_CHAT_PRESETS.map((preset, index) => (
            <button key={preset.instruction} type="button" data-testid={`scenario-chat-preset-${index + 1}`}
              onClick={() => setChatText(preset.instruction)} title={preset.instruction}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
              <Sparkles size={14} aria-hidden="true" />{bt(preset.ko, preset.en)}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor={inputId}>{bt("단일 씬 수정 연출 지시 입력", "Direction for one scene")}</label>
          <input id={inputId} data-testid="scenario-scoped-chat-input" type="text" maxLength={2000} value={chatText}
            onChange={(event) => setChatText(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); submitChat(); } }}
            placeholder={bt("배경을 밤으로, 대사는 그대로", "Set the scene at night; keep the dialogue")}
            className="min-h-11 min-w-0 flex-1 rounded-xl bg-card px-3.5 py-2 text-sm text-fg ring-1 ring-inset ring-line focus-visible:outline-2 focus-visible:outline-accent" />
          <button type="button" data-testid="scenario-scoped-chat-submit" disabled={!trimmedChat} onClick={submitChat}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45">
            <Send size={15} aria-hidden="true" />{bt("장면에 반영", "Apply to scene")}
          </button>
        </div>
        <p className="text-xs text-fg-2">{bt("장면 번호를 적으면 그 장면만 바뀌어요. 원본 대사는 유지돼요.", "Include a scene number to change that scene only. Original dialogue is preserved.")}</p>
        {lastMutation ? <p role="status" data-testid="scenario-chat-mutation-badge" className="text-xs font-semibold text-good">
          {bt("수정 완료", "Updated")} · {bt("씬", "Scene")} {lastMutation.mutatedSceneNumber}. {bt("유지한 장면", "Unchanged scenes")}: {lastMutation.untouchedSceneNumbers.map((number) => `#${number}`).join(", ") || bt("없음", "None")}
        </p> : null}
      </div>
    </div>
  );
}
