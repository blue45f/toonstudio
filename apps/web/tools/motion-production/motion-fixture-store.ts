import { createMotionProductionRepository } from "../../src/domains/creator/generative/motion-production-store";
import { createMotionWorkflowRepository } from "../../src/domains/creator/generative/motion-workflow-storage";

// 실제 작업 기록·노드 참조·저장 버전 검증을 유지하고 브라우저 검증 탭의 데이터만 메모리에 둔다.
const records = new Map<string, string>();
export const motionProductionRepository = createMotionProductionRepository({
  acquireMetadata: async () => ({
    get: async (key) => records.get(key) ?? null,
    set: async (key, value) => { records.set(key, value); },
    delete: async (key) => { records.delete(key); },
  }),
  acquireAssets: async () => { throw new Error("실제 원본 저장은 별도 단위 테스트에서 검사합니다."); },
});
export type MotionProductionRepository = typeof motionProductionRepository;

const workflows = new Map<string, string>();
export const motionWorkflowRepository = createMotionWorkflowRepository({
  database: async () => ({
    kvGet: async (namespace, key) => workflows.get(namespace + ":" + key) ?? null,
    kvCompareAndSet: async (namespace, key, expected, next) => {
      const id = namespace + ":" + key;
      if ((workflows.get(id) ?? null) !== expected) return false;
      if (next === null) workflows.delete(id); else workflows.set(id, next);
      return true;
    },
  }),
});
