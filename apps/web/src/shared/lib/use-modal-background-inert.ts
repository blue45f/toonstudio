import { useEffect, type RefObject } from "react";

export interface UseModalBackgroundInertOptions {
  /**
   * 모달이 열려 있는 동안 문서 루트 스크롤(`html`/`body`)도 함께 잠글지 여부.
   * 전체 화면(fixed inset-0) 위에서 열리는 작업실 대화상자는 false 로 둔다.
   */
  readonly lockScroll?: boolean;
}

/**
 * 열린 `aria-modal` 대화상자 바깥의 배경 DOM 가지를 `inert` + `aria-hidden="true"` 로 격리한다.
 * 닫힐 때 원래 속성과 스크롤 잠금을 정확히 복원해 배경 2D/웹 페이지의 초점·스크린리더·클릭 누수를 막는다.
 */
function lockOwnerDocumentScroll(doc: Document): () => void {
  const previousBodyOverflow = doc.body.style.overflow;
  const previousRootOverflow = doc.documentElement.style.overflow;
  doc.body.style.overflow = "hidden";
  doc.documentElement.style.overflow = "hidden";
  return () => {
    doc.body.style.overflow = previousBodyOverflow;
    doc.documentElement.style.overflow = previousRootOverflow;
  };
}

export function useModalBackgroundInert(
  branchRef: RefObject<HTMLElement | null>,
  active = true,
  options: UseModalBackgroundInertOptions = {},
): void {
  const lockScroll = options.lockScroll ?? false;

  useEffect(() => {
    if (!active) return;
    const branchRoot = branchRef.current;
    if (!branchRoot) return;
    const ownerDocument = branchRoot.ownerDocument;
    if (!ownerDocument?.body) return;

    const backgroundBranches = new Set<HTMLElement>();
    let activeBranch: HTMLElement = branchRoot;
    while (activeBranch.parentElement && activeBranch.parentElement !== ownerDocument.body) {
      const parent = activeBranch.parentElement;
      for (const sibling of parent.children) {
        if (sibling instanceof HTMLElement && sibling !== activeBranch) {
          backgroundBranches.add(sibling);
        }
      }
      activeBranch = parent;
    }
    for (const bodyChild of ownerDocument.body.children) {
      if (bodyChild instanceof HTMLElement && bodyChild !== activeBranch) {
        backgroundBranches.add(bodyChild);
      }
    }

    const snapshots = [...backgroundBranches].map((element) => ({
      element,
      ariaHidden: element.getAttribute("aria-hidden"),
      inert: element.getAttribute("inert"),
    }));
    const restoreScroll = lockScroll ? lockOwnerDocumentScroll(ownerDocument) : null;

    for (const snapshot of snapshots) {
      snapshot.element.setAttribute("aria-hidden", "true");
      snapshot.element.setAttribute("inert", "");
    }

    return () => {
      restoreScroll?.();
      for (const snapshot of snapshots) {
        if (snapshot.ariaHidden === null) snapshot.element.removeAttribute("aria-hidden");
        else snapshot.element.setAttribute("aria-hidden", snapshot.ariaHidden);
        if (snapshot.inert === null) snapshot.element.removeAttribute("inert");
        else snapshot.element.setAttribute("inert", snapshot.inert);
      }
    };
  }, [active, branchRef, lockScroll]);
}
