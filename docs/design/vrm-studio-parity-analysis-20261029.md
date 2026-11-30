# VRM 스튜디오(VRoid Studio) 기능 대응 분석과 생성 VRM 고도화 설계서

- **작성일**: 2026-10-29 · **갱신**: 2026-10-30(REA 분석 반영, 시선 정의·가닥별 흔들림 보강), 2026-11-30(헤어 본 수)
- **상태**: `current` — 구현과 단위·통합·UI 테스트 검증 완료. 실제 브라우저에서의 썸네일 래스터화·물리 흔들림·시선 육안 확인은 아직 하지 않았다(9절).
- **증거 원장**: [`docs/evidence/vrm-studio-parity-20261029.json`](../evidence/vrm-studio-parity-20261029.json)
- **관련 경계 문서**: [하이브리드 DCC 엔진 아키텍처 7.4.1 "VRM Studio형 캐릭터 창조"](../studio-hybrid-dcc-engine-architecture-2026-08-02.md), [Labs 캐릭터 엔진 참고 자료 5절(독점 제품 정책)](../engines/labs-character-engine-references-2026-10-01.md)

---

## 1. 목적과 범위

ToonStudio 의 아바타 조형(Avatar Forge)은 조형 상태를 레시피로 휴머노이드 VRM 1.0 을 새로 만든다. 이 문서는 VRM 캐릭터
제작 도구의 기준 제품인 VRoid Studio 의 **공개된 작업 흐름**과 그 출력 파일 구조를 분석해, 생성 VRM 경로에서 빠져 있던
세 가지 작업 흐름을 같은 수준으로 채운 결과를 기록한다.

1. 표정 편집 — 기본 표정을 부위(눈썹·눈·입) 슬라이더로 다듬고, VRM 프리셋에 없는 연기 표정을 커스텀 표정으로 더한다.
2. 헤어 흔들림 — 헤어 묶음과 덩어리(가닥)별 흔들림(단단함·처짐·공기 저항·본 수)을 조율해 생성 VRM 의 스프링본에 넣는다.
3. 아바타 정보·이용 조건·썸네일 — VRM 내보내기 화면의 필수·선택 항목을 작가가 정하고 정사각형 썸네일을 넣는다.
4. 시선(lookAt) — REA 정적 분석으로 찾은 누락. 생성 VRM 에 시선 표정은 있었지만 시선 정의가 없어 VRM 런타임이 시선을 만들지 않았다.

불러온 VRM 위에 얹는 비파괴 조형(오버레이)은 바꾸지 않는다. 네 기능은 **새로 만드는 VRM 에만** 들어간다.

## 2. 분석 방법 — REA 분석과 보조 경로

| 항목 | 현재 사실 |
| --- | --- |
| REA(`reverse-engineer-anything`) | 2026-10-30 사용자 허가를 받아 공개 npm 패키지 `rea-agents` 6.8.0(MIT, `github.com/morluto/rea`)을 이 세션에서 CLI 로 실행했다. 설치 스크립트를 끄고 격리 디렉터리에 설치했다. 이 세션에는 REA MCP 가 연결되지 않아, 같은 도구(`analyze_javascript_application`, `capture_browser_scenario`)를 CLI 로 썼다. |
| REA 분석 대상 | (1) VRoid Studio 자체의 공개 웹 문서 — 제품 소개(`vroid.com/en/studio`)·이용약관·가이드라인·공지·도움말(브라우저 캡처), (2) 생성 VRM 을 실제로 읽는 MIT 오픈소스 런타임 `@pixiv/three-vrm-core`·`@pixiv/three-vrm-springbone` 3.5.5 의 ES 모듈 빌드(정적 분석). |
| VRoid Studio 실행 파일 | 열지 않았다. 독점 제품은 공개 가이드의 워크플로만 재현하고 UI·프리셋·에셋 복제와 역공학을 하지 않는다는 저장소 정책과, 라이선스·약관 준수를 요구하는 REA 면책 조항을 따랐다. REA 로 캡처한 VRoid Studio 이용약관(`ev_56b62852…`)도 "소프트웨어의 전부 또는 일부를 리버스 엔지니어링·디컴파일·역어셈블하거나 그 밖의 방식으로 분석하는 행위"를 금지한다. 네이티브 바이너리를 열지 않았으므로 Ghidra 강제 정책이 적용될 대상은 없었다. |
| 도움말 센터 | `vroid.pixiv.help` 는 REA 브라우저 캡처에도 Cloudflare 봇 검증 화면만 돌려줬다(`ev_4342738a…`). 봇 보호는 우회하지 않았다. |

작업 흐름과 데이터 계약을 사실로 확인한 경로는 넷이다.

- **(A) 공개 가이드·공지**: vroid.com 공지는 REA 캡처로 원문을 확보했다(`ev_a66a0982…`). 도움말 센터 본문은 봇 검증에 막혀 검색 요약만 썼다(미확인 항목은 4.3절).
- **(B) 출력 파일 구조**: 저장소에 CC0 로 들어 있는 VRoid Studio 0.8.1 출력 VRM 7종의 GLB JSON 청크만 읽어 표정·흔들림·콜라이더·메타·재질·시선
  구조를 요약했다. 바이너리 청크(정점·텍스처)는 해석하지 않았다. 파일별 SHA-256 은 증거 원장에 있다.
- **(C) 런타임 계약(REA)**: REA 정적 분석으로 three-vrm 의 표정·메타·시선·스프링본 로더 위치(모듈 내 오프셋)를 찾고, 그 구간 원문을 읽어
  생성 VRM 출력과 대조했다(4.1절 7~11항). VRoid Studio 공식 작업 흐름은 제품 소개 캡처와 대조했다(12항).
- **(D) 현재 구현**: 생성 경로 소스·테스트(변경 전 커밋 `112b5f0750fecd9914faead0dd89f9f814073f54`).

## 3. 증거 원장 요약

| 구분 | 대상 | 방법 | 결과 |
| --- | --- | --- | --- |
| 공개 가이드 | 표정 편집(v0.12.0, 2020-12-17) | 공지 검색 요약 | 얼굴 편집의 표정 탭에서 프리셋 표정을 슬라이더로 편집 |
| 공개 가이드 | 헤어 흔들림 | 도움말 검색 요약 | 본 수 1~16, 고정점 0.01~0.99, 단단함·중력 0~1, 충돌 반경 |
| 공개 가이드 | VRM 내보내기 | 도움말 검색 요약 | VRM 1.0 은 아바타 이름·제작자 필수, 폴리곤·머티리얼·본 감축 단계 |
| 공개 가이드 | v1.20.0 공지(2023-03-02) | 공지 원문 | VRM 0.0/1.0 선택, VRM 0.0 Other 라이선스에 추가 라이선스 URL |
| 제품 소개(REA) | `vroid.com/en/studio`(v2.16.0 배포 페이지) | `capture_browser_scenario` `ev_9e89290f06a8d3a482a0530e74a431d8869b77bf6565d284fd0c37a53f730ba6` | 공식 작업 흐름: 프리셋 + 슬라이더 실시간 편집, 의상 템플릿 겹치기, 액세서리, 텍스처 펜·레이어, 붓질로 헤어 덩어리 만들기와 **덩어리마다 따로 정하는 헤어 흔들림**, 모델별 이용 조건 설정과 VRM 내보내기 |
| 이용약관(REA) | `policies.pixiv.net/en.html#vroidstudio` | `capture_browser_scenario` `ev_56b62852d5ca7aef970304e17e93fc15b41bcca94ce6399c90fa5e4dd1d1804e` | 소프트웨어 리버스 엔지니어링·디컴파일·역어셈블·분석 금지 |
| 가이드라인(REA) | `vroid.com/en/studio/guidelines` | `capture_browser_scenario` `ev_555a70b17f4b0972d4bbedc44d23fcdc42ac7e0b081bc99f040eef8b03da780d` | 직접 만든 텍스처·헤어 메시의 권리는 작가, 기본 모델·의상 메시·프리셋은 pixiv 제공(CC0 아님) |
| 공개 공지(REA) | vroid.com v1.20.0 공지 | `capture_browser_scenario` `ev_a66a0982d8810caafef6a357c389c0e36fe217d3b23a5c32812540cf067b7f1e` | VRM1.0 내보내기 추가, VRM0.0 Other 라이선스 추가 URL, 얼굴 메시 없이 내보내기 |
| 도움말(REA) | vroid.pixiv.help 헤어 흔들림 문서 | `capture_browser_scenario` `ev_4342738a358eb1ff79e4b92a6b48f85039e848c0ec30c9b9546a985ef221e38f` | Cloudflare 봇 검증 화면 — 본문 미수집 |
| 런타임(REA) | `@pixiv/three-vrm-core` 3.5.5 `lib/three-vrm-core.module.js` | `analyze_javascript_application` `ev_a3a92d5b466aa8391981f9d0b1b52ccca4d871f38aa79d4708b12c22537c2124`(요약 `ev_c0a12cee…`) | AST 노드 13,822 · 발견 66 · 표정/메타/시선 로더 위치 · custom 표정 이름은 프리셋 이름과 정확히 같을 때만 버림(REA-VRM-07) |
| 런타임(REA) | `@pixiv/three-vrm-springbone` 3.5.5 `lib/three-vrm-springbone.module.js` | `analyze_javascript_application` `ev_71590d6f1aa9a70e0b2caa7dfd35a8872c8851952886169a444d4d16f7d2436a`(요약 `ev_24cca463…`) | AST 노드 7,201 · 발견 43 · 관절 설정·짝짓기 위치 |
| 런타임(REA) | `@pixiv/three-vrm-core` 3.5.5 VRM 0.0 가져오기(2026-11-29 재분석), `@pixiv/three-vrm-materials-v0compat` 3.5.5 `lib/three-vrm-materials-v0compat.module.js` | `analyze_javascript_application` core `ev_20b5d70755cb2c72ce589f56d0f9594580172b456f2b8432a213034db97e3d64` · v0compat `ev_030e829c1a5db33fb43191e66a45467a8d0b46ef7ca656a74549dc301e1659fe` | VRM 0.0 메타·휴머노이드·BlendShape·firstPerson·시선·secondaryAnimation·MToon 0.x 를 1.0 으로 읽는 식(REA-VRM-09) |
| 공개 소스(MIT) | UniVRM v0.128.0 `Assets/VRM/Runtime/IO/VRMImporterContext.cs`·`BlendShape/BlendShapeKey.cs`·`BlendShapeMerger.cs`·`Assets/UniGLTF/Runtime/Utils/CachedEnum/CachedEnumType.cs`, v0.99.0 `CacheEnum.cs`(2026-11-29) | GitHub 원문 판독 | LoadBlendShapeBind 는 묶음 이름 앞의 "BlendShape." 를 모두 떼어(대소문자 구분) 표정 이름과 클립 이름("BlendShape."+뗀 이름)을 만들고, presetName 을 대소문자 없이 BlendShapePreset 으로 읽되 Unknown 이면 떼기 전 이름을 다시 읽는다(fallback). 키는 프리셋 이름 또는 "Unknown_"+뗀 이름(대소문자 구분)이고 가져오기는 중복을 막지 않는다. 키가 겹치면 BlendShapeMerger 의 ToDictionary 가 예외를 던져 VRMBlendShapeProxy 의 표정이 모두 멈춘다. v0.128.0 의 CachedEnum 은 열거형 이름만 사전으로 찾고, v0.99 까지는 Enum.TryParse 라 "8" 같은 숫자도 프리셋으로 읽는다 |
| 출력 파일 | CC0 샘플 7종(`Sendagaya_Shino.vrm` 등) | GLB JSON 청크 요약 스크립트 | 4.1절 관측 사실 |
| 현재 구현 | `studio-vrm-generate-recipe.ts` 외 | 소스 판독·기존 테스트 | 메타 고정, 썸네일 없음, 표정 프리셋 18종, 흔들림 자동 조율만, 시선 정의 없음 |

