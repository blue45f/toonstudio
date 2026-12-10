import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import {
  DEFAULT_TONE_STYLE_PROFILES, analyzeSynopsisIntoProjectBlueprint, appendDirectorShotRetake, applyScopedSceneChatEdit,
  batchGenerateAllContiCuts, batchGenerateAllWriterBeats, computeDirectorShotYieldMetrics, exportComfyUiContiWorkflowJson,
  parseScenarioToNodeGraph, selectDirectorShotRetakeIndex, scenarioNodeChatEditRequestSchema, scenarioNodeContiRequestSchema,
  scenarioNodeDispatchRequestSchema, scenarioNodeGraphDocumentSchema, scenarioNodeIdempotencyKeySchema,
  scenarioNodeIdSchema, scenarioNodeParseRequestSchema, scenarioNodeRetakeRequestSchema,
  scenarioNodeSaveProjectRequestSchema, scenarioNodeSynopsisRequestSchema, scenarioNodeWriterRequestSchema,
  type ScenarioNodeDispatchResponse, type ScenarioNodeGraphDocument, type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";
import type { z } from "zod";

import { ScenarioProjectConflict, STUDIO_SCENARIO_PROJECTS, scenarioHash, type ScenarioProjectRepository } from "./studio-scenario-project.repository";
import { StudioScenarioRuntimeGateway, validateScenarioRuntimeBaseUrl } from "./studio-scenario-runtime-gateway";
import { SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES, scenarioNodeComfyUploadRequestSchema } from "./studio-scenario-upload-contract";

export function parseScenarioRequest<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException({ code: "INVALID_SCENARIO_INPUT", message: result.error.issues[0]?.message ?? "시나리오 입력 형식을 확인해 주세요." });
  return result.data;
}
function applyPlan<T>(run: () => T): T {
  try { return run(); }
  catch { throw new BadRequestException({ code: "INVALID_SCENARIO_OPERATION", message: "씬·컷·샷 선택과 원고 크기, 문체 프로필을 확인해 주세요. 기존 저장본은 변경하지 않았어요." }); }
}
function profile(id?: string): ToneStyleProfile {
  const selected = DEFAULT_TONE_STYLE_PROFILES.find((item) => item.id === (id ?? DEFAULT_TONE_STYLE_PROFILES[0]?.id));
  if (!selected) throw new BadRequestException({ code: "INVALID_TONE_PROFILE", message: "문체 프로필을 찾을 수 없어요." });
  return selected;
}

