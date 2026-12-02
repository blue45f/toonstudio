import { Module } from "@nestjs/common";

import { EducationAssignmentService } from "./education-assignment.service";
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
    EducationPortfolioService,
  ],
  exports: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationPortfolioService,
  ],
})
export class EducationModule {}
