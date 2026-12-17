import { Body, Controller, Get, Headers, Inject, Param, Post } from "@nestjs/common";

import {
  HandoffProofAndGuestService,
  type VerifiedAssetEntryInput,
} from "./handoff-guest-proof.service";

/**
 * 토큰과 다이제스트는 경로·쿼리가 아니라 본문으로 받는다. 경로에 실으면
 * 요청 로그와 오류 응답에 자격 증명이 평문으로 남는다.
 */
@Controller("studio-ecosystem")
export class HandoffProofAndGuestController {
  constructor(
    @Inject(HandoffProofAndGuestService)
    private readonly proofService: HandoffProofAndGuestService,
  ) {}

  @Post("handoff/rights-certificate")
  issueCertificate(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      workTitle: string;
      episodeLabel: string;
      creatorName: string;
      verifiedAssets: VerifiedAssetEntryInput[];
      zeroUnauthorizedAiConfirmed: boolean;
    },
  ) {
    return this.proofService.issueDeliveryRightsCertificate(body, userId);
  }

  @Post("handoff/rights-certificate/verify")
  verifyCertificate(
    @Body() body: { certificateId: string; digest?: string },
  ) {
    return this.proofService.verifyDeliveryRightsCertificate(
      body?.certificateId,
      body?.digest,
    );
  }

  @Post("handoff/guest-links")
  createGuestLink(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      workspaceId: string;
      episodeCutLabel: string;
      ttlHours?: number;
    },
  ) {
    return this.proofService.createGuestReviewLink(body, userId);
  }

  @Post("handoff/guest-links/session")
  getGuestSession(@Body() body: { token: string }) {
    return this.proofService.getGuestReviewSession(body?.token);
  }

  @Post("handoff/guest-links/pins")
  submitGuestPin(
    @Body()
    body: {
      token: string;
      reviewerLabel: string;
      cutNumber: number;
      noteKo: string;
      mandatory?: boolean;
    },
  ) {
    return this.proofService.submitGuestReviewPin(body?.token, body);
  }

  @Post("handoff/guest-links/revoke")
  revokeGuestLink(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { token: string },
  ) {
    return this.proofService.revokeGuestReviewLink(body?.token, userId);
  }

  @Get("handoff/byok/:workspaceId")
  getByokPolicy(
    @Headers("x-user-id") userId: string | undefined,
    @Param("workspaceId") workspaceId: string,
  ) {
    return this.proofService.getStudioByokPolicy(workspaceId, userId);
  }

  @Post("handoff/byok/:workspaceId")
  configureByokPolicy(
    @Headers("x-user-id") userId: string | undefined,
    @Param("workspaceId") workspaceId: string,
    @Body()
    body: {
      enabled: boolean;
      provider: "openai" | "anthropic" | "gemini" | "local";
      keyTailHint?: string;
    },
  ) {
    return this.proofService.configureStudioByokPolicy(
      { enabled: body?.enabled, provider: body?.provider, keyTailHint: body?.keyTailHint, workspaceId },
      userId,
    );
  }
}
