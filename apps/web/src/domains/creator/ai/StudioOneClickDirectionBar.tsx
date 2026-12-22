import { useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { isAssistScriptShortened } from "./assist/assist-script-context";
import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import type { OneClickDirection, OneClickDirectionGroup } from "./studio-one-click-directions";

type RunResult = { readonly line: string; readonly scriptShortened: boolean } | { readonly failureReason: string };

/** 누르면 AI가 대본을 읽고 한 줄을 써서 대본 끝에 넣는 버튼들. AI 결과를 받지 못하면 대본을 건드리지 않는다. */
export function StudioOneClickDirectionBar({
  group,
  assistInput,
  onAppendLine,
}: {
  readonly group: OneClickDirectionGroup;
  readonly assistInput: WebtoonProductionAssistInput;
  readonly onAppendLine: (line: string) => void;
}): ReactElement {
  const bt = useBilingual("StudioOneClickDirectionBar");
  const [runningId, setRunningId] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);

  const handleRun = async (direction: OneClickDirection): Promise<void> => {
    if (runningId) return;
    setRunningId(direction.id);
    setResult(null);
    try {
      const line = (await direction.write(assistInput)).trim();
      if (line) onAppendLine(line);
      setResult(line
        ? { line, scriptShortened: isAssistScriptShortened(assistInput.scriptText) }
        : { failureReason: "" });
    } catch (error) {
      setResult({ failureReason: error instanceof Error ? error.message : "" });
    } finally {
      setRunningId(null);
    }
  };

  let message = "";
  if (result && "line" in result) {
    message = bt("대본 끝에 메모로 넣었어요: {line}", "Added to the end of your script as a note: {line}")
      .replace("{line}", () => result.line);
    if (result.scriptShortened) {
      message += ` ${bt(
        "대본이 길어 가운데를 빼고 앞부분과 끝부분만 보냈어요.",
        "The script is long, so only its beginning and end were sent.",
      )}`;
    }
  } else if (result) {
    message = bt("AI 결과를 받지 못했어요. 대본은 그대로예요.", "No AI result came back. Your script is unchanged.");
    if (result.failureReason) {
      message += ` ${bt("이유: {reason}", "Reason: {reason}").replace("{reason}", () => result.failureReason)}`;
    }
  }

  return (
    <div
      data-testid={group.testId}
      className="flex flex-col gap-2 rounded-lg border border-line bg-raised/40 p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-col gap-0.5">
        <span className="font-bold text-fg">{bt(group.titleKo, group.titleEn)}</span>
        <span className="text-fg-2">{bt(group.descriptionKo, group.descriptionEn)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {group.directions.map((direction) => (
          <button
            key={direction.id}
            type="button"
            data-testid={direction.id}
            disabled={runningId !== null}
            onClick={() => void handleRun(direction)}
            className={cn(
              "inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            {runningId === direction.id ? bt("AI가 쓰는 중…", "AI is writing…") : bt(direction.ko, direction.en)}
          </button>
        ))}
      </div>
      <p role="status" className="text-fg-2 empty:hidden">
        {message}
      </p>
    </div>
  );
}