## 4. 관측된 사실 · 추론 · 미확인

### 4.1 관측된 사실

1. **부위별 표정 모프**: 얼굴 메시 모프 41개가 `Fcl_ALL`(통합) 5 · `Fcl_BRW`(눈썹) 5 · `Fcl_EYE`(눈) 11 · `Fcl_MTH`(입) 13 · `Fcl_HA`(송곳니) 6 ·
   `EyeExtra` 1 로 나뉜다. BlendShape 그룹 15개 중 감정(angry·fun·joy·sorrow·Surprised)은 `Fcl_ALL_*` 하나에 가중치 100, 입모양
   (a·i·u·e·o)은 `Fcl_MTH_*`, 깜빡임은 `Fcl_EYE_Close*` 에 묶인다. `Extra` 는 프리셋이 아닌 커스텀 그룹이다.
2. **헤어 묶음별 흔들림**: 헤어는 묶음마다 별도 boneGroup 이다(시노 15개). 샘플 전체에서 stiffness 0.4~0.911, gravityPower 0~0.085,
   hitRadius 0.0064~0.0496 으로 묶음마다 다르고 dragForce 는 0.4 로 같다. 가슴(0.75/0/0.05/0.02)·치마·소매(0.5/0/0.05/0.02)는 별도 그룹이다.
3. **콜라이더**: 12그룹(척추, 윗가슴 3구, 목, 머리, 위팔 3구·아래팔 4구·손 좌우, 허벅지 3구 좌우). 헤어는 다리를 뺀 10그룹과 충돌한다.
4. **메타와 썸네일**: 7종 모두 썸네일 텍스처와 이용 조건(허가 대상·폭력·성적·상업·추가 허가 URL·라이선스)을 메타에 담는다.
5. **ToonStudio 생성 경로(변경 전)**: 메타가 고정값(제작자=생성기 이름, 제작자 전용·개인 비영리·크레딧 필요·개변 허용)이고 썸네일이 없다. 표정은
   VRM 프리셋 이름과 같은 모프 18개뿐이며, 헤어 스프링은 체인 길이로만 자동 조율된다. 콜라이더는 몸통 캡슐 1개와 두개골 캡슐 2개다.
6. **로더 계약**: `@pixiv/three-vrm` 3.5.5 의 메타 로더는 라이선스 URL 이 `https://vrm.dev/licenses/1.0/` 가 아니면 거부하고,
   썸네일 이미지는 기본값(`needThumbnailImage: false`)에서 디코드하지 않는다.
7. **표정 로더(REA, three-vrm-core 22945–28818)**: 프리셋 이름 밖의 `preset` 과 프리셋 이름을 쓴 `custom` 은 경고 뒤 버린다. `isBinary` 기본 false,
   override 3종 기본 `"none"`, 모프 바인드 가중치 기본 1 이다. 모프 바인드는 노드의 **모든** 프리미티브가 그 모프 번호를 가질 때만 묶이고,
   아니면 경고만 남긴다(표정은 등록되지만 움직이지 않는다). 생성 VRM 재적재 테스트에 바인드가 얼굴 프리미티브 4개를 모두 덮는지 단언을 더했다.
8. **메타 로더(REA, 108480–113081)**: 썸네일은 `needThumbnailImage` 를 켠 뷰어만 `images[thumbnailImage].bufferView` → Blob → 이미지로 읽는다.
   앱 라이브러리의 `extractEmbeddedVrmThumbnailBytes` 도 같은 경로(`meta.thumbnailImage` → `images[i].bufferView`)로 꺼낸다.
9. **스프링본 로더(REA, three-vrm-springbone 35392–42306·18888–20821)**: VRM 1.0 관절은 이웃한 두 개씩 짝지어 **앞 관절의 설정**으로 스프링을
   만든다. 마지막 관절의 설정은 쓰이지 않고, 관절이 하나뿐인 스프링은 흔들리지 않는다. 생략값은 hitRadius 0 · stiffness 1 · gravityPower 0 ·
   gravityDir (0,−1,0) · dragForce 0.4 다. 생성 VRM 은 스타일 프리셋 21종·헤어 스타일 14종 모두 스프링당 관절 4~7개라 흔들리지 않는 스프링이 없다.
   본 수를 정하면 가닥·덩어리 스프링은 본 수 + 1 개(3~9개)이고, 땋은 머리는 그대로다.
10. **시선 로더(REA, 102557–104188·97872–)**: `VRMC_vrm.lookAt` 이 없으면 시선을 만들지 않는다. `expression` 형식은
    `rangeMapVerticalUp`·`rangeMapVerticalDown`·`rangeMapHorizontalOuter` 로 lookUp·lookDown·lookLeft·lookRight 가중치를
    `outputScale × saturate(각도 / inputMaxValue)` 로 정하고, 시선 원점은 `offsetFromHeadBone` 에 raw head 노드의 matrixWorld 를 곱한 위치다.
    `VRMLookAt.update` 는 요·피치가 바뀔 때만 표정을 다시 쓴다.
11. **시선 대조**: VRoid CC0 출력 7종은 모두 시선을 정의한다(Bone 형식, 원점 (0, 0.06, 0), 입력 90°에 출력 8~16°). 변경 전 생성 VRM 은 시선 표정
    4종만 있고 `lookAt` 이 없어, three-vrm 과 앱의 웹캠 시선 추적(`vrm.lookAt` 이 있으면 그것으로 구동)이 생성 캐릭터의 눈동자를 움직이지 못했다.
12. **VRoid Studio 공식 작업 흐름(REA, 제품 소개 `ev_9e89290f…`)**: 프리셋을 고른 뒤 슬라이더로 실시간 조정하고, 헤어는 붓질 한 번으로 덩어리를
    만든 뒤 파라미터로 다듬으며 **흔들림을 덩어리마다 따로** 정한다. 모델·텍스처·아이템마다 상업 이용·크레딧 같은 이용 조건을 정해 VRM 으로 내보낸다.
    변경 전 ToonStudio 의 흔들림은 묶음 5종 단위까지만 정할 수 있었다(→ 가닥 단위 보강).
13. **헤어 마디 간격(CC0 출력, 2026-11-30)**: VRoid Studio 출력 4종(Sendagaya_Shino·Sakurada_Fumiriya·Darkness_Shibu·Sendagaya_Shibu)의 헤어
    boneGroup 사슬은 가닥당 마디 1~6개이고, 마디가 둘 이상인 사슬은 마디 길이가 고르다(가닥마다 마디 길이 변동계수의 중앙값 0~0.2%). GLB JSON 청크의
    노드 이동만 읽었다.
14. **치마 흔들림(CC0 출력, 2026-11-30)**: Skirt boneGroup 은 stiffness 0.5 · gravityPower 0 · dragForce 0.05 · hitRadius 0.02 이고 center 가 없다(−1).
    콜라이더는 허벅지 구 3개씩(반경 0.081)뿐이다. 앞 체인은 허벅지 축 위에 있고(Shino 앞 체인 뿌리 x 0.064, 허벅지 0.077) 뿌리를 허벅지에 단다. 밑단은 고관절
    아래 Shino·Shibu 0.13~0.15m, Darkness 0.21~0.27m 이고, Darkness 옆선은 세로 1 에 가로 0.43 만큼 퍼진다. GLB JSON 청크의 노드·secondaryAnimation 만 읽었다.

### 4.2 추론

- **INF-VRM-01**: VRoid 출력의 부위 모프(눈썹·눈·입)와 프리셋 묶음 구조는 표정을 부위 조합으로 다루는 편집 모델과 맞는다. ToonStudio 는
  얼굴을 패치 지오메트리로 굽기 때문에, 같은 작업 흐름을 **패치 연산 조정량**으로 재현할 수 있다(모프 이름·UI·프리셋 값은 복제하지 않는다).
