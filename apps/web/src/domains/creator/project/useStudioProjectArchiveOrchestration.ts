import { useRef, type ChangeEvent } from "react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type {
  StudioProjectArchiveOrchestrationInput,
} from "../studio-project-archive-orchestration-runtime";

async function resolveProjectArchiveErrorOrFallback(
  error: unknown,
  fallback: string,
): Promise<string> {
  if (typeof error === "object" && error !== null && "code" in error && "variant" in error) {
    const { resolveStudioProjectArchiveErrorFromCause } = await import(
      "../status-i18n/studio-producer-error-i18n-project-archive"
    );
    const resolved = resolveStudioProjectArchiveErrorFromCause(error);
    if (resolved) return resolved;
  }
  return error instanceof Error ? error.message : fallback;
}

export interface StudioProjectArchiveOrchestration {
  readonly handleExportProject: () => Promise<void>;
  readonly handleExportProjectArchive: () => Promise<void>;
  readonly handleImportProject: (
    event: ChangeEvent<HTMLInputElement>
  ) => Promise<void | "scope-changed">;
  readonly handleImportProjectArchive: (
    event: ChangeEvent<HTMLInputElement>
  ) => Promise<void>;
}

type StudioProjectArchiveRuntimeModule = Pick<
  typeof import("../studio-page-orchestration-runtime"),
  "createStudioProjectArchiveOrchestration"
>;

export interface StudioProjectArchiveIntentState {
  readonly current: {
    busy: boolean;
    epoch: number;
  };
}

function loadStudioPageOrchestrationRuntime(): Promise<StudioProjectArchiveRuntimeModule> {
  return import("../studio-page-orchestration-runtime");
}

export function createStudioProjectArchiveIntentController(
  input: StudioProjectArchiveOrchestrationInput,
  operationStateRef: StudioProjectArchiveIntentState,
  loadRuntime: () => Promise<StudioProjectArchiveRuntimeModule> =
    loadStudioPageOrchestrationRuntime,
): StudioProjectArchiveOrchestration {
  const load = async () => {
    const { createStudioProjectArchiveOrchestration } = await loadRuntime();
    return createStudioProjectArchiveOrchestration(input);
  };
  const runExclusive = async <Result>(
    operation: (isCurrent: () => boolean) => Promise<Result>,
  ): Promise<Result | undefined> => {
    const state = operationStateRef.current;
    if (state.busy || input.projectArchiveBusy) {
      input.setError("다른 프로젝트 센터이 끝난 뒤 다시 시도해 주세요.");
      return;
    }
    state.busy = true;
    state.epoch += 1;
    const operationEpoch = state.epoch;
    const isCurrent = () =>
      state.busy && state.epoch === operationEpoch;
    try {
      return await operation(isCurrent);
    } finally {
      if (state.epoch === operationEpoch) {
        state.busy = false;
      }
    }
  };

  return {
    handleExportProject: async () => {
      if (!input.ensureProjectBackupAvailable()) return;
      try {
        await runExclusive(async (isCurrent) => {
          const orchestration = await load();
          if (!isCurrent()) return;
          await orchestration.handleExportProject();
        });
      } catch (error) {
        input.setError(
          await resolveProjectArchiveErrorOrFallback(
            error,
            "프로젝트 내보내기 도구를 불러오지 못했어요.",
          ),
        );
      }
    },
    handleExportProjectArchive: async () => {
      if (!input.ensureProjectBackupAvailable()) return;
      try {
        await runExclusive(async (isCurrent) => {
          input.setProjectArchiveBusy(true);
          input.setProjectArchiveStatus(null);
          try {
            const orchestration = await load();
            if (!isCurrent()) return;
            await orchestration.handleExportProjectArchive();
          } finally {
            input.setProjectArchiveBusy(false);
          }
        });
      } catch (error) {
        const message = await resolveProjectArchiveErrorOrFallback(
          error,
          "프로젝트 archive 도구를 불러오지 못했어요.",
        );
        input.setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "export" });
        input.setError(message);
      }
    },
    handleImportProject: async (event) => {
      const file = event.currentTarget.files?.[0] ?? null;
      event.currentTarget.value = "";
      if (!file) return;
      const mutationTicket = input.captureStudioMutationTicket();
      try {
        return await runExclusive(async (isCurrent) => {
          input.setProjectArchiveBusy(true);
          input.setProjectArchiveStatus(null);
          try {
            const orchestration = await load();
            if (!isCurrent()) return "scope-changed" as const;
            return await orchestration.handleImportProject(file, mutationTicket);
          } finally {
            input.setProjectArchiveBusy(false);
          }
        });
      } catch (error) {
        const message = await resolveProjectArchiveErrorOrFallback(
          error,
          studioProjectArchiveImportCopy(
            "프로젝트 불러오기 도구를 불러오지 못했어요.",
            "Couldn't load the project import tool.",
          ),
        );
        input.setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "open" });
        input.setError(message);
      }
    },
    handleImportProjectArchive: async (event) => {
      const file = event.currentTarget.files?.[0] ?? null;
      event.currentTarget.value = "";
      if (!file) return;
      const mutationTicket = input.captureStudioMutationTicket();
      try {
        await runExclusive(async (isCurrent) => {
          input.setProjectArchiveBusy(true);
          input.setProjectArchiveStatus(null);
          try {
            const orchestration = await load();
            if (!isCurrent()) return;
            await orchestration.handleImportProjectArchive(file, mutationTicket);
          } finally {
            input.setProjectArchiveBusy(false);
          }
        });
      } catch (error) {
        const message = await resolveProjectArchiveErrorOrFallback(
          error,
          "프로젝트 archive 도구를 불러오지 못했어요.",
        );
        input.setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "open" });
        input.setError(message);
      }
    },
  };
}

/**
 * File capture stays synchronous, while canonical parsing, ZIP verification and 3D asset
 * restoration are fetched only after the artist explicitly chooses a project action.
 *
 * 안내 문구는 오케스트레이션 런타임과 같은 i18n 스코프("creator.studio.projectArchive")를 공유한다.
 * 런타임 모듈은 지연 로드 경계를 유지해야 하므로 헬퍼를 여기서 별도로 둔다.
 */
function studioProjectArchiveImportCopy(ko: string, en: string): string {
  return translateBilingualPair("creator.studio.projectArchive", ko, en);
}

export function useStudioProjectArchiveOrchestration(
  input: StudioProjectArchiveOrchestrationInput,
): StudioProjectArchiveOrchestration {
  const operationStateRef = useRef({ busy: false, epoch: 0 });
  return createStudioProjectArchiveIntentController(input, operationStateRef);
}
