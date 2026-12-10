import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Inject, Param, Post, Put, Req, Res, UnauthorizedException } from "@nestjs/common";
import {
  scenarioNodeChatEditRequestSchema, scenarioNodeContiRequestSchema, scenarioNodeDispatchRequestSchema,
  scenarioNodeParseRequestSchema, scenarioNodeRetakeRequestSchema, scenarioNodeSaveProjectRequestSchema,
  scenarioNodeSynopsisRequestSchema, scenarioNodeWriterRequestSchema,
} from "@toonstudio/contracts/scenario-node-pipeline";
import type { Request, Response } from "express";

import { parseScenarioRequest, StudioScenarioNodeService } from "./studio-scenario-node.service";
import { scenarioNodeComfyUploadRequestSchema } from "./studio-scenario-upload-contract";

/** 전역 sessionAuth가 서명 세션과 대조한 actor만 사용한다. 본문에는 계정 ID를 받지 않는다. */
function requireUser(userId: string | undefined): string {
  const clean = userId?.trim();
  if (!clean) throw new UnauthorizedException({ code: "AUTH_REQUIRED", message: "시나리오를 저장하거나 실행하려면 로그인해 주세요." });
  return clean;
}
async function withClientAbort<T>(request: Request, response: Response, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController(); const abort = () => controller.abort(); const close = () => { if (!response.writableEnded) abort(); };
  request.once("aborted", abort); response.once("close", close);
  if (request.aborted || response.destroyed) abort();
  try { return await run(controller.signal); } finally { request.off("aborted", abort); response.off("close", close); }
}

@Controller("studio-ai/scenario-node")
export class StudioScenarioNodeController {
  constructor(@Inject(StudioScenarioNodeService) private readonly service: StudioScenarioNodeService) {}
  @Get("projects")
  @Header("Cache-Control", "no-store, max-age=0")
  list(@Headers("x-user-id") userId: string | undefined) { return this.service.listProjects(requireUser(userId)); }
  @Get("projects/:projectId")
  @Header("Cache-Control", "no-store, max-age=0")
  project(@Headers("x-user-id") userId: string | undefined, @Param("projectId") id: string) { return this.service.getProject(requireUser(userId), id); }
  @Put("projects/:projectId")
  @Header("Cache-Control", "no-store, max-age=0")
  save(@Headers("x-user-id") userId: string | undefined, @Param("projectId") id: string, @Body() body: unknown) {
    const actor = requireUser(userId); return this.service.saveProject(actor, id, parseScenarioRequest(scenarioNodeSaveProjectRequestSchema, body));
  }
  @Get("runtime-status")
  @Header("Cache-Control", "no-store, max-age=0")
  runtimeStatus(@Headers("x-user-id") userId: string | undefined) { requireUser(userId); return this.service.runtimeStatus(); }
  @Get("dispatches/:requestId")
  @Header("Cache-Control", "no-store, max-age=0")
  dispatchStatus(@Headers("x-user-id") userId: string | undefined, @Param("requestId") id: string) { return this.service.getDispatch(requireUser(userId), id); }
  @Post("upload-comfy-input")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  uploadComfyInput(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const actor = requireUser(userId); const input = parseScenarioRequest(scenarioNodeComfyUploadRequestSchema, body);
    return withClientAbort(request, response, (signal) => this.service.uploadComfyInputImage(actor, input, signal));
  }
  @Post("dispatch-comfy")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  dispatch(@Headers("x-user-id") userId: string | undefined, @Headers("idempotency-key") key: string | undefined, @Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const actor = requireUser(userId); const input = parseScenarioRequest(scenarioNodeDispatchRequestSchema, body);
    return withClientAbort(request, response, (signal) => this.service.dispatchComfyContiWorkflow(actor, input, key, signal));
  }
  @Post("parse")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  parse(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { const actor = requireUser(userId); return this.service.parseScenario(actor, parseScenarioRequest(scenarioNodeParseRequestSchema, body)); }
  @Post("synopsis-assist")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  synopsis(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { requireUser(userId); return this.service.analyzeSynopsis(parseScenarioRequest(scenarioNodeSynopsisRequestSchema, body)); }
  @Post("chat-edit")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  chat(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { const actor = requireUser(userId); return this.service.chatEditScene(actor, parseScenarioRequest(scenarioNodeChatEditRequestSchema, body)); }
  @Post("writer-batch")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  writer(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { const actor = requireUser(userId); return this.service.batchGenerateWriterBeats(actor, parseScenarioRequest(scenarioNodeWriterRequestSchema, body)); }
  @Post("conti-batch")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  conti(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { const actor = requireUser(userId); return this.service.batchGenerateContiCuts(actor, parseScenarioRequest(scenarioNodeContiRequestSchema, body)); }
  @Post("retake")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  retake(@Headers("x-user-id") userId: string | undefined, @Body() body: unknown) { const actor = requireUser(userId); return this.service.manageDirectorShotRetake(actor, parseScenarioRequest(scenarioNodeRetakeRequestSchema, body)); }
}
