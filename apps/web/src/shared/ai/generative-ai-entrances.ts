// 생성형 AI로 들어가는 입구를 보여도 되는지 묻는 한 곳. 메뉴, 도구 목록, 검색 결과가 함께 쓴다.
//
// 쓰는 법: `items.filter((item) => mayShowEntrance(item.href))`, `mayShowEntrance("ai.assist")`.
// 화면 안에서는 `useGenerativeAiOn()` 값을 둘째 인자로 넘겨야 설정을 바꿀 때 목록이 다시 그려진다.
// 켜져 있으면 늘 true라서 지금 화면이 달라지지 않는다.

import { isGenerativeAiOn } from "./generative-ai-switch";

const GENERATIVE_IDS: ReadonlySet<string> = new Set(["ai.assist", "action:ai"]);
const GENERATIVE_PATHS: ReadonlySet<string> = new Set([
  "/studio/ai-lab",
  "/studio/ai-runtime",
  "/studio/generate",
  "/ai",
  "/character-chat",
]);

function isGenerativeEntrance(target: string): boolean {
  if (!target.startsWith("/")) return GENERATIVE_IDS.has(target);
  const url = new URL(target, "https://app.invalid");
  const pathname = url.pathname.replace(/\/+$/u, "");
  // 문서를 붙인 주소는 컷을 손으로 그리는 화면을 연다.
  if (pathname === "/studio/generate" && url.searchParams.has("document")) return false;
  return GENERATIVE_PATHS.has(pathname);
}

/** `target`은 편집기 명령 id이거나 `/`로 시작하는 앱 안 주소다. */
export function mayShowEntrance(target: string, on: boolean = isGenerativeAiOn()): boolean {
  return on || !isGenerativeEntrance(target);
}