- **INF-VRM-02**: 헤어 묶음마다 stiffness·gravity·hitRadius 가 다른 것은 묶음별 슬라이더의 결과로 보인다. ToonStudio 는 길이 자동 조율을 유지한 채
  묶음 배율을 곱하면 같은 자유도를 주면서 짧은 가닥·긴 머리의 자연스러움을 잃지 않는다.
- **INF-VRM-03**: 출력 파일이 모두 썸네일을 담는 것은 VRM 뷰어·허브의 목록 아이콘 호환 때문으로 보인다. 생성 VRM 도 정사각형 썸네일을 넣는다.

### 4.3 미확인

- VRoid 표정 편집의 정확한 슬라이더 목록과 범위(도움말 센터가 봇 검증으로 막혀 REA 캡처로도 본문을 얻지 못했다).
- 최신 VRoid Studio(1.x 이후) 출력 구조. 분석한 샘플은 0.8.1 베타 출력이다.
- 내보내기 감축(폴리곤·머티리얼 아틀라스·본)의 알고리즘 세부.
- VRoid 흔들림 설정의 "본 수"가 노드 수인지 마디 수인지, "고정점"을 뿌리와 끝 중 어디서 재는지. 이 앱의 본 수는 흔들리는 마디 수(체인 뿌리 제외)로,
  포저의 "흔들림 뼈" 수와 같은 단위다.

## 5. 기능 격차표

| VRoid 공개 작업 흐름 | 변경 전 ToonStudio | 이번 변경 | 남은 일 |
| --- | --- | --- | --- |
| 표정 편집(프리셋 조정) | 없음 | 감정 5종·입모양 5종을 눈썹·눈·입 슬라이더 9종으로 조정, 입모양은 입만 | — |
| 커스텀 표정 | 없음 | 웹툰 연기 템플릿 10종에서 최대 12개, VRM 1.0 `expressions.custom`, 깜빡임·립싱크 override 자동. 이름(다른 앱에 보이는 키)을 바꿀 수 있다 — 글자·숫자·공백·`_`·`-`·`.` 32자까지, VRM 프리셋·다른 커스텀 표정과 대소문자 구분 없이 겹치지 않게(REA-VRM-07) | — |
| 헤어 묶음·덩어리별 흔들림 | 길이 자동 조율만 | 프리셋 5종 + 전체·묶음(앞·옆·뒤·묶음/땋은·삐침)·가닥(스프링 체인, 화면 왼쪽부터 번호) 배율 4종(단단함·처짐·공기 저항·충돌 반경)을 차례로 곱함. 충돌 반경(0~2배)은 프리셋이 바꾸지 않고, 키울 때는 정지 꼬리가 콜라이더에 닿는 거리까지만 커져 가만히 있을 때 밀려나지 않는다. 본 수(흔들리며 휘는 마디 수) 2~8(자동 3)은 곱하지 않고 가닥 → 묶음 → 전체 순으로 가장 가까운 범위의 값을 쓴다. 땋은 머리는 구슬 하나에 본 하나라 받지 않는다. VRoid 의 1~16 과 달리 본 1 은 긴 머리가 몸을 뚫고(6cm), 본이 늘수록 흔들림이 프레임 속도를 더 탄다(9절) | 붓질로 덩어리 만들기, 흔들림 시작(고정점) |
| 목·팔·손 콜라이더 | 몸통 캡슐 1·두개골 캡슐 2 | 목(척추에서 어깨선 → 머리 관절)·좌우 위팔·아래팔·손 캡슐 7개(본 원점 → 다음 관절, 아래팔·손은 끝 반구만큼 당김, 살갗 내접 반경 아래). 정지 헤어에 맞추되 하한에서도 닿는 가닥은 그 그룹에서만 뺀다. 반경 맞춤 판정을 three-vrm 짝(마디 i ≥ 1 위치를 i−1 의 hitRadius 로, 뿌리 제외)으로 교정(REA-VRM-08). 포저 체형 슬라이더에서는 어깨 너비가 좌우로만 넓히고, 캡슐 끝점이 관절 매듭을 따라가며, 커진 머리가 정지 가닥을 새로 묻으면 그 그룹을 잠시 빼거나 그 마디 굵기를 정지 여유까지 잡는다 | — |
| 치마 흔들림 | 몸에 붙는 하의 셸만 | 의상 · 하의에서 치마를 고른다. 길이 0~100%(엉덩이 아래 → 허벅지 가운데, 무릎 위 여유에서 멈춤, 다리가 짧은 체형은 고정)·퍼짐 0~100%. 허리 둘레 10갈래 × 본 3 스프링(뿌리는 모두 hips, 앞·뒤 체인은 허벅지 축 위), 허벅지 캡슐 2개, 두께 있는 닫힌 셸 + 안감. 일상 자세의 다리·배 관통 0(긴 다리 · 최대 길이만 6.6mm), VRM 0.0 은 묶음 10개로 같게 흔들린다 | 플리츠·롱 스커트(본 4~5·종아리 캡슐), 실행 중 체형 슬라이더의 골반 간격 따라가기(9절) |
| 가슴 흔들림 | 없음 | — | 의상 메시 스킨과 함께 설계 필요 |
| 아바타 정보·이용 조건 | 고정값 | 이름·제작자 필수 검증, 버전·저작권·연락처·참조, 이용 조건 묶음 4종 + 개별 항목, 추가 라이선스 URL | — |
| 썸네일 | 없음 | 조형 미리보기 자동(1024px 정사각형) 또는 내 이미지(가운데 자르기) | 3D 렌더 썸네일 |
| 시선(lookAt) | 시선 표정 4종만 있고 정의 없음 → 런타임이 시선을 만들지 않음 | `expression` 형식, 원점 = 두 눈동자 가운데(head 로컬), 범위 90° → 1 | — (설계 결정: 눈 본 기반 `bone` 형식은 쓰지 않는다. 아래 참고) |
| VRM 0.0 내보내기 | 없음(1.0 전용) | 생성 구역 "VRM 0.0 내보내기(호환)". VRM 1.0 파일을 Y 축 180° 돌려(정점·법선·모프·노드·역바인드 행렬) 0.0 메타·휴머노이드(엄지 이름)·BlendShape(프리셋 이름·mesh 바인드·0~100)·firstPerson/시선·secondaryAnimation·MToon 0.x 로 옮겨 쓴다(REA-VRM-09). 체인 끝 노드 가중치를 부모 마디로 옮겨 0.0 의 가상 꼬리 조인트가 화면을 바꾸지 않고, 캡슐은 반경 1/4 간격 구 사슬, 마디 반경은 가닥마다 정지 꼬리를 밀지 않는 범위의 평균 하나. 0.x 필수 본인 chest·neck 은 척추와 어깨선 가운데(chest), 어깨선에서 머리 쪽 1/3(neck)에 끼우고(0.0 명세 "Defined bones" 표), 위쪽 몸통의 spine 가중치를 spine 조인트→어깨선 smoothstep 으로 chest 에 나눠 chest 를 스킨 조인트로 더한다(역바인드 행렬 T(−c)·IBM_spine). 척추에 붙은 몸통·목 캡슐의 구는 피벗보다 위면 chest·neck 에 단다. UniVRM 이 presetName unknown 묶음의 이름을 다시 프리셋으로 읽고 이름 앞의 "BlendShape." 를 떼므로, 프리셋이 제 이름을 먼저 쓰고 프리셋으로 읽히거나(Joy·fun·A·숫자) 뗀 이름이 겹치는 커스텀 이름에만 " custom" 을 붙인다(괄호는 이 앱의 포저가 저장하지 않는 글자라 쓰지 않는다). 포저·라이브러리는 1.0 을 쓴다 | 표정 override·재질 바인드, 상업 이용의 개인·법인 구분, 저작권 표기, 정치·종교/반사회·혐오/크레딧/개변 조건은 0.0 에 자리가 없다. 가닥마다 반경 하나라 정지 헤어가 1.0 과 다를 수 있다(9절) |
| 폴리곤·머티리얼·본 감축 | 없음 | — | 생성 캐릭터는 이미 경량(재질 9개, 텍스처 없음)이라 우선순위 낮음 |

**설계 결정 — 시선은 `expression` 형식으로 둔다(2026-11-29 평가).** VRoid Studio 출력은 `Bone` 형식이다(CC0 7종 모두 `lookAtTypeName=Bone`).
눈이 구형 메시이고 눈 본이 그 메시를 돌리기 때문이다. 생성 캐릭터의 눈은 홍채·하이라이트 **평면 패치**이고, 리그에 `leftEye`·`rightEye` 본이 없다
(`studio-vrm-humanoid-rig.ts` 의 본 목록). 시선 표정 4종이 그 패치를 모프로 옮긴다(위·아래 0.006, 좌우 0.007). 평면 패치를 본으로 돌리면
그쪽을 보는 것이 아니라 원반이 기울어 보인다. `bone` 형식을 쓰려면 눈 메시를 구형으로 다시 만들고 눈 본·스킨을 더해야 하는데, 웹툰 그림체의
평면 눈과 맞지 않는다. 그래서 VRM 1.0 이 허용하는 `expression` 형식을 유지하고, 이 항목은 남은 격차에서 뺀다.

## 6. 구현 매핑

