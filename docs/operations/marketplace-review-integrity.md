# 마켓플레이스 심사 증거 무결성

상태: 목표(0175 추가형 migration의 적용 전 정책). 2027-01-02.

- 비활성 릴리스의 사유는 1–120자로 기록한다. 활성 릴리스는 기존대로 사유가 없어야 한다.
- 승인 또는 발행 중인 초안의 제목, 설명, 태그, 접근 모델, 이전 릴리스와 아티팩트·사용권 증거는 승인받은 값으로 보존한다. 수정할 경우 기존 상태 머신의 수정 요청·재심사 절차로 돌아간다. 기존 발행 확정, 리비전·시각 갱신은 유지한다.
- 0039의 기존 역사적 레코드는 다시 쓰지 않는다. 0175는 사유 제약을 추가·강화하며 기존 누락이 없을 때 즉시 검증하고, 누락이 있으면 새 쓰기에는 제약을 적용하되 기존 레코드와 감사 증거를 보존한다.

## 운영 적용 후 확인(읽기 전용)

운영 담당자가 승인된 DB 관리자 세션에서 실행한다. 실제 값에는 배포 상태와 감사 증거가 포함되므로 외부에 공개하지 않는다.

```sql
SELECT "releaseId", "state", "revision", "updatedAt"
FROM public.creator_marketplace_release_availability
WHERE "state" <> 'active' AND "reasonCode" IS NULL;

SELECT convalidated
FROM pg_constraint
WHERE conrelid = 'public.creator_marketplace_release_availability'::regclass
  AND conname = 'creator_marketplace_release_availability_reason_check';
```

결과가 누락 0건이고 convalidated=true이면 완료다. 누락이 있다면 최초 승인·제재 기록에서 원래 사유를 확인한다. 검증되지 않은 사유를 새로 만들거나 릴리스를 삭제·재활성화하지 않는다. 특히 revoked 행은 종결 상태로 일반 수정이 불가능하므로, 원인 근거를 확인한 별도 검토된 복구 migration이 필요하다. 과거 심사 내용의 정확성도 0175가 소급 보증하지 않는다.

확인된 사유 복구로 누락이 0건이 된 뒤 운영 승인된 migration에서만 다음 검증을 실행한다. 실패하면 제약을 삭제하거나 보호를 우회하지 않고 남은 레코드의 원래 증거를 검토한다.

```sql
ALTER TABLE public.creator_marketplace_release_availability
VALIDATE CONSTRAINT creator_marketplace_release_availability_reason_check;
```

애플리케이션 롤백 시에도 승인된 내용·사유 보호는 유지한다. 0175는 원본 레코드를 변경하지 않으며 DB 오류 시 트랜잭션 전체가 롤백된다.


## 초안 리비전 증거 (0177 적용 전 정책)

- 리비전은 추가 전용이다. 존재하는 초안의 과거 리비전을 직접 수정하거나 삭제할 수 없다. 기존 내용·해시·시각·변경 사유를 임의로 변경하지 않는다.
- 초안 자체를 정상적으로 삭제하면 기존 FK CASCADE는 유지한다. 별도의 작성자 계정을 삭제하면 기존 FK SET NULL은 해당 작성자 연결만 제거한다. 그 외 증거는 보존한다.
- 0177은 기존 리비전을 수정·정리하지 않으며 임의의 해시 재계산이나 누락 복구를 수행하지 않는다. 기존 증거 불일치는 별도 감사와 확인된 원래 증거로 판단한다.
- 운영 적용은 승인된 순서대로 별도의 배포 절차에서 실행한다. 실패하면 전체 트랜잭션을 롤백하고 제약 우회 없이 원인을 확인한다.


## Artifact Set 및 라이선스 확정 계약 (0178 적용 전 정책)

- 봉인될 Artifact Set에는 source-original이 전체에서 정확히 하나 있으며 그 digest가 sourceDigest와 같아야 한다. 기존 0040 부모 행 잠금 및 봉인 절차를 유지한다.
- 라이선스의 승인 전이는 공유 계약 CreatorAssetLicenseCapabilitiesSchema에 정의된 13개 boolean 필드를 모두 포함하고 다른 키가 없어야 한다. 대기하거나 반려된 증거의 기존 수명 주기를 바꾸지 않는다.
- 0178은 이미 봉인·승인된 역사적 레코드에 대해 자동 추정, 재승인, 삭제, hash 변경을 실행하지 않는다. 기존 불일치가 있다면 원래 증거를 별도 감사하고 향후 공개 승인 정책을 결정한다.
- 운영 승인된 migration에서만 전이 보호를 적용한다. 이 변경은 기존 게시물·증거를 소급하여 유효하다고 보증하지 않는다.
