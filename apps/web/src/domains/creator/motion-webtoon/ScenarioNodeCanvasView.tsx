import {
  CAMERA_LABELS_KO,
  MOOD_LABELS_KO,
  TIME_LABELS_KO,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";
import { MessageSquare, Send, Sparkles } from "lucide-react";
import type { JSX } from "react";
import { useState } from "react";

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
}

const QUICK_CHAT_PRESETS = [
  "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로",
  "2씬 배경 노을로 바꾸고 클로즈업으로 전환해줘, 대사는 그대로",
  "1씬 분위기 역동적인 액션 톤으로 바꾸고 로우앵글로 잡아줘",
] as const;

export function ScenarioNodeCanvasView({
  graph,
  selectedSceneNumber,
  onSelectScene,
  onApplyChatInstruction,
  lastMutation,
}: ScenarioNodeCanvasViewProps): JSX.Element {
  const [chatText, setChatText] = useState("");
  const trimmedChat = chatText.trim();

  const submitChat = (): void => {
    if (!trimmedChat) return;
    onApplyChatInstruction(trimmedChat);
    setChatText("");
  };

  return (
    <div
      className="space-y-4 break-keep"
      data-testid="scenario-node-canvas-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-panel px-4 py-3">
        <div>
          <p className="text-xs font-bold text-accent">
            01 노드 캔버스 · 서사 자산 그래프
          </p>
          <p className="mt-0.5 text-xs text-fg-2">
            장소 → 씬 → 콘티 컷 → 디렉터 샷이 연결된 그래프에서 원하는 씬만 골라
            안전하게 연출을 수정해요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums text-fg-2">
          <span className="rounded-lg bg-raised px-2.5 py-1">
            장소 {graph.locations.length}곳
          </span>
          <span className="rounded-lg bg-raised px-2.5 py-1">
            인물 {graph.characters.length}명
          </span>
          <span className="rounded-lg bg-raised px-2.5 py-1">
            씬 {graph.scenes.length}개
          </span>
          <span className="rounded-lg bg-raised px-2.5 py-1">
            연결 간선 {graph.edges.length}개
          </span>
        </div>
      </div>

      <div
        role="list"
        aria-label="시나리오 서사 노드 그래프"
        className="grid gap-3 md:grid-cols-3"
      >
        {graph.scenes.map((scene) => {
          const isSelected = scene.sceneNumber === selectedSceneNumber;
          const cut = scene.cuts[0];
          const shot = scene.shots[0];
          const activeRetake =
            shot?.retakes[shot.activeRetakeIndex] ?? shot?.retakes[0];
          const castNames = graph.characters
            .filter((c) => scene.characterIds.includes(c.id))
            .map((c) => c.name)
            .join(", ");

          return (
            <div
              key={scene.id}
              role="listitem"
              data-testid={`scenario-scene-node-${scene.sceneNumber}`}
              className={
                isSelected
                  ? "rounded-2xl bg-panel p-3.5 ring-2 ring-accent transition-shadow"
                  : "rounded-2xl bg-panel/80 p-3.5 transition-colors hover:bg-panel"
              }
            >
              <button
                type="button"
                onClick={() => onSelectScene(scene.sceneNumber)}
                aria-pressed={isSelected}
                data-testid={`select-scene-node-${scene.sceneNumber}`}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-raised px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="text-xs font-bold tabular-nums text-fg">
                  씬 #{scene.sceneNumber} · {scene.locationName}
                </span>
                <span className="rounded-md bg-card px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {TIME_LABELS_KO[scene.timeOfDay]}
                </span>
              </button>

              <div
                className="my-1.5 flex justify-center text-fg-3"
                aria-hidden="true"
              >
                <svg width="20" height="16" viewBox="0 0 20 16" fill="none">
                  <path
                    d="M10 0 V13 M5 9 L10 14 L15 9"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <div className="space-y-2 rounded-xl bg-raised/60 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-fg-2">분위기</span>
                  <span
                    data-testid={`scene-node-mood-${scene.sceneNumber}`}
                    className="font-bold text-fg"
                  >
                    {MOOD_LABELS_KO[scene.mood]}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-fg-2">등장인물 고정</span>
                  <span className="font-medium text-fg">
                    {castNames || "주연"}
                  </span>
                </div>
                <p
                  data-testid={`scene-node-dialogue-${scene.sceneNumber}`}
                  className="rounded-lg bg-card px-2.5 py-1.5 text-xs leading-5 text-fg-2"
                >
                  {scene.dialogues[0]
                    ? `${scene.dialogues[0].speaker}: "${scene.dialogues[0].line}"`
                    : scene.actionLines[0]}
                </p>
              </div>

              <div
                className="my-1.5 flex justify-center text-fg-3"
                aria-hidden="true"
              >
                <svg width="20" height="16" viewBox="0 0 20 16" fill="none">
                  <path
                    d="M10 0 V13 M5 9 L10 14 L15 9"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                <div className="rounded-xl bg-raised/75 px-2.5 py-2">
                  <p className="font-bold text-fg">04 콘티 컷</p>
                  <p className="mt-0.5 text-fg-2">
                    {cut ? CAMERA_LABELS_KO[cut.cameraRule] : "기본 구도"}
                  </p>
                  <p className="mt-0.5 font-semibold text-good">
                    {cut
                      ? `프롬프트 지침 점수 ${Math.round(
                          cut.consistencyScore * 100
                        )}% · 실제 이미지 미평가`
                      : "이미지·지침 미평가"}
                  </p>
                </div>
                <div className="rounded-xl bg-raised/75 px-2.5 py-2">
                  <p className="font-bold text-fg">05 디렉터 샷</p>
                  <p className="mt-0.5 text-fg-2">
                    {shot?.generationMode ?? "I2V"} ·{" "}
                    {activeRetake?.cameraMotion ?? "zoom-in"}
                  </p>
                  <p className="mt-0.5 font-semibold text-accent">
                    테이크 {(shot?.activeRetakeIndex ?? 0) + 1}/
                    {shot?.retakes.length ?? 1}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare
              size={16}
              className="text-accent"
              aria-hidden="true"
            />
            <h3 className="text-sm font-bold text-fg">
              단일 씬 연출 지시 적용 (규칙 기반·원본 대사 보존)
            </h3>
          </div>
          <span className="text-xs font-semibold tabular-nums text-fg-2">
            현재 선택: 씬 #{selectedSceneNumber} (채팅에 씬 번호를 적으면 해당
            씬만 수정)
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_CHAT_PRESETS.map((preset, idx) => (
            <button
              key={preset}
              type="button"
              data-testid={`scenario-chat-preset-${idx + 1}`}
              onClick={() => setChatText(preset)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Sparkles size={13} className="text-accent" aria-hidden="true" />
              {preset}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="scenario-scoped-chat-input">
            단일 씬 수정 연출 지시 입력
          </label>
          <input
            id="scenario-scoped-chat-input"
            data-testid="scenario-scoped-chat-input"
            type="text"
            maxLength={2000}
            value={chatText}
            onChange={(event) => setChatText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submitChat();
              }
            }}
            placeholder='예: "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로"'
            className="min-h-11 flex-1 rounded-xl bg-card px-3.5 py-2 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
          />
          <button
            type="button"
            data-testid="scenario-scoped-chat-submit"
            disabled={!trimmedChat}
            onClick={submitChat}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send size={15} aria-hidden="true" />
            선택 씬만 반영
          </button>
        </div>

        {!trimmedChat ? (
          <p className="mt-1.5 text-xs text-fg-3" aria-live="polite">
            수정할 씬 번호나 조명·분위기·카메라 지시를 입력하면 반영 버튼이
            켜져요.
          </p>
        ) : null}

        {lastMutation ? (
          <p
            role="status"
            data-testid="scenario-chat-mutation-badge"
            className="mt-2.5 rounded-xl bg-raised px-3.5 py-2 text-xs font-semibold tabular-nums text-good"
          >
            씬 #{lastMutation.mutatedSceneNumber} 단독 수정 완료 · 영향받지 않은
            씬(
            {lastMutation.untouchedSceneNumbers
              .map((n) => `#${n}`)
              .join(", ") || "없음"}
            ) 및 원본 대사 100% 보존됨
          </p>
        ) : null}
      </div>
    </div>
  );
}
