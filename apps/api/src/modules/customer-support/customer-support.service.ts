import {
  BadRequestException, ForbiddenException, HttpException, Inject, Injectable, Optional,
  ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";

import { resolveStudioAiPremiumConfig } from "../studio-ai/studio-ai-premium-config";
import { StudioFreeAiZeroBillRouter } from "../studio-ai/studio-free-ai-zero-bill-router";
import { FREE_AI_SYSTEM_PROMPT, isSafeFreeAiReply } from "./customer-support-chat.service";
import {
  SUPPORT_CHAT_KNOWLEDGE_BASE,
  classifySupportTopic,
  maskSensitiveSupportText,
} from "./customer-support-chat-kb";
import { CustomerSupportAiService } from "./customer-support-ai.service";
import { customerSupportAiContext } from "./customer-support-ai-context";
import { CUSTOMER_SUPPORT_REPOSITORY } from "./customer-support.repository";
import { adminSupportStatusSchema, createSupportSchema, sendSupportSchema, supportListSchema, supportParamsSchema } from "./customer-support.dto";

import type { CustomerSupportRepository } from "./customer-support.repository";
import type { SupportAdminAiStatus, SupportAiError, SupportConversationDetail, SupportConversationStatus, SupportMessage } from "@toonstudio/contracts/customer-support";
import type { z } from "zod";

/** 무료 안내 대체 답변임을 밝히는 표시. 프리미엄 AI 답변이 아님을 사용자에게 알린다. */
const SUPPORT_AI_FREE_FALLBACK_LABEL = "【무료 AI 안내】 ";

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException("문의 입력 내용을 확인해 주세요.");
  return result.data;
}

@Injectable()
export class CustomerSupportService {
  constructor(
    @Inject(CUSTOMER_SUPPORT_REPOSITORY) private readonly repository: CustomerSupportRepository,
    @Inject(CustomerSupportAiService) private readonly ai: CustomerSupportAiService,
    @Optional() @Inject(StudioFreeAiZeroBillRouter) private readonly router?: StudioFreeAiZeroBillRouter,
  ) {}

  /** 무료 안내 대체 답변 사용 여부. 명시적으로 끄지 않는 한 켜져 있다. */
  private freeFallbackEnabled(): boolean {
    return process.env.CUSTOMER_SUPPORT_AI_FREE_FALLBACK_ENABLED?.trim().toLowerCase() !== "false";
  }

