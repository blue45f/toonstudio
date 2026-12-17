import { Body, Controller, Get, Headers, Inject, Param, Post } from "@nestjs/common";

import {
  PlazaHandoffOpsService,
  type ManuscriptColorProfile,
  type StarterKitColorChip,
} from "./plaza-handoff-ops.service";

@Controller("studio-ecosystem")
export class PlazaHandoffOpsController {
  constructor(
    @Inject(PlazaHandoffOpsService)
    private readonly ops: PlazaHandoffOpsService,
  ) {}

  @Get("plaza/trust-badges")
  listTrustBadges() {
    return this.ops.listTrustBadges();
  }

  @Post("plaza/trust-badges/record")
  recordVerifiedHandoff(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      avatarId: string;
      nickname?: string;
      handoffReference: string;
      deliveredOnTime: boolean;
      passedFirstLock: boolean;
      responseMinutes?: number;
    },
  ) {
    return this.ops.recordVerifiedHandoff(body, userId);
  }

  @Get("plaza/parties/:partyId/starter-kit")
  getStarterKit(
    @Headers("x-user-id") userId: string | undefined,
    @Param("partyId") partyId: string,
  ) {
    return this.ops.getStarterKit(partyId, userId);
  }

  @Post("plaza/parties/:partyId/starter-kit")
  saveStarterKit(
    @Headers("x-user-id") userId: string | undefined,
    @Param("partyId") partyId: string,
    @Body()
    body: {
      workTitle: string;
      canvasWidthPx: number;
      dpi: number;
      colorProfile: ManuscriptColorProfile;
      brushSpecKo: string;
      perspectiveGuideKo: string;
      colorChips: StarterKitColorChip[];
    },
  ) {
    return this.ops.saveStarterKit(partyId, body, userId);
  }

  @Post("plaza/preflight-check")
  inspectManuscriptPreflight(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      partyId?: string;
      fileName: string;
      headerBase64?: string;
      reportedWidthPx?: number;
      reportedHeightPx?: number;
      reportedDpi?: number;
      reportedColorProfile?: ManuscriptColorProfile;
      changedLayerNames?: string[];
      unresolvedMandatoryPinCount?: number;
    },
  ) {
    return this.ops.inspectManuscriptPreflight(body, userId);
  }

  @Get("academy/classrooms")
  listAcademyClassrooms(@Headers("x-user-id") userId: string | undefined) {
    return this.ops.listAcademyClassrooms(userId);
  }

  @Post("academy/classrooms")
  createAcademyClassroom(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: {
      institutionName: string;
      courseTitle: string;
      instructorName: string;
      cohortSize?: number;
      targetWidthPx?: number;
      targetDpi?: number;
    },
  ) {
    return this.ops.createAcademyClassroom(body, userId);
  }

  @Post("academy/classrooms/:classroomId/submissions")
  submitClassroomCut(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classroomId") classroomId: string,
    @Body()
    body: {
      studentName: string;
      episodeCutLabel: string;
      inviteCode?: string;
      unresolvedPinCount?: number;
      passedSpecPreflight?: boolean;
    },
  ) {
    return this.ops.submitClassroomCut(classroomId, body, userId);
  }
}
