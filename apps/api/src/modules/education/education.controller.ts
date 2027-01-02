import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationCanvasService } from "./education-canvas.service";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";
import { EducationPortfolioService } from "./education-portfolio.service";

@Controller()
export class EducationController {
  constructor(
    @Inject(EducationInstitutionService)
    private readonly institutions: EducationInstitutionService,
    @Inject(EducationAssignmentService)
    private readonly assignments: EducationAssignmentService,
    @Inject(EducationLicenseService)
    private readonly licenses: EducationLicenseService,
    @Inject(EducationCanvasService)
    private readonly canvas: EducationCanvasService,
    @Inject(EducationPortfolioService)
    private readonly portfolio: EducationPortfolioService,
  ) {}

  @Post("education/institutions")
  createInstitution(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: unknown,
  ) {
    return this.institutions.createInstitution(userId, body);
  }

  @Get("education/institutions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listMyInstitutions(@Headers("x-user-id") userId: string | undefined) {
    return this.institutions.listMyInstitutions(userId);
  }

  @Post("education/institutions/:institutionId/classes")
  createClass(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Body() body: unknown,
  ) {
    return this.institutions.createClass(userId, institutionId, body);
  }

  @Get("education/institutions/:institutionId/classes")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listClasses(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.institutions.listClasses(userId, institutionId);
  }

  @Get("education/classes/me")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listMyClasses(@Headers("x-user-id") userId: string | undefined) {
    return this.institutions.listMyClasses(userId);
  }

  @Post("education/classes/:classId/invites")
  @Header("Cache-Control", "private, no-store, max-age=0")
  createInvite(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.institutions.createInvite(userId, classId, body);
  }

  @Post("education/classes/:classId/invites/students")
  @Header("Cache-Control", "private, no-store, max-age=0")
  createStudentInvites(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.institutions.createStudentInvites(userId, classId, body);
  }