@Injectable()
export class StudioScenarioNodeService {
  constructor(
    @Inject(STUDIO_SCENARIO_PROJECTS) private readonly projects: ScenarioProjectRepository,
    @Inject(StudioScenarioRuntimeGateway) private readonly runtimeGateway: StudioScenarioRuntimeGateway,
  ) {}
  private async storage<T>(run: () => Promise<T>): Promise<T> {
    try { await this.projects.ready(); return await run(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof ScenarioProjectConflict) {
        if (error.code === "project-missing") throw new NotFoundException({ code: "SCENARIO_PROJECT_NOT_FOUND", message: "저장된 시나리오를 찾을 수 없어요." });
        throw new ConflictException({ code: "SCENARIO_" + error.code.replaceAll("-", "_").toUpperCase(), message: error.code === "revision-conflict" ? "다른 창에서 저장본을 변경했어요. 현재 원고를 보관한 뒤 저장본을 다시 불러와 주세요." : "시나리오 저장·실행 조건을 확인해 주세요. 기존 원고와 실행 영수증은 보존했어요." });
      }
      throw new ServiceUnavailableException({ code: "SCENARIO_STORAGE_UNAVAILABLE", message: "시나리오 저장소에 연결하지 못했어요. 로컬 원고를 보존한 채 다시 시도해 주세요." });
    }
  }
  async getProject(userId: string, projectId: string) {
    parseScenarioRequest(scenarioNodeIdSchema, projectId);
    const found = await this.storage(() => this.projects.get(userId, projectId));
    if (!found) throw new NotFoundException({ code: "SCENARIO_PROJECT_NOT_FOUND", message: "이 계정의 저장된 시나리오를 찾을 수 없어요." });
    return found;
  }
  listProjects(userId: string) { return this.storage(() => this.projects.list(userId)); }
  saveProject(userId: string, projectId: string, body: unknown) {
    parseScenarioRequest(scenarioNodeIdSchema, projectId);
    const input = parseScenarioRequest(scenarioNodeSaveProjectRequestSchema, body);
    if (input.graph.projectId !== projectId) throw new BadRequestException({ code: "SCENARIO_PROJECT_ID_MISMATCH", message: "원고와 저장 대상 ID가 달라요." });
    return this.storage(() => this.projects.save(userId, input.graph, input.expectedRevision));
  }
  async parseScenario(userId: string, body: unknown) {
    const input = parseScenarioRequest(scenarioNodeParseRequestSchema, body);
    const graph = applyPlan(() => parseScenarioToNodeGraph(input));
    const saved = await this.storage(() => this.projects.save(userId, graph, 0));
    return { ...saved, yieldMetrics: computeDirectorShotYieldMetrics(graph) };
  }
  analyzeSynopsis(body: unknown) { return analyzeSynopsisIntoProjectBlueprint(parseScenarioRequest(scenarioNodeSynopsisRequestSchema, body)); }
  private savePlan(userId: string, graph: ScenarioNodeGraphDocument, revision: number) {
    const checked = parseScenarioRequest(scenarioNodeGraphDocumentSchema, graph);
    return this.storage(() => this.projects.save(userId, checked, revision));
  }
  async chatEditScene(userId: string, body: unknown) {
    const input = parseScenarioRequest(scenarioNodeChatEditRequestSchema, body);
    const stored = await this.getProject(userId, input.projectId);
    const result = applyPlan(() => applyScopedSceneChatEdit({ ...input, graph: stored.graph }));
    const saved = await this.savePlan(userId, result.graph, input.expectedRevision);
    return { ...result, ...saved, yieldMetrics: computeDirectorShotYieldMetrics(saved.graph) };
  }
  async batchGenerateWriterBeats(userId: string, body: unknown) {
    const input = parseScenarioRequest(scenarioNodeWriterRequestSchema, body);
    const stored = await this.getProject(userId, input.projectId); const tone = input.customToneProfile ?? profile(input.toneProfileId);
    const graph = applyPlan(() => batchGenerateAllWriterBeats(stored.graph, tone));
    const saved = await this.savePlan(userId, graph, input.expectedRevision);
    return { ...saved, appliedToneProfile: tone };
  }
  async batchGenerateContiCuts(userId: string, body: unknown) {
    const input = parseScenarioRequest(scenarioNodeContiRequestSchema, body);
    const stored = await this.getProject(userId, input.projectId);
    const graph = applyPlan(() => batchGenerateAllContiCuts(stored.graph, input));
    const comfyWorkflowJson = graph.scenes.every((scene) => scene.cuts.every((cut) => cut.comfyWorkflowTarget === "comfyui-sdxl-controlnet")) ? applyPlan(() => exportComfyUiContiWorkflowJson(graph)) : null;
    const saved = await this.savePlan(userId, graph, input.expectedRevision);
    return { ...saved, comfyWorkflowJson };
  }
  async manageDirectorShotRetake(userId: string, body: unknown) {
    const input = parseScenarioRequest(scenarioNodeRetakeRequestSchema, body);
    const stored = await this.getProject(userId, input.projectId);
    const graph = applyPlan(() => input.action === "select" ? selectDirectorShotRetakeIndex(stored.graph, input.shotId, input.versionIndex) : appendDirectorShotRetake(stored.graph, input.shotId, input.variationNoteKo));
    const saved = await this.savePlan(userId, graph, input.expectedRevision);
    return { ...saved, yieldMetrics: computeDirectorShotYieldMetrics(graph) };
  }
  async uploadComfyInputImage(userId: string, body: unknown, signal?: AbortSignal, env: NodeJS.ProcessEnv = process.env) {
    const input = parseScenarioRequest(scenarioNodeComfyUploadRequestSchema, body);
    const stored = await this.getProject(userId, input.projectId);
    if (stored.revision !== input.expectedRevision) throw new ConflictException({ code: "SCENARIO_REVISION_CONFLICT", message: "다른 창에서 원고를 변경했어요. 저장본을 확인한 뒤 이미지를 올려 주세요." });
    signal?.throwIfAborted();
    const bytes = Buffer.from(input.imageBase64, "base64");
    if (bytes.length > SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES || bytes.toString("base64") !== input.imageBase64) throw new BadRequestException({ code: "INVALID_SCENARIO_INPUT", message: "이미지는 8MiB 이하의 올바른 base64로 보내 주세요." });
    return this.runtimeGateway.uploadComfyInputImage({ bytes, rawFileName: input.fileName, overwrite: false }, env, signal);
  }
  async runtimeStatus(env: NodeJS.ProcessEnv = process.env) { return { endpoints: await this.runtimeGateway.probeAllConfiguredRuntimes(env) }; }
  async getDispatch(userId: string, id: string) {
    parseScenarioRequest(scenarioNodeIdSchema, id);
    const receipt = await this.storage(() => this.projects.getDispatch(userId, id));
    if (!receipt) throw new NotFoundException({ code: "SCENARIO_DISPATCH_NOT_FOUND", message: "이 계정의 실행 영수증을 찾을 수 없어요." });
    return receipt;
  }
  async dispatchComfyContiWorkflow(userId: string, body: unknown, key: unknown, signal?: AbortSignal, env: NodeJS.ProcessEnv = process.env): Promise<ScenarioNodeDispatchResponse> {
    const input = parseScenarioRequest(scenarioNodeDispatchRequestSchema, body);
    const idempotencyKey = parseScenarioRequest(scenarioNodeIdempotencyKeySchema, key);
    const stored = await this.getProject(userId, input.projectId);
    const exported = stored.revision === input.expectedRevision
      ? applyPlan(() => JSON.parse(exportComfyUiContiWorkflowJson(stored.graph, input.cutId, {
          templateId: input.templateId,
          controlNetName: input.controlNetName,
          guideImageName: input.guideImageName,
          faceReferenceImageName: input.faceReferenceImageName,
          wanUnetName: input.wanUnetName,
        })) as { workflow: Record<string, unknown> })
      : null;
    if (!env.STUDIO_COMFYUI_API_URL?.trim()) throw new ServiceUnavailableException({ code: "SCENARIO_RUNTIME_UNCONFIGURED", message: "서버 ComfyUI 주소가 설정되지 않았어요." });
    validateScenarioRuntimeBaseUrl(env.STUDIO_COMFYUI_API_URL, env); signal?.throwIfAborted();
    const claimed = await this.storage(() => this.projects.claimDispatch({ userId, projectId: input.projectId, revision: input.expectedRevision, keyHash: scenarioHash(idempotencyKey), requestHash: scenarioHash(JSON.stringify(input)) }));
    if (claimed.replayed) return claimed;
    let result: { promptId: string; origin: string } | null;
    try {
      signal?.throwIfAborted();
      if (!exported) throw new Error("scenario-revision-changed");
      result = await this.runtimeGateway.submitComfyWorkflow(exported.workflow, claimed.requestId, env, signal);
    } catch { result = null; }
    try { return await this.projects.completeDispatch(userId, claimed.requestId, result); }
    catch {
      // 실제 제공자 영수증을 받았다면 DB 실패로 버리지 않는다. 같은 키는 이미 기록돼 재제출되지 않는다.
      return { ...claimed, state: result ? "accepted" : "unknown", promptId: result?.promptId ?? null, origin: result?.origin ?? null, receiptStored: false };
    }
  }
}
