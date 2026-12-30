# 오프라인 CRDT 호환 전환 설계 — #4634 후속
- 상태: Proposed (설계 전용, 실행 플래그·저장 형식 변경 없음)
- 기준: main `b4c1e5176760b88c5e2e6440851496ba785956bc`, [#4624](https://github.com/blue45f/toonstudio/pull/4624), [#4634](https://github.com/blue45f/toonstudio/pull/4634)
- 관련: [ADR-0012](../adr/0012-v12-sqlite-opfs-local-authority.md), [ADR-0023](../adr/0023-local-first-durability-sync-and-snapshot-fences.md)

## 1. 실패 원인과 목표

#4624는 이미 사용 중인 Automerge 오프라인 제안 저널을 Yjs로 바꾸면서 기존 저장소 신원 및 피어 wire를 유지했다. 형식 구분이 없으므로 구형 bytes를 Yjs가 열 수 없고 반대도 불가능하다. schema 1 → 2 승격도 제거됐으며 같은 operation ID/dedupe의 서로 다른 값이 단일 Y.Map 키에서 한 값으로 축소될 수 있다. #4634는 기존 reader/writer, 의존성 및 historical fixture를 복구했다. 이전 검토에서 실제 운영 기록 변경/배포 증거는 확인되지 않았으나 실험 빌드 또는 오프라인 기기에서 남은 bytes가 없다고 단정하지 않는다.

목표는 **미동기화 변경, 충돌 후보, 과거 입력/결과 payload, 사용자의 충돌 해결 선택 및 서버 수신 확인을 보존**하고 Yjs 기반 오프라인 journal을 별도 버전으로 도입하는 것이다. 현재 canonical realtime Y.Doc, Rust/서버 ACK, PostgreSQL, CreatorWork revision, 권한 정책은 변경하지 않는다. 이번 PR은 설계만 제출한다.

## 2. 현재 계약(실제 소스 기준)

`apps/web/src/domains/creator/offline/branch-merge/`:
- `studio-offline-branch-contract.ts`: wire `studio-automerge-offline-branch-v1`, operation schema 1, document schema 1/2. scope/work, branch id/epoch/baseRevision, operation ID·dedupeKey, expected/result fingerprint, payload/previousPayload hash와 byte 수, actor와 시각, receipt/conflict/resolution을 구분한다.
- `studio-offline-branch-storage.ts`: SQLite KV namespace `studio-automerge-offline-branch-v1` 및 record v1, key JSON([scope,workId]), SHA256 + base64 + 크기 + heads 검증, OPFS owner refs `offline-branch:<scope>:<workId>`. 기존 API는 raw bytes만 return한다. 저장 v1/Automerge bytes 의미를 변경하지 않는다.
- `studio-offline-branch-automerge.ts`: native Automerge heads, freeze load + schema 1→2, 필드 충돌 검증, immutable semantic import(동일 ID 및 dedupe collision 거절), resolution replacement 관계 검증, 최대 10,000 operations·32 MiB document·4 MiB/payload.
- `studio-offline-branch-runtime.ts`: create 시 load/open/hydrate/persist; import 시 이전 bytes/snapshot을 보존 후 검증·저장; persist 시 기존/새 payload refs를 먼저 보호. 이 순서와 optimistic queue·복구 경계를 유지한다.
- `studio-offline-branch-peer-bundle.ts`, `studio-offline-branch-p2p.ts`: bundle v3, hello v3, capability `offline-branch-resolutions-v1`, scope/work 검증, payload chunk 후 document 전송 및 snapshot heads 기반 재공지 억제. legacy v3를 Yjs bytes에 재사용하지 않는다.

## 3. 설계 결정

### 3.1 두 명시적 codec, 하나의 의미 모델

```ts
type OfflineJournalCodec = "automerge-v1" | "yjs-v1";
type OfflineJournalIdentity = {
  scope: string; workId: string; branchId: string; epoch: number;
};
type VersionedJournal = {
  format: "studio-offline-journal-v2";
  codec: OfflineJournalCodec;
  semanticSchema: 2;
  identity: OfflineJournalIdentity;
  byteLength: number;
  byteSha256: string;
  semanticSha256: string;
  codecFrontier: { kind: "automerge-heads"; heads: readonly string[] }
               | { kind: "yjs-state-vector"; base64: string };
  bytes: Uint8Array;
};
```

위 타입은 개념 계약이며 실제 persistence는 기존 base64/검증 helper 재사용. 원본 hash와 canonical semantic digest는 서로 다르다. 동일한 raw bytes 또는 같은 SHA256 길이만으로 codec을 추정하지 않는다. 프런티어는 codec 유형과 쌍으로 저장하며 Automerge heads를 Yjs digest로 이름만 바꾸지 않는다. 공용 의미 모델은 metadata와 모든 operation/dedupe/receipt/conflict/resolution의 **전체 레코드** 및 정렬·정규화된 canonical encoding을 포함한다. 누락, 중복, 잘못된 참조/ID, scope/work/actor 불일치, 크기·개수 초과는 모두 거절한다. 서버 sequence와 cloud ACK의 의미 및 권위를 바꾸지 않는다.

### 3.2 기존 자료 보호와 legacy 복구

- 기존 namespace/key와 record v1은 계속 **Automerge 전용**. 정상 schema 1/2 fixture 및 현행 라이브 데이터를 기존 reader로 검증한다. schema 1 승격 전 원본 bytes와 heads를 immutable recovery entry로 기록하고 readback SHA256을 확인한다. 기존 ID/epoch/baseRevision/시각은 그대로 보존한다.
- 제안 신규 namespace `studio-offline-branch-journal-v2`, `studio-offline-branch-recovery-v1` 및 migration manifest(별도 키). recovery entry는 원본 bytes + hash + codec 판정/출처 + scope/work + 참조 hash 목록, 접근 제어는 기존 계정/문서 scope를 그대로 적용. 원본 내용과 ID를 원격 telemetry에 보내지 않는다.
- 구 namespace에 잘못 기록된 Yjs 실험 bytes는 정상 Automerge open 실패만으로 Yjs라고 판정하지 않는다. 원본을 보존하고 unknown/recovery-required 상태로 분류. **명시적인 실험 버전 provenance와 엄격한 전용 historical decoder**로 검증한 경우에만 별도 복구 후보로 생성; 충돌 값이 이미 축소된 경우 자동 복원 불가이므로 기존 자동 저장/다른 피어/복구 package와 대조하고 사용자 선택 경로를 제공한다. 불명확한 codec, 손상·trailing bytes는 빈 문서로 재생성하거나 원본 덮어쓰기 금지.
- 기존 OPFS payload와 이전 payload는 bytes/hash 그대로 사용. 원본/새 journal/recovery 모두에 소유 참조를 둔다(예: `offline-branch-v2:<scope>:<workId>`, recovery 소유자 별도). 이전 refs를 해제하기 전 새 refs와 readback 검증을 마친다. 구조 수정·새 codec 판정만으로 GC/삭제하지 않는다. 이미 server receipt를 받은 payload가 현행 정책상 정리된 경우 이를 미동기화 payload 손실과 구분한다.

### 3.3 Yjs 모델: 값 충돌을 보존하도록 재설계

일반 Y.Map의 동일 key에 서로 다른 operation 객체를 쓰는 형태를 금지한다. operation/receipt/resolution 등 immutable 후보는 canonical record hash로 주소를 지정한다. operation ID와 dedupeKey는 각각 별도의 의미 index로 계산하며 서로 다른 payload/fingerprint/actor/관계의 후보를 발견하면 **둘 다 보존한 채 충돌을 반환**한다. 후보는 검증 후 append-only; index는 deterministic derived cache이지 권위가 아니다. 같은 의미의 재전송만 idempotent 처리한다. 후보 삭제나 Yjs map key overwrite로 서버 수신 및 사용자 선택을 바꾸지 않는다.

새 Yjs document를 로드하거나 peer bytes를 가져올 때는 detached candidate로 검증한다. 기존 Automerge assertDocument, 동일 ID/semantic dedupe collision, preferredReceipt/monotonic server sequence, resolution/replacement DAG 검증을 codec-independent semantic reducer로 추출한다. 두 엔진에 동일 test vectors를 적용하고 Automerge 경로가 기존 의미를 유지하는지 먼저 확인한다. Raw Y.mergeUpdates로 상태를 직접 합치지 않는다. ingress는 whole record의 의미 비교, 원자적 충돌 거절 및 원본 recovery 보존을 수행하고, 동등한 후보의 합집합만 새 상태에 적용한다. peer 제공 표시만으로 server ACK 또는 권한 상승을 만들지 않는다. 릴리스 전까지 raw Yjs 엔진에서 직접 편집하지 않으며 canonical room Y.Doc와 별도 document/worker를 사용한다.

### 3.4 전환 상태 및 장애 복구

```text
legacy(v1 authority) -> shadow-prepared -> shadow-verified -> compatible bridge
                     -> (separate approval and compatibility fence)
                     -> v2 authority with rollback-compatible legacy projection
                     -> retirement only after separate compatibility proof
```

**초기 PR은 shadow 단계까지만.** v1 write 성공이 저장 권위이며 v2 후보 실패는 기존 저장 성공을 무효화하거나 사용자 편집을 지우지 않는다. shadow mismatch는 기록하고 v2 활성화 차단. 원본 journal과 모든 필요한 payload hash를 보호한 후 예상 원본 digest/generation으로 재검증한다.

shadow 저장 순서:
1. scope/work writer lease 아래 runtime enqueue 내 optimistic tail을 v1에 먼저 내구 저장.
2. v1 원본 bytes/hash 및 refs의 recovery copy 확인.
3. detached semantic export, v2 encode/decode/readback, 두 의미 digest, pending/resolution/receipt 및 보존 payload 참조 비교.
4. 새 namespace에 후보와 manifest(prepared: generation, source hash, target hash, ref set) 저장, readback. 다시 v1 hash/generation 확인; 변화 시 기존 후보를 stale로 남기고 새 기준에서 재시도.
5. shadow verified marker는 **활성 포인터가 아님**. 다음 open 시 v1의 digest와 다르면 shadow 재구성. browser crash/quota/worker 실패 시 유효한 v1 로드, 불확실한 원본/후보 보존.

향후 v2 authority는 **현재 KV `kvGet/kvSet`만으로 원자적 compare-and-swap을 확보했다고 가정하지 않는다.** DB owner Worker에 scope/work CAS 및 SQLite transaction을 추가하고 writer generation/expected head/역행 방지를 실제 다중 탭에서 입증해야 한다. OPFS ref 보호는 DB commit 이전, ref 해제는 readback 및 commit 후로 분리. 신규 writer는 단일 소유 lease 및 재시도 가능한 transaction intent로 generation을 fence한다. 구버전은 신규 fence를 모르므로 오래 열린 탭/오프라인 구버전이 계속 v1을 쓸 수 있음을 가정한다. 서버 기능 플래그만으로 오프라인 구버전 차단을 보장하지 않는다.

v2 저장 성공은 v2 및 **기존 Automerge lineage에서 의미 delta로 갱신한 v1 projection**이 동일 generation으로 내구 저장되고 readback된 후에만 표시한다(빈 Automerge로 재생성 금지). v1 projection을 충돌 없이 만들 수 없는 상태에선 v2-only 쓰기를 허용하지 않는다. 구버전의 늦은 편집은 기존 v1 bytes를 지우지 않고 import reducer로 reconcile; divergence 발생 시 v2 쓰기 중단·recovery-required. v1을 읽을 수 있는 구버전으로 rollback할 경우 모든 v2 committed operations/receipt/resolution/payload refs이 동일한 v1에 존재한다고 증명되어야 한다. 이 증명이 없으면 원본을 되돌려 덮지 않고 호환 reader build 또는 recovery-only 모드로 rollback한다.

### 3.5 피어/혼합 배포

- hello/bundle v3 및 `offline-branch-resolutions-v1`는 Automerge 전용으로 유지. 지원 양쪽이 확인한 경우에만 새로운 hello/bundle v4와 capability(제안 `offline-branch-codecs-v2`)를 사용. 새 bundle에 codec+identity+length+hash+version을 넣고 검증. payload-only chunk도 session/generation/manifest에 연결해 완전/검증된 refs가 준비되어야 doc을 채택한다. 기존 v3 제한(32 MiB document, 4 MiB payload, 번들/chunk limit)을 넓히지 않는다.
- mixed legacy/new는 구형 포맷으로 byte 호환 교환; new/new는 v4 지원 확인 후에도 동일 semantics로 import. 구형 origin의 late edit은 차단·유실시키지 않고 v1 의미 merge를 경유. capability 미일치/끊김/rollback 시 기존 v1 그대로, v2 bytes를 v3에 보내지 않는다.
- announce reentrancy는 기존 heads 기반 억제와 semantic digest + codec frontier로 검증; 동일 snapshot 재송신으로 ping-pong/중복 적용이 생기지 않아야 한다. 전송 중 계정/작품 전환 시 generation을 확인하고 다른 scope에 적용하지 않는다.

## 4. 구현 PR 순서 (각 PR은 독립적으로 회귀 검사)

| 순서 | 파일/경계 | 목표 | 종료 조건 |
|---|---|---|---|
| P1 | contract, automerge, resolution-validation, 신규 journal-codec/semantic reducer | format/codec identity 및 semantic export/import 계층. 기존 writer/worker ABI 그대로 | historical v1/v2과 현재 Automerge tests 모두 통과, 기존 fixture byte readback |
| P2 | storage, worker protocol/client, runtime, 신규 migration manifest/recovery | v1 원본 보존, shadow v2 readback, restart/quota/crash 복구 | 구형 v1 저장/열기와 shadow 발행이 공존; 사용자 데이터·v1 bytes 삭제 없음 |
| P3 | 신규 yjs journal engine, peer-bundle, p2p | 후보 보존 모델과 v4 capability; v3 유지 | mixed old/new 양방향 실제 브라우저, 충돌 후보 무손실 |
| P4 | writer CAS 및 transaction, runtime, rollback bridge, feature flag | dual-compatible generation, 늦은 legacy 편집과 rollback | 실제 두 탭/기기·offline/reload·rollback 합격; 명시적 rollout 승인 전 기본 OFF |
| P5 | worker lazy import/라이선스·bundle 비교 | legacy lazy-load 및 성능 측정, 향후 retirement 검토 | 구형 데이터/피어/복구 package 보존 정책·운영 증거; 제거 별도 승인 |

Feature flag 기존 `VITE_STUDIO_AUTOMERGE_OFFLINE_BRANCH` 의미를 바꾸지 않는다. 새 migration flag(제안 `VITE_STUDIO_OFFLINE_BRANCH_CODEC_SHADOW`)는 기본 OFF. no prod data migration in P1–P3. 기존 6.35MB 절감 주장과 별개로 cold/warm worker, compressed bytes 및 브라우저 peak memory를 같은 fixture로 재측정한다. legacy codec을 영구적으로 없애야 효율이 생긴다는 전제는 금지; 구형 열 때만 lazy import 하는 구조를 먼저 활용한다.

## 5. 필수 CI / 검증 행렬

기존 `studio-offline-branch-automerge.test.ts`의 고정 v2 fixture, schema 1, 해결 기록 누락·상이한 해결·dedupe collision·server receipt·replacement·원자 rollback을 유지. `...-runtime.test.ts`, `...-codec.test.ts`, `...-p2p.test.ts`, `...-reference-admission.test.ts`, `...-scene-bridge.test.ts`도 필수. 신규 test는 자동 발견/required registration 검증에 포함(새 spec 제외·skip이 성공 처리되지 않도록). 순수 테스트 외 실제 Chromium/WebKit 신규/구 버전 isolated origin과 persisted OPFS/SQLite browser test가 필요하다.

| 시험 | 통과 조건 |
|---|---|
| legacy fixture schema 1/2 → shadow → reopen | 모든 operation, actor, timestamp, old/previous payload 및 receipt/선택 동일; raw bytes/hash 보존 |
| experimental v1 mislabeled Yjs, unknown/corrupt/truncated | legacy bytes와 refs 그대로, 잘못 열기·빈 overwrite 0 |
| two devices: same ID/dedupe same vs different content | 동일 재전송 1건, 상이한 후보 2건 보존·원자적 거절. 해결 선택 분기, receipt와 resolution 충돌도 거절 |
| protocol v3↔v3, v3↔v4, v4↔v4; old reconnect after cutover | old writer에 v2 bytes 전송 0, 모든 semantic operation 보존, 반복 수렴/복구 |
| offline 1,000 operations, reconnect/reload/restart and crash at each write boundary | acknowledged edit loss 0, pending/ACK monotonic, old/new refs 보존, stale generation reject |
| quota / missing or corrupt referenced payload / account/work switch | no false durable success, scope crossing 0, old data export 가능 |
| rollback after v2 write, two-tabs legacy write after shadow | no v2-only committed op left behind; old reopen retains actual state or explicit recovery-only |
| limits and performance | 10,000 ops, 32 MiB doc, 4 MiB payload 및 기존 peer limit 유지; cold/warm memory, worker JS/WASM, CI 시간 비교. 임계값을 완화해 통과시키지 않음 |

교차 codec 독립 검토는 고정 bytes 및 의미 digest, rejected transactions에서 state와 ref hash set의 동일성, 실제 browser traces와 exact commit CI를 첨부한다. 제품 데이터/운영 DB는 테스트 대상 아님. 성능 수치와 실사용 장면은 독립 검증 후 보고한다.

## 6. Rollout 및 중단 조건

- v1 reader/writer 및 rollback 버전을 유지한다. 기존 백업/reference retention의 기간을 단순 경과 시간만으로 종료하지 않는다.
- local shadow mismatch, 알 수 없는 codec, unresolved same-ID/dedupe collision, 세대 경합, 불완전 payload, 실제 browser 실패, CI 누락이 하나라도 있으면 v2 활성화 중단. 관련 원본을 회수 가능하게 보존한다.
- 측정은 aggregate 수치(성공/실패 건수, codec별 migration count, 시간/메모리, rollback no-loss check); 문서 내용·사용자 식별자를 수집하지 않는다.
- P1/P2 코드 및 자동 테스트가 통과한 뒤 P3, P4 진행. 실 운영 전환/DB 작업/과거 원장 삭제는 별도 승인과 증거 없이 금지.

**권고:** 당장 #4624를 다시 적용하지 않는다. 먼저 기존 의미 계약을 추출하고 버전이 구분되는 shadow reader/writer 및 불변 recovery를 도입한다. 향후 실제 혼합 버전 및 롤백 검증를 모두 통과한 때만 v2 권위를 고려한다.
