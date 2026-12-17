import { Body, Controller, Get, Headers, Inject, MessageEvent, Param, Post, Query, Sse } from "@nestjs/common";
import { Observable } from "rxjs";
import type {
  SecurityPermissionId,
  SecurityRoleId,
  SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

import { requireStudioEcosystemActor } from "./studio-ecosystem-actor";
import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";
import {
  StudioEcosystemService,
  type EcosystemCafePostAttachmentInput,
  type PlazaAvatarFacing,
  type PlazaPresenceAvailability,
} from "./studio-ecosystem.service";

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
  ): Observable<MessageEvent> {
    requireStudioEcosystemActor(userId);
    return new Observable<MessageEvent>((subscriber) => {
      const unsubscribe = this.events.subscribe((event) => {
        subscriber.next({ data: event });
      });
      return () => {
        unsubscribe();
      };
    });
  }

  @Get("events/recent")
  listRecentEvents(@Headers("x-user-id") userId: string | undefined) {
    requireStudioEcosystemActor(userId);
    return { items: this.events.listRecent(20) };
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
}
