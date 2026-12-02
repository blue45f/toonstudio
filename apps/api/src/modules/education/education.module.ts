import { Module } from "@nestjs/common";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationCanvasService } from "./education-canvas.service";
import { EducationController } from "./education.controller";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";
import { EducationPortfolioService } from "./education-portfolio.service";

@Module({
  controllers: [EducationController],
  providers: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
    EducationPortfolioService,
  ],
  exports: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
    EducationPortfolioService,
  ],
})
export class EducationModule {}
