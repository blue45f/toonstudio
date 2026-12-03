import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";

import { getSessionAuthenticationPrincipal } from "../../session-middleware";
import { requireAdminUser } from "../admin/admin-types";

interface GovernanceRequestLike extends Partial<Request> {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * 트러스트 배지 철회처럼 중재 성격의 IP 거버넌스 라우트를 지키는 가드. 역할은 요청이 아니라 서버가 정한다.
 *
 * session-middleware가 서명 세션을 검증해 둔 사용자 id(WeakMap principal, 없으면 검증 뒤 다시 쓴 x-user-id)로
 * `requireAdminUser`가 DB의 계정 상태와 역할을 확인해 관리자·운영자만 통과시킨다. 예전에 역할을 읽던
 * `x-toonstudio-governance-role` 헤더는 누구나 보낼 수 있으므로 보지 않는다.
 * 발급·재발급·정산은 전역·금융 변경이라 컨트롤러에서 AdminMutationGuard로 관리자만 허용한다.
 */
@Injectable()
export class IpGovernanceOperatorGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<GovernanceRequestLike>();
    const principal = getSessionAuthenticationPrincipal(req as Request);
    const rawUserId = req.headers["x-user-id"];
    const headerUserId = Array.isArray(rawUserId) ? rawUserId[0] : rawUserId;
    const authenticatedUserId = principal?.userId ?? headerUserId?.trim() ?? "";

    if (!authenticatedUserId) {
      throw new ForbiddenException("서명된 세션 로그인이 필요해요.");
    }

    await requireAdminUser(authenticatedUserId);
    return true;
  }
}
