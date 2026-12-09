import { useState } from "react";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getStoryToolDefinition } from "./story-tool-catalog";
import { STORY_TOOL_COMPOSE_TEXT_LIMIT } from "./story-tool-compose-handoff";
import { STORY_TOOL_CONTROL_CLASS } from "./StudioStoryToolFields";
import type { StoryToolRunner, StoryToolRunnerState } from "./story-tool-runner";
import { StudioComicWorldDraftButton } from "../ai/world/StudioComicWorldDraftButton";

export function StudioStoryToolResult({ state, runner, onOpenComposer, currentDraftAction }: {
  readonly state: StoryToolRunnerState;
  readonly runner: StoryToolRunner;
  readonly onOpenComposer: () => void;
  readonly currentDraftAction?: { readonly disabled: boolean; readonly onPreview: () => void };
}) {
  const bt = useBilingual("StudioStoryToolResult");
  const [actionMessage, setActionMessage] = useState("");
  const result = state.result;
  if (!result) return <section aria-labelledby="story-tool-output-heading" className="rounded-2xl border border-line bg-card p-5">
    <h2 id="story-tool-output-heading" className="text-lg font-bold text-fg">{bt("초안이 만들어질 자리", "Your draft will appear here")}</h2>
    <p className="mt-2 text-sm leading-relaxed text-fg-2">{bt("도구와 출력 언어를 고르고 내용을 입력한 뒤 생성하세요. 실제 응답이 오면 제공자·모델과 함께 표시해요.", "Choose a tool and output language, enter a brief, then generate. The actual response will include its provider and model.")}</p>
  </section>;
  const definition = getStoryToolDefinition(result.input.presetId);
  const edited = state.draftText !== result.content;
  const composeTooLong = state.draftText.length > STORY_TOOL_COMPOSE_TEXT_LIMIT;
  const blocked = state.phase === "generating" || state.composeSaving;
  const actionClass = buttonClass({ variant: "outline", className: "h-auto min-h-11 whitespace-normal px-3 py-2" });
  return <section aria-labelledby="story-tool-output-heading" className="min-w-0 space-y-4 rounded-2xl border border-line bg-card p-4 sm:p-5">
    <header className="space-y-1.5">
      <h2 id="story-tool-output-heading" className="text-lg font-bold text-fg">{bt("생성한 초안", "Generated draft")}</h2>
      <p className="text-sm font-semibold text-fg">{definition ? bt(definition.nameKo, definition.nameEn) : result.input.presetId}</p>
      <p className="text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
        {bt("생성 제공자", "Generation provider")}: {result.provider} · {result.model}
        {result.requestId && <><br />{bt("요청 ID", "Request ID")}: {result.requestId}</>}
      </p>
    </header>
    <label htmlFor="story-tool-output" className="block text-sm font-semibold text-fg">
      {edited ? bt("편집 중인 원고", "Edited draft") : bt("생성 원문 · 편집 가능", "Original response · editable")}
    </label>
    <textarea id="story-tool-output" value={state.draftText} rows={18} disabled={blocked}
      className={`${STORY_TOOL_CONTROL_CLASS} resize-y whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]`}
      onChange={(event) => { runner.updateDraftText(event.target.value); setActionMessage(""); }} />
    <p className="text-xs leading-relaxed text-fg-2">
      {bt("최근 기록은 생성 원문을 보관해요. 여기서 편집한 내용은 복사·파일 저장·새 코믹에 전달돼요.", "Recent history keeps the original response. Your edits are used when copying, downloading or opening a new comic.")}
      {" "}{state.draftText.length.toLocaleString()} {bt("자", "characters")}
    </p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={actionClass} onClick={async () => {
        const copied = await copyText(state.draftText);
        setActionMessage(copied ? bt("원고를 복사했어요.", "Draft copied.") : bt("복사하지 못했어요. 원고를 직접 선택해 복사해 주세요.", "Copy failed. Select the text and copy it manually."));
      }}>{bt("원고 복사", "Copy draft")}</button>
      <button type="button" className={actionClass} onClick={() => {
        const started = downloadTextFile(`toonstudio-${result.input.presetId}-${result.id}.txt`, state.draftText, "text/plain;charset=utf-8");
        setActionMessage(started ? bt("원고 파일 다운로드를 시작했어요.", "Draft download started.") : bt("파일 저장을 시작하지 못했어요. 원고를 복사해 주세요.", "Download could not start. Please copy the draft."));
      }}>{bt("텍스트 파일 저장", "Download text")}</button>
      <button type="button" className={buttonClass({ className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}
        disabled={blocked || !state.draftText.trim() || composeTooLong} onClick={onOpenComposer}>
        {state.composeSaving ? bt("새 대본 저장 중…", "Saving a new draft…") : state.composeError ? bt("새 대본 저장 다시 시도", "Retry saving the comic draft") : bt("새 코믹으로 열기", "Open as a new comic")}
      </button>
      {currentDraftAction && <button type="button" className={actionClass}
        disabled={blocked || currentDraftAction.disabled || !state.draftText.trim() || composeTooLong}
        onClick={currentDraftAction.onPreview}>{bt("현재 대본에 사용", "Use in current script")}</button>}
    </div>
    {definition?.categoryId === "places-locations" && <StudioComicWorldDraftButton disabled={blocked} source={{
      id: result.id, description: state.draftText, originalText: result.content,
    }} label={bt("이 장소를 자료실에 저장", "Review this place for the library")} />}
    <p className="text-xs leading-relaxed text-fg-2">{definition?.id === "anime-script"
      ? bt("애니메이션 대본은 새 세션에서 만화 컷으로 구성하는 추가 AI 단계가 필요해요.", "Animation scripts need an additional AI composition step to become comic panels.")
      : definition?.categoryId === "comic-scripts"
        ? bt("구조가 맞는 대본은 새 세션에서 원문 가져오기를 선택할 수 있어요. 기기에 저장한 뒤 이동해요.", "A script with valid panel headers can be imported in the new session. The draft is saved on this device before opening.")
        : bt("새 세션에서 이 원문을 바탕으로 만화 컷을 구성할 수 있어요. 기기에 저장한 뒤 이동해요.", "The new session can compose comic panels from this text. The draft is saved on this device before opening.")}</p>
    {composeTooLong && <p role="alert" className="text-sm leading-relaxed text-fg">{bt("새 코믹 대본은 12,000자까지예요. 위 편집창에서 원하는 부분을 직접 나누어 주세요. 생성 원문은 그대로 유지돼요.", "A comic draft supports up to 12,000 characters. Split your draft explicitly in the editor above. The generated original is preserved.")}</p>}
    {state.composeError && <p role="alert" className="text-sm leading-relaxed text-fg">{bt(state.composeError.ko, state.composeError.en)}</p>}
    {actionMessage && <p role="status" className="text-sm leading-relaxed text-fg">{actionMessage}</p>}
    <p role="status" className="text-xs leading-relaxed text-fg-2">{state.historySaving ? bt("생성 원문을 기기 기록에 저장 중…", "Saving the original response to device history…")
      : state.historySaved ? bt("생성 원문을 이 계정의 기기 기록에 저장했어요.", "The original response is saved in this account's device history.")
        : bt("생성 원문이 기기 기록에 저장되지 않았어요.", "The original response has not been saved to device history.")}</p>
  </section>;
}
