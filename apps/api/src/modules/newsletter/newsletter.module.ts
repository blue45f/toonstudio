import { Module } from "@nestjs/common";

import { NewsletterRelayController } from "./newsletter-relay.controller";

@Module({
  controllers: [NewsletterRelayController],
})
export class NewsletterModule {}
