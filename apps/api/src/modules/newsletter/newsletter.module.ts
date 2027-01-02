import { Module } from "@nestjs/common";

import {
  NewsletterRelayController,
  NewsletterSubscriptionController,
} from "./newsletter-relay.controller";

@Module({
  controllers: [NewsletterRelayController, NewsletterSubscriptionController],
})
export class NewsletterModule {}
