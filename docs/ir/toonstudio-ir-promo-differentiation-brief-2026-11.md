# ToonStudio IR, 홍보, 제휴 차별화 브리프 (2026-11)

- **문서 상태**: `current` (2026-11-23 실측 지표로 만든 IR, 홍보, 제휴용 문구 모음)
- **작성 기준일**: `2026-11-23` (기준 커밋 `1190c4dda9`)
- **기존 IR 정본과의 관계**: [ToonStudio IR 제품 기술 현황 브리프 (2026-11-22)](./toonstudio-ir-brief-20261122.md)의 기술, 라이선스, 인프라 정본과 어긋나지 않게 유지하면서 내용을 더한 문서다. `2026-11-23` 기준 Wave 6 품질 거버넌스 완결 수치, 주얼 아틀리에 컬러 스프라이트 44종, 차세대 Chrome API·Remotion·WebHID 차별화 포인트, 그리고 **피치덱과 보도자료, 제휴 제안서에 바로 붙여 쓸 수 있는 메시지 블록**을 담았다.
- **정직성 원칙**: 달성하지 않은 사용자 수나 매출, 임의로 잡은 벤치마크 배수는 절대 적지 않는다. 모든 수치에는 확인 기준일과 저장소 근거를 붙이고, `현재 구현(Current)`과 `향후 목표(Target)`를 한 표 안에서 나눠 적는다.

---

## 1. 상황별로 바로 붙여 쓰는 핵심 메시지 (Copy-Ready Pitch Blocks)

### 1.1 투자자 IR 피치덱용 (30초 엘리베이터 피치)
> 웹툰 1화를 완성하려면 작가는 2D 드로잉, 3D 배경, 식자, 협업과 검수, 숏폼 홍보까지 **도구 4~6개를 매주 오가야** 합니다.
> **ToonStudio**(`https://www.toonstudio.cloud`)는 이렇게 끊긴 공정을 **설치 없이 바로 여는 브라우저 제작 OS** 하나로 묶었습니다.
> 그냥 웹 캔버스가 아닙니다. 100% 클린룸으로 만든 7밴드 분광 WebGPU 안료 엔진, Rust WASM 자연매체 엔진, 로컬 1 GiB 3D 가져오기, 타원 말풍선에 맞춘 2D DP 식자, 출고 전에 6종 자산의 저작권 문제를 막는 Fail-Closed Rights BOM, 캔버스와 바로 이어진 분업 OS까지 브라우저 안에서 끝납니다.
> 무엇보다 **OPFS SQLite 로컬 권위 저장, 사용자 기기의 WebGPU/WASM/WebAudio/Remotion 로컬 연산, 서울 onpod와 Cloudflare 엣지를 섞은 구조** 덕분에 베타 운영 인프라 고정비를 **월 ₩0**으로 설계했습니다. 트래픽이 늘어도 서버 GPU나 렌더팜 변동비가 치솟지 않는 단위경제 구조가 핵심 해자입니다.

### 1.2 IT 개발자와 테크 미디어 홍보용
> 브라우저 탭 하나에서 **7밴드 분광 Kubelka-Munk WGSL Compute 셰이더**, **바이트 단위까지 결정론적인 Rust WASM 자연매체**, **Chrome WebHID로 바로 연결하는 왼손 다이얼(TourBox, Wacom EKR, Xencelabs)**, **COOP/COEP와 Speculation Rules `document.prerendering` 잠금 가드**, **편집기 화면과 1픽셀도 어긋나지 않는 포터블 Remotion Render Kit**을 함께 돌립니다.
> 저장소 품질도 자동 게이트로 관리합니다. **소스 14,672개에 걸친 800줄 래칫, `// @ts-nocheck` 0건, `creator` 75파일 엄격 린트 경고 0건, DB 마이그레이션 133/133 드리프트 0건, 의존성 590개 상용 라이선스 자동 감사**를 지킵니다.

