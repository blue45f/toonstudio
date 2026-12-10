import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { withDatabaseCapability } from "../../platform/http/service-availability";
import { CommunityGovernanceError } from "./community-governance";

export async function runCommunityAttachmentOperation<T>(action: () => Promise<T>): Promise<T> {
  return withDatabaseCapability("community.attachments", async () => {
    try { return await action(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      if (!(error instanceof CommunityGovernanceError)) throw new ServiceUnavailableException({ code: "community_attachments_unavailable" });
      switch (error.code) {
        case "unauthorized": throw new UnauthorizedException(error.message);
        case "forbidden": throw new ForbiddenException(error.message);
        case "not-found": throw new NotFoundException(error.message);
        case "conflict": throw new ConflictException(error.message);
        default: throw new BadRequestException(error.message);
      }
    }
  });
}
