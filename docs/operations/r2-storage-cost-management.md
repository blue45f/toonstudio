# R2 에셋 저장 비용 관리

상태: `current` — 저장 비용 점검·배포 경고 및 선택적 예산 검사. 운영 계정별 조회 결과와 환경변수 적용 여부는 별도 확인한다.

기준일: 2026-12-09. 이 문서는 계정 청구 내역이나 실제 절감액을 대신하지 않는다.

## 저장 정책

공개 에셋은 기존 `toonspectrum-public-assets`의 Standard 저장 경로를 유지한다. 개인 프로젝트는 OPFS·로컬·BYOS 기본 정책을 유지하고, 비공개 객체 저장소는 활성화 상태와 참조 원장을 별도로 확인한다. 저장료가 무료 범위인 계정은 저장 등급이나 공급자를 변경해도 추가로 절감할 저장료가 없다.

공개 에셋 동기화는 기존 key·크기·MD5가 같은 객체를 다시 업로드하지 않는다. 이번 비용 점검은 이 동작을 유지하면서 전체 목록의 완전성과 업로드 전 최대 보유량을 확인한다. 원격 객체 삭제·저장 등급 전환·수명주기 변경·캐시 공개 범위 변경은 수행하지 않는다.

## 공표 요율과 계산 경계

