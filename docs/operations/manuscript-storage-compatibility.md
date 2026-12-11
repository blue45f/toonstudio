# 원고 저장 구조 통합과 원본 복구

- 문서 상태: `migration`
- 기준일: 2026-12-10
- 적용 기준 main: `dc2f06f65b9222ba1e48bd395c6e16c67381e333`
- 비교 대상: [#3414](https://github.com/blue45f/toonstudio/pull/3414) head `c4da37417a3c5c43940dae868f122afe6a172d34`, [#3417](https://github.com/blue45f/toonstudio/pull/3417) head `7fcfc643ee056f477eb535f30eeaf6bdb0f8d375`
- 범위: 두 PR의 저장 계약 통합. 운영 DB migration, 운영 데이터 일괄 변환, 배포는 이 패치에 포함하지 않는다.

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
5. 복구·가져오기는 현재 정본, 대체 원본, 현재 메모리의 편집을 먼저 보존한다. 저장 ACK와 원고 수명·인증 세대를 확인한 뒤 화면을 교체한다.

`studio-layered-recovery`와 `studio-scenario-recovery`는 원문 지문으로 식별하는 추가형 복구 저장소다. 같은 원본을 다시 이관해도 복구 원문을 덮어쓰지 않는다. 손상된 원문도 가능한 경우 목록에서 JSON으로 내려받을 수 있다. 자동 삭제·보존 기간 만료 정책은 추가하지 않았다. 공간이 부족해 복구본을 저장할 수 없으면 원고 교체를 거절한다.

레이어 복구 기록은 원문만 복사하지 않는다. 독립적인 OPFS owner에 원본 이미지 해시를 고정하고 바이트 무결성을 확인한다. 기존 writer가 자기 참조를 새 원고로 바꾸거나 정상 GC를 실행해도 복구본의 픽셀은 남는다. 새 원고도 owner 등록 뒤 다시 검증한 다음 SQLite에 발행해, 검증과 owner 등록 사이에 GC가 끼어드는 경우를 막는다.

시나리오 복구 목록은 SQLite `kvList`의 제한된 읽기와 key cursor를 사용한다. 최근 포인터에 없는 작품, 오래된 복구 원장, 손상 원문, 별도 사용자 문체 원문도 계정 범위에서 조회한다. 단일 계정 원장에 여러 작품을 순차 덮어써 이관하지 않는다.

구형 시나리오 writer가 새 원장을 해석하지 못해 `unreadableRaw`에 감싼 경우도 처리한다. 최대 8단계까지 보존된 원고를 별도 복구 후보로 표시하며, 미확인 원고가 있으면 자동 저장을 멈춘다. 복원 전에는 감싸진 전체 원문도 남긴다. 원고 선택 시에는 선택한 작품뿐 아니라 최근 작품과 최근 포인터까지 함께 보존한다.

## 실제 제품 연결

- 레이어 Workbench의 **원고 복구 목록**: 저장 방식별 원본과 보존본 조회, 원고 metadata 미리보기, 원문 JSON 다운로드, 명시적 복원.
- 시나리오의 **기기 원고·문체 복구**: 작품별 원고·원장·문체 원문 조회, 미리보기, 원문 다운로드, 원고 복원.
- 기존 IndexedDB/localStorage 가져오기: 사용자 명시 동작에서만 readonly로 읽고 원본을 유지한다. 레이어 원고 교체 전에는 현재 편집을 디스크 복구본으로 남긴다.
- 레시피: 128개를 넘으면 오래된 항목을 잘라내지 않고 쓰기를 거절한다. 같은 ID의 다른 레시피 또는 해석할 수 없는 필드는 원본 보존 상태에서 오류를 표시한다.

## 적용과 운영 경계

저장소 소유자가 요청한 통합 패치 작성 범위다. 별도 운영 배포를 수행한 결과로 해석하지 않는다. patch는 위 main을 기준으로 생성하며, 다른 head에 적용할 때는 현재 저장 계약을 다시 대조한다.

```bash
git switch -c fix/manuscript-storage-compatibility <검토한-main-SHA>
git apply --check toonstudio-manuscript-storage-integration.patch
git apply toonstudio-manuscript-storage-integration.patch
pnpm install --frozen-lockfile
pnpm harness:verify
```

출시 전에는 기존 ToonStudio 탭을 모두 닫고 새 버전으로 다시 연다. 기존 #3414 탭에는 공용 CAS 인덱스 잠금이 없어, 다른 문서·보관함을 쓰는 오래된 코드까지 새 패치의 잠금이 강제할 수는 없다. 새 런타임은 두 PR의 문서 잠금을 같은 순서로 잡고, 공용 인덱스에 별도 잠금과 최신 읽기를 적용한다.

SQLite 파일·브라우저 프로필·OPFS를 지우는 방식으로 초기화하지 않는다. 충돌·저장 공간 부족·손상 오류가 발생하면 자동 저장 중지 상태를 유지하고, 복구 화면에서 원본을 확인하거나 파일을 보관한 뒤 다시 시도한다.

정본에 추가한 호환성 receipt를 이전 앱이 해석하지 못할 수 있다. 코드만 이전 버전으로 되돌리는 것을 원고의 자동 역이관으로 간주하지 않는다. 원본 namespace 및 정확한 이전 원문·픽셀은 복구 기록에 남으므로, 롤백이 필요하면 이 패치의 복구 화면으로 원본을 먼저 확인하고 별도 복구 절차를 정한다. 이 패치는 원본 삭제나 자동 역변환을 수행하지 않는다.

## 검증과 근거

핵심 소스:

- [레이어 저장·복구 통합](../../apps/web/src/domains/creator/generative/layered-stage-sqlite-storage.ts)
- [레이어 원문·자산 복구 기록](../../apps/web/src/domains/creator/generative/layered-stage-storage-recovery.ts)
- [TSL1 바이트 계약](../../apps/web/src/domains/creator/generative/layered-stage-document-snapshot.ts)
- [시나리오 저장 호환](../../apps/web/src/domains/creator/motion-webtoon/scenario-storage-compatibility.ts)
- [시나리오 원고 목록·복원](../../apps/web/src/domains/creator/motion-webtoon/scenario-storage-recovery.ts)
- [공용 OPFS CAS 인덱스 잠금](../../apps/web/src/domains/creator/storage/studio-asset-cas-runtime.ts)
- [SQLite key 목록과 원자 CAS](../../apps/web/src/domains/creator/storage/studio-local-key-values.ts)

직접 회귀는 단일 형식, 두 형식 공존, 다른 계정·동일 ID, 스냅샷 metadata·RGBA·레시피 왕복, 원문 변조·누락, source 변경, CAS 거절, ACK 유실, quota 실패, 인증 세대 변경, GC 개입, 여러 작품의 페이지 조회, 손상 원문 다운로드를 다룬다. 새 검사는 `scripts/ci-required-vitest-targets.txt`에 등록했다.

실제 SQLite WASM과 메모리 OPFS를 사용하는 단위 검증, jsdom UI 검증, 실제 브라우저 검증은 별도로 기록한다. 이 환경에서 사용자의 브라우저 원고나 운영 저장소를 열거나 변경하지 않았다. 최종 통합 검증의 실행 결과와 원격 체크포인트는 PR 및 패치 전달 설명에 기록한다.
