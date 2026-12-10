# 원고 저장 구조 통합과 원본 복구

- 문서 상태: `migration`
- 기준일: 2026-12-10
- 적용 기준 main: `227919985f8553d6b10f17049a392afceb0fedb9`
- 비교 대상: [#3414](https://github.com/blue45f/toonstudio/pull/3414) 최종 head `c4da37417a3c5c43940dae868f122afe6a172d34`, [#3417](https://github.com/blue45f/toonstudio/pull/3417) 역사적 저장 구현 `7fcfc643ee056f477eb535f30eeaf6bdb0f8d375` 및 최종 head `1da82ce5aca31376656f56329754f4a66032ab16`
- 범위: 이미 병합된 두 PR 사이의 브라우저 기기 원고 호환·복구 공백을 보완한다. 서버 DB 스키마 변경이나 운영 데이터 일괄 변환을 포함하지 않는다.

## 최신 main 대조 결과

두 PR은 각각 2026-12-10 01:17:41 KST와 03:57:29 KST에 병합됐다. #3417의 최종 충돌 해결은 계정 원장을 남겼지만, 그 이전의 작품별 SQLite 원고와 전체 OPFS 스냅샷을 읽는 경로를 보존하지 않았다. 현재 최종 PR 파일 목록의 교집합은 1개이며, 2026-12-09에 확인한 27개 중첩은 당시의 비교 상태다. 이번 패치는 최종 PR을 다시 병합하지 않고 역사적 형식에 저장된 원고의 호환·복구 경로를 추가한다.

SQLite 원자 CAS·인증 세대 guard·공용 OPFS 인덱스 잠금·최신 인덱스 읽기는 기준 main에 이미 있다. `studio-asset-cas-runtime.ts`, 그 테스트, 공용 자산 저장소 및 제품 경계 검사의 기존 변경은 패치에서 제외했다. 기존 CAS 트랜잭션 의미를 유지하면서 복구 목록을 위한 제한된 `kvList`와 Worker 읽기 호출만 추가한다.

## 저장 계약

| 데이터 | 레이어별 저장·계정 원장 (#3414) | 전체 스냅샷·작품별 저장 (#3417) | 통합 동작 |
| --- | --- | --- | --- |
| 레이어 원고 | `studio-layered-workbench-v12`, manifest 3, 레이어별 RGBA CAS | `studio-layered-artwork`, manifest 1, TSL1 전체 원고 CAS | 양쪽을 검증해 읽고 정본은 기존 SQLite 원자 CAS로 저장 |
| 레시피 | `studio-layered-recipes-v12` 별도 map | snapshot의 `layerRecipes` | embedded metadata를 보존하고 별도 map과 충돌 없이 합침 |
| 시나리오 | `studio-scenario-node-drafts`, 계정별 `draftRaw`·`unreadableRaw` 원장 | `studio-scenario-documents`, 계정·작품별 envelope | 계정 원장을 활성 편집 정본으로 유지하며 모든 작품별 원본을 복구 목록에 표시 |
| 최근 작품 | 원장에 활성 원고 포함 | `studio-scenario-recent` | 포인터가 없거나 손상되어도 작품별 원본을 목록으로 찾을 수 있음 |
| 사용자 문체 | `studio-scenario-tone-profiles` | `studio-scenario-tones` | 원문을 보존하고 서로 다른 ID는 합침. 같은 ID의 다른 값은 자동 선택하지 않음 |

서로 다른 저장 revision이나 저장 시각을 비교해서 어느 원고를 버릴지 결정하지 않는다. 두 방식의 key에는 계정 범위를 그대로 사용하며 guest와 `guest`라는 문자열 계정도 구별한다.

## 읽기·이관·저장

1. 기존 정본만 있으면 그대로 읽는다. 지원하지 않는 버전, 잘못된 계정·문서 ID, 손상된 픽셀은 빈 원고로 바꾸지 않는다.
2. 다른 형식의 원고만 있으면 원문과 자산 참조를 별도 복구 기록에 보존한 뒤 비어 있는 정본을 CAS로 연결한다. 원래 namespace의 값과 OPFS owner는 지우지 않는다.
3. 양쪽에 다른 원고가 있으면 자동 저장을 멈추고 복구 목록에서 사용자가 사본을 선택하도록 한다. 동일한 레이어 원고는 픽셀과 metadata까지 비교한 뒤 연결할 수 있다.
4. 연결한 다른 형식의 원문 지문을 정본과 함께 기록한다. 구형 writer가 원문을 바꾸면 다음 읽기·저장에서 변경을 감지하고 다시 선택을 요구한다.
5. 레이어 복구·가져오기는 현재 정본, 대체 원본, 현재 메모리의 편집을 먼저 보존한다. 시나리오 복구는 저장된 원본을 보존하고, 미저장 편집이 남아 있으면 교체를 막아 먼저 저장하거나 JSON으로 내보내게 한다. 저장 ACK와 원고 수명·인증 세대를 확인한 뒤 화면을 교체한다.

`studio-layered-recovery`와 `studio-scenario-recovery`는 원문 지문으로 식별하는 추가형 복구 저장소다. 같은 원본을 다시 이관해도 복구 원문을 덮어쓰지 않는다. 손상된 원문도 가능한 경우 목록에서 JSON으로 내려받을 수 있다. 자동 삭제·보존 기간 만료 정책은 추가하지 않았다. 공간이 부족해 복구본을 저장할 수 없으면 원고 교체를 거절한다.

레이어 복구 기록은 원문만 복사하지 않는다. 독립적인 OPFS owner에 원본 이미지 해시를 고정하고 바이트 무결성을 확인한다. 기존 writer가 자기 참조를 새 원고로 바꾸거나 정상 GC를 실행해도 복구본의 픽셀은 남는다. 새 원고도 owner 등록 뒤 다시 검증한 다음 SQLite에 발행해, 검증과 owner 등록 사이에 GC가 끼어드는 경우를 막는다.

시나리오 복구 목록은 SQLite `kvList`의 제한된 읽기와 key cursor를 사용한다. 최근 포인터에 없는 작품, 오래된 복구 원장, 손상 원문, 별도 사용자 문체 원문도 계정 범위에서 조회한다. 단일 계정 원장에 여러 작품을 순차 덮어써 이관하지 않는다.

시나리오의 서버 `revision`과 기기 저장의 `storageRevision`은 별개다. 활성 원장의 저장 revision은 소유권 인수·쓰기·복원 때 증가하며, 읽을 때 받은 계정·인증 세대·원문 영수증을 다음 CAS 기대값으로 전달한다. 같은 writer가 동일한 서버 revision으로 편집한 경우나 원고 내용이 A→B→A로 돌아온 경우도 오래된 영수증으로 덮어쓰지 못한다. 다른 writer의 clean 원고도 먼저 명시적으로 소유권을 인수해야 한다. 훅의 연속 저장 큐는 직전 ACK를 실제 읽기로 확인한 뒤 다음 영수증을 사용한다. ACK만 유실된 동일 원고 재시도는 기존 내용을 읽어 확인하며 추가 쓰기를 하지 않는다.

저장은 완료됐지만 ACK가 유실된 동안 다음 편집이 대기하는 경우에도 큐를 이어간다. 마지막 제출 원고와 읽어 온 전체 원고가 일치하거나 저장 전 원문이 그대로일 때만 새 영수증을 채택한다. 확인 읽기까지 실패하면 미확인 제출 정보를 남겨 다음 편집·재시도에서 확인하며, 다른 writer의 변경을 성공한 내 쓰기로 간주하지 않는다.

이전 레이어 원고를 가져오기 전에는 현재 메모리의 편집뿐 아니라 마지막 SQLite 정본과 과거 스냅샷도 각각 보존한다. 미저장 편집이 마지막 저장본과 다르더라도 후속 저장의 owner 정리나 GC로 어느 한쪽의 픽셀이 사라지지 않도록 독립 복구 owner를 유지한다.

구형 시나리오 writer가 새 원장을 해석하지 못해 `unreadableRaw`에 감싼 경우도 처리한다. 최대 8단계까지 보존된 원고를 별도 복구 후보로 표시하며, 미확인 원고가 있으면 자동 저장을 멈춘다. 복원 전에는 감싸진 전체 원문도 남긴다. 원고 선택 시에는 선택한 작품뿐 아니라 최근 작품과 최근 포인터까지 함께 보존한다.

## 실제 제품 연결

- 레이어 Workbench의 **원고 복구 목록**: 저장 방식별 원본과 보존본 조회, 원고 metadata 미리보기, 원문 JSON 다운로드, 명시적 복원.
- 시나리오의 **기기 원고·문체 복구**: 작품별 원고·원장·문체 원문 조회, 미리보기, 원문 다운로드, 원고 복원.
- 기존 IndexedDB/localStorage 가져오기: 사용자 명시 동작에서만 readonly로 읽고 원본을 유지한다. 레이어 원고 교체 전에는 현재 편집을 디스크 복구본으로 남긴다.
- 레시피: 128개를 넘으면 오래된 항목을 잘라내지 않고 쓰기를 거절한다. 같은 ID의 다른 레시피 또는 해석할 수 없는 필드는 원본 보존 상태에서 오류를 표시한다.

## 적용과 운영 경계

이 문서는 브라우저 기기 저장의 호환 계약과 복구 동작을 설명한다. 코드 병합과 운영 배포는 별도 절차이며, 다른 head에 통합할 때는 현재 저장 계약을 다시 대조한다.

```bash
git switch -c fix/manuscript-storage-reconciliation 227919985f8553d6b10f17049a392afceb0fedb9
git apply --check /path/to/toonstudio-manuscript-storage-reconciliation.patch
git apply /path/to/toonstudio-manuscript-storage-reconciliation.patch
pnpm install --frozen-lockfile
pnpm harness:verify
```

출시 전에는 기존 ToonStudio 탭을 모두 닫고 새 버전으로 다시 연다. 공용 CAS 잠금이 도입되기 전의 #3414 탭에는 새 패치의 잠금을 강제할 수 없다. 이번 패치는 두 PR의 문서 잠금을 같은 순서로 잡으며, 현재 main의 공용 인덱스 잠금과 최신 읽기를 그대로 사용한다.

SQLite 파일·브라우저 프로필·OPFS를 지우는 방식으로 초기화하지 않는다. 충돌·저장 공간 부족·손상 오류가 발생하면 자동 저장 중지 상태를 유지하고, 복구 화면에서 원본을 확인하거나 파일을 보관한 뒤 다시 시도한다.

정본에 추가한 호환성 receipt를 이전 앱이 해석하지 못할 수 있다. 코드만 이전 버전으로 되돌리는 것을 원고의 자동 역이관으로 간주하지 않는다. 원본 namespace 및 정확한 이전 원문·픽셀은 복구 기록에 남으므로, 롤백이 필요하면 이 패치의 복구 화면으로 원본을 먼저 확인하고 별도 복구 절차를 정한다. 이 패치는 원본 삭제나 자동 역변환을 수행하지 않는다.

## 검증과 근거

핵심 소스:

- [레이어 저장·복구 통합](../../apps/web/src/domains/creator/generative/layered-stage-sqlite-storage.ts)
- [레이어 원문·자산 복구 기록](../../apps/web/src/domains/creator/generative/layered-stage-storage-recovery.ts)
- [TSL1 바이트 계약](../../apps/web/src/domains/creator/generative/layered-stage-document-snapshot.ts)
- [시나리오 저장 호환](../../apps/web/src/domains/creator/motion-webtoon/scenario-storage-compatibility.ts)
- [시나리오 원고 목록·복원](../../apps/web/src/domains/creator/motion-webtoon/scenario-storage-recovery.ts)
- [시나리오 저장 영수증](../../apps/web/src/domains/creator/motion-webtoon/scenario-storage-receipt.ts)
- [공용 OPFS CAS 인덱스 잠금](../../apps/web/src/domains/creator/storage/studio-asset-cas-runtime.ts)
- [SQLite key 목록과 원자 CAS](../../apps/web/src/domains/creator/storage/studio-local-key-values.ts)

직접 회귀는 단일 형식, 두 형식 공존, 다른 계정·동일 ID, 스냅샷 metadata·RGBA·레시피 왕복, 원문 변조·누락, source 변경, CAS 거절, ACK 유실, quota 실패, 인증 세대 변경, GC 개입, 여러 작품의 페이지 조회, 손상 원문 다운로드를 다룬다. 새 검사는 `scripts/ci-required-vitest-targets.txt`에 등록했다.

동일 writer의 뒤늦은 저장, 원문 A→B→A, 오래된 claim, 다른 writer의 clean 원고, 기기 저장 revision 한도, 복구 미리보기의 인증 A→B→A, 두 탭의 소유권 인수, 연속 편집 큐는 `scenario-storage-concurrency.test.ts`와 `use-scenario-project.test.tsx`에서 검증한다. 두 과거 문서 잠금과 계정 분리는 `layered-stage-storage-authority.test.ts`, 가져오기 전 세 원본 보존은 `layered-stage-storage-compatibility.test.ts`에서 검증한다.

실제 SQLite WASM과 메모리 OPFS를 사용하는 단위 검증, jsdom UI 검증, 실제 브라우저 검증은 별도로 기록한다. 사용자의 실제 원고나 운영 저장소는 열거나 변경하지 않는다. 최종 검증의 명령·결과와 미실행 범위는 함께 전달하는 보고서와 검증 자료에 기록한다.
