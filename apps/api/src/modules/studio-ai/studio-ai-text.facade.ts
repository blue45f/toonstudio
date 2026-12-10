import { Inject, Injectable } from "@nestjs/common";

import { StudioAiService } from "./studio-ai.service";

export interface StudioAiTextRequest {
  readonly userId: string;
  readonly system: string;
  readonly user: string;
  readonly dataClass: "public" | "private";
  readonly operationId: string;
  readonly signal: AbortSignal;
}

export interface StudioAiTextResult {
  readonly content: string;
  readonly provider: string;
  readonly model: string;
}

/** 명시적으로 요청한 관리형 텍스트 기능만 기존 제공자·전송·예산·원장 경계에 연결한다. */
@Injectable()
export class StudioAiTextFacade {
  constructor(
    @Inject(StudioAiService) private readonly studioAi: Pick<StudioAiService, "complete">,
  ) {}

  async complete(input: StudioAiTextRequest): Promise<StudioAiTextResult> {
    const result = await this.studioAi.complete(input.userId, {
      task: "assistant",
      promptVersion: 1,
      system: input.system,
      user: input.user,
      dataClass: input.dataClass,
      maxCredits: 0,
      allowTrainingProviders: false,
    }, input.operationId, input.signal);
    return { content: result.content, provider: result.provider, model: result.model };
  }
}
