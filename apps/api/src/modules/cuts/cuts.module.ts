import { Module } from "@nestjs/common";

import { CutsReactionController } from "./cuts-reaction.controller";
import { cutsReactionRepositoryProvider } from "./cuts-reaction.repository";

@Module({
  controllers: [CutsReactionController],
  providers: [cutsReactionRepositoryProvider],
})
export class CutsModule {}
