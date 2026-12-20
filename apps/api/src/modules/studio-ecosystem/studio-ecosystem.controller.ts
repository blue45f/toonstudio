import { Body, Controller, Get, Headers, Inject, MessageEvent, Param, Post, Query, ServiceUnavailableException, Sse } from "@nestjs/common";
import { Observable } from "rxjs";
import type {
  SecurityPermissionId,
  SecurityRoleId,
  SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

import { requireStudioEcosystemActor } from "./studio-ecosystem-actor";
import {
  canReceiveStudioEcosystemEvent,
  STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT,
  StudioEcosystemEventsService,
  type StudioEcosystemRealtimeEvent,
} from "./studio-ecosystem-events.service";
import type {
  EcosystemCafePostAttachmentInput,
  PlazaAvatarFacing,
  PlazaPresenceAvailability,
} from "./studio-ecosystem-records";
import type { StudioSkillRouteInput } from "./studio-ecosystem-skill-router";
import { StudioEcosystemService } from "./studio-ecosystem.service";

/** 프록시·로드밸런서의 유휴 연결 종료보다 짧게 잡은 SSE heartbeat 주기. */
export const STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS = 25_000;

function toSseMessage(event: StudioEcosystemRealtimeEvent): MessageEvent {
  // id를 SSE 프레임 id로 실어야 브라우저가 재연결 때 Last-Event-ID를 보낸다.
  // type은 비워 둔다: 이름 있는 프레임은 클라이언트 onmessage로 오지 않는다.
  return { id: event.id, data: event };
}

function heartbeatMessage(): MessageEvent {
  // 이름 있는 프레임이라 onmessage 이벤트 목록을 오염시키지 않고 연결만 유지한다.
  // id가 없어 Last-Event-ID 기준점도 건드리지 않는다.
  return {
    type: "heartbeat",
    data: { type: "heartbeat", createdAt: new Date().toISOString() },
  };
}

/**
 * 공개 읽기는 역할 카탈로그·파티·메시지·프레즌스·이모트·카페 목록뿐이다.
 * 모든 쓰기와 감사 로그·이벤트 조회는 세션 미들웨어가 검증해 넣은
 * x-user-id(actor)를 요구한다. 본문의 actorUserId/userId/senderId는
 * 권한 근거로 쓰지 않으며 서비스가 actor로 강제한다.
 */
@Controller("studio-ecosystem")
export class StudioEcosystemController {
  constructor(
    @Inject(StudioEcosystemService)
    private readonly service: StudioEcosystemService,
    @Inject(StudioEcosystemEventsService)
    private readonly events: StudioEcosystemEventsService,
  ) {}

  @Sse("events/stream")
  streamEvents(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("last-event-id") lastEventId?: string,
  ): Observable<MessageEvent> {
    const actor = requireStudioEcosystemActor(userId);
    return new Observable<MessageEvent>((subscriber) => {
      // 구독을 먼저 걸고 같은 동기 구간에서 replay하면 그 사이 발생한
      // 이벤트가 replay 뒤 라이브로 이어져 유실도 중복도 생기지 않는다.
      const unsubscribe = this.events.trySubscribe(actor, (event) => {
        if (canReceiveStudioEcosystemEvent(event, actor)) subscriber.next(toSseMessage(event));
      });
      if (!unsubscribe) {
        subscriber.error(new ServiceUnavailableException("실시간 연결이 가득 찼어요. 잠시 뒤 다시 시도해 주세요."));
        return;
      }
      const resumeFrom = lastEventId?.trim();
      if (resumeFrom) {
        // 기준점이 없거나 접근할 수 없으면 읽을 수 있는 최근 이벤트만 발생
        // 순서대로 다시 보낸다(클라이언트는 이벤트 id로 중복을 거른다).
        const missed =
          this.events.listAfterForActor(actor, resumeFrom) ??
          [...this.events.listRecentForActor(actor, STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT)].reverse();
        for (const event of missed) {
          subscriber.next(toSseMessage(event));
        }
      }
      subscriber.next(heartbeatMessage());
      const heartbeat = setInterval(() => {
        subscriber.next(heartbeatMessage());
      }, STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS);
      heartbeat.unref?.();
      return () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
    });
  }

  @Get("events/recent")
  listRecentEvents(@Headers("x-user-id") userId: string | undefined) {
    const actor = requireStudioEcosystemActor(userId);
    return { items: this.events.listRecentForActor(actor) };
  }

  @Get("rbac/roles")
  listRoles() {
    return this.service.listRoles();
  }

  @Post("rbac/evaluate")
  evaluatePermission(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      userId?: string;
      permission: SecurityPermissionId;
      clientIp?: string;
    },
  ) {
    return this.service.evaluatePermission(body, userId);
  }

  @Post("rbac/assign")
  assignRole(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      targetUserId: string;
      displayName?: string;
      roleId: SecurityRoleId;
      scopeType: SecurityScopeType;
      scopeId: string;
    },
  ) {
    return this.service.assignRole(body, userId);
  }

  @Get("rbac/audit-logs")
  listAuditLogs(@Headers("x-user-id") userId: string | undefined) {
    return this.service.listAuditLogs(userId);
  }

  @Get("plaza/parties")
  listPlazaParties() {
    return this.service.listPlazaParties();
  }

  @Post("plaza/parties")
  createPlazaParty(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      title: string;
      studioName?: string;
      genre?: string;
      roleCode?: string;
      budgetPerCutKrw?: number;
      urgent?: boolean;
      collaborationPostId?: string;
    },
  ) {
    return this.service.createPlazaParty(body, userId);
  }

  @Post("plaza/parties/:partyId/slots/:slotId/assign")
  assignPlazaSlot(
    @Headers("x-user-id") userId: string | undefined,
    @Param("partyId") partyId: string,
    @Param("slotId") slotId: string,
    @Body() body: { avatarId: string },
  ) {
    return this.service.assignPlazaSlot(partyId, slotId, body?.avatarId, userId);
  }

  @Get("plaza/messages")
  listPlazaMessages(@Query("partyId") partyId?: string) {
    return this.service.listPlazaMessages(partyId);
  }

  @Post("plaza/messages")
  postPlazaMessage(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      partyId?: string | null;
      senderName?: string;
      roleLabel?: string;
      text: string;
    },
  ) {
    return this.service.postPlazaMessage(body, userId);
  }

  @Get("plaza/presence")
  listPlazaPresence() {
    return this.service.listPlazaPresence();
  }

  @Post("plaza/presence")
  upsertPlazaPresence(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      nickname?: string;
      roleCode?: string;
      availability?: PlazaPresenceAvailability;
      tools?: string[];
      cutRateKrw?: number;
      avatarArchetype?: string;
      headline?: string;
      emoteId?: string;
      floorX?: number;
      floorY?: number;
      facing?: PlazaAvatarFacing;
    },
  ) {
    return this.service.upsertPlazaPresence(body, userId);
  }

  @Get("plaza/emotes")
  listPlazaEmotes() {
    return this.service.listPlazaEmotes();
  }

  @Post("plaza/emotes")
  triggerPlazaEmote(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      senderName?: string;
      emoteId: string;
      zoneId?: string | null;
      shoutoutText?: string | null;
    },
  ) {
    return this.service.triggerPlazaEmote(body, userId);
  }

  @Get("cafes/posts")
  listCafePosts(@Query("scope") scope?: string) {
    return this.service.listCafePosts(scope);
  }

  @Post("cafes/:cafeId/posts")
  createCafePost(
    @Headers("x-user-id") userId: string | undefined,
    @Param("cafeId") cafeId: string,
    @Body()
    body: {
      scope: SecurityScopeType;
      channel?: string;
      authorName?: string;
      title: string;
      body?: string;
      attachments?: EcosystemCafePostAttachmentInput[];
    },
  ) {
    return this.service.createCafePost({ ...body, cafeId }, userId);
  }

  @Post("modeler/compile")
  compileModelerCut(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      artStyle: string;
      cameraShot: string;
      lighting: string;
      backgroundPrompt?: string;
      preserveLineartPass?: boolean;
    },
  ) {
    return this.service.compileModelerCut(body, userId);
  }

  @Post("ip/evaluate")
  evaluateIpReadiness(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      workTitle?: string;
      publishedEpisodes: number;
      hasCleanRightsBom: boolean;
    },
  ) {
    return this.service.evaluateIpReadiness(body, userId);
  }

  @Post("support/triage")
  triageSupport(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { message: string },
  ) {
    return this.service.triageSupportMessage(body?.message, userId);
  }

  @Post("skills/route")
  routeSkills(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioSkillRouteInput,
  ) {
    return this.service.routeStudioSkills(body, userId);
  }
}