### 1.3 웹툰 작가와 스튜디오 온보딩 홍보용
> 프로그램 설치도, 기기 인증 옮기기도, 베타 기간 구독료도 없습니다. 링크를 열면 **3초 안에 작업실**이 열리고, 인터넷이 끊겨도 작업은 내 브라우저의 OPFS에 안전하게 저장됩니다.
> 쓰던 **PSD, ABR 브러시, Blender GLB(최대 1 GiB), ACON3D `.skp`(최대 256 MiB)**를 그대로 불러와 컷을 완성할 수 있습니다. 말풍선 자동 조판과 **네이버, 카카오, 레진, 글로벌 규격 안전 슬라이스, 저작권(Rights BOM) 자동 검사**를 한 번에 통과하고, 같은 작품에서 10~60초 홍보 쇼츠(Remotion 키트)까지 바로 뽑을 수 있습니다.

### 1.4 플랫폼, 교육기관, 하드웨어 파트너 제휴 제안용
> ToonStudio는 **웹툰 제작사, 아카데미, 플랫폼, 주변기기 제조사**와 바로 연결할 수 있는 개방형 웹 제작 OS입니다.
> - **교육기관·대학**: 실습실 PC마다 유료 소프트웨어를 설치하고 인증할 필요 없이, 브라우저 URL 하나로 2D, 3D, 식자, 협업, 숏폼 실습 환경을 바로 배포할 수 있습니다.
> - **웹툰 플랫폼·제작사**: 출고 전 Fail-Closed Rights BOM으로 비상업 폰트나 3D 소재 때문에 생기는 법무 사고를 처음부터 막습니다. 플랫폼 규격(690/720/800px)에 맞춰 말풍선을 피해 자르는 슬라이스와, 외주 작업을 지키는 비가시 포렌식 워터마크도 제공합니다.
> - **하드웨어 제조사(태블릿, 왼손 컨트롤러)**: Chrome WebHID 직접 연결과 `ws://127.0.0.1:47615` 로컬 명령 브리지 프로필로, 드라이버를 설치하지 않아도 되는 웹 크리에이터 생태계를 함께 넓힐 수 있습니다.

---

## 2. 2026-11-23 실측 지표 Fact Sheet (검증할 수 있는 수치만 수록)