  @Post("education/classes/:classId/invites/:inviteId/revoke")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "private, no-store, max-age=0")
  revokeInvite(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Param("inviteId") inviteId: string,
  ) {
    return this.institutions.revokeInvite(userId, classId, inviteId);
  }

  @Get("education/classes/:classId/invites")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listInvites(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
  ) {
    return this.institutions.listInvites(userId, classId);
  }

  @Post("education/classes/join")
  @HttpCode(HttpStatus.OK)
  joinClassWithInvite(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: unknown,
  ) {
    return this.institutions.joinClassWithInvite(userId, body);
  }

  @Get("education/institutions/:institutionId/enrollment")
  @Header("Cache-Control", "private, no-store, max-age=0")
  enrollment(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.institutions.enrollment(userId, institutionId);
  }

  @Post("education/classes/:classId/members/:memberId/remove")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "private, no-store, max-age=0")
  removeStudent(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Param("memberId") memberId: string,
    @Body() body: unknown,
  ) {
    return this.institutions.removeStudent(userId, classId, memberId, body);
  }

  @Get("education/classes/:classId/members")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listClassMembers(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
  ) {
    return this.institutions.listClassMembers(userId, classId);
  }

  @Post("education/classes/:classId/assignments")
  createAssignment(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.assignments.createAssignment(userId, classId, body);
  }

  @Get("education/classes/:classId/assignments")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAssignments(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
  ) {
    return this.assignments.listAssignments(userId, classId);
  }

  @Post("education/assignments/:assignmentId/submissions")
  @HttpCode(HttpStatus.OK)
  submitAssignment(
    @Headers("x-user-id") userId: string | undefined,
    @Param("assignmentId") assignmentId: string,
    @Body() body: unknown,
  ) {
    return this.assignments.submitAssignment(userId, assignmentId, body);
  }

  @Get("education/assignments/:assignmentId/submissions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listSubmissions(
    @Headers("x-user-id") userId: string | undefined,
    @Param("assignmentId") assignmentId: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.assignments.listSubmissions(userId, assignmentId, { limit, offset });
  }

  @Post("education/submissions/:submissionId/grades")
  @HttpCode(HttpStatus.OK)
  gradeSubmission(
    @Headers("x-user-id") userId: string | undefined,
    @Param("submissionId") submissionId: string,
    @Body() body: unknown,
  ) {
    return this.assignments.gradeSubmission(userId, submissionId, body);
  }

  @Post("education/submissions/:submissionId/pass")
  @HttpCode(HttpStatus.OK)
  markSubmissionPassed(
    @Headers("x-user-id") userId: string | undefined,
    @Param("submissionId") submissionId: string,
  ) {
    return this.assignments.markSubmissionPassed(userId, submissionId);
  }

  @Post("education/institutions/:institutionId/canvas-connection")
  connectCanvas(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Body() body: unknown,
  ) {
    return this.canvas.connectCanvas(userId, institutionId, body);
  }

  @Get("education/institutions/:institutionId/canvas-connection")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getCanvasConnection(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.canvas.getCanvasConnection(userId, institutionId);
  }

  @Post("education/institutions/:institutionId/canvas-connection/disable")
  @HttpCode(HttpStatus.OK)
  disableCanvasConnection(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.canvas.disableCanvasConnection(userId, institutionId);
  }

  @Post("education/institutions/:institutionId/canvas-rubric-mappings")
  setCanvasRubricMappings(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Body() body: unknown,
  ) {
    return this.canvas.setCanvasRubricMappings(userId, institutionId, body);
  }

  @Get("education/institutions/:institutionId/canvas-rubric-mappings")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listCanvasRubricMappings(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Query("canvasCourseId") canvasCourseId: string | undefined,
    @Query("canvasAssignmentId") canvasAssignmentId: string | undefined,
  ) {
    return this.canvas.listCanvasRubricMappings(
      userId,
      institutionId,
      canvasCourseId,
      canvasAssignmentId,
    );
  }

  @Delete(
    "education/institutions/:institutionId/canvas-rubric-mappings/:mappingId",
  )
  deleteCanvasRubricMapping(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Param("mappingId") mappingId: string,
  ) {
    return this.canvas.deleteCanvasRubricMapping(
      userId,
      institutionId,
      mappingId,
    );
  }

  @Post("education/submissions/:submissionId/canvas-feedback")
  @HttpCode(HttpStatus.OK)
  sendCanvasFeedback(
    @Headers("x-user-id") userId: string | undefined,
    @Param("submissionId") submissionId: string,
    @Body() body: unknown,
  ) {
    return this.canvas.sendCanvasFeedback(userId, submissionId, body);
  }

  @Get("education/submissions/:submissionId/canvas-feedback")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listCanvasDeliveries(
    @Headers("x-user-id") userId: string | undefined,
    @Param("submissionId") submissionId: string,
  ) {
    return this.canvas.listCanvasDeliveries(userId, submissionId);
  }

  @Get("education/classes/:classId/lesson-plan")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getLessonPlan(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
  ) {
    return this.licenses.getLessonPlan(userId, classId);
  }

  @Put("education/classes/:classId/lesson-plan")
  @HttpCode(HttpStatus.OK)
  saveLessonPlan(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.licenses.saveLessonPlan(userId, classId, body);
  }

  @Post("education/institutions/:institutionId/licenses")
  recordLicense(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Body() body: unknown,
  ) {
    return this.licenses.recordLicense(userId, institutionId, body);
  }

  @Get("education/institutions/:institutionId/licenses")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listLicenses(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
  ) {
    return this.licenses.listLicenses(userId, institutionId);
  }

  @Post("education/institutions/:institutionId/licenses/:licenseId/void")
  @HttpCode(HttpStatus.OK)
  voidLicense(
    @Headers("x-user-id") userId: string | undefined,
    @Param("institutionId") institutionId: string,
    @Param("licenseId") licenseId: string,
  ) {
    return this.licenses.voidLicense(userId, institutionId, licenseId);
  }

  @Get("admin/education/licenses")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAdminLicenses(
    @Headers("x-user-id") userId: string | undefined,
    @Query("limit") limit?: string,
  ) {
    return this.licenses.listAdminLicenses(userId, limit);
  }

  @Post("education/classes/:classId/portfolio-exports")
  @HttpCode(HttpStatus.ACCEPTED)
  requestPortfolioExport(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
    @Body() body: unknown,
  ) {
    return this.portfolio.requestExport(userId, classId, body);
  }

  @Get("education/classes/:classId/portfolio-exports")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listPortfolioExports(
    @Headers("x-user-id") userId: string | undefined,
    @Param("classId") classId: string,
  ) {
    return this.portfolio.listExports(userId, classId);
  }

  @Get("education/portfolio-exports/:exportId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getPortfolioExport(
    @Headers("x-user-id") userId: string | undefined,
    @Param("exportId") exportId: string,
  ) {
    return this.portfolio.getExport(userId, exportId);
  }

  @Get("education/portfolio-exports/:exportId/download")
  async downloadPortfolioExport(
    @Headers("x-user-id") userId: string | undefined,
    @Param("exportId") exportId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const abort = new AbortController();
    const stop = () => abort.abort();
    request.once("aborted", stop);
    try {
      const result = await this.portfolio.downloadExport(userId, exportId);
      response
        .attachment(result.fileName)
        .type("application/zip")
        .send(result.bytes);
    } finally {
      request.off("aborted", stop);
    }
  }
}
