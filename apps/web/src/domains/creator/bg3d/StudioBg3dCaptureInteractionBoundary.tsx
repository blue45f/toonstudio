import { useLayoutEffect, useRef, type PropsWithChildren, type SyntheticEvent } from "react";

const PREVIEW = '[data-bg3d-output-preview-interactive="true"]';

function previewRegion(root: HTMLElement): HTMLElement | null {
  const regions = root.querySelectorAll<HTMLElement>(PREVIEW);
  return regions.length === 1 ? regions[0] ?? null : null;
}

/** 촬영 중 장면 편집을 잠그되, 촬영을 소유한 미리보기의 초점·닫기만 계속 허용한다. */
export function StudioBg3dCaptureInteractionBoundary({ busy, previewCapture, destructiveBusy, children }: PropsWithChildren<{
  readonly busy: boolean;
  readonly previewCapture: boolean;
  readonly destructiveBusy: boolean;
}>) {
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.toggleAttribute("inert", busy && !previewCapture);
    if (!busy || !previewCapture) return;
    const locked = new Set<HTMLElement>();
    const unlock = () => {
      for (const element of locked) element.removeAttribute("inert");
      locked.clear();
    };
    const synchronize = () => {
      unlock();
      const region = previewRegion(root);
      if (!region) { root.setAttribute("inert", ""); return; }
      root.removeAttribute("inert");
      // inert는 자손에서 해제할 수 없다. 허용 영역까지의 경로만 열고 모든 형제 부분 트리를 잠근다.
      let branch: HTMLElement = region;
      while (branch !== root) {
        const parent = branch.parentElement;
        if (!parent) break;
        for (const sibling of parent.children) {
          if (sibling !== branch && sibling instanceof HTMLElement && !sibling.hasAttribute("inert")) {
            sibling.setAttribute("inert", ""); locked.add(sibling);
          }
        }
        branch = parent;
      }
    };
    synchronize();
    // 지연 로딩·조건부 컨트롤이 촬영 중 추가돼도 동일한 잠금 경계를 적용한다.
    const observer = new MutationObserver(synchronize);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-bg3d-output-preview-interactive"] });
    return () => { observer.disconnect(); unlock(); };
  }, [busy, previewCapture]);

  const guard = (event: SyntheticEvent<HTMLDivElement>) => {
    if (!busy) return;
    const region = previewCapture ? previewRegion(event.currentTarget) : null;
    if (region && event.target instanceof Node && region.contains(event.target)) return;
    // 새 DOM이 들어온 직후 observer가 실행되기 전의 이벤트도 장면 명령에 도달하지 않는다.
    event.preventDefault(); event.stopPropagation();
  };

  return <div ref={rootRef} aria-busy={busy || undefined} inert={busy && !previewCapture}
    data-bg3d-capture-boundary data-destructive-busy={destructiveBusy || undefined}
    className="flex min-h-0 flex-1" onClickCapture={guard} onDoubleClickCapture={guard}
    onPointerDownCapture={guard} onKeyDownCapture={guard} onKeyUpCapture={guard}
    onChangeCapture={guard} onInputCapture={guard}>
    {children}
  </div>;
}