| 영역 | 실측 지표 (`2026-11-23`) | 상태 구분 | 검증 근거와 주의 사항 |
| --- | --- | --- | --- |
| **베타 운영 인프라 고정비** | **월 ₩0** (도메인 `toonstudio.cloud` 연 갱신비만 별도) | `current` | 서울 onpod(`toonstudio-api` + `toonstudio-db` PG 17, 39 GB `dev` 상한 고정) + Cloudflare Static/R2(`7,258`객체 · `3.56 GB` · `$0.00`)/DO/D1 하이브리드 (`2026-10-23` 컷오버 완료, [인프라 지도](../operations/infrastructure-map.md)) |
| **로컬 연산·저장 단위경제** | AI 보조(로컬/BYOK), WebGPU 분광, Hokusai WASM, WebAudio SFX 7종, OPFS SQLite, 포터블 Remotion ZIP 모두 **서버 GPU/렌더팜 비용 ₩0** | `current` | 사용자 브라우저에서 연산과 1차 저장을 끝냄 ([차세대 기술 백서](../tech/toonstudio-nextgen-engineering-whitepaper.md)) |
| **맞춤형 주얼 아틀리에 컬러 스프라이트** | **투명 WebP 개별 소재 44종 + 스프라이트 시트 6종 = 50파일** | `current` | `apps/web/public/assets/studio/vibrant-sprites/` (도구 16, 엠블럼 12, 브러시 8, 디바이스 6, 기술 2, 커밋 `270501e2c7` · `1190c4dda9`) |
| **엄격 린트 경고 (`creator` 75파일)** | **0 errors / 0 warnings** (`shadcn/no-raw-colors` **0건**) | `current` | Wave 6에서 `creator/` 루트 45파일과 하위 30파일의 시맨틱 OKLCH 정규화를 마침. 수정하거나 스테이징한 파일 전체에 `eslint --max-warnings=0`을 강제 |
| **타입 안전 (`// @ts-nocheck`)** | 저장소 전체 **0개** (다시 추가하지 못하게 막는 래칫) | `current` | `node scripts/check-source-file-size.mjs` 실측 (`2026-11-23` 소스 14,672개 검사) |
| **번들 진입 그래프 최적화** | 금지 도메인 정적 도달 **55건에서 9건, 다시 1건으로**, 지연 무효화 **0개 (0.0 KiB)** | `current` | `2026-10-15`에 비해 `bg3d`, `character-platform`, `vrm` 모두 `0건` 달성 (`scene-3d` 1건만 호스트 1줄로 남음, 커밋 `898ec3a9c5`) |
| **거대 호스트 모듈 분해** | `StudioCuttoonEditorHost.tsx` **29,365줄에서 24,744줄로 (−4,621줄)** | `current` | 호스트 경계 테스트 209개 모두 유지, 총 초과 줄 수 `340,849줄` (기준선 `343,194줄`보다 더 줄임) |
| **DB 마이그레이션 원장 정합성** | 저장소 **133/133 매니페스트·SQL 드리프트 0건** | `current` (저장소) / `pending` (운영 20건) | `scripts/production-database-migrations.manifest`(`0001`~`0133_production_division_os.sql`)과 `deploy-preflight-drift.mjs` 일치. 운영 onpod DB는 `2026-10-29`에 `113/113` 체크섬 일치를 검증했고, `0114`~`0133` 20건은 승인 후 적용 대기 |
| **1인 기업(1~3인) 상용 라이선스 감사** | **의존성 590개, 원문 439개 통과**, `mixbox`(CC BY-NC) **0건**, Rapier **Apache-2.0** | `current` | `pnpm run audit:licenses` 자동 게이트 ([상용화 감사 리포트](../legal/solo-founder-commercial-license-audit-20261122.md)) |
| **문서·거버넌스 무결성** | **관리 문서 1,206개 이상** 링크·언어·권위 검사 PASS, 하네스 무결성 PASS | `current` | `pnpm run validate:documentation` · `pnpm run harness:check` |

---

## 3. 기술 해자(Moat) 8가지 요약 카드 (피치덱 슬라이드에 바로 쓰는 용도)