| 영역 | 구현 파일 | 테스트 | 내용 |
| --- | --- | --- | --- |
| 표정 정의·편집 | `apps/web/src/domains/creator/vrm/studio-vrm-generate-expressions.ts` | `studio-vrm-generate-expressions.test.ts` | 기본 표정 테이블(휴머노이드 메시에서 이동), 부위 조정량 → 패치 연산, 커스텀 템플릿, 커스텀 이름 규칙(다듬기·검사·바꾸기), override 정책 |
| 표정 미리보기 | `studio-vrm-generate-expression-preview.ts` | `studio-vrm-generate-expression-preview.test.ts` | 실제 얼굴 프리미티브 + 모프 델타 정면 투영, 깊이 순 칠하기 |
| 헤어 콜라이더 | `studio-vrm-generate-hair-colliders.ts`(`hairJointClearance`·`fitBodyCapsules`·`buildStudioVrmGeneratedHairColliders`), `studio-vrm-generate-recipe.ts`(`buildHairSpringBone`) | `studio-vrm-export-generate-reload.test.ts`, `studio-vrm-export-hair-rest.test.ts` | 몸통·두개골·목·위팔·아래팔·손 캡슐 10개, 그룹 9개. 그룹 [0] 몸통·[1] 두개골 순서는 그대로 두고 몸 그룹을 뒤에 붙인다. 반경 맞춤은 three-vrm 과 같은 마디·반경 짝으로 잰다 |
| 체형 런타임의 콜라이더 | `studio-vrm-proportion-joint-offsets.ts`(`shoulderSpanOffset`), `studio-vrm-proportion-vrm-adapter.ts`(`remapAlongJoints`·`settleRestingStrands`) | `studio-vrm-proportion-core.test.ts`, `studio-vrm-export-generate-reload.test.ts` | 어깨 너비는 쇄골·어깨 오프셋의 좌우 성분만 넓힌다. 캡슐 끝점은 프레임의 관절 매듭(자식 관절·부모 관절) 사이를 구간 보간해 따라간다. 커진 머리가 저작 때 비켜 가던 그룹 안에 정지 꼬리를 묻으면 그 조인트에서 그룹을 잠시 빼고, 굵기만 넘으면 그 마디 hitRadius 를 정지 여유까지 잡는다. 매 동기화는 저작 값에서 다시 시작한다 |
| 헤어 흔들림 | `studio-vrm-generate-hair-sway.ts` | `studio-vrm-generate-hair-sway.test.ts` | 자동 조율 × 전체 × 묶음 × 가닥 배율, VRM 범위(dragForce 0~1) 보장. 충돌 반경 배율은 움직임 키와 따로 다뤄 프리셋 적용·판정에서 빼고, 내보내기에서 마디 i 의 반경을 마디 i+1 정지 위치의 콜라이더 여유로 묶는다. 가닥 키는 체인 id 형식만, 최대 32개, 정렬해 저장. 지금 헤어에 없는 가닥의 조정은 걷어 내고(`keepStudioVrmHairSwayChains`) 요약은 지금 헤어에 있는 묶음·가닥만 센다 |
| 헤어 본 수 | `studio-vrm-hair-rig.ts`(`studioVrmHairLayoutParams`·`chainTuning`·`studioVrmHairChainSkin`), `studio-vrm-humanoid-mesh.ts`(`planHairRig` 의 `hairRig`·`hairAutoRig`), `studio-vrm-generate-recipe.ts`(`buildHairSpringBone`: 콜라이더를 `hairRig` 에 맞추고 상한은 D/2 보정 전 값에), `studio-vrm-generate-hair-sway.ts`(`bones` 키·`resolveStudioVrmHairSwayBones`·`setStudioVrmHairSwayBones`), `StudioVrmGenerateHairSwayControls.tsx` | `studio-vrm-generate-hair-bones.test.ts`, `studio-vrm-generate-hair-sway.test.ts`, `StudioVrmAvatarForgeGenerateSection.test.tsx`, `studio-vrm-generate-authoring.test.ts` | 본 수를 정한 가닥·덩어리만 다시 놓는다. 첫 마디는 가닥 길이의 1/3 을 지키고(자동 배치에 맞춘 콜라이더가 1/3 아래만 시험한다) 나머지 마디가 아래를 고르게 나눈다. 자동 조율은 같은 가닥의 자동 배치 길이로 뽑고 stiffness 만 D/2 배 한다(D = Σ(t_i − t_{i−1})·i, 자동 2). 정점은 조인트를 심은 축 파라미터 사이의 두 마디에 싣는다. 콜라이더(몸통·두개골 반경, 목·팔 그룹 빼기)는 내보내는 마디에 맞추고, 작가 배율과 그 상한은 D/2 보정 전 값에 건다. 가닥 목록은 자동 배치 리그에서 뽑아 본 수와 무관하다 |
| 의상(치마) | `studio-vrm-generate-outfit.ts`(저작 값·정규화, 아무것도 가져오지 않음), `studio-vrm-generate-skirt-rig.ts`(`resolveStudioVrmSkirtPlan`·체인 10개·정점 배분), `studio-vrm-generate-skirt-mesh.ts`(닫힌 셸·테·안감·UV 섬 5개), `studio-vrm-generate-skirt-springs.ts`(허벅지 캡슐·그룹·병합), `studio-vrm-humanoid-mesh.ts`(`Bottoms` 프리미티브 교체·`skirtRig`), `studio-vrm-generate-recipe.ts`(조인트 노드·스킨·스프링 병합) | `studio-vrm-generate-outfit.test.ts`, `studio-vrm-generate-skirt-rig.test.ts`, `studio-vrm-generate-skirt-mesh.test.ts`, `studio-vrm-generate-skirt-springs.test.ts`, `studio-vrm-generate-skirt.test.ts` | 치마를 고르지 않으면 키가 없고 출력이 같다. 체인 뿌리를 모두 hips 에 둬 앉을 때 배를 뚫지 않는다. 조인트는 헤어 노드 뒤에 붙고 스킨 조인트는 휴머노이드 45 + 헤어 + 40, 콜라이더 그룹은 헤어 그룹 뒤 LeftLeg·RightLeg 다. 정지 상태에서 캡슐 안에서 시작하는 체인은 그 그룹을 빼고 hitRadius 는 정지 여유까지만 쓴다 |
| 흔들림 묶음·가닥 판정 | `studio-vrm-humanoid-mesh.ts`(`buildStudioVrmHumanoidHairRig`), `studio-vrm-generate-recipe.ts`(`listStudioVrmGenerateHairSwayChains`·`listStudioVrmGenerateHairSwayGroups`) | `studio-vrm-generate-authoring.test.ts`, `StudioVrmAvatarForgeGenerateSection.test.tsx` | 메시를 굽지 않고 스프링 체인만 세워 **실제로 흔들리는 묶음과 가닥**만 탭으로 보인다(정수리 번·짧은 덩어리 제외). 가닥 하나를 조정하면 그 스프링만 바뀐다. 가닥 목록은 생성 구역이 외형 서명이 바뀔 때만 한 번 세워 요약 배지와 흔들림 편집이 함께 쓴다 |
| 저작 설정 저장 | `studio-vrm-avatar-forge-authoring.ts`, `studio-vrm-avatar-reference-product.ts` | 통합 테스트, `studio-vrm-avatar-reference-product.test.ts` | `AvatarForgeState.authoring` 검증 읽기·쓰기, 스타일 프리셋·참고 이미지 추천을 적용해도 이어받기 |
| 아바타 정보 | `studio-vrm-generate-export-meta.ts` | `studio-vrm-generate-export-meta.test.ts` | 폼 모델·검증·이용 조건 묶음·썸네일 헤더 판독·파일 이름 |
| 기기 기억 | `studio-vrm-export-profile-store.ts` | `studio-vrm-export-profile-store.test.ts` | Studio SQLite/OPFS 키-값, 실패 시 메모리 전용 표시 |
| 썸네일 래스터화 | `studio-vrm-generate-thumbnail.ts` | 맞춤 계산만 단위 테스트 | SVG → 캔버스 → PNG, 사용자 이미지 가운데 자르기 |
| 생성 연결 | `studio-vrm-generate-recipe.ts`, `studio-vrm-humanoid-mesh.ts`, `studio-vrm-generate-mcp.ts` | `studio-vrm-generate-authoring.test.ts`, `studio-vrm-generate.test.ts` | preset/custom 분리, 스프링 배율, 메타·썸네일, three-vrm 재적재. 내보내기 검증이 거절하면 연결 장애 안내 대신 그 사유를 보인다 |
| UI | `StudioVrmAvatarForgeGenerateSection.tsx`, `StudioVrmGenerateExpressionEditor.tsx`, `StudioVrmGenerateHairSwayControls.tsx`, `StudioVrmGenerateOutfitControls.tsx`, `StudioVrmGenerateExportInfoForm.tsx` | `StudioVrmAvatarForgeGenerateSection.test.tsx` | "새 VRM 캐릭터" 구역의 접이식 옵션 4개(의상 · 하의 포함). 다른 모델로 바꾸면 이름·버전·참조·직접 고른 썸네일을 비우고 제작자·이용 조건은 남긴다. "내 이미지"인데 이미지가 없으면 생성을 막고, 4MB 넘는 파일은 읽기 전에 거른다 |
| 상태 문구 i18n | `status-i18n/studio-vrm-generate-status-i18n.ts` | `studio-vrm-generate-status-i18n.test.ts`, `creator-status-i18n-contract.test.ts` | 차단·실패·빈 상태·완료·저장 상태 안내 13개를 ko/en 키로 등록(한국어 폴백). 새 UI 5파일(의상 컨트롤 포함)을 상태 문구 가드에 등록 |
| 포저 라벨 | `studio-vrm-poser-helpers.ts` | 기존 포저 테스트 | 템플릿 키 그대로인 커스텀 표정은 한글 템플릿 라벨, 이름을 바꾼 표정은 그 이름으로 표시 |
| 시선(lookAt) | `studio-vrm-export-look-at.ts`(신규), `studio-vrm-export-vrm-extension.ts`, `studio-vrm-export-plan.ts`, `studio-vrm-generate-recipe.ts`(`generatedLookAt`), `studio-vrm-export-error.ts`(`look-at-invalid`) | `studio-vrm-export-look-at.test.ts`, `studio-vrm-generate-authoring.test.ts` | `bone` 은 좌우 눈 본, `expression` 은 시선 표정 4종이 있을 때만 쓴다. 범위·원점을 검증한다. three-vrm 이 30°에서 lookLeft 1/3 을 걸고, 4두신에서도 원점이 렌더된 두 눈 가운데에서 2mm 안이다 |
| VRM 0.0 호환 내보내기 | `studio-vrm-export-vrm0.ts`(메타·휴머노이드·표정·firstPerson·secondaryAnimation), `studio-vrm-export-vrm0-geometry.ts`(Y 180° 회전·끝 가중치 이전·chest·neck 삽입·chest 가중치 나누기와 역바인드 행렬 덧붙이기·콜라이더 재부착·정지 월드 행렬), `studio-vrm-export-vrm0-materials.ts`(MToon 0.x), `StudioVrmAvatarForgeGenerateSection.tsx`(버튼) | `studio-vrm-export-vrm0.test.ts`, `StudioVrmAvatarForgePanel.test.tsx` | three-vrm 3.5.5 의 VRM 0.0 가져오기를 거꾸로 따른다. 변환기는 버튼을 누를 때 동적으로 불러오고, 생성 결과(포저·라이브러리)는 VRM 1.0 그대로다 |

