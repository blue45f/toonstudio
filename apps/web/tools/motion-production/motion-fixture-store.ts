import type { MotionJob } from "../../src/domains/creator/generative/motion-production-contract";

const records = new Map<string, MotionJob[]>();
export const motionProductionRepository = {
  async list(scope: string): Promise<MotionJob[]> { return structuredClone(records.get(scope) ?? []); },
  async upsert(scope: string, job: MotionJob) {
    const jobs = records.get(scope) ?? [];
    records.set(scope, [...jobs.filter((entry) => entry.id !== job.id), structuredClone(job)]);
  },
  async saveArtifact(): Promise<NonNullable<MotionJob["artifact"]>> { throw new Error("실제 원본 저장은 별도 단위 테스트에서 검사합니다."); },
  async loadArtifact(): Promise<Blob> { throw new Error("실제 원본 저장은 별도 단위 테스트에서 검사합니다."); },
};
export type MotionProductionRepository = typeof motionProductionRepository;