  private user(userId: string | undefined): string {
    if (!userId?.trim()) throw new UnauthorizedException("로그인이 필요해요.");
    return userId;
  }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      // PostgreSQL 문장·접속 정보·사용자 내용이 응답에 포함되지 않도록 고정 오류만 보낸다.
      throw new ServiceUnavailableException({ code: "SUPPORT_UNAVAILABLE", message: "문의를 불러오거나 저장할 수 없어요. 잠시 후 다시 시도해 주세요." });
    }
  }

  private async operator(userId: string | undefined): Promise<string> {
    const id = this.user(userId);
    if (!(await this.repository.isOperator(id))) throw new ForbiddenException("운영자 권한이 필요해요.");
    return id;
  }

  status(userId?: string) {
    this.user(userId);
    return { ai: this.ai.status() };
  }

  /** 관리자 전용 AI 문의 응대 상태. 프리미엄 사용량·무료 채팅·대체 답변 여부를 한 번에 보여준다. */
  async aiStatus(userId: string | undefined): Promise<SupportAdminAiStatus> {
    await this.operator(userId);
    const premium = resolveStudioAiPremiumConfig();
    const premiumStatus = this.ai.status();
    const usage = await this.repository.aiUsage();
    const free = this.router?.getFreeQuotaStatus() ?? null;
    return {
      premium: {
        available: premiumStatus.available,
        reason: premiumStatus.reason,
        model: premium.model,
        daily: {
          requests: usage.today.requests,
          requestsLimit: premium.limits.globalDailyRequests,
          tokens: usage.today.tokens,
          tokensLimit: premium.limits.globalDailyTokens,
        },
        monthly: {
          requests: usage.month.requests,
          requestsLimit: premium.limits.globalMonthlyRequests,
          tokens: usage.month.tokens,
          tokensLimit: premium.limits.globalMonthlyTokens,
        },
      },
      freeChat: {
        activeCloudCount: free?.summary.activeCloudCount ?? 0,
        configuredCloudCount: free?.summary.configuredCloudCount ?? 0,
        blockedCloudCount: free?.summary.blockedCloudCount ?? 0,
        localFallbackReady: free?.summary.localFallbackReady ?? true,
      },
      freeFallbackEnabled: this.freeFallbackEnabled(),
    };
  }

  list(userId: string | undefined, input: unknown, admin = false) {
    return this.safe(async () => {
      const actor = admin ? await this.operator(userId) : this.user(userId);
      const query = parse(supportListSchema, input);
      return this.repository.list(admin ? null : actor, query.status, query.limit, query.offset);
    });
  }

  create(userId: string | undefined, input: unknown) {
    return this.safe(async () => {
      const actor = this.user(userId);
      return this.repository.create(actor, parse(createSupportSchema, input));
    });
  }

  detail(userId: string | undefined, conversationId: string, admin = false) {
    return this.safe(async () => {
      const actor = admin ? await this.operator(userId) : this.user(userId);
      const { id } = parse(supportParamsSchema, { id: conversationId });
      return this.repository.detail(id, admin ? null : actor);
    });
  }

  send(userId: string | undefined, conversationId: string, input: unknown, admin = false) {
    return this.safe(async () => {
      const actor = admin ? await this.operator(userId) : this.user(userId);
      const { id } = parse(supportParamsSchema, { id: conversationId });
      const inserted = await this.repository.send(id, actor, parse(sendSupportSchema, input), admin);
      const detail = await this.repository.detail(id, admin ? null : actor);
      if (!admin && inserted && detail.conversation.status === "ai") return this.answer(id, actor);
      return detail;
    });
  }

  retry(userId: string | undefined, conversationId: string) {
    return this.safe(async () => {
      const actor = this.user(userId);
      const { id } = parse(supportParamsSchema, { id: conversationId });
      // 제공자 설정을 확인하기 전에 반드시 소유권부터 검증한다.
      await this.repository.detail(id, actor);
      return this.answer(id, actor);
    });
  }

  setStatus(userId: string | undefined, conversationId: string, status: SupportConversationStatus, admin = false) {
    return this.safe(async () => {
      const actor = admin ? await this.operator(userId) : this.user(userId);
      const { id } = parse(supportParamsSchema, { id: conversationId });
      if (admin) parse(adminSupportStatusSchema, { status });
      else if (status !== "waiting" && status !== "closed") throw new BadRequestException("문의 상태를 확인해 주세요.");
      await this.repository.setStatus(id, admin ? null : actor, status);
      return this.repository.detail(id, admin ? null : actor);
    });
  }

  setAdminStatus(userId: string | undefined, conversationId: string, input: unknown) {
    return this.safe(async () => {
      await this.operator(userId);
      const { status } = parse(adminSupportStatusSchema, input);
      return this.setStatus(userId, conversationId, status, true);
    });
  }

  private async answer(id: string, actor: string): Promise<SupportConversationDetail> {
    if (this.ai.status().available) {
      const reservation = await this.repository.reserveAi(id, actor);
      if (reservation.error) {
        // 일일·월 한도에 걸리면 무료 안내로 대체 답변한다. 실행 중인 예약(BUSY)은 건드리지 않는다.
        if (reservation.error.code === "SUPPORT_AI_LIMIT") {
          return this.answerWithFreeFallback(id, actor, reservation.error);
        }
        return { ...await this.repository.detail(id, actor), aiError: reservation.error };
      }
      if (!reservation.lease || !reservation.messages) return this.repository.detail(id, actor);
      const { lease, messages } = reservation;
      let content: string;
      try { content = await this.ai.answer(customerSupportAiContext(messages)); }
      catch {
        await this.repository.finishAi(id, lease);
        const detail = await this.repository.detail(id, actor);
        return detail.conversation.status === "ai"
          ? { ...detail, aiError: { code: "SUPPORT_AI_UNAVAILABLE", message: "질문은 저장했지만 AI 답변을 받지 못했어요. 답변을 다시 요청하거나 1:1 문의로 전환해 주세요." } }
          : detail;
      }
      await this.repository.finishAi(id, lease, content);
      return this.repository.detail(id, actor);
    }
    return this.answerWithFreeFallback(id, actor);
  }

  /**
   * 프리미엄 AI가 꺼졌거나 한도에 걸렸을 때 무료 안내로 답변한다.
   * 무료 클라우드 AI가 살아 있으면 생성 답변이, 없으면 지식 안내가 나온다. 둘 다 ₩0이다.
   * 대체 답변이 안 되면 조용히 넘기지 않고 기존 AI 불가 오류를 돌려준다.
   */
  private async answerWithFreeFallback(
    id: string,
    actor: string,
    premiumError?: SupportAiError,
  ): Promise<SupportConversationDetail> {
    const detail = await this.repository.detail(id, actor);
    const unavailable: SupportAiError = premiumError ?? {
      code: "SUPPORT_AI_UNAVAILABLE",
      message: "AI 상담을 지금 이용할 수 없어요. 1:1 문의로 전환해 주세요.",
    };
    if (detail.conversation.status !== "ai" || !this.freeFallbackEnabled()) {
      return { ...detail, aiError: unavailable };
    }
    const lastUser = [...detail.messages].reverse().find((item) => item.role === "user");
    if (!lastUser) return { ...detail, aiError: unavailable };
    try {
      const reply = await this.freeAnswer(lastUser.content, detail.messages);
      if (!reply) return { ...detail, aiError: unavailable };
      const saved = await this.repository.saveAssistantMessage(id, actor, reply);
      if (!saved) return { ...detail, aiError: unavailable };
      return this.repository.detail(id, actor);
    } catch {
      return { ...detail, aiError: unavailable };
    }
  }

  private async freeAnswer(question: string, history: SupportMessage[]): Promise<string | null> {
    const sanitized = maskSensitiveSupportText(question);
    const classification = classifySupportTopic(sanitized.masked);
    const kb = SUPPORT_CHAT_KNOWLEDGE_BASE[classification.topicId];
    const deterministicReply = `${kb.replyKo}\n${kb.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}`;
    if (!this.router) return SUPPORT_AI_FREE_FALLBACK_LABEL + deterministicReply;
    const recentContext = history
      .slice(-4)
      .map((turn) => `${turn.role === "user" ? "사용자" : "상담사"}: ${turn.content}`)
      .join("\n");
    const userPrompt = [
      `감지된 주제: ${kb.labelKo}`,
      recentContext ? `최근 대화:\n${recentContext}` : null,
      `새 질문: ${sanitized.masked}`,
      `공식 해결 기준:\n- ${kb.steps.join("\n- ")}`,
      "위 공식 기준을 벗어나지 않으면서 초보자가 바로 따라 할 수 있게 친절한 한국어로 답하세요.",
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n\n");
    const cascade = await this.router.executeCascade(
      {
        systemInstruction: FREE_AI_SYSTEM_PROMPT,
        userPrompt,
        maxOutputTokens: 450,
        temperature: 0.3,
        allowLocalDeterministicFallback: true,
        localDeterministicOutput: () => deterministicReply,
      },
      { validateContent: isSafeFreeAiReply },
    );
    if (!cascade.ok || !isSafeFreeAiReply(cascade.content)) return null;
    return SUPPORT_AI_FREE_FALLBACK_LABEL + cascade.content.trim();
  }
}
