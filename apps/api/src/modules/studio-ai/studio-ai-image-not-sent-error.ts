import { HttpException } from "@nestjs/common";

export type StudioAiImageNotSentCode =
  | "FREE_AI_ADMISSION_UNAVAILABLE"
  | "FREE_AI_USAGE_LEDGER_UNAVAILABLE"
  | "REQUEST_CANCELLED_BEFORE_SEND";

/** 이미지 제공자 호출 전에 끝났음을 서비스 내부에서만 증명하는 오류다. */
export class StudioAiImageNotSentError extends HttpException {
  constructor(error: HttpException, code: StudioAiImageNotSentCode) {
    const response = error.getResponse();
    super({ ...(typeof response === "string" ? { message: response } : response), code }, error.getStatus());
  }
}