## 7. 하위호환·번들·성능 계약

- **출력 변화는 시선 정의 하나**: 저작 설정이 비어 있으면 조형 상태에 `authoring` 키가 생기지 않는다. 시선 정의를 넣으면서 모든 생성 VRM 의
  바이트가 바뀌었지만, 같은 스냅샷에서 `lookAt` 만 빼고 직렬화하면 기본 상태와 스타일 프리셋 21종, 모두 22개의 SHA-256 이 변경 전 커밋과 전부
  같다(증거 원장 `generatedOutputIdentity`). 즉 표정·흔들림·메타 기능은 편집하지 않으면 출력을 바꾸지 않는다.
- **본 수는 자동이면 출력이 같다(2026-11-30)**: 본 수를 정하지 않았거나 모든 범위가 자동(3)이면 헤어 리그가 기본 배치 코드 경로를 그대로 지난다.
  기본 상태·스타일 프리셋 21종·그 21종에 배율을 준 상태, 모두 43개의 내보내기 SHA-256 이 변경 전 커밋(`b2dd13f6`)과 같다. 시험은 21종마다
  묶음·가닥·전체에 자동 본 수를 적은 출력이 바이트 단위로 같은지 본다. 본 수를 정했을 때만 리그를 한 번 더 세운다(체인만 1~3ms).
- **즉시 로딩 그래프**: 조형 코어(`studio-vrm-avatar-forge.ts`)는 Studio 편집기가 처음부터 불러오는 모듈이다. 코어는 `authoring` 을
  장면 문서 정규 데이터와 같은 JSON 모양 원본으로 보관만 하고 검증기를 가져오지 않는다. 검증은 지연 로딩되는 생성·편집 모듈이
  `readAvatarForgeVrmAuthoring` 으로 한다. 그래서 `creator/vrm` 정적 도달 모듈 수가 14개 그대로다.
- **파일 크기 래칫**: 패널 1258 → 1116줄(생성 구역을 별도 컴포넌트로 분리), 휴머노이드 메시 2029 → 1961줄(기본 표정 테이블 이동,
  헤어 체인 계획 분리), 조형 코어 1108 → 1108줄, VRM 확장 829 → 829줄(짧은 import 접기), 내보내기 계획 991 → 990줄. 새 파일은 모두
  800줄 이하다. 본 수에서는 정점 배분 함수를 헤어 리그로 옮겨 휴머노이드 메시가 1858 → 1841줄로 줄었다. 치마를 위해 몸 틀(스킨 도우미·몸 단위·
  몸통 앵커·다리 단면표, `studio-vrm-humanoid-body-frame.ts`)과 하의 셸(`studio-vrm-humanoid-bottoms.ts`)을 옮겨 1841 → 1710줄이 됐고, 기준선도
  1951 → 1710 으로 낮췄다.
- **출력 바이트 잠금(2026-11-30)**: `studio-vrm-generate-bytes-lock.test.ts` 가 기본 상태와 스타일 프리셋 21종의 생성 VRM 바이트 수와 굳힌
  SHA-256 을 값으로 잠근다. 상대 비교 시험은 기본 경로가 함께 바뀌면 놓치기 때문이다. 원시 바이트 해시는 V8 버전마다 일부 수학 함수의 끝자리가
  달라 실행 환경을 잠갔다(로컬 Node 22 와 CI Node 24 에서 스타일 3종의 해시가 갈리고 바이트 수는 같았다). 그래서 JSON 의 실수는 유효 숫자 9자리,
  BIN 의 float 성분과 접근자 min·max 는 유효 숫자 5자리로 반올림하고 1e-9 아래는 0 으로 본 모양을 해시한다. 시험은 JSON 의 모든 실수를 1~2 ulp
  옮겨도 굳힌 해시가 같고, 노드나 정점 하나를 1mm 옮기면 바뀌는지도 본다. 생성 출력을 의도적으로 바꾸는 변경은 같은 PR 에서 이 표를 갱신하고 PR
  설명에 사유를 적는다. 이 빌드가 모르는 저작 키가 든 문서도 출력이 같은지 함께 본다.
- **스프링 체인 불변식**: 생성 내보내기는 직렬화 전에 모든 스프링이 곧은 사슬(마디마다 자식이 다음 마디 하나, 끝 마디는 자식 없음)이고,
  스프링끼리 노드를 나누지 않으며, 뿌리가 다른 스프링 안에 매달리지 않고, 휴머노이드 본을 쓰지 않는지 확인한다
  (`studio-vrm-generate-spring-chain.ts`, 어기면 `spring-bone-invalid`). VRMC_springBone 쓰기 검증은 값 범위만 보고, three-vrm 과 VRM 0.0
  변환기는 구조가 깨져도 조용히 다르게 흔들기 때문이다. 헤어에 이어 의상 스프링이 같은 스냅샷에 들어올 때를 위한 장치다.
- **치마는 고르지 않으면 출력이 같다(2026-11-30)**: 의상 키가 없거나, 비었거나, 이 빌드가 모르는 하의(`pants` 등)·문자열·NaN 길이처럼 치마가
  아니면 하의 셸 경로를 그대로 지나 바이트 잠금 표와 같다(스타일 5종에서 시험). 치마를 고르면 노드·조인트·콜라이더·그룹·스프링이 모두 기존 것
  **뒤에** 붙고 앞부분은 번호까지 그대로다(헤어 스프링·표정 바인딩·firstPerson 이 바뀌지 않는다). 의상 검증기(`studio-vrm-generate-outfit.ts`)는
  아무 모듈도 가져오지 않아 저작 검증기를 부르는 즉시 로딩 경로에 짐을 더하지 않고, 체형에 맞춘 치마 계획은 생성 경로의 리그 모듈에 둔다.
  휴머노이드 메시는 1710 → 1679줄(기준선도 함께), 새 파일은 모두 800줄 이하다.
- **성능**: 휴머노이드 메시 생성은 Node 측정으로 약 10ms, 표정 미리보기 두 장은 약 16ms 다. 미리보기는 메시를 한 번 구워 무표정·편집
  결과를 함께 그리고, `useDeferredValue` 로 슬라이더 입력을 막지 않는다. 흔들림 묶음 판정은 체인만 세워 1~3ms 이고 저작 설정을 뺀 외형
  서명이 바뀔 때만 다시 계산한다. 레시피는 조형 상태가 바뀔 때만 만든다. 옵션 구역이 닫혀 있으면 미리보기를 계산하지 않는다.
- **VRM 0.0 은 내려받을 때만 만든다**: 생성 VRM(1.0) 바이트는 바뀌지 않는다. 변환기 세 모듈은 "VRM 0.0 내보내기(호환)"를 누를 때 동적 import 로 불러와 Studio 즉시 로딩 그래프를 늘리지 않는다. 변환은 같은 BIN 을 제자리에서 고쳐 쓰고 끝에 chest 를 더한 역바인드 행렬 묶음만 덧붙이므로, 파일 크기는 JSON 청크·chest·neck 노드와 그 묶음만큼 달라진다(pop-twin 517,840 → 542,468바이트, 변환 첫 실행 약 20ms·이어서 7ms 안팎).

## 8. 검증 결과(2026-10-29, 2026-10-30·2026-11-29 갱신)

