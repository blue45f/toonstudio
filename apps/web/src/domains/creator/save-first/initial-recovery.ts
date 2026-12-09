/**
 * 최초 로컬 초안·프로젝트 원고에만 적용한다. null은 다른 문서의 정책을 유지한다. Once opened, or once navigation leaves that document, this gate
 * never closes again. Later accepted-input recovery and in-flight writes need a separate protocol.
 */
export function createStudioInitialRecoveryAdmission(initialDocumentKey: string | null) {
  let pending = true;
  const blocked = (documentKey: string) => pending && documentKey === initialDocumentKey;
  return {
    blocked,
    renderBlocked: (documentKey: string, recoveryReady: boolean) => (
      blocked(documentKey) && !recoveryReady
    ),
    /** Publish only committed readiness, never a speculative React render. */
    commit(documentKey: string, recoveryReady: boolean): void {
      if (documentKey !== initialDocumentKey || recoveryReady) pending = false;
    },
    captureWrite(documentKey: string): () => boolean {
      // Waiting for authority acquisition must not turn a pre-recovery request into a valid write.
      const admitted = !blocked(documentKey);
      return () => admitted;
    },
  };
}

/** Reject the contact before invoking any stroke/provider/CRDT admission code. */
export function guardStudioInitialRecoveryPointer<Event>(
  blocked: () => boolean,
  explain: () => void,
  admit: (event: Event) => void,
): (event: Event) => void {
  return (event) => {
    if (blocked()) { explain(); return; }
    admit(event);
  };
}
