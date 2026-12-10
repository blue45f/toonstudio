import { Module } from "@nestjs/common";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationCanvasService } from "./education-canvas.service";
import { EducationController } from "./education.controller";
import { EducationConversationController } from "./education-conversation.controller";
import { EducationConversationService } from "./education-conversation.service";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";
import { EducationPortfolioService } from "./education-portfolio.service";

@Module({
  controllers: [EducationController, EducationConversationController],
  providers: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
    EducationPortfolioService,
    EducationConversationService,
  ],
  exports: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
    EducationPortfolioService,
    EducationConversationService,
  ],
})
export class EducationModule {}