| 검증 | 결과 |
| --- | --- |
| 새·변경 단위·통합·UI 테스트 | 표정 20 · 흔들림 11 · 아바타 정보 11 · 기기 저장 3 · 생성 통합 15 · 미리보기 5 · 생성 구역 UI 16 · 상태 문구 3 · 참고 추천 6 · 생성 MCP 14 · 시선 내보내기 5, 모두 109개 통과 |
| 회귀 고정 확인 | 세션 전환 초기화·썸네일 미선택 차단·크기 선검사·참고 추천 이어받기는 수정을 하나씩 되돌리면 해당 테스트만 실패함을 확인. 시선 원점을 three-vrm 기본값(head 위 6cm)으로 바꾸면 4두신에서 10.8cm 어긋나 시선 테스트가 실패함을 확인. 지금 헤어에 없는 가닥 조정 32개가 쌓인 상태에서 요약 계산을 되돌리면 "묶음·가닥 32곳"으로 세고, 편집 전 걷어 내기를 되돌리면 새 가닥 조정이 정렬 순서에 밀려 저장되지 않아 생성 구역 테스트가 실패함을 확인. 병합 뒤 리뷰 반영분도 가닥 안내의 조건을 빼거나, 뿌리 X 정렬을 뒤집거나 빼거나, 가닥 저장 상한을 11로 낮추거나, Hybrid snapshot 모듈에 하드코딩 상태 문구를 더하면 각각 새 단언이 실패함을 확인 |
| VRM 도메인 + 상태 문구 + 매뉴얼 + i18n 계약 + 조형 상태·장면 문서·내보내기 의존 테스트 | 가닥별 흔들림과 가닥 정리 뒤 최신 main(`36cfccec`, 시선 정의 PR 병합 포함) 위에서 367개 파일, 4,199개 테스트 모두 통과. 깨끗한 `4685be49` 에서도 같은 단언으로 실패하던 기존 실패 6건(`studio-frozen2-status-i18n-r4frz`·`studio-frozen3-status-i18n-r5frz`·`studio-frozen5-status-i18n-r6frz5`·`studio-frozen6-status-i18n-r7frz6`·`studio-status-i18n-r3c06`·`studio-vrm-pose-overlay-boundary`)은 원인대로 함께 고쳤다. main 이 상태 문구를 각 파일의 이중 언어 헬퍼로 옮기며 남긴 죽은 키 5개를 등록부에서 지우고, bg3d 의 새 하드코딩 실패 문구를 frozen6 키로 옮기고, Hybrid 뷰포트 코어에서 빠진 진단 문구 3건(`527f64f1` 이 공용 표면 검사로 바꿔 탐지 대상에서 빠진 1건, `968c6bb4` 가 `studio-hybrid-dcc-viewport-snapshot.ts` 로 옮긴 2건)만큼 고정값을 낮추고(옮긴 2건은 병합 뒤 리뷰에서 그 파일 단언으로 따로 고정), 포저 뷰포트가 쓰는 `CharacterShaperOrbitControls` 를 찾게 했다(손 IK·관절 핸들 가드 단언은 그대로). `36cfccec` 병합 뒤 새로 실패한 `studio-status-i18n-r3c07` 도 `64c3cd5b` 가 남긴 죽은 키 `saveSync.serverUnavailable` 를 지워 고쳤다(모두 7건). 그 전 기준(`35ee3aae`)에서는 355개 파일, 3,971개 테스트 모두 통과. 가닥별 흔들림은 편집하지 않으면 출력을 바꾸지 않는다(시선 추가 뒤 해시 22개와 같음). 옮기기 전 기준 커밋(`112b5f07`)에서는 `studio-frozen-status-i18n-r3frz.test.ts` 1건이 같은 단언으로 실패하던 기존 실패였고, main 의 `20ecdbb0` 이 고쳤다. 그 사이 main 변경 중 이 변경과 겹치는 파일은 없다 |
| 매뉴얼 | `studio-manual.test.ts` 통과, `pnpm run verify:studio-manual-docs` 일치. main 의 bg3d 변경(`96ba8e67`)이 원문만 바꿔 main 에서도 불일치였던 생성 문서를 `pnpm manual:gen` 으로 다시 맞춤 |
| 타입 검사 | 저장소 전체 `tsc` 는 이 세션 머신(메모리 16GB, 스왑 없음)에서 힙 부족으로 강제 종료돼 임시 스왑 8GB 를 붙여 끝까지 돌렸다. 이 실행이 변경 파일 범위 검사로는 못 잡은 오류 4건을 찾았다(기존 테스트 2개 파일에서 조형 상태를 장면 문서 정규 데이터 `StudioVrmCanonicalData` 자리에 넣는데 `authoring` 타입이 `unknown` 을 담아 할당되지 않음). `authoring` 을 장면 문서와 같은 JSON 모양 타입으로 바꿔 고친 뒤 푸시 전 훅의 전체 검사가 통과했고, 시선 정의를 더한 뒤에도 `pnpm run typecheck`(웹 tsc + API, 임시 스왑 8GB) 오류 0. 가닥 정리 뒤에는 변경 파일과 그 import 파일 범위 tsc 오류 0, 푸시 전 훅의 저장소 전체 tsc(웹)·API typecheck 통과 |
| lint | 변경 파일 eslint 오류·경고 0 |
| 래칫 | 파일 크기·즉시 로딩 그래프(`creator/vrm` 14/14) 통과. 미연결 코드 게이트는 변경 전 트리와 발견 목록이 같은 807건(기존 기준선 밖)으로 실패하며 차이는 0건 |
| 커스텀 표정 이름(2026-10-30) | 이름 규칙(다듬기·글자 집합·32자·프리셋/중복 대소문자 무관 금지), 이름 바꾸기, 저장 정규화(바꾼 표정은 저장된 템플릿, 예전 문서는 키에서 유도)를 단위 테스트로, 입력란 오류 표시·선택 유지·칩/슬라이더 라벨 갱신을 생성 구역 UI 테스트로, 한글 이름 내보내기 → three-vrm 재적재 바인드와 가장 긴 한글 이름의 장면 문서 왕복을 생성 통합 테스트로 확인. 표정·상태 문구·매뉴얼·i18n 계약·장면 문서·미리보기 인접 37개 파일, 312개 테스트 통과 |
| 팔·손 콜라이더(2026-11-29) | 재적재 테스트 81개 통과. 새 단언: 그룹·순서, 체형 7가지(기본·손 0.6/1.6·팔 0.6/1.45·키 0.55/1.6)에서 아래팔·손 캡슐의 노드·끝점·반경, 스타일 프리셋 21종과 극단 상태 3종(머리 비율 3.6·팔 0.6·긴 머리)에서 받은 그룹마다 정지 헤어 여유 ≥ 0(빼기 규칙이 실제로 쓰임), 21종 모두 팔·손 그룹이 있을 때와 없을 때 정지 시뮬레이션이 같음(1e-9 m 안), 몸통·두개골이 하한이 아니면 three-vrm 짝으로 여유 ≥ 0 이고 pop-twin·ink-twin 두개골이 하한보다 큼. 변이 3건(예전 짝, 빼기 없음, 끝점 당김 없음)을 넣으면 각각 해당 단언이 실패함을 확인. 조사: 스타일 프리셋 21종 × 헤어 8가지 × 체형 8가지(1,344상태)에서 아래팔·손 캡슐은 줄지도 빠지지도 않았다. 포저 체형 런타임에서는 머리 비율 2·어깨 0.7·팔 0.6 단독과 체형 프리셋 8종 모두 팔·손 그룹이 더한 움직임 0 |
| 병합 뒤 리뷰(2026-10-30) | blue45f/toonstudio#2569 병합 뒤 4개 관점 리뷰와 지적별 반박 검증. 확인된 4건(모두 낮음)을 후속 변경으로 고쳤다. ① 가닥이 하나뿐인 묶음(스타일 프리셋 21종 중 11종, 예: 포니테일 묶음·보브 뒷머리)은 번호 줄이 없는데 안내가 "가닥 번호를 고르면…"이라고 했다. ② "화면 왼쪽부터" 번호 테스트가 정렬 기준을 뒤집어도 통과했다. ③ 증거 원장의 가닥 조사가 볼륨을 빼 56종·최대 11개로 적었다(볼륨 끝값 포함 57종·최대 12개, 울프컷 윗머리 레이어는 볼륨 1.33 이상에서만 가닥). ④ r4frz 주석이 Hybrid 진단 문구 이동 경위를 잘못 적었고, 옮겨 간 2건은 어떤 탐지기 테스트도 지키지 않았다. 반박된 2건은 검증표 수치(병합 직전 `3077fb90` 에서 이미 갱신)와 포저 경계 테스트 약화(대상만 옮겼고 단언 강도는 같음)다 |
| 헤어 본 수(2026-11-30) | 새 통합 시험 `studio-vrm-generate-hair-bones.test.ts` 126개, 흔들림 단위 7개, 생성 구역 UI 3개를 더하고 장면 문서 왕복에 본 수 키를 넣었다. 확인하는 것: 스타일 프리셋 21종에서 자동 본 수를 적은 출력이 바이트 단위로 같음, 체인 구조(가닥·덩어리는 `HairJoint_<id>_0..B` 직선 사슬, 땋은 머리는 그대로, HairRoot 자식·스킨 조인트·역바인드 행렬 수, three-vrm 재적재 뒤 체인당 조인트 B 개), 묶음 하나의 본 수가 그 묶음에만 닿음, 가닥 목록 불변, 축 파라미터(본 2·3·5·8), 정점 배분(영향 2개 이하·합 1·뿌리 조인트 0·가중 평균 파라미터 = t, 1e-12), 메시 정점 수 불변, 조율(stiffness 비 D/2, 중력·감쇠 같음, 두신비 3.4 포함, '거의 고정'처럼 상한 8 에 닿는 배율에서도 D/2), 21종 × 체형 4가지(5두신·4두신·3두신·두신비 1.5) × 본 2·5·8 에서 다시 놓은 마디가 받은 목·팔 캡슐 밖에서 쉬고(three-vrm 짝) 첫 프레임 튐이 자동 배치보다 12mm 넘게 크지 않음, 21종 × 본 2·8 의 정지 평형(끝 마디까지 두개골 바깥 방향 밀어냄 12mm 미만, 마지막 스텝 0.1mm 미만, 뼈 길이 1e-6, 60/600프레임 끝 차 1mm 미만), 큰 머리·긴 머리 극단 수렴, VRM 0.0 변환(묶음 수·뿌리, 200프레임 헤어 정점 차 20mm 미만), 땋은 머리만 남은 범위의 본 수는 조정으로 세지 않음. 관련 VRM·상태 문구·매뉴얼 시험 65개 파일 940개 통과. 변이 12개(정점 균등 배분, 정규화 없음, 중력 정규화, 균등 배치, 전체 자동값 저장, 본 수 곱하기, 메시가 본 수 무시, 하한 1, 땋은 머리 슬라이더, 콜라이더가 다시 놓은 마디를 보지 않음, 상한을 보정 뒤에 걺, 땋은 머리 범위의 본 수를 셈)를 모두 잡는다. 4관점 리뷰(리뷰어 4명)에서 세 리뷰어가 따로 찾은 결함을 고쳤다: 콜라이더를 자동 배치에만 맞춰 다시 놓은 마디가 그 캡슐 안에서 시작했다. 스타일 21종 × 체형 5가지 × 본 2·5·8 에서 정착한 끝의 자동 대비 차 최대 270 → 39mm(20mm 넘는 상태 105개 중 14~27 → 1~4개, 남은 것은 몸통이 하한인 wave-diva 의 접촉 차), 첫 프레임 튐의 자동 대비 증가 최대 92 → 9mm. 같은 리뷰의 단단함 상한 순서, 땋은 머리 범위 표시, 시험 타입·지표, 문서 수치(본 9~11 의 프레임 차, CC0 마디 수, 처짐 조건) 지적도 반영했다. 측정(스크래치 스크립트, three-vrm 3.5.5): 고개 35° 젖힘 정점 관통 hime-noble 자동 7.0 · 본 1 60.8 · 본 2 5.5 · 본 8 1.1mm, wave-diva 7.4 · 38.4 · 8.3 · 0mm. 콜라이더 없이 600프레임 정착한 가닥 끝은 배율 자동에서 자동 배치와 최대 3.5mm('무겁게' 6.6mm) 다르다. 고개를 1초 흔든 뒤 30fps 대 60fps 끝 차 최대 자동 6.3 · 본 2 3.4 · 본 8 17.4 · 본 12 27.7 · 본 16 36.9mm. 큰 머리(두신비 3.4)·긴 머리(1.7) 극단의 60/600프레임 끝 차 최대 자동 80 · 본 2 97 · 본 5 58 · 본 8 26mm(진동 없음) |
| VRM 0.0 내보내기(2026-11-29) | `studio-vrm-export-vrm0.test.ts` 23개, 생성 구역 UI 3개 추가. three-vrm 으로 다시 읽고 `rotateVRM0`·`springBoneManager.reset()` 한 결과가 1.0 과 본 위치 1e-6·정점 1e-5·시선 원점 1e-6 안에서 같다(스크립트로 21 프리셋 × 15 체형 상태 315가지를 재면 노드 4.5e-16·정점 2.2e-7·시선 2.2e-16). 표정(프리셋 17종과 UniVRM 이 프리셋으로 다시 읽을 커스텀 이름 "Joy"·"fun" 포함)이 같은 얼굴(정점 1e-5)을 만든다. UniVRM 규칙(접두사 "BlendShape." 떼기, presetName·떼기 전 이름의 프리셋 읽기, v0.99 의 숫자 읽기)으로 매긴 키와 클립 이름(대소문자 무시)이 1.0 이 받아들이는 프리셋 이름 10개·숫자·"BlendShape." 이름 조합에서 겹치지 않고, 꼬리표 붙인 이름도 앱의 이름 규칙을 지키며, MToon 값이 그대로(1e-9) 돌아온다. 끼운 chest 를 15° 굽히면(앞·옆, 비틀기는 25°) 피부(Body)와 셔츠(Tops) 모두 어깨가 위팔 관절과의 거리를 1mm 안에서 지키고, 기본 체형에서 몸통 모서리는 spine 을 같은 각도로 굽힐 때의 1.05배 안에서만 늘어난다(실측 1.16·1.19·1.08배 대 1.15·1.17·1.06배, 맨 피벗이던 때 1.45배. 체형 프리셋 7종은 1.03배 안이고, 몸통 0.7·어깨 1.4 처럼 짧고 넓은 몸통은 1.11배까지). 척추의 몸통·목 구는 피벗보다 위면 chest·neck 에 매달린다. 모든 구는 1.0 캡슐 축 위(1e-6)에 있고, 회전·행렬 노드는 R·M·R 로 정확히 바뀐다. 콜라이더를 빼면 120프레임 뒤 헤어 정점이 1e-5 안에서 같다. 콜라이더가 있으면 스타일 프리셋 21종 모두 200프레임 정지 헤어 차이가 5.5mm 아래(최대 5.3mm, pop-twin)이고, 두신비 1.6 의 pop-twin 은 5mm 아래이며, 정지 꼬리는 1.0 보다 깊이 묻히지 않는다. 변환한 파일의 가중치를 그대로 읽어(three.js 는 불러올 때 다시 정규화한다) 정점마다 합이 1(1e-6)이고, 합성 glTF 로 높이별 가중치 나누기(띠 아래 끝, spine 0.6 을 반씩 나누는 피벗, 위 끝, 네 칸이 찬 정점)와 역바인드 행렬 덧붙이기(혼자 쓰는 accessor 는 자리만 옮기고, 함께 쓰면 새로 만든다)를 확인한다. 변이 16개(3차 리뷰에서 옷만 빠뜨리기·가중치 합·프리셋 이름 빠뜨리기·변환 실패 문구 변이를 더 잡도록 시험을 보강)(끝 가중치 이전·Unity x 반전·반경 규칙·chest·neck 삽입·커스텀 이름 꼬리표·회전 켤레·역바인드 행렬 켤레·표정 weight, chest 스킨·구 재부착·띠 너비·neck 높이·chest 역바인드 이동·공유 accessor·빈 칸 없는 정점, 청크 실패 문구)를 모두 잡는다. 세 차례의 다관점 리뷰와 지적별 반박 검증에서 확인된 지적(문서의 오차·원인, chest·neck 의 스킨, UniVRM 키 충돌과 접두사 떼기, 꼬리표 글자, 시험 허용치·빈틈, 청크 실패 안내, 빠진 항목)을 반영했다 |
| 치마(2026-11-30) | 새 시험 72개: 정규화·저장 왕복·길이 계획 12 · 리그 8 · 메시 7 · 스프링·스냅샷 배치·꺼짐 바이트 8 · three-vrm 물리 10 · 생성 구역 UI 4 · 상태 문구(소비 파일 추가). 기존 생성 VRM 시험 12파일 480개 그대로 통과. three-vrm 물리: 정지 스킨 위치 = 저작(1µm 안), 첫 5프레임 조인트 이동 1e-6m 안, 60↔600 프레임 1mm 안, 걷기 30·60·120fps 차 2·10mm 안. 관통(스킨된 다리·몸통 링 튜브 깊이, 체형 4 × 치마 4): 서기·걷기·보폭 45°·벌리기 25°·걷기·달리기 주기에서 다리 0(다리 1.55 · 길이 1 만 보폭 6.6·달리기 5.7mm, 퍼짐 1 이면 2.9·2.7mm), 모든 자세에서 배 0. 한계 자세 최댓값 벌리기 40° 9.5 · 무릎 60° 62.9 · 앉기 38.3 · 발차기 56.8mm(기본 하의 셸 36.8 · 33.9 · 35.9 · 56.8mm). VRM 0.0 은 묶음 10개(`Skirt_<id>`, 뿌리 하나, center −1)로 바뀌고 정지 정점 차 0.01mm·걷기 2초 차 1mm 안. 실행 중 키 1.2·1.6 배에서는 어느 자세도 같은 조건의 기본 하의보다 더 비치지 않고, 되돌리면 캡슐·hitRadius·그룹이 그대로 돌아온다 |

