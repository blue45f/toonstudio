import { Module } from "@nestjs/common";

import { MembershipWalletModule } from "../membership-wallet/membership-wallet.module";
import { StudioRealtimeRevocationModule } from "../../platform/adapters/studio-realtime-revocation/studio-realtime-revocation.module";
import { StudioRealtimeRevocationService } from "../../platform/adapters/studio-realtime-revocation/studio-realtime-revocation.client";
import {
  MEMBERSHIP_REWARD_SERVICE,
  type MembershipRewardService,
} from "../membership-wallet/membership-wallet.tokens";

import {
  ME_COLLECTION_REPOSITORY,
  meCollectionRepositoryProvider,
  type MeCollectionRepository,
} from "./me-collection.repository";
import { MeController } from "./me.controller";
import { MeService } from "./me.service";
import { MeCharacterCanonController } from "./me-character-canon.controller";
import { meCharacterCanonRepositoryProvider } from "./me-character-canon.repository";
import { MeComicWorldController } from "./me-comic-world.controller";
import { meComicWorldRepositoryProvider } from "./me-comic-world.repository";
import { MeCharacterChatProfileController } from "./me-character-chat-profile.controller";
import { meCharacterChatProfileRepositoryProvider } from "./me-character-chat-profile.repository";

const meServiceProvider = {
  provide: MeService,
  inject: [
    ME_COLLECTION_REPOSITORY,
    MEMBERSHIP_REWARD_SERVICE,
    StudioRealtimeRevocationService,
  ],
  useFactory: (
    collectionRepository: MeCollectionRepository,
    membershipWallet: MembershipRewardService,
    realtimeRevocation: StudioRealtimeRevocationService,
  ): MeService =>
    new MeService(collectionRepository, membershipWallet, realtimeRevocation),
};

@Module({
  imports: [MembershipWalletModule, StudioRealtimeRevocationModule],
  controllers: [MeController, MeCharacterCanonController, MeComicWorldController, MeCharacterChatProfileController],
  providers: [meCollectionRepositoryProvider, meServiceProvider, meCharacterCanonRepositoryProvider, meComicWorldRepositoryProvider, meCharacterChatProfileRepositoryProvider],
})
export class MeModule {}
