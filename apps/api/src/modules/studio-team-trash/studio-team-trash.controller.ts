import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";

import { StudioTeamTrashService } from "./studio-team-trash.service";
import { StudioTeamTrashWorkParamsDto } from "./studio-team-trash.types";

function authenticatedUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

@Controller()
export class StudioTeamTrashController {
  constructor(
    @Inject(StudioTeamTrashService)
    private readonly service: StudioTeamTrashService,
  ) {}

  @Get("/creator/trash")
  async listTrash(@Headers("x-user-id") userId?: string) {
    return this.service.listTrash(authenticatedUserId(userId));
  }

  @Post("/creator/works/:id/trash")
  async moveToTrash(
    @Param(new ZodValidationPipe(StudioTeamTrashWorkParamsDto))
    params: StudioTeamTrashWorkParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.moveToTrash(authenticatedUserId(userId), params.id);
  }

  @Post("/creator/works/:id/restore")
  async restore(
    @Param(new ZodValidationPipe(StudioTeamTrashWorkParamsDto))
    params: StudioTeamTrashWorkParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.restore(authenticatedUserId(userId), params.id);
  }

  @Delete("/creator/works/:id/permanent")
  async permanentDelete(
    @Param(new ZodValidationPipe(StudioTeamTrashWorkParamsDto))
    params: StudioTeamTrashWorkParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.permanentDelete(
      authenticatedUserId(userId),
      params.id,
    );
  }

  @Post("/admin/trash/purge-expired")
  @UseGuards(AdminMutationGuard)
  async purgeExpired(@Headers("x-user-id") userId?: string) {
    return this.service.purgeExpired(
      authenticatedUserId(userId),
      new Date(),
    );
  }
}