| # | 기술 해자 | 한 줄 차별화 포인트 | 실제 저장소 근거 |
| --- | --- | --- | --- |
| **1** | **클린룸 7밴드 분광 WebGPU 안료** | 비상업 `mixbox` 0바이트. 420–670nm 7밴드 `vec4` SIMD 감산 혼색, 글레이징, 임파스토를 상업적으로 안전한 기본 프로필로 제공 | [`studio-webgpu-km7-spectral-core.ts`](../../apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts) |
| **2** | **로컬 1 GiB 3D + Wasm64 메모리 거버너** | 서버의 12 MiB 보안 한도와 따로, 브라우저 로컬에서 GLB/VRM 최대 1 GiB와 `.skp` 최대 256 MiB를 직접 가져오고 3D→2D 조명을 동기화 | [`studio-wasm64-memory-governor.ts`](../../apps/web/src/domains/creator/studio-wasm64-memory-governor.ts), [`studio-3d-upload-limit-policy.ts`](../../apps/web/src/domains/creator/import-safety/studio-3d-upload-limit-policy.ts) |
| **3** | **타원 말풍선 Knuth-Plass 2D DP 식자** | 말풍선 곡률에 맞춰 한국어 `keep-all` 어절과 조사를 지키는 최적 줄나눔, 일본·글로벌용 세로쓰기와 PAVA `O(m)` 루비 비겹침 | [`studio-knuth-plass-balloon-typeset.ts`](../../apps/web/src/domains/creator/lettering/optical-tategaki-typeset/studio-knuth-plass-balloon-typeset.ts), [`studio-tategaki-ruby-layout.ts`](../../apps/web/src/domains/creator/lettering/optical-tategaki-typeset/studio-tategaki-ruby-layout.ts) |
| **4** | **Fail-Closed Rights BOM & 4대 플랫폼 안전 슬라이스** | 폰트, 브러시, 3D, 효과, 오디오가 비상업(NC)이거나 만료됐거나 출처가 없으면 출고를 자동으로 막음. 네이버(690px), 카카오(720px), 레진(800px), 글로벌 규격으로 말풍선을 피해 자른 ZIP | [`rights-bom-validator.ts`](../../apps/web/src/domains/creator/publishing/delivery-archive/rights-bom-validator.ts), [`safe-slice-planner.ts`](../../apps/web/src/domains/creator/publishing/delivery-archive/safe-slice-planner.ts) |
| **5** | **캔버스 직결 웹툰 분업 OS** | 역할별 레이어 RBAC, 컷 분할 리스와 자동 병합, 5주 다회차 스케줄러, AD 레드라인 QA, 비가시 포렌식 워터마크, 로열티 정산을 드로잉 앱 안에 통합 | [`StudioDivisionOsHub.tsx`](../../apps/web/src/domains/creator/production-hub/role-division/StudioDivisionOsHub.tsx) |
| **6** | **로컬-퍼스트 OPFS SQLite & 멱등 동기화** | 오프라인 중에는 OPFS SQLite에 권위 저장하고 WAL 스크러버와 중복 제거 Vacuum을 돌림. 다시 연결되면 인과 정렬, 패치 압축을 거치고 삭제 후 수정 충돌은 명시적으로 돌려줌 | [`studio-offline-sync-queue-merger.ts`](../../apps/web/src/domains/creator/live/studio-offline-sync-queue-merger.ts), [`StudioOpfsSelfHealPanel.tsx`](../../apps/web/src/domains/creator/storage/StudioOpfsSelfHealPanel.tsx) |
| **7** | **결정론적 Remotion 숏폼 & ₩0 WebAudio SFX** | 편집기 미리보기와 로컬 Remotion CLI가 같은 `drawPromoFrame()` 소스를 공유. 한국어 의성어 7종을 절차적으로 합성한 WebAudio SFX 스템으로 서버 렌더비 ₩0 | [`promo-remotion.ts`](../../apps/web/src/domains/creator/promo/promo-remotion.ts), [`shorts-webaudio-sfx-scheduler.ts`](../../apps/web/src/domains/creator/creator-promo-kit/shorts-webaudio-sfx-scheduler.ts) |
| **8** | **Chrome WebHID 직결 & 차세대 웹 플랫폼 27종** | 드라이버 매퍼 없이 TourBox, Wacom EKR, Xencelabs USB/BT HID에 바로 연결. `document.prerendering` 잠금 가드를 둔 Speculation Rules, Compute Pressure, EyeDropper, Document PiP 통합 | [`studio-webhid-left-hand-device.ts`](../../apps/web/src/domains/creator/drawing/studio-webhid-left-hand-device.ts), [`nextgen-web-capabilities.ts`](../../apps/web/src/shared/lib/web-platform-capabilities.ts) |

---

## 4. 구조적 단위경제(Unit Economics) 비교

> *주의*: 아직 유료 결제를 열지 않은 베타 단계이므로, 지어낸 LTV:CAC, ARPU, MAU 추정치를 만들지 않는다. 대신 **비용 구조가 근본적으로 어떻게 다른지**를 엔지니어링 사실을 기준으로 보여 준다.

