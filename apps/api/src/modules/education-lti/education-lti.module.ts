import { Module } from "@nestjs/common";

import { EducationLtiController } from "./education-lti.controller";
import { EducationLtiService } from "./education-lti.service";

@Module({
  controllers: [EducationLtiController],
  providers: [EducationLtiService],
  exports: [EducationLtiService],
})
export class EducationLtiModule {}
