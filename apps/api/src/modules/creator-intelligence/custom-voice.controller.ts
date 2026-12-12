import { Body, Controller, Delete, Get, Header, Headers, HttpException, Inject, Param, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import { z } from "zod";
import type { Request, Response } from "express";
import { LocalAuthRateLimiter } from "../auth/auth-rate-limit";
import { CreatorIntelligenceAdmissionError } from "./creator-intelligence-paid-admission";
import { CustomVoiceError } from "./custom-voice.repository";
import { CustomVoiceService } from "./custom-voice.service";

const limiter = new LocalAuthRateLimiter({ maximumIdentities: 10_000 });
function owner(value: string | undefined): string {
  if (!value?.trim()) throw new UnauthorizedException("복제 음성은 로그인한 계정에서만 사용할 수 있습니다.");
  const id = z.string().trim().min(1).max(240).parse(value);
  if (limiter.consume(`custom-voice:${id}`, 120, 60_000).status !== "accepted") throw new HttpException("잠시 뒤 다시 시도하세요.", 429);
  return id;
}
const idSchema = z.string().uuid();

@Controller("creator-intelligence/custom-voices")
export class CustomVoiceController {
  constructor(@Inject(CustomVoiceService) private readonly service: CustomVoiceService) {}
  private async execute<T>(run: () => Promise<T>): Promise<T> {
    try { return await run(); } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof z.ZodError) throw new HttpException("복제 음성 입력 형식을 확인해 주세요.", 400);
      if (error instanceof CustomVoiceError || error instanceof CreatorIntelligenceAdmissionError) throw new HttpException({ code: error.code, message: error.message }, error.status);
      throw new HttpException("복제 음성의 저장소 또는 공급자 응답을 확인하지 못했습니다. 자동으로 다시 요청하지 않았습니다.", 503);
    }
  }
  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Headers("x-user-id") userId: string | undefined) { return this.execute(() => this.service.list(owner(userId))); }

  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@Headers("x-user-id") userId: string | undefined, @Headers("idempotency-key") key: string | undefined, @Body() body: unknown) {
    // 등록 결과는 연결 종료 뒤에도 기록한다. 재접속은 조회만 수행하며 공급자 등록을 재전송하지 않는다.
    return this.execute(() => this.service.create(owner(userId), key, body));
  }
  @Post(":id/refresh")
  @Header("Cache-Control", "private, no-store")
  refresh(@Headers("x-user-id") userId: string | undefined, @Param("id") id: string) {
    return this.execute(() => this.service.refresh(owner(userId), idSchema.parse(id)));
  }
  @Delete(":id")
  @Header("Cache-Control", "private, no-store")
  remove(@Headers("x-user-id") userId: string | undefined, @Param("id") id: string) {
    return this.execute(() => this.service.remove(owner(userId), idSchema.parse(id)));
  }
  @Post(":id/convert")
  @Header("Cache-Control", "private, no-store")
  async convert(@Headers("x-user-id") userId: string | undefined, @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined, @Body() body: unknown, @Req() request: Request,
    @Res({ passthrough: true }) response: Response) {
    const controller = new AbortController(); const abort = () => controller.abort();
    const close = () => { if (!response.writableEnded) abort(); };
    request.once("aborted", abort); response.once("close", close);
    if (request.aborted || response.destroyed) abort();
    try { return await this.execute(() => this.service.convert(owner(userId), idSchema.parse(id), key, body, controller.signal)); }
    finally { request.off("aborted", abort); response.off("close", close); }
  }
  @Post(":id/synthesize")
  @Header("Cache-Control", "private, no-store")
  async synthesize(@Headers("x-user-id") userId: string | undefined, @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined, @Body() body: unknown, @Req() request: Request) {
    const controller = new AbortController(); const abort = () => controller.abort();
    request.once("aborted", abort); if (request.aborted) abort();
    try { return await this.execute(() => this.service.synthesize(owner(userId), idSchema.parse(id), key, body, controller.signal)); }
    finally { request.off("aborted", abort); }
  }
}
