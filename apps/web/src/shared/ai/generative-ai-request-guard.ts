// 생성형 AI를 꺼 두면 그 요청을 네트워크에 닿기 전에 막는 한 겹. 앱의 모든 `fetch`가 지나간다.
//
// 모두가 처음부터 받지 않도록 둘로 나눈다.
// - `generative-ai-request-gate.ts`: 첫 묶음에 들어가 앱을 시작할 때 다른 `fetch` 겹보다 먼저 씌우는 작은 문.
//   꺼져 있는데 이 파일이 아직 오지 않았으면 AI일 수 있는 요청만 붙잡아 둔다. 우리 서버에 하는 저장과 로그인은
//   기다리지 않으므로 이 파일을 끝내 받지 못해도 된다. 문의 `AI_PATH`가 표의 모든 길을 알아보는지 시험이 확인한다.
// - 이 파일: 앱이 뜬 뒤에 받아 문 안에 끼운다.
//
// 켜져 있으면 받은 인자 그대로 원래 함수를 바로 부른다. 답을 기다리는 AI 요청에만 «끄면 취소» 신호를 더한다.
// 꺼져 있으면 `generative-ai-request-policy.ts`가 AI라고 답한 요청만 거절한다.
// - 우리 서버로 가는 요청: 서버가 거절한 것과 같은 모양의 403 `{ code: "GENERATIVE_AI_OFF", message }`.
//   화면은 이 문구를 그대로 보여 주고, 로그인 상태는 건드리지 않는다.
// - AI 회사와 작가의 서버로 가는 요청: `GenerativeAiOffError`. 403을 돌려주면 작가의 키가 실패로 적힌다.
//
// 여기서 볼 수 없는 것: 작업자 스레드와 서비스 워커의 요청, WebSocket, 기기 안에서 도는 모델.
// 그런 일은 시작하는 함수가 `assertGenerativeAiOn()`으로 직접 확인한다.

import { writeRequest } from "./generative-ai-request-gate";
import { generativeRequest, type GenerativeRequest } from "./generative-ai-request-policy";
import {
  GENERATIVE_AI_OFF_CODE,
  GenerativeAiOffError,
  generativeAiOffMessage,
  generativeAiOffSignal,
  isGenerativeAiOffError,
  isGenerativeAiOn,
} from "./generative-ai-switch";

type Fetch = typeof globalThis.fetch;
type FetchArguments = Parameters<Fetch>;

function refuse(request: GenerativeRequest): Promise<Response> {
  if (!request.api) return Promise.reject(new GenerativeAiOffError());
  return Promise.resolve(new Response(
    JSON.stringify({ code: GENERATIVE_AI_OFF_CODE, message: generativeAiOffMessage() }),
    { status: 403, headers: { "Content-Type": "application/json; charset=utf-8" } },
  ));
}

/** 둘 중 먼저 울린 쪽의 이유로 울린다. `AbortSignal.any`가 없는 브라우저에서도 끄면 취소되게 한다. */
function firstOf(caller: AbortSignal, off: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any([caller, off]);
  const controller = new AbortController();
  for (const signal of [caller, off]) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", () => { controller.abort(signal.reason); }, { once: true });
  }
  return controller.signal;
}

function sendUntilTurnedOff(send: Fetch, [input, init]: FetchArguments): Promise<Response> {
  const off = generativeAiOffSignal();
  const request = typeof input === "object" && "url" in input ? input : null;
  const caller = init?.signal === undefined ? request?.signal : init.signal;
  // Request에 설정을 덧붙이면 브라우저가 보낸 곳(referrer)을 기본값으로 되돌리므로 원래 값을 함께 넘긴다.
  const kept = request ? { referrer: request.referrer, referrerPolicy: request.referrerPolicy } : {};
  const sent: Promise<Response> = Reflect.apply(send, globalThis, [
    input,
    { ...kept, ...init, signal: caller ? firstOf(caller, off) : off },
  ]);
  return sent.catch((error: unknown) => {
    const turnedOff = off.aborted && (!caller?.aborted || isGenerativeAiOffError(caller.reason));
    throw turnedOff ? new GenerativeAiOffError() : error;
  });
}

export function guardGenerativeAiRequests(send: Fetch): Fetch {
  return function fetchUnlessGenerativeAiIsOff(...args: FetchArguments): Promise<Response> {
    const write = writeRequest(args);
    const request = write && generativeRequest(write);
    if (request && !isGenerativeAiOn()) return refuse(request);
    if (request?.kind === "answer") return sendUntilTurnedOff(send, args);
    return Reflect.apply(send, globalThis, args);
  };
}
