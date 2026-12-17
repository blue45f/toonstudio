import { Module } from "@nestjs/common";

import { deleteTrashedWork } from "../../server/creator";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { CreatorModule } from "../creator/creator.module";

import { StudioTeamTrashController } from "./studio-team-trash.controller";
import {
  STUDIO_TEAM_TRASH_PERMANENT_DELETE,
  StudioTeamTrashService,
} from "./studio-team-trash.service";
import {
  PostgresStudioTeamTrashStore,
  STUDIO_TEAM_TRASH_STORE,
} from "./studio-team-trash.store";

@Module({
  imports: [CreatorModule],
  controllers: [StudioTeamTrashController],
  providers: [
    AdminMutationGuard,
    {
      provide: STUDIO_TEAM_TRASH_STORE,
      useClass: PostgresStudioTeamTrashStore,
    },
    {
      provide: STUDIO_TEAM_TRASH_PERMANENT_DELETE,
      useValue: deleteTrashedWork,
    },
    StudioTeamTrashService,
  ],
  exports: [StudioTeamTrashService],
})
export class StudioTeamTrashModule {}
