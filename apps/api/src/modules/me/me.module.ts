import { Module } from "@nestjs/common";

import { MembershipWalletModule } from "../membership-wallet/membership-wallet.module";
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
  inject: [ME_COLLECTION_REPOSITORY, MEMBERSHIP_REWARD_SERVICE],
  useFactory: (
    collectionRepository: MeCollectionRepository,
    membershipWallet: MembershipRewardService,
  ): MeService => new MeService(collectionRepository, membershipWallet),
};

@Module({
  imports: [MembershipWalletModule],
  controllers: [MeController, MeCharacterCanonController, MeComicWorldController, MeCharacterChatProfileController],
  providers: [meCollectionRepositoryProvider, meServiceProvider, meCharacterCanonRepositoryProvider, meComicWorldRepositoryProvider, meCharacterChatProfileRepositoryProvider],
})
export class MeModule {}
