/** 실제 로컬 저장·전달 상태를 읽는다. 실행기나 저장소를 대체하지 않는다. */
export const creatorWorkflowBrowser = {
  async readMotionState(ownerId: string, projectId: string, syntheticKey: string) {
    const [{ motionScope }, { motionProductionRepository }, { motionWorkflowRepository }] = await Promise.all([
      import("@/domains/creator/generative/motion-production-contract"),
      import("@/domains/creator/generative/motion-production-store"),
      import("@/domains/creator/generative/motion-workflow-storage"),
    ]);
    const scope = motionScope(ownerId, projectId, syntheticKey);
    const [jobs, references, saved] = await Promise.all([
      motionProductionRepository.list(scope), motionProductionRepository.listWorkflowReferences(scope),
      motionWorkflowRepository.load({ ownerId, projectId }),
    ]);
    return { scope, jobs, references, graph: saved?.value ?? null, revision: saved?.revision ?? null };
  },
  async readModelerBrief() {
    const [{ readModelerImageHandoff }, { currentModelerImageHandoffScope }] = await Promise.all([
      import("@/domains/creator/ai-assist/modeler-image-handoff"),
      import("@/domains/creator/ai-assist/use-modeler-image-handoff-scope"),
    ]);
    const query = new URLSearchParams(location.search); const id = query.get("modelerBrief");
    const scope = currentModelerImageHandoffScope(query.get("id") ?? query.get("projectId") ?? "local");
    return { scope, handoff: id ? readModelerImageHandoff(id, scope) : null };
  },
};
