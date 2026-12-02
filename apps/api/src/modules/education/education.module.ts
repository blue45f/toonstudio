import { Module } from "@nestjs/common";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationCanvasService } from "./education-canvas.service";
import { EducationController } from "./education.controller";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";

@Module({
  controllers: [EducationController],
  providers: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
  ],
  exports: [
    EducationInstitutionService,
    EducationAssignmentService,
    EducationLicenseService,
    EducationCanvasService,
  ],
})
export class EducationModule {}
