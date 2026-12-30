# 오프라인 CRDT Yjs 전용 전환 — #4634 / #4668 후속

- 결정: 2026-12-30 16:31 KST, 정식 운영 전 단계이므로 구형 codec 호환 계층, 이중 쓰기, 자동 마이그레이션을 구현하지 않는다. 이전 단계적 호환 설계는 git 이력에 남긴다.
- #4624의 문제가 재발하지 않도록 **저장·피어·기능 플래그 신원을 분리하고 원본 데이터를 삭제하지 않는다.**
- canonical realtime Y.Doc와 서버 ACK/CreatorWork revision은 변경하지 않는다.

## 새 계약

- SQLite: `studio-yjs-offline-branch-v1`. 기존 Automerge namespace 행은 읽거나 쓰지 않는다.
- OPFS: `toonstudio-studio-offline-branch-yjs`, 별도 owner ref와 mutation lock. 신형 생성/저장/삭제/sweep은 기존 OPFS blob과 owner refs에 영향 없음.
- Peer: `offline-branch-yjs-v1`, hello v4, bundle v4, Yjs 전용 MIME. 기존 피어는 새 bytes를 받지 않는다. 호환 브리지 없음.
- Feature: `VITE_STUDIO_YJS_OFFLINE_BRANCH` 명시 opt-in. 이전 Automerge flag를 새 엔진 활성화로 해석하지 않는다. CI 검증 경로만 명시 활성화하며 운영 기본값 OFF, 실제 배포 없음.
- Yjs full snapshot은 canonical JSON 전체 의미 레코드를 담은 **단일 immutable Yjs array entry**다. 기존 journal의 operation/receipt/conflict/resolution 의미 및 예산을 유지한다. `decodeUpdate`의 struct 1개 및 delete set 0, 예상 root 1개, canonical JSON, exact encode roundtrip을 검증한다. Raw Y.mergeUpdates/증분 업데이트/삭제를 제품 import로 사용하지 않는다.
- 피어 동기화는 detached snapshot을 검증한 뒤 의미 단위로 병합한다. 동일 ID/dedupe의 상이한 값은 원자적으로 거절; 양쪽 원본은 각 기기에 유지한다. 같은 의미의 재전송은 멱등적이다. 현재 semantic digest와 데이터 무결성 checksum은 별도이며 수신 확인 및 서버 revision으로 오인하지 않는다.
- 기존 schema 1 및 과거 Automerge bytes는 새 엔진이 해석하지 않는다. 삭제·덮어쓰기·자동 변환도 하지 않으며 필요 시 기존 버전의 별도 복구 경로를 사용한다.

## 검증과 승인

기존 필수 회귀 대상인 `apps/web/src/domains/creator/offline`에서 Yjs 재열기, 동시 편집/ID·dedupe 충돌, receipt·resolution DAG, schema 및 corruption 거절, 동일 state vector의 delete-only update 거절, 기존 namespace와 OPFS root 보호 테스트를 수행한다. 원격 CI와 실제 브라우저의 SQLite/OPFS 및 신규 피어 동기화 검증이 남아 있다. 실제 production enablement/데이터 이전은 별도 의사결정이다.

## 보존 범위

이 구현은 구형 자동 호환을 제품에 싣지 않지만 **보존된 기존 데이터가 새 엔진에서 읽힌다고 주장하지 않는다**. 이전 자료를 복구해야 할 때에는 구형 릴리스와 구형 저장 영역을 별도로 사용한다. 데이터 삭제, 운영 배포, DB 직접 변경은 수행하지 않는다.
