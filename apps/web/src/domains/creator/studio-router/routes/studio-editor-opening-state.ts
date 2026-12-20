/** 바로 그리기·키보드 진입을 넘겨받는 자리. 앞 화면이 "keyboard"를 남기면 덮개를 움직임 없이 걷는다. */
export const STUDIO_EDITOR_ENTRY_MODALITY_KEY = "toonstudio-studio-entry-modality";
/**
 * 편집기가 붙은 뒤에도 준비 신호가 끝내 오지 않을 때(예상 못 한 상태) 덮개가 작업을 가리지 않는 한계.
 * 편집기 코드를 아직 받는 중이면 세지 않는다 — 그때 걷으면 임시 크롬만 드러난다(예전 로딩 화면도 시간 제한이 없었다).
 */
export const STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS = 12_000;
/** 편집기가 아직 붙지 않으면 임시 조작은 가린 채 돌아갈 길을 연다. */
export const STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS = 12_000;
/** 덮개를 걷는 시간과 곡선. 처음 한 번 보는 전환이라 움직임을 쓰되 짧게 둔다. */
export const STUDIO_EDITOR_OPENING_COVER_LIFT_MS = 200;
export const STUDIO_EDITOR_OPENING_COVER_LIFT_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
/** 폰 셸(머리줄 한 줄 + 아래 독). 이보다 넓으면 머리 두 줄 + 왼쪽 레일이다. */
export const STUDIO_EDITOR_OPENING_PHONE_QUERY = "(max-width: 767px)";

/** 한 번만 읽고 지운다(다음 진입에 남지 않게). 저장소를 못 쓰면 포인터 진입으로 본다. */
export function readStudioEditorEntryWasKeyboard(storage: Pick<Storage, "getItem" | "removeItem"> | null): boolean {
  if (!storage) return false;
  try {
    const value = storage.getItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY);
    storage.removeItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY);
    return value === "keyboard";
  } catch {
    return false;
  }
}

/** 움직임 줄이기(OS·사이트 '차분하게'·편집기 설정)면 덮개를 바로 걷는다. */
export function studioEditorOpeningLiftMotionAllowed(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !document.querySelector('[data-site-experience="calm"],[data-studio-reduce-motion="true"]');
}

export interface StudioEditorOpeningState {
  /** 편집기 뿌리가 붙었는가. 한계 시간은 이때부터 잰다(편집기 코드를 아직 받는 중이면 덮개를 걷지 않는다). */
  readonly mounted: boolean;
  /** 덮개를 걷어도 되는가: 최종 머리줄·캔버스·(폰 그리기면) 독이 모두 붙었거나, 편집기가 오류를 알렸다. */
  readonly ready: boolean;
  /** 폰 그리기 독이 붙었는가(한계 시간 뒤 독 자리 뼈대를 남길지 정한다). */
  readonly dock: boolean;
}

/** 최종 크롬이 모두 붙었는지 DOM에서 읽는다. 편집기를 바꾸지 않고 읽기만 한다. */
export function readStudioEditorOpeningState(root: ParentNode, phone: boolean): StudioEditorOpeningState {
  const editor = root.querySelector('#studio-app-shell[data-studio-editor="true"]');
  const dock = Boolean(root.querySelector('[data-studio-mobile-editing-dock="true"]'));
  if (!editor) return { mounted: false, ready: false, dock };
  if (editor.querySelector('[role="alert"]')) return { mounted: true, ready: true, dock };
  const viewport = editor.querySelector("[data-studio-canvas-viewport]");
  const canvas = Boolean(viewport?.querySelector("canvas"));
  // 원고를 받거나 이 기기 저장본을 확인하는 동안(loading·recovering)은 여는 중이다. 복구 선택·오류·읽기 전용 같은 상태는 바로 보여 준다.
  const inputState = viewport?.getAttribute("data-studio-canvas-input-state");
  const opening = inputState === "loading" || inputState === "recovering";
  const clarity = editor.getAttribute("data-studio-drawing-clarity") === "true";
  // 그리기 막대 코드가 늦으면 막대가 제 로딩 뼈대(`data-studio-menubar-loading`·`data-studio-skeleton-row`)를 먼저 그린다. 그것은 최종 크롬이 아니다.
  const header = !clarity || Boolean(editor.querySelector(".studio-drawing-clarity-header:not([data-studio-menubar-loading])"));
  // 데스크톱·태블릿의 행2(브러시·옵션·배율)는 따로 받아 늦게 채워진다. 쉬는 줄(집중 등)이 아니면 배율 자리가 붙을 때까지 기다린다.
  const row = phone || !clarity ? null : editor.querySelector(".studio-drawing-clarity-context-row:not(.studio-drawing-clarity-mobile-context)");
  const skeletonRow = !phone && clarity && Boolean(editor.querySelector('[data-studio-skeleton-row="true"]'));
  const rowReady = !skeletonRow && (!row || row.getAttribute("data-studio-context-row-quiet") === "true" || Boolean(row.querySelector('[data-studio-instrument-pod="view"]')));
  return { mounted: true, ready: canvas && !opening && header && rowReady && (!phone || !clarity || dock), dock };
}
