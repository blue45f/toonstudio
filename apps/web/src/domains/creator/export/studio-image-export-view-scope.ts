export interface StudioImageExportViewScope {
  readonly assertCurrent: () => void;
  readonly canRestoreView: () => boolean;
  readonly canReleaseBusy: () => boolean;
}

export interface StudioImageExportViewScopeTracker {
  readonly update: (readKey: () => string) => void;
  readonly mount: () => void;
  readonly unmount: () => void;
  readonly capture: (ownsOperation: () => boolean) => StudioImageExportViewScope;
}

/** 원고 내용의 세대와 별도로 문서·페이지·접근 생애를 추적한다. A→B→A도 이전 요청을 되살리지 않는다. */
export function createStudioImageExportViewScopeTracker(initialReadKey: () => string = () => ""): StudioImageExportViewScopeTracker {
  let readKey = initialReadKey;
  let key = readKey();
  let token = Symbol();
  let mounted = true;
  let ownerToken = Symbol();
  const refresh = () => {
    const next = readKey();
    if (next !== key) { key = next; token = Symbol(); }
  };
  return {
    update(next) { readKey = next; refresh(); },
    mount() { if (!mounted) { mounted = true; token = Symbol(); ownerToken = Symbol(); } },
    unmount() { mounted = false; token = Symbol(); ownerToken = Symbol(); },
    capture(ownsOperation) {
      refresh();
      const captured = token, capturedOwner = ownerToken;
      const current = () => { refresh(); return mounted && captured === token && ownsOperation(); };
      return {
        assertCurrent() {
          if (!current()) throw new Error("내보내는 동안 원고나 페이지가 바뀌어 이미지 출력을 중단했어요.");
        },
        canRestoreView: current,
        // 다른 문서로 이동해도 이 작업이 소유한 busy는 끝낸다. 새 작업이나 닫힌 편집기에는 쓰지 않는다.
        canReleaseBusy: () => mounted && capturedOwner === ownerToken && ownsOperation(),
      };
    },
  };
}
