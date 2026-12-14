import { ConflictException, ServiceUnavailableException } from "@nestjs/common";

import type { Studio3dGenerationJobState } from "./studio-3d-generation-job-ledger";

interface Studio3dRemoteCancellationInput {
  readonly state: Studio3dGenerationJobState;
  readonly sealedIdentity: string | undefined;
  readonly createProvider: () => { cancel?(job: unknown): Promise<void> };
  readonly openIdentity: (sealed: string) => unknown;
}

export async function cancelStudio3dRemoteJob(input: Studio3dRemoteCancellationInput): Promise<void> {
  if (!input.sealedIdentity) {
    if (input.state === "uploading") {
      throw new ConflictException("3D 생성 제출이 아직 확정되지 않았습니다. 원격 작업 식별자를 받은 뒤 취소해 주세요.");
    }
    throw new ServiceUnavailableException("3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.");
  }
  const provider = input.createProvider();
  // 공급자가 원격 취소를 지원하지 않으면 유료 작업을 로컬에서 취소 완료로 오인하지 않는다.
  if (!provider.cancel) {
    throw new ConflictException("3D 공급자가 원격 취소를 지원하지 않습니다. 기존 작업 상태를 계속 확인할 수 있습니다.");
  }
  // 원격 취소가 거절되거나 불확실하면 서비스가 식별자와 수집 가능 상태를 보존하도록 오류를 전달한다.
  await provider.cancel(input.openIdentity(input.sealedIdentity));
}
