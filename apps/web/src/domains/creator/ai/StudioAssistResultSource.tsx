import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { AssistRunStatus } from "./use-assist-template-run";

/**
 * 지금 보이는 내용이 AI 결과인지 기본 템플릿인지 늘 알려 주는 줄.
 * AI는 대본 글만 받으므로, AI 결과일 때도 그림을 검사하지 않았다고 밝힌다.
 */
export function StudioAssistResultSource({
  status,
  template,
  scriptIsEmpty = false,
  testId,
}: {
  readonly status: AssistRunStatus;
  /**
   * 기본 템플릿을 만든 방법. 예시 장면으로 쓴 견본인지, 대본에 정해진 규칙을 적용한 값인지.
   * 템플릿을 두지 않는 화면은 none이고, 실패는 그 화면이 따로 알린다.
   */
  readonly template: "example-scene" | "script-rules" | "none";
  /** 대본이 비면 AI를 실행할 수 없다. */
  readonly scriptIsEmpty?: boolean;
  readonly testId: string;
}): ReactElement {
  const bt = useBilingual("StudioAssistResultSource");
  const { live, failure } = status;
  const failureText = failure
    ? [
        live
          ? bt(
              "새 AI 결과를 받지 못해 앞서 받은 결과를 보여 드려요.",
              "No new AI result came back, so you are seeing the earlier one.",
            )
          : bt(
              "AI 결과를 받지 못해 기본 템플릿을 보여 드려요.",
              "No AI result came back, so you are seeing the built-in template.",
            ),
        failure.reason ? bt("이유: {reason}", "Reason: {reason}").replace("{reason}", () => failure.reason) : "",
      ].join(" ").trim()
    : null;

  const templateText =
    template === "example-scene"
      ? bt(
          "예시 장면으로 쓴 견본이에요. 서진·하윤은 예시 인물이고, AI를 실행하면 내 대본으로 새로 써요.",
          "This sample is written for an example scene with example characters, Seojin and Hayoon. Run AI to write it for your script.",
        )
      : scriptIsEmpty
        ? bt(
            "예시 이야기에 정해진 규칙을 적용한 기본값이에요.",
            "Default values from fixed rules applied to an example story.",
          )
        : bt(
            "대본 앞 네 컷에 정해진 규칙을 적용한 기본값이에요. AI를 실행하면 대본을 읽고 새로 써요.",
            "Default values from fixed rules applied to the first four cuts of your script. Run AI to read the script and write new ones.",
          );

  return (
    <div
      role="status"
      data-testid={testId}
      className="flex flex-col gap-0.5 rounded border border-line bg-raised px-[8px] py-1 text-xs text-fg-2 [word-break:keep-all]"
    >
      <strong className="text-fg">
        {live
          ? bt("AI 결과 · {model}", "AI result · {model}").replace("{model}", () => live.modelUsed)
          : template === "none"
            ? bt("아직 AI 결과가 없어요", "No AI result yet")
            : bt("기본 템플릿 (AI 결과 아님)", "Built-in template (not an AI result)")}
      </strong>
      {failureText ? <span className="text-warn">{failureText}</span> : null}
      {live?.outdated ? (
        <span className="text-warn">
          {bt(
            "대본이나 설정이 바뀌기 전에 받은 결과예요. 다시 실행하면 지금 내용으로 만들어요.",
            "The script or settings have changed since this result. Run again to use the current ones.",
          )}
        </span>
      ) : null}
      {live ? (
        <>
          <span>
            {bt(
              "대본 글만 읽고 쓴 제안이에요. 그림은 검사하지 않았어요.",
              "Suggested from your script text only. No artwork was checked.",
            )}
            {live.scriptShortened
              ? ` ${bt(
                  "대본이 길어 가운데를 빼고 앞부분과 끝부분만 보냈어요.",
                  "The script is long, so only its beginning and end were sent.",
                )}`
              : null}
          </span>
          <span className="text-fg-3">
            {bt("토큰 {tokens}개", "{tokens} tokens").replace("{tokens}", live.totalTokens.toLocaleString())}
            {/* ToonStudio AI로 실행하면 작가가 내는 비용이 없어 0으로 온다. */}
            {live.estimatedCostUsd > 0
              ? ` · ${bt("예상 비용 {cost}", "estimated cost {cost}")
                  .replace("{cost}", () => `$${live.estimatedCostUsd.toFixed(4)}`)}`
              : null}
          </span>
        </>
      ) : template === "none" ? null : (
        <span>{templateText}</span>
      )}
      {scriptIsEmpty ? (
        <span>
          {bt(
            "대본이 비어 있어요. 대본을 먼저 써야 AI를 실행할 수 있어요.",
            "Your script is empty. Write a script first, then you can run AI.",
          )}
        </span>
      ) : null}
    </div>
  );
}
