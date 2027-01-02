import { Module } from "@nestjs/common";

import { DeveloperApiController } from "./developer-api.controller";

@Module({
  controllers: [DeveloperApiController],
})
export class DeveloperApiModule {}
