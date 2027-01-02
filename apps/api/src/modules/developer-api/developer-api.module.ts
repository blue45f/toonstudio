import { Module } from "@nestjs/common";

import { DeveloperApiController } from "./developer-api.controller";
import { DeveloperApiKeyService } from "./developer-api-key.service";

@Module({
  controllers: [DeveloperApiController],
  providers: [DeveloperApiKeyService],
})
export class DeveloperApiModule {}
