import {
  STUDIO_COMMAND_SEARCH_SCOPES,
  type StudioCommandSearchScope,
} from "../hardware/command-search-scope";

/** 범위 버튼에 초점이 있을 때만 방향키로 선택과 초점을 함께 옮긴다. */
export function handleStudioCommandSearchScopeKey(
  event: KeyboardEvent,
  onSelect: (scope: StudioCommandSearchScope) => void,
): boolean {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
    : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1
    : 0;
  if (!step || !(event.target instanceof Element)) return false;
  const radio = event.target.closest('button[role="radio"][data-scope]');
  const group = radio?.closest("[data-studio-command-search-scope]");
  if (!radio || !group) return false;
  // 브라우저 또는 보조 기술의 조합 키는 가로채지 않고 검색 결과도 움직이지 않는다.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return true;
  const scopes = STUDIO_COMMAND_SEARCH_SCOPES;
  const current = scopes.findIndex((scope) => scope === radio.getAttribute("data-scope"));
  if (current < 0) return false;
  const next = scopes[(current + step + scopes.length) % scopes.length];
  if (!next) return false;
  const nextRadio = group.querySelector<HTMLButtonElement>(`button[role="radio"][data-scope="${next}"]`);
  if (!nextRadio) return false;
  event.preventDefault();
  nextRadio.focus();
  onSelect(next);
  return true;
}