## 9. 남은 위험과 후속 과제

- 썸네일 래스터화(SVG → 캔버스)와 흔들림 배율·본 수의 실제 움직임은 실제 브라우저에서 아직 확인하지 않았다. 캔버스를 쓸 수 없으면 썸네일 없이 내보내도록
  실패를 닫아 두었다.
- 본 수 범위는 VRoid 공개 가이드의 1~16 보다 좁은 2~8 이다. 본 1 은 가닥이 곧은 막대가 되고 콜라이더가 끝만 시험해, 긴 머리에서 고개를 젖히면
  가닥 가운데가 몸을 6cm 가까이 뚫는다. 본이 늘수록 흔들림이 프레임 속도를 타서(30fps 대 60fps 끝 차 본 8 17mm, 자동 6mm) 기기마다 조금 다르게
  흔들린다. 본 12 는 28mm, 본 16 은 37mm 다(본 9~11 은 19~25mm). 본마다 2~3mm 씩 고르게 늘어 8 은 문턱이 아니라 판단이다. VRoid 에서
  옮겨 온 숫자는 이 범위로 자른다.
- 본 수를 바꿔도 가만히 있을 때의 처짐은 작은 각 근사로만 같다(stiffness × D/2). 콜라이더 없이 정착한 끝이 배율 자동에서 자동 배치와 최대 3.5mm,
  '무겁게' 프리셋에서 6.6mm 다르다(물결 가닥 wavy-inner-right 는 처짐 자체가 본 8 에서 31~45% 준다). 본 2 는
  stiffness 가 0.75배라 큰 머리·긴 머리 극단에서 포저의 60프레임 정착이 자동보다 덜 가라앉는다(97mm 대 80mm, 스타일 프리셋 21종은 0.13mm 안).
- 다시 놓은 체인의 첫 마디는 가닥 길이의 1/3 을 지킨다. 마디 간격이 고른 VRoid 출력(4.1절 13항)과 다른 의도적 차이로, 콜라이더를 자동 배치 리그에
  맞추기 때문이다(균등 배치 본 8 은 첫 마디가 두개골 캡슐 안에서 시작해, 큰 머리·긴 머리에서는 39mm 깊이에 묻혀 첫 프레임부터 밀려났다). 뿌리 바로 아래에서 촘촘히 휘는 모양은 자동과 같은
  정도로만 나온다.
- 본 수를 정하면 공유 콜라이더를 그 마디에 맞춘다. 다시 놓은 마디는 자동 배치 마디 사이에 놓여, 자동 배치에 맞춘 캡슐 안에서 시작할 수 있기 때문이다
  (리뷰에서 찾았다: soft-bob + 3두신 SD + 본 5 에서 옆머리 가운데 마디가 위팔 캡슐에 8~9cm 묻혀 첫 프레임에 튀고 25cm 다른 자리에 가라앉았다).
  그래서 한 가닥의 본 수가 다른 가닥의 몸통·두개골 반경을 줄이거나 그 가닥을 목·팔 그룹에서 뺄 수 있다. 몸통이 이미 하한에 붙은 헤어(wave-diva)는
  다시 놓은 마디가 자동 배치보다 첫 프레임에 최대 9mm 더 밀리고, 콜라이더가 만드는 정착 변위가 자동 30mm 에서 본 8 69mm 로 커진다.
- 흔들림 시작(VRoid 의 고정점)은 넣지 않았다. VRoid 의 뜻(어느 쪽에서 재는 비율인지)을 확인하지 못했고, 뿌리 쪽을 앵커에 묶으면 고개를 젖힐 때 뒷머리가
  몸통을 더 뚫었다.
