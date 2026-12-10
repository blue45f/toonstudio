import { createContext, useContext } from "react";
import type { MotionProductionManager, MotionProductionSnapshot } from "./motion-production-manager";
import type { MotionWorkflowExecutionState, MotionWorkflowJobReference } from "./motion-workflow-execution";

export interface MotionProductionRuntime {
  readonly ownerId: string; readonly projectId: string;
  readonly apiKey: string; readonly setApiKey: (key: string) => void;
  readonly connectionRevision: number;
  readonly scope: string | null; readonly manager: MotionProductionManager | null;
  readonly state: MotionProductionSnapshot;
  readonly references: readonly MotionWorkflowJobReference[];
  readonly referencesReady: boolean; readonly referencesError: string;
  readonly current: () => boolean;
  readonly readWorkflowState: () => Promise<MotionWorkflowExecutionState>;
  readonly bindWorkflowReference: (reference: MotionWorkflowJobReference) => Promise<void>;
  readonly refresh: () => Promise<void>;
}
export const MotionProductionContext = createContext<MotionProductionRuntime | null>(null);
export function useOptionalMotionProductionRuntime() { return useContext(MotionProductionContext); }
export function useMotionProductionRuntime() {
  const runtime = useOptionalMotionProductionRuntime();
  if (!runtime) throw new Error("영상 제작 작업 공간을 먼저 열어 주세요.");
  return runtime;
}