| 비용 항목 | 기존 클라우드 AI/영상 SaaS 구조 | **ToonStudio 로컬-퍼스트 구조 (`current`)** | 투자·사업 관점의 의미 |
| --- | --- | --- | --- |
| **2D/3D 그래픽 연산** | 원격 GPU 스트리밍이나 서버 렌더링에 과금 | 사용자 기기에서 **WebGPU + Rust WASM(Hokusai/Vello)** 로컬 실행 | 무료 베타 사용자가 늘어도 연산 원가 ₩0 유지 |
| **대용량 원고·3D 저장** | 모든 초안과 중간 레이어를 클라우드 스토리지에 늘 업로드 | **로컬 OPFS SQLite**가 1차 권위, 가벼운 메타데이터와 공유 소재만 R2/DB에 동기화 | 스토리지와 이그레스 트래픽 원가를 구조적으로 절감 |
| **홍보 숏폼 영상 렌더링** | 서버 FFmpeg나 클라우드 Remotion Lambda의 분당 렌더링 비용 | **브라우저 MediaRecorder 즉시 녹화**와 **사용자 로컬 Remotion Render Kit ZIP** | 영상 출력량과 관계없이 서버 렌더팜 변동비 ₩0 |
| **효과음·앰비언스 오디오** | 외부 유료 SFX/TTS API 호출량에 비례해 과금 | **Web Audio 절차적 합성**(SFX 7종, 앰비언스 8종, HRTF) | 오디오 생성 원가 ₩0, 오프라인에서도 똑같이 재현 |
| **초기 베타 서버·DB 고정비** | 늘 켜 둔 GPU와 관리형 DB의 고정 현금 지출 | **Cloudflare 무료 엣지 + 서울 onpod 무료 API/PG 17** (`월 ₩0`) | 유료화 전 PMF 검증 기간의 런웨이(Runway)를 최대한 늘림 |

---

## 5. `현재 구현(Current)`과 `향후 목표(Target)` 경계표

IR 심사위원이나 제휴 파트너가 가장 민감하게 보는 것은 **"지금 되는 것과 앞으로 할 것을 구분해서 말하는가"**다. 아래 경계표를 Q&A와 제안서 부록에 그대로 쓴다.

| 구분 | 현재 구현 완료 (`current`, `2026-11-23`) | 향후 목표와 미검증 과제 (`target`) |
| --- | --- | --- |
| **제품·렌더링** | 7밴드 KM WebGPU Compute, Hokusai Rust WASM, Wasm64 1 GiB 3D 가져오기, Knuth-Plass 타원 식자, Rights BOM, 4대 플랫폼 안전 슬라이스, 분업 OS 허브, Remotion 제품 투어·홍보 키트, 주얼 아틀리에 스프라이트 44종 | `webgpu-brush-runtime`의 `raster-brush-commit`을 기본 `primary`로 승격, 남은 `scene-3d` 금지 도메인 1건(`0/41`) 해소, UI/UX v2(`82%+` 캔버스, 단일 44px 바, 7대 메뉴)를 모든 화면에 적용 |
| **멀티 디바이스·차세대 웹** | PC/태블릿/모바일 3단 반응형, 120–240Hz 스타일러스 예측, Chrome WebHID 3종, Stream Deck/TourBox 로컬 브리지, 웹캠 포즈·손 추적, WebXR 세션과 공간 리더, 차세대 API 감지기 27종, Speculation Rules, EyeDropper, Document PiP, Local Font Access | 스마트워치 크라운 컴패니언, 스마트TV 10ft/듀얼 스크린 검수, 폴더블 Viewport Segments, WebMIDI·Gamepad·풋페달을 실제 제작 화면에 연결, WebXR 실기기 양안 QA, Compute Pressure 실시간 자동 다운스케일 연결 |
| **고객·수익 검증** | 공개 베타(`https://www.toonstudio.cloud`) 가동, 베타 전 기능 **₩0**(결제 비활성), 멤버십 등급 한도 정책 구조 구현 | 무료 베타 창작자 **30명** 모집, 직무별 심층 인터뷰 **10명 이상**, **3~6개월** 유료 전환 의사(WTP) 실증을 거쳐 정식 요금 개인 9,900원·팀 5석 29,000원·팀 15석 79,000원·제작사 990,000원(부가세 별도), 과금은 2027년 6월부터, 소재 마켓 수수료 창작자 70%·플랫폼 30% 확정 *(아직 달성한 실적 아님)* |
| **인프라·DB 운영** | 서울 onpod + Cloudflare 월 ₩0 하이브리드 가동, 저장소 DB 마이그레이션 **133/133** 드리프트 0건, 운영 DB `2026-10-29` `113/113` 일치 | 운영 DB에 아직 적용하지 않은 마이그레이션 20건(`0114`~`0133`)을 승인 후 반영, 유료 트래픽이 늘면 Core API `always-on`과 R2/PG 유료 플랜으로 단계적 전환 |
| **법무·라이선스 거버넌스** | `pnpm run audit:licenses` 590개 통과, `mixbox`(CC BY-NC) 0건, Rapier Apache-2.0, 직원 1~3인 Remotion 무료 적격 범위 | 팀이 **4인 이상**이 되면 Remotion Company License 계약 또는 투어 런타임 교체, `opencascade.js@1.1.1`(LGPL-2.1) 동적 경계 최종 법률 검토, `p5`/`libtess` peer 격리 |

