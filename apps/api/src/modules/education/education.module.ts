import { Module } from "@nestjs/common";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationController } from "./education.controller";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";

@Module({
  controllers: [EducationController],
  providers: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
  ],
  exports: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
  ],
})
export class EducationModule {}