- 이전 빌드에서 흔들림이나 표정을 편집하면 예전 정규화가 모르는 `bones` 키를 지운다(전방 호환 없음).
- 커스텀 표정 이름은 바꿀 수 있지만, 한글 같은 ASCII 밖 이름을 다른 앱(VSeeFace·Warudo 등)이 목록에 제대로 보여 주는지는 확인하지 않았다.
  three-vrm 은 그대로 읽는다(재적재 테스트). 이름을 바꾸지 않으면 예전처럼 `wink`, `jitome` 같은 ASCII 키로 나간다.
- 시선 범위는 VRM·three-vrm 의 `expression` 형식 기본값(90° → 가중치 1)이다. VRoid 의 Bone 형식(90° → 8~16°)과 체감 민감도가 다를 수 있고,
  실제 앱에서 육안으로 확인하지 않았다.
- 몸 콜라이더 반경은 내보낼 때의 체형으로 맞춘다. 포저 체형 슬라이더에서는 정지 가닥을 새로 묻는 그룹을 그 조인트에서 잠시 빼고,
  굵기만 넘는 마디는 hitRadius 를 정지 여유까지 잡는다. 그래서 커진 머리의 가닥은 그 자리에서 몸 캡슐을 덜 막는다. 남는 차이는 처지며
  실제로 닿는 접촉이다(체형 프리셋 8종·단독 슬라이더·극단 조합에서 몸 그룹 유무 차이 최대 15mm, 대부분 8mm 이하).
- 헤어를 바꾼 뒤 흔들림을 다시 편집하면 이전 헤어에만 있던 가닥 조정은 지워진다. 같은 앞머리처럼 파츠가 같은 가닥은 id 가 같아 이어진다.
- REA 증거 번들(three-vrm-core 18MB 등)은 저장소에 넣지 않았다. 같은 명령을 같은 아티팩트 해시(증거 원장)에 다시 실행하면 재현된다.
- VRoid 도움말 센터 본문은 봇 검증 때문에 REA 로도 수집하지 못했다. 슬라이더 범위 같은 세부는 검색 요약에 기대고 있다.
- i18n 은 상태 안내만 키로 옮겼다. 폼 라벨·표정·흔들림 이름·도움말은 주변 조형 패널과 같이 한국어 원문이고, 내보내기 검증 사유는
  `studio-vrm-export-error` 의 고정 한글 어휘를 쓴다. 조형 패널 전체를 키 기반으로 옮기는 일은 별도 작업이다.
- VRM 0.0 파일은 0.0 에 자리가 없는 것을 담지 못한다. 표정 override(눈 깜빡임·시선·입모양 막기)와 재질 바인드, 상업 이용의 개인·법인 구분(둘 다 Allow), 이용 조건 가운데
  정치·종교, 반사회·혐오, 크레딧 표기, 개변, 저작권 표기가 빠지고, 재배포를 허용하지 않으면 라이선스를 `Redistribution_Prohibited`, 허용하면 `Other`(VRM 퍼블릭 라이선스 URL)로 적는다. surprised 는 0.0 프리셋이 없어
  VRoid 처럼 `Surprised` 사용자 표정으로 남는다. 색은 three-vrm 이 읽는 감마 2.2 로 저장해, sRGB 곡선을 쓰는 UniVRM 에서는 어두운 색이 아주 조금 다를 수 있다.
  UniVRM·VSeeFace 같은 0.x 전용 앱에서 실제로 열어 보지는 않았다(three-vrm 재적재로만 확인).
- VRM 0.0 은 묶음마다 충돌 반경이 하나라, 끝으로 갈수록 가늘어지는 가닥의 정지 자리가 1.0 과 달라진다. 마디 반경 평균을 쓰면(가장 굵은 반경보다) 오차가 크게 줄지만
  없어지지는 않는다. 200프레임 뒤 헤어 정점 최대 차이: 스타일 프리셋 21종은 5.3mm(pop-twin) 이하, 두신비만 바꾸면 pop-twin 3.3mm·ink-twin 2.5mm 이하지만 wave-diva 는
  두신비 3.6 에서 21.6mm(옆머리). 머리카락 길이를 1.55·1.7 로 늘린 pop-twin 은 12.3·18.4mm, 목 길이 0.3 하나만으로 braid-scholar 23.2mm·pop-twin 17.9mm·ink-twin 12.1mm,
  체형 프리셋은 mini-4 24.1mm·sd-chibi-3 12.9mm·cartoon-5 8.5mm 다. 큰 머리와 긴 머리카락을 겹치면 가장 커서 pop-twin 두신비 3.4 + 길이 1.7 이 56.5mm
  (목 0.3 까지 겹치면 56.9mm, ink-twin 54.1mm)이고, 두신비 3.4 만으로는 0mm 다. 1.0 의 마디별 반경을 0.0 조인트에 그대로 넣으면 모든 경우 1mm 아래로 줄어,
  원인은 반경 하나뿐이고 구로 바꾼 콜라이더 자체의 차이는 1mm 아래다. 본 수를 바꾸면 마디 반경 평균이 닿는 마디의 반경과 더 갈려 스타일 프리셋 21종에서
  최대 15.6mm(wave-diva 본 8, 본 2~7 은 12mm 안쪽)다. 콜라이더를 빼면 본 수와 무관하게 차이가 0 이다.
- 끼운 chest·neck 은 회전·크기가 없는 노드라 정지 자세가 그대로다. chest 는 위쪽 몸통 가중치를 받고, neck 은 맨 피벗이라 목 띠는 이미 칠해진 head 몫만큼 휜다.
  그래서 neck 을 20° 굽히면 기본 체형에서 몸통 모서리가 1.27배(head 를 같은 각도로 굽힐 때 1.21배), 두신비 0.5 에서 1.47배(1.23배)까지 늘어난다.
  neck 을 어깨선에 두면 각각 1.32배·1.61배라 어깨선에서 머리 쪽 1/3 에 둔다(미니·카툰 체형은 어느 쪽이든 1.3배 안팎).
- VRM 0.0 파일을 이 앱에 다시 올리면 포저 체형 런타임이 끼운 chest·neck 을 몸통 마디로 늘려, 몸통·목 슬라이더의 뜻이 1.0 파일과 달라지고(몸통 1.35 에서 머리가
  13.7cm 오른다, 1.0 은 3.8cm) 구로 바꾼 목 콜라이더는 목 길이를 따라 늘어나지 않는다. 0.0 파일은 다른 앱에 넘기는 용도라 매뉴얼에 1.0 파일로 편집하라고 적었다.
- three-vrm 은 스프링 꼬리를 불러올 때의 월드 좌표로 기억해서, `rotateVRM0` 뒤에 `springBoneManager.reset()` 을 하지 않으면 첫 프레임에 뒷머리가 앞으로 튄다.
  이 앱은 모델을 바꾼 직후 `settleVrmPhysics` 가 `reset()` 하므로 해당하지 않는다. VRoid 가 만든 0.0 파일에도 같은 일이 생긴다.
- 치마는 허벅지를 60° 넘게 드는 자세에서 다리가 비친다. 엉덩이 링이 hips 에 고정된 스프링본 구조의 한계로, 앉기 90° 19.7~38.3mm · 발차기 100°
  31.2~56.8mm(작은 값은 키 0.55 체형)는 기본 하의 셸과 같은 급이고, 무릎 60° 는 길이에 따라 늘어 기본 길이 30% 에서 17.5~31.8mm(긴 다리 59.2mm),
  길이 100% 에서 31.5~62.9mm(길이가 고정되는 SD 체형 제외) 다. VRoid 처럼 체인 뿌리를 허벅지에 달면 무릎 들기는 줄지만 짧은 치마가 앉을 때 배를 16~39mm 뚫어(판정 측정) 뿌리를 hips 에 뒀다.
  2단계 제약 피벗(VRMC_node_constraint)이나 워드로브의 XPBD 천 치마(입히면 생성 하의를 자동으로 숨긴다)가 탈출구다.
- 퍼짐 하한(세로 1 에 가로 0.45)에서도 다리 1.55 · 최대 길이는 보폭 45° 6.6mm · 달리기 5.7mm 가 남는다. 더 좁은 펜슬 스커트는 본·체인 수를 바꾸는
  별도 스타일이 필요하다.
- 포저 체형 슬라이더로 키를 키우면 hips 에 단 체인이 넓어진 골반 간격을 따라가지 못한다(키 1.6 · 보폭 45° 치마 20~44mm, 같은 조건의 기본 하의 45.6mm).
  치마 뿌리를 골반 간격만큼 옮기는 런타임 보정(F1)은 후속이다. 다리 캡슐은 무릎을 따라가고 되돌리면 그대로 돌아온다.
- center 를 두지 않아(CC0 와 같다) 몸을 빠르게 옮기며 달리면(2m/s) 꼬리가 뒤처져 다리가 39.5~49.5mm 비친다(판정 측정, 1m/s 걷기는 0).
- 치마를 고르면 파일이 약 107KB(스타일 프리셋 21종에서 13~21%) 커지고 노드 40·스킨 조인트 40·three-vrm 조인트 30(VRM 0.0 은 40)이 붙는다. 모바일 성능과
  UniVRM·VSeeFace 같은 다른 런타임에서의 모습, 팔을 내린 대기 자세에서 손이 치마 옆면에 닿는지는 재지 않았다. 닫힌 셸의 밑단 테는 겉·안 정점과 같은 자리라
  용접 노멀이 모서리를 둥글게 비춘다(면 방향은 시험으로 고정).
- 7.4.1 의 여덟 authority 중 이번 변경은 2(표정 바인딩)·4(헤어 흔들림 조율)·7(메타·썸네일·이용 조건) 을 넓혔고, 2026-11-30 에 치마 흔들림을 더했다.
  가슴 흔들림 본과 내보내기 감축은 5절의 남은 일로 남는다. 따라서 "VRM Studio 대체 완료"라고 표현하지 않는다.
