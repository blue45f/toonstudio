import { useEffect, type RefObject } from "react";

export interface UseModalBackgroundInertOptions {
  /**
   * 모달이 열려 있는 동안 문서 루트 스크롤(`html`/`body`)도 함께 잠글지 여부.
   * 전체 화면(fixed inset-0) 위에서 열리는 작업실 대화상자는 false 로 둔다.
   */
  readonly lockScroll?: boolean;
}

interface BackgroundIsolationRecord {
  owners: number;
  readonly ariaHidden: string | null;
  readonly inert: string | null;
}

interface ScrollLockRecord {
  owners: number;
  readonly bodyOverflow: string;
  readonly rootOverflow: string;
}

const activeBackgroundIsolations = new WeakMap<Element, BackgroundIsolationRecord>();
const activeScrollLocks = new WeakMap<Document, ScrollLockRecord>();

/**
 * 모달 배경 요소(`#root` 등)에 `aria-hidden="true"`와 `inert=""`를 참조 카운팅으로 적용한다.
 * `useModalBackgroundInert`와 `useStudioModalSheet`가 겹치거나 StrictMode/중첩 모달에서
 * 정리 순서가 엇갈려도 최초 기준 속성을 덮어쓰지 않고 마지막 소유자가 닫힐 때만 정확히 복원한다.
 */
export function acquireModalBackgroundElementIsolation(element: Element): () => void {
  const existing = activeBackgroundIsolations.get(element);
  const record: BackgroundIsolationRecord = existing ?? {
    owners: 0,
    ariaHidden: element.getAttribute("aria-hidden"),
    inert: element.getAttribute("inert"),
  };
  record.owners += 1;
  activeBackgroundIsolations.set(element, record);
  if (!existing) {
    element.setAttribute("aria-hidden", "true");
    element.setAttribute("inert", "");
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = activeBackgroundIsolations.get(element);
    if (!current || current !== record) return;
    current.owners -= 1;
    if (current.owners > 0) return;
    activeBackgroundIsolations.delete(element);
    if (element.getAttribute("aria-hidden") === "true") {
      if (current.ariaHidden === null) element.removeAttribute("aria-hidden");
      else element.setAttribute("aria-hidden", current.ariaHidden);
    }
    if (element.getAttribute("inert") === "") {
      if (current.inert === null) element.removeAttribute("inert");
      else element.setAttribute("inert", current.inert);
    }
  };
}

function lockOwnerDocumentScroll(doc: Document): () => void {
  const existing = activeScrollLocks.get(doc);
  const record: ScrollLockRecord = existing ?? {
    owners: 0,
    bodyOverflow: doc.body.style.overflow,
    rootOverflow: doc.documentElement.style.overflow,
  };
  record.owners += 1;
  activeScrollLocks.set(doc, record);
  if (!existing) {
    doc.body.style.overflow = "hidden";
    doc.documentElement.style.overflow = "hidden";
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = activeScrollLocks.get(doc);
    if (!current || current !== record) return;
    current.owners -= 1;
    if (current.owners > 0) return;
    activeScrollLocks.delete(doc);
    if (doc.body.style.overflow === "hidden") {
      doc.body.style.overflow = current.bodyOverflow;
    }
    if (doc.documentElement.style.overflow === "hidden") {
      doc.documentElement.style.overflow = current.rootOverflow;
    }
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

    const releases = [...backgroundBranches].map((element) => acquireModalBackgroundElementIsolation(element));
    const restoreScroll = lockScroll ? lockOwnerDocumentScroll(ownerDocument) : null;

    return () => {
      restoreScroll?.();
      for (const release of releases) {
        release();
      }
    };
  }, [active, branchRef, lockScroll]);
}