---

## 6. 투자자와 제휴사가 물을 만한 질문 6가지

1. **Q. 이미 Clip Studio Paint와 Procreate가 시장을 장악했는데, 작가가 갈아탈 이유가 있나요?**
   - **A.** 기존 도구를 하루아침에 버리라고 하지 않습니다. PSD, ABR, GLB(1 GiB), `.skp`(256 MiB) 왕복 호환으로 **함께 쓰면서**, 기존 도구가 해결하지 못한 구간부터 작업 시간을 줄여 차츰 주력 OS로 옮겨 오게 하는 전략입니다. 설치 없이 3초 만에 시작하기, 3D 배경과 컷 합성 사이의 왕복 없애기, 타원 말풍선 자동 조판, 출고 전 Rights BOM 저작권 차단, 2~6인 어시스턴트 분업 OS, 10~60초 홍보 쇼츠가 그 구간입니다([경쟁사 벤치마크 보고서](../benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md)).
2. **Q. 브라우저 기반이면 성능이나 오프라인 안정성이 떨어지지 않나요?**
   - **A.** 핵심 연산을 JavaScript 메인 스레드에 몰아 두지 않았습니다. 분광 안료는 **WebGPU WGSL Compute**로, 자연매체는 **Rust WASM Dedicated Worker**로, 저장은 **OPFS SQLite와 WAL 스크러버, 멱등 동기화 큐**로 나눴습니다. 인터넷이 끊겨도 로컬에 0ms로 저장되고, 다시 연결되면 충돌을 안전하게 병합합니다.
3. **Q. 베타를 무료로 열면 AI, 스토리지, 영상 렌더링 서버 비용을 감당할 수 있나요?**
   - **A.** 브러시 GPU, 자연매체 WASM, 효과음 WebAudio, 3D 파싱, Remotion 키트 렌더링, 1차 원고 저장이 모두 **사용자 기기에서 로컬로** 돕니다. 그래서 베타 운영 고정비가 **월 ₩0**(서울 onpod + Cloudflare 무료 티어, 도메인 갱신비 별도)이고, 트래픽이 크게 늘어 유료로 전환하는 시점에만 `always-on` API와 스토리지를 수익에 맞춰 단계적으로 늘립니다.
