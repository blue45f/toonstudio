/**
 * 문서 교환(ORA/CBZ/WILL/CLIP/PSD) 가져오기 취소·지연 프록시.
 *
 * 초기 진입 번들(`StudioCuttoonEditorHost.tsx`)이 무거운 교환 가져오기 본체를 정적으로
 * 끌고 오지 않도록 취소/닫기 상태 초기화만 동기 유지하고, 파일 검사·적용은 클릭 시 로드한다.
 */
import type { ChangeEvent } from "react";
import type {
  PendingStudioInterchangeImport,
  StudioInterchangeImportChoice,
} from "../project/document-interchange-commit";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { PageState } from "../project/page-state";
import type { PendingStudioWillV1Import } from "../workspace/will-v1-import-bridge";

export interface StudioInterchangeImportStatus {
  readonly tone: "good" | "warn" | "bad";
  readonly text: string;
}

export interface StudioInterchangeImportOrchestrationInput {
  readonly interchangeImportBusy: boolean;
  readonly psdImportBusy: boolean;
  readonly pages: PageState[];
  readonly activePage: PageState;
  readonly master: { readonly elements: readonly { readonly id: string }[] };
  readonly isMobile: boolean;
  readonly collaborationDocumentLocked: boolean;
  readonly activePageMutationLocked: boolean;
  readonly pendingInterchangeImport:
    | PendingStudioInterchangeImport
    | PendingStudioWillV1Import
    | null;
  readonly interchangeImportChoice: StudioInterchangeImportChoice;
  readonly willImportChoice: StudioInterchangeImportChoice | null;
  readonly documentImportEpochRef: { current: number };
  readonly documentImportOperationRef: {
    current: {
      readonly epoch: number;
      readonly kind: "archive-apply" | "archive-inspect" | "psd-inspect";
    } | null;
  };
  readonly interchangeImportAbortRef: { current: AbortController | null };
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  readonly setCurrentPageId: (next: string) => void;
  readonly setError: (message: string | null) => void;
  readonly setInterchangeImportBusy: (busy: boolean) => void;
  readonly setInterchangeImportStatus: (
    status: StudioInterchangeImportStatus | null
  ) => void;
  readonly setPsdImportBusy: (busy: boolean) => void;
  readonly setPsdImportStatus: (
    status: { readonly tone: "good" | "warn"; readonly text: string } | null
  ) => void;
  readonly setPendingInterchangeImport: (
    pending: PendingStudioInterchangeImport | PendingStudioWillV1Import | null
  ) => void;
  readonly setInterchangeImportChoice: (
    choice: StudioInterchangeImportChoice
  ) => void;
  readonly setWillImportChoice: (
    choice: StudioInterchangeImportChoice | null
  ) => void;
  readonly setProjectActionsOpen: (open: boolean) => void;
}

export interface StudioInterchangeImportOrchestration {
  readonly cancelInterchangeImport: () => void;
  readonly handleImportInterchangeArchive: (
    e: ChangeEvent<HTMLInputElement>
  ) => Promise<void>;
  readonly handleImportPsd: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  readonly dismissPendingInterchangeImport: () => void;
  readonly applyPendingInterchangeImport: (
    selectedChoiceId?: string | null
  ) => Promise<void>;
}

type StudioInterchangeCancelInput = Pick<
  StudioInterchangeImportOrchestrationInput,
  | "interchangeImportBusy"
  | "psdImportBusy"
  | "documentImportEpochRef"
  | "documentImportOperationRef"
  | "interchangeImportAbortRef"
  | "setInterchangeImportBusy"
  | "setInterchangeImportStatus"
  | "setPsdImportBusy"
  | "setPsdImportStatus"
  | "setPendingInterchangeImport"
  | "setWillImportChoice"
>;

export function cancelStudioInterchangeImport(
  input: StudioInterchangeCancelInput,
): void {
  const {
    documentImportEpochRef,
    documentImportOperationRef,
    interchangeImportAbortRef,
    setInterchangeImportBusy,
    setInterchangeImportStatus,
    setPsdImportBusy,
    setPsdImportStatus,
  } = input;
  documentImportEpochRef.current += 1;
  const activeOperation = documentImportOperationRef.current;
  if (activeOperation) {
    documentImportOperationRef.current = null;
  }
  interchangeImportAbortRef.current?.abort();
  interchangeImportAbortRef.current = null;
  setInterchangeImportBusy(false);
  if (activeOperation?.kind === "psd-inspect") {
    setPsdImportBusy(false);
    setPsdImportStatus({ tone: "warn", text: "PSD 가져오기를 취소했어요. 현재 문서는 변경하지 않았어요." });
  } else {
    setInterchangeImportStatus({ tone: "warn", text: "문서 안전 검사를 취소했어요." });
  }
}

export function dismissStudioInterchangeImport(
  input: StudioInterchangeCancelInput,
): void {
  if (input.interchangeImportBusy || input.psdImportBusy) {
    cancelStudioInterchangeImport(input);
    return;
  }
  input.setPendingInterchangeImport(null);
  input.setWillImportChoice(null);
}

function captureFileChangeEvent(
  event: ChangeEvent<HTMLInputElement>,
): ChangeEvent<HTMLInputElement> | null {
  // 값을 비우면 목록도 비므로 먼저 옮겨 담는다.
  const files = Array.from(event.target.files ?? []);
  event.target.value = "";
  if (files.length === 0) return null;
  return {
    target: { files, value: "" },
  } as unknown as ChangeEvent<HTMLInputElement>;
}

export function createLazyStudioInterchangeImportOrchestration(
  input: StudioInterchangeImportOrchestrationInput,
): StudioInterchangeImportOrchestration {
  return {
    cancelInterchangeImport: () => cancelStudioInterchangeImport(input),
    dismissPendingInterchangeImport: () => dismissStudioInterchangeImport(input),
    handleImportInterchangeArchive: async (event) => {
      const captured = captureFileChangeEvent(event);
      if (!captured) return;
      const { createStudioInterchangeImportOrchestration } = await import(
        "../export/studio-interchange-import"
      );
      await createStudioInterchangeImportOrchestration(input).handleImportInterchangeArchive(
        captured,
      );
    },
    handleImportPsd: async (event) => {
      const captured = captureFileChangeEvent(event);
      if (!captured) return;
      const { createStudioInterchangeImportOrchestration } = await import(
        "../export/studio-interchange-import"
      );
      await createStudioInterchangeImportOrchestration(input).handleImportPsd(captured);
    },
    applyPendingInterchangeImport: async (selectedChoiceId) => {
      const { createStudioInterchangeImportOrchestration } = await import(
        "../export/studio-interchange-import"
      );
      await createStudioInterchangeImportOrchestration(input).applyPendingInterchangeImport(
        selectedChoiceId,
      );
    },
  };
}
