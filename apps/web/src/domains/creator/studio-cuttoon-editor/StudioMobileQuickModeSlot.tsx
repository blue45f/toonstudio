import { useLayoutEffect, useState, useSyncExternalStore } from "react";

/** 문서 작업공간(draw)의 퀵모드 단추가 찾아 들어오는 포털 자리. `StudioDocumentWindowHub`가 이 id로 찾는다. */
const STUDIO_DOCUMENT_QUICK_MODE_SLOT_ID = "studio-document-quick-mode-slot";

const claims: symbol[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const owner = () => claims.at(-1) ?? null;

/**
 * 폰에서 퀵모드 자리를 둘 수 있는 곳(더보기 시트 맨 위 줄, 선택 작업 줄)이 여럿이라 같은 id가 둘 생기지 않게
 * 가장 나중에 나타난 자리 하나만 실제 자리를 그린다. 더보기를 열면 그쪽이, 닫으면 선택 작업 줄이 다시 맡는다.
 */
export function StudioMobileQuickModeSlot({ className = "shrink-0 empty:hidden [&>button]:min-w-11" }: { readonly className?: string }) {
  const [token] = useState(() => Symbol("studio-quick-mode-slot"));
  useLayoutEffect(() => {
    claims.push(token);
    emit();
    return () => {
      const index = claims.indexOf(token);
      if (index >= 0) claims.splice(index, 1);
      emit();
    };
  }, [token]);
  const current = useSyncExternalStore(subscribe, owner, () => null);
  return current === token ? <span id={STUDIO_DOCUMENT_QUICK_MODE_SLOT_ID} className={className} /> : null;
}