4. **Q. 오픈소스나 상용 라이선스(특히 `mixbox`나 Remotion) 때문에 나중에 발목 잡히지 않나요?**
   - **A.** 비상업 `mixbox`(CC BY-NC)는 `2026-11-05`에 완전히 제거했고, 다시 들어오면 빌드가 실패하는 자동 게이트(`pnpm run audit:licenses`, 의존성 590개)를 걸었습니다. 분광 안료는 100% 클린룸 7밴드 KM으로 직접 구현했고, 물리 엔진 Rapier는 Apache-2.0입니다. Remotion은 지금 1~3인 무료 상용 적격 범위 안에 있고, 4인 이상으로 커질 때의 라이선스 계약과 대체 전환 시점을 감사 리포트에 미리 적어 두었습니다.
5. **Q. 소수 인원으로 이렇게 큰 코드베이스의 품질을 어떻게 유지하나요?**
   - **A.** `AGENTS.md` 하나로 정한 작업 계약, Git Worktree 병렬 작업, 그리고 자동 래칫 게이트 다섯 가지(`eslint --max-warnings=0`, 800줄 파일 크기 상한, `// @ts-nocheck` 0건, Studio 진입 그래프 금지 도메인 감축, 문서 1,206개 링크 자동 검증)로 코드가 커져도 기술 부채가 다시 늘지 못하게 막았습니다.
6. **Q. 지금 투자자나 파트너가 직접 확인해 볼 수 있는 실물은 무엇인가요?**
   - **A.** 공개 운영 URL `https://www.toonstudio.cloud`에서 결제나 설치 없이 스튜디오 캔버스, 9분 18초짜리 Remotion 제품 투어(`/product-tour`), 경쟁 도구 7종의 코드 근거 비교(`/about/compare`), 24씬 IR 발표 플레이어(`/ir/present`)를 바로 확인할 수 있습니다.

---

## 7. 홍보와 대외 배포 전 컴플라이언스 체크리스트

대외 IR 자료나 보도자료, SNS 홍보에 위 문구를 쓰기 전에 아래 네 가지를 확인한다.

- [ ] **실적과 목표 분리**: 베타 창작자 30명, 인터뷰 10명 이상, 유료 플랜 가격(개인 9,900원·팀 5석 29,000원·팀 15석 79,000원·제작사 990,000원, 2027년 6월 과금)을 확정 요금으로 표기했는가?
- [ ] **운영 DB 상태 정확성**: 저장소 마이그레이션 `133/133` 드리프트 0건과 운영 onpod DB `113/113` 검증 완료(`0114`~`0133` 20건 승인 대기)를 혼동하지 않았는가?
- [ ] **Remotion 인원 조건**: 3인 이하 영리기업 무료 적격이라는 전제를 넘는 조직에까지 Remotion 무료 상용 사용을 일반화하지 않았는가?
- [ ] **보안·비밀값 비노출**: 실제 시크릿, 토큰, 키, 내부 호스트 비밀번호나 사설 IP가 한 줄도 들어가지 않았는가?

---

## 8. 연관 정본 문서

- **기존 IR 기술 현황 브리프 (2026-11-22)**: [`docs/ir/toonstudio-ir-brief-20261122.md`](./toonstudio-ir-brief-20261122.md)
- **정적 IR 24장 발표자료 생성 계약**: [`docs/marketing/ir-static-deck.md`](../marketing/ir-static-deck.md)
- **차세대 웹 엔지니어링 기술 백서**: [`docs/tech/toonstudio-nextgen-engineering-whitepaper.md`](../tech/toonstudio-nextgen-engineering-whitepaper.md)
- **글로벌 경쟁사와 멀티 디바이스 벤치마크 보고서**: [`docs/benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md`](../benchmarks/toonstudio-global-competitor-device-benchmark-2026-11.md)
- **1인 기업 상용화 라이선스 감사 리포트**: [`docs/legal/solo-founder-commercial-license-audit-20261122.md`](../legal/solo-founder-commercial-license-audit-20261122.md)
- **운영 인프라 정본 지도**: [`docs/operations/infrastructure-map.md`](../operations/infrastructure-map.md)