Cloudflare의 [2026-12-08 공지](https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/)와 [가격표](https://developers.cloudflare.com/r2/pricing/)를 기준으로 한다.

| 항목 | 기존 요율 | 변경 후 |
| --- | --- | --- |
| Standard 저장 | $0.015/GB-month | $0.0185/GB-month |
| 기존 종량제 구독 적용일 | 2027-01-01 이전 구독 | 2027-03-15 |
| 신규·재가입 종량제 적용일 | — | 2027-01-01 |
| Standard 무료량 | 계정 전체 월 10 GB-month, Class A 100만 건, Class B 1,000만 건 | 유지 |
| Infrequent Access 저장 | $0.01/GB-month | 유지, 무료 할당 없음 |

계약 고객은 갱신까지 기존 계약 요율을 따른다. 인상은 Standard 저장 단가에 적용되며 기존 요청 요율과 무료 egress는 유지된다. 모든 계산은 십진 GB(1,000,000,000 bytes)를 사용한다. 저장은 GB-month, 요청은 100만 건 단위로 올림한다. 무료량은 계정 전체에 한 번만 적용한다.

현재 객체 목록은 특정 시점의 재고다. 실제 저장 청구량은 청구 기간 동안 일별 최대 저장량의 평균이므로, 재고를 한 달 유지하는 시나리오와 실제 월 사용량을 구분한다. `estimateStandardMonthlyCost`의 `measured-monthly-usage`에는 Class A/B 요청 수를 모두 명시해야 한다. 미측정 요청을 실측 0건으로 취급하지 않는다.

IA는 최소 30일 저장료, Class A/B 요청비, GB당 회수비가 추가된다. 파일이 오래됐다는 이유만으로 IA로 이동하지 않는다. 현 Standard 무료량·월별 객체 수·실제 회수량·최소 보관 기간까지 계산한 전후 차액이 유리할 때만 검토한다.

## 읽기 전용 점검

저장소 루트에서 기존 R2 목록 읽기 권한과 정확한 계정 ID를 사용한다. 인증값을 명령 문자열이나 보고서에 기록하지 않는다. 공개 에셋 버킷의 `ListObjects`만 조회하며 객체 본문 GET·PUT·DELETE는 하지 않는다. 빌드 산출물 `dist`도 필요 없다.

```bash
pnpm exec tsx scripts/audit-cloudflare-r2-storage.mts

# 이미 승인된 로컬 Wrangler OAuth를 사용하는 경우
pnpm exec tsx scripts/audit-cloudflare-r2-storage.mts --wrangler-oauth
```

필수 환경변수는 `CLOUDFLARE_ACCOUNT_ID`와 일반 실행의 `CLOUDFLARE_API_TOKEN`이다. `--wrangler-oauth`는 기존 로컬 OAuth를 사용하며 CI에서는 허용되지 않는다. 이 명령이 인증을 신규 발급하거나 계정 권한을 확대하지는 않는다.

JSON에는 관측 시작·완료 시각, 객체 수, 저장 클래스별 본문 바이트, 버킷 예산 상태, 인상 전후 저장료 가정이 포함된다. 토큰·객체 키·원격 응답 원문은 포함하지 않는다. 재시도 진단은 stderr로 분리한다.

`inventoryComplete`는 해당 버킷 목록 페이지를 모두 확인했다는 뜻이다. 원자적인 스냅샷이나 계정 전체 재고를 보장하지 않는다. 바이트 합계에는 메타데이터·진행 중 multipart·다른 버킷·동시 writer의 변경이 빠진다. `accountUsageKnown: false`와 `accountFreeTierGuaranteed: false`를 유지하며 이 결과를 계정 청구 총액으로 사용하지 않는다.

계정 전체 확인에는 [R2 메트릭](https://developers.cloudflare.com/r2/platform/metrics-analytics/)의 모든 버킷 저장량·pending upload와 계정 요청량을 사용한다. 31일을 넘는 조회 구간은 나눈다. 최근 30일 사용량은 청구 기간과 일치한다고 가정하지 않는다. 대역폭 지표에서 100KiB 미만 전송이 제외되므로 작은 미리보기의 요청 수를 바이트만으로 추정하지 않는다.

## 배포 전 용량 경고와 선택적 차단

기존 `sync:cloudflare-r2-assets` production 경로는 새 객체를 올리기 전에 다음 값을 계산해 출력한다.

```text
현재 본문 바이트 = 조회한 버킷의 모든 객체 크기 합
증가분 = 업로드 계획의 각 key에 대해 max(새 크기 - 기존 크기, 0)의 합
배포 중 최대 본문 바이트 = 현재 본문 바이트 + 증가분
```

현재 dist에 없는 이전 배포 객체도 합산한다. 동시에 업로드할 때 축소 교체가 먼저 끝난다고 가정하지 않는다. 목록의 잘못된 크기·중복 key·다음 cursor 누락/반복·과도한 페이지 수는 업로드 전에 오류로 끝낸다.

기본 운영 동작은 8.5GB부터 경고, 9.2GB부터 상한 도달 상태를 보고한다. **환경변수를 지정하지 않으면 용량 때문에 기존 배포를 차단하지 않는다.** 기존 프런트 quota 정책의 숫자와 맞췄지만, 그 정책이나 이 검사만으로 계정 과금 차단이 완성됐다고 간주하지 않는다.

계정 전체 사용량을 확인한 운영자가 해당 공개 에셋 업로드 경로에 예산을 강제할 때만 다음 설정을 사용한다.

```bash
TOONSTUDIO_R2_MAX_STORAGE_BYTES=9200000000 pnpm run sync:cloudflare-r2-assets
```

새 증가분이 있고 최대 보유량이 지정 값에 도달하면 첫 PUT 전에 실패한다. 무증가·축소 업로드는 기존 재고가 상한을 넘었더라도 허용하여 복구를 막지 않는다. 이 환경변수는 별도 bundle publisher, 다른 버킷·서비스·동시 writer에 적용되지 않는다. 기존 배포 승인·정확한 SHA·필수 CI 조건은 그대로 따른다.

실패하면 원인과 계정 총량을 확인한 뒤 예산을 재검토한다. 불완전한 목록을 빈 버킷으로 처리하거나 검사를 제거해 진행하지 않는다. 용량 상한 설정의 롤백은 환경변수 제거로 기존 경고 모드로 돌아가는 것이며 에셋 복원 작업은 필요 없다.

## 미참조·퇴역 객체 안전 GC

이전 배포의 해시 런타임·퇴역 모델 등 참조가 끊긴 공개 에셋은 `scripts/prune-cloudflare-r2-stale-assets.mts`로 점검·정리한다. 기본 실행은 읽기 전용 `--dry-run`이며, 실제 `DELETE` 요청은 **`--execute`와 `--confirm-prune-stale-r2` 두 플래그를 모두 지정했을 때만** 허용한다.

```bash
# 읽기 전용 점검 + JSON 리포트 저장 (권장 기본 절차)
pnpm exec tsx scripts/prune-cloudflare-r2-stale-assets.mts --dry-run --wrangler-oauth --report /tmp/r2-gc-report.json

# 로컬 빌드 산출물 참조도 함께 보호할 때
pnpm exec tsx scripts/prune-cloudflare-r2-stale-assets.mts --dry-run --dist dist --keep-prefix assets/archive/ --report /tmp/r2-gc-report.json

# 리포트 검토·롤백 창 확인 후 실제 삭제 (이중 확인 플래그 필수)
pnpm exec tsx scripts/prune-cloudflare-r2-stale-assets.mts --execute --confirm-prune-stale-r2 --max-delete-ratio 0.5 --max-delete-count 500 --report /tmp/r2-gc-execute.json
```

### 절대 보호 집합 (하나라도 해당하면 삭제 후보 제외)

1. `git ls-tree -r HEAD -- apps/web/public`의 모든 현역 파일 경로 (`apps/web/public/` 접두사 제거 후 일치)
2. R2 전용 보호 접두사: `assets/studio/bundle-v2/`, `assets/studio/wasm-cas/`, `assets/search/`, `turbo-cache/`
3. 라이브 배포(`--live-base-url`, 기본 `https://www.toonstudio.cloud`)의 `/.vite/manifest.json`·루트 HTML·대용량 관련 JS 청크 및 `--dist`의 `.vite/manifest.json`·HTML·JS/CSS 청크에서 참조되는 파일(및 해당 파일의 `.br`/`.gz` 사이드카). 라이브 manifest 조회나 청크 검증이 실패하면 fail-closed로 즉시 중단한다.
4. `--keep-key <key>` 및 `--keep-prefix <prefix>`로 명시한 키·접두사

### 안전 상한 및 롤백 원칙

- 삭제 후보 바이트가 전체 버킷 바이트의 `--max-delete-ratio`(기본 `0.5`) 이상이거나 `--max-delete-count`를 초과하면 첫 `DELETE` 전에 중단한다.
- 모든 `DELETE`는 `createRequestPacer(3)`(초당 3건 제한)과 `r2RetryDelayMs` 재시도 정책을 거친다. 인증 오류(`401`/`403`)가 발생하면 즉시 남은 삭제를 멈춘다.
- 실행 전 반드시 `--dry-run --report` 결과에서 보호 접두사 4종 삭제 후보가 `0건`인지 확인하고, 직전 정상 배포 롤백에 필요한 해시 에셋이 남아 있어야 한다면 `--keep-key`로 보존한다.
- `.gitignore`로 제외돼 `git ls-tree`에 잡히지 않는 구매·외부 원본(예: `assets/virtual-studio/purchased-materials-v1/`)과 `wrangler.jsonc` `run_worker_first`에 묶인 무대 WASM(`cuts-godot/`, `godot-space/`, `play-godot/`)은 반드시 `--keep-prefix`로 보존하고 카탈로그 참조를 대조한 뒤 실행한다.
- 리포트와 콘솔 출력에는 API 토큰·OAuth 토큰·원시 응답 본문을 기록하지 않는다.

## 보관·정리 검토 기준

| 대상 | 관리 기준 |
| --- | --- |
| 원본·승인본·작업 중 참조 | 보존. 용량 임계값으로 삭제하지 않음 |
| 이전 배포 해시 에셋 | 배포·롤백·게시본 참조와 별도 publisher 사용 여부 확인 후 검토 |
| 동일 크기·ETag 객체 | 중복 후보일 뿐 삭제 증거가 아님. URL 별 참조·라이선스·원본 보존 계약 확인 |
| derived/export | DB 참조·삭제 상태 전이와 재생성 가능성 확인. CAS 키만으로 일괄 TTL을 적용하지 않음 |
| 미완료 multipart | 현행 abort 규칙·pending 수를 읽고 확인. 이미 유효한 규칙이면 유지 |

[수명주기 설정 전체 교체](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)는 기존 규칙을 덮어쓴다. 새로운 정리 규칙을 검토할 때 기존 미완료 업로드 정리 규칙을 잃지 않도록 한다. 저장 비용 분석만을 위해 유료 접근 로그를 자동 활성화하지 않는다.

## 후속 확인 항목

- [ ] 운영 배포와 bundle publisher가 실제 사용하는 전체 쓰기 경로·동시성 확인
- [ ] 계정 전체 저장량·요청량·실제 청구 기간을 함께 확인한 뒤 상한 설정 적용 여부 결정
- [ ] 정리 후보는 참조·롤백·복구 증거를 확인하고 별도 계획으로 검토
- [ ] private storage 활성화 전 청크 원격 삭제 실패의 재시도 원장과 완료 집계 보완
- [ ] 배포 완료·캐시 적중률·절감액은 실제 측정 후 기록

검증 명령:

```bash
node --test scripts/lib/r2-storage-budget.test.mjs
pnpm exec vitest run scripts/sync-cloudflare-r2-assets.test.ts scripts/audit-cloudflare-r2-storage.test.ts
pnpm harness:verify
```
