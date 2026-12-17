/**
 * 연재 스위트 대본 초안의 기본 호출자 — 기존 "무료 우선 서버 텍스트 AI" 경로(`completeStudioServerText`)를 그대로 감싼다.
 *
 * 새 AI 경로나 키 입력 UI를 만들지 않는다. 내 키·ToonStudio AI 순서, 로그인 필요·무료 소진 코드와 현지화한 실패 문구는
 * `completeStudioServerText`가 이미 정한 계약을 따른다. 순수 로직(serial-script-draft)과 나눠 둔 이유는 네트워크 의존을
 * 이 한 파일에 가두고, 화면이 버튼을 누를 때만 동적으로 불러오게 하려는 것이다(my-story-ai-client와 같은 이유).
 */
import { completeStudioServerText } from "../workspace/server-ai-client";

import type { SerialScriptDraftCompleter } from "./serial-script-draft";

export const completeSerialScriptDraft: SerialScriptDraftCompleter = (request, signal) =>
  completeStudioServerText(
    {
      // 줄거리를 장면으로 나누는 작업이라 시나리오 task로 보낸다(서버 한도·제공자 선택 정책 공유).
      task: "scenario",
      promptVersion: 1,
      system: request.system,
      user: request.user,
      operationId: request.operationId,
    },
    signal,
  );
