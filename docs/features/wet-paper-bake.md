# 젖은 종이 정착 굽기 (수채·수묵 확산 레인)

작성 기준일: 2026-12-23 · 대상: 브러시 패널 수채·수묵 탭의 **젖은 종이 확산** 레인 4종

이 문서는 수채·수묵 획을 종이 위 물·안료 시뮬레이션으로 그리는 기능의 **현재 구현(current)**, 실행 경로, 모델, 상한, 한계를 적는다. 그리는 동안에는 **라이브 그림**이 붓을 따라 번지고, 획을 마치면(커밋) 같은 모델로 처음부터 다시 구운 **정착 결과**로 이어진다. 저장·내보내기가 쓰는 것은 정착 결과뿐이다. 분석·내재화 경위는 [`reports/brush-filter-rea-internalization-2026-10-29.md`](../reports/brush-filter-rea-internalization-2026-10-29.md) 8절에 있다.

## 1. 상태 요약

| 영역 | 상태 | 근거 |
| --- | --- | --- |
| 레인 4종 등록(레인 종류 `wet-paper`, 수채·수묵 탭, 아이콘, 변형군) | current, 실험 단계(`experimental`) | `brush/studio-brush-engine-lane-catalog.ts`, `brush/studio-brush-catalog-lifecycle.ts`, `brush/studio-brush-variant-group-manifest.ts` |
| 솔버(종이·물·안료·갈필)와 Beer–Lambert 합성 | current | `brush/wet-paper/studio-wet-paper-{paper,water,pigment,bristle,deposit,lbm,kernel,solver,composite,state,math}.ts` |
| Canvas 커밋 획 굽기(시분할 호스트) | current | `brush/wet-paper/studio-wet-paper-host.ts`, `brush/wet-paper/studio-watercolor-settled-surface.ts`, `brush/StudioDrawNode.tsx` |
| 그리는 동안 번지는 라이브 그림(먹 번짐·백런·입자 침전), 갈필의 라이브 침착 | current | `brush/wet-paper/studio-wet-live{,-host,-spread,-window,-ink,-surface}.ts`, `brush/wet-paper/studio-dry-live-stroke.ts`, `brush/studio-wet-wash-live-pipeline.ts` |
| SVG 내보내기(동기 굽기, 무손실 PNG) | current | `export/studio-svg-export-watercolor.ts` |
| 획별 젖은 종이 환경(기울기·건조) 기록 | current | `packages/contracts/src/studio-wet-paper-environment.ts`, `studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-draw.ts`, `brush/wet-paper/studio-wet-paper-{program-ids,host,kernel}.ts` |
| 흐름층 WGSL 컴퓨트 커널 | 구현됨. 호스트는 파이프라인을 만들어 준비 상태만 확인하고 계산은 CPU 가 한다(3절) | `brush/wet-paper/studio-wet-paper-lbm-{wgsl,webgpu-runtime}.ts` |
| 썸네일 굽기, GPU 디스패치(버퍼 업로드·되읽기) | 미구현 | 6절 |

`packages/` 로 시작하는 공유 계약 경로를 빼면 경로는 모두 `apps/web/src/domains/creator/` 아래다.

## 2. 레인

| 레인 id | 표시 이름 | 프로그램 | 종이와 결과 |
| --- | --- | --- | --- |
| `ink-wash--moxi-bake` | 수묵 · 먹 번짐 확산 | `moxi-sumi-dispersion` | 흡수성 섬유지. 붓 자리의 물이 마른 종이로 번지며 섬유를 따라 빨리, 가로질러 느리게 퍼진다. 탄소 입자는 붓 자리 가까이 남고 아교 염료가 옅은 후광과 후광 끝의 진한 선을 만든다. |
| `watercolor--curtis-bake` | 수채 · 백런·가장자리 짙어짐 | `curtis-watercolor-backrun` | 사이징된 수채지. 가장자리 증발이 안료를 테두리로 모으고, 획 끝 물웅덩이가 마르기 시작한 획으로 번져 꽃양배추 모양 백런을 만든다. |
| `watercolor--granulating-bake` | 수채 · 입자 침전 | `curtis-granulating-wash` | 거친 황목. 무거운 입자 안료가 종이 골에 가라앉고 고운 염료는 고르게 물든다. |
| `ink-wash--dry-brush` | 수묵 · 갈필 | `chu-tai-dry-brush` | 물이 적은 붓. 획이 진행할수록 붓이 말라 강모 줄무늬 사이가 비고(비백) 종이 골을 건너뛴다. 번짐은 작다. |

- 레인 id 접두는 기존 수묵 정착 레인과 같은 기반(`ink-wash`)을 따라 `ink-wash--`를 쓴다.
- 레인은 수채 재질 행에 `wetPaperBakeProgramId`를 고정한다. 웻 텍스처 권위는 브러시당 하나다. 우선순위는 블룸 핀 → 리빙잉크 정착 굽기 → 젖은 종이 굽기이고, 커스텀 프로그램 세트 오버라이드가 레인 고정보다 앞선다.
- 노출 상한: 정리(컬) 기준선 234종에 정리 이후 새 엔진 레인 목록(`STUDIO_LISTED_PAINT_POST_CULL_ENGINE_LANE_IDS`, 이 4종)을 더해 비교한다. 네 레인은 실행 서명·플래너 지문이 모두 다르다.

## 3. 실행 경로

- **입력**: 제품 수채 플래너가 만든 dab 계획(같은 레인의 베이스 워시와 같다), 획 고정 시드(요소 id에서 계산), 획에 기록된 젖은 종이 환경(`wetPaperEnvironment`, 없으면 중립).
- **환경 기록**: 포인터를 누를 때 혼색 패널의 종이 기울기·건조를 한 번 읽어 획에 고정한다(`resolveStudioWetPaperStrokeEnvironment`). 렌더러가 이 획을 젖은 종이 굽기로 그릴 수 있을 때만 쓰고(자유 곡선 펜 획, 재질 프로그램 없음, 블룸·리빙잉크 오버라이드 없음), 중립이면 키를 쓰지 않는다. 패널은 다음에 그을 획을 정할 뿐이라, 그리는 중이나 그은 뒤에 패널을 바꿔도 이미 그은 획은 바뀌지 않는다.
- **그리는 동안(라이브 그림)**
  - 획(요소 id와 대칭 변형 번호)마다 세션 하나를 둔다(`studio-wet-live-host.ts`). 초안 렌더가 새 dab 을 가져오면 그 자리에서 놓고 그려 돌려주므로 붓을 따라오는 그림에는 기다림이 없다. 흘리고 마르는 일만 타이머가 한다: 8 ms 안팎 일하고 그 두 배를 쉬며, 초당 30스텝을 흘리고 66 ms 마다 화면에 옮긴다.
  - 물과 안료의 계산은 정착 굽기와 같은 함수(`stepWetPaperWater`·`stepWetPaperPigment`)다. 다른 것은 놓는 때와 마르는 때다. 정착 굽기는 획 전체를 정해진 침착 구간에 고르게 펴 놓지만, 라이브는 실제로 그은 순서와 빠르기로 놓고 타일마다 따로 늙어 먼저 그은 자리부터 마른다(`stepWetPaperWater`의 타일별 증발 배율).
  - 붓이 한 셀을 한 번 지나가는 동안 넣는 물에 상한이 있다(붓 자리는 적심 목표의 1.25배, 후광은 2.5배). 안료도 한 번 지나가는 몫만 놓는다. 그래서 천천히 그어도 같은 자리가 계속 젖어 더 넓게 번지거나 더 진해지지 않고, 멀리 갔다 돌아와 다시 지나가면 더 진해진다. 후광 상한이 없던 처음 구현은 초당 80px 로 그은 획을 최종보다 10~17% 넓게 번지게 했다.
  - 계산은 젖은 자리를 따라다니는 창(한 변 128타일, 모두 4,096타일까지) 안에서만 한다. 창을 벗어난 자리는 그때 모습으로 굳는다. 획이 길어져도 이동마다 드는 일이 늘지 않는 까닭이다.
  - 획 초반 0.4초 동안은 필압이 자리 잡으며 굵기가 10% 넘게 달라지면 셀 크기를 다시 정하고 지금까지의 번짐을 되풀이한다. 셀이 다르면 번지는 폭도 달라, 손을 뗀 뒤 최종 그림으로 바뀔 때 획이 갑자기 넓어지거나 좁아지기 때문이다.
  - 갈필은 물이 거의 없어 놓는 즉시 끝나는 침착으로 그린다(`studio-dry-live-stroke.ts`). 예전에는 포인터가 움직일 때마다 획 전체를 새로 풀었고, 새 결과가 나오기 전 프레임은 베이스 워시라 획이 계속 깜빡였다.
  - 붓을 떼면 같은 키로 찾아온 커밋 렌더가 세션을 이어받는다. 남은 dab 을 놓고, 정착 굽기가 이 획에 마저 주는 물·안료와 끝 물웅덩이를 이어서 준 뒤 마를 때까지 더 번진다. 다 마르거나 최종 결과가 준비되고 2.5초가 지나면 8장면에 걸쳐 최종 그림으로 바뀐다. 한 캔버스 안에서 라이브를 걷어낸 만큼 최종을 더해, 바뀌는 동안 옅어졌다 돌아오지 않는다.
  - 대칭 획은 4개까지 함께 번진다. 넘으면 일부만 번지지 않도록 모두 베이스 워시로 그린다. 세션은 8개까지 두고, 넘으면 끝난 획의 세션부터 닫아 최종 그림으로 넘긴다.
  - 라이브 그림은 화면에만 쓴다. 정착 결과와 그 캐시, 저장, 내보내기에는 쓰지 않는다. 저장된 원고를 열 때는 세션이 없으므로 다시 번지지 않고 최종 그림만 그린다.
  - 코드는 젖은 붓을 고르거나 처음 그을 때 내려받는다. Studio 진입 그래프에는 입구(`studio-wet-live.ts`)만 실린다. 받기 전이나 받지 못했을 때는 베이스 워시를 그린다.
- **Canvas(커밋 획)**
  - 렌더 본문이 `requestStudioWetPaperBake`를 부른다. 결과가 없으면 이번 프레임은 그리던 라이브 그림을, 그것도 없으면(저장된 원고를 연 직후) 베이스 워시를 그린다.
  - 요청 키(`normalizeStudioWetPaperBakeRequestKey`)와 캐시 키가 획의 환경을 담는다. 캐시 키 꼬리 `|env:기울기X,기울기Y,중력,건조`(예: `|env:30,-15,0.5,dry`)는 환경이 중립이 아닐 때만 붙으므로, 환경이 없는 획의 캐시 키는 전과 글자까지 같다. 같은 획이라도 환경이 다르면 다른 항목이다.
  - 호스트는 setTimeout 0 조각마다 8 ms 예산 안에서 솔버 스텝을 하나씩, 합성은 약 16k 픽셀씩 전진한다. 끝나면 `onReady`가 한 번 불리고 다음 렌더에서 굽힌 래스터를 `drawImage`로 그린다.
  - 솔버·합성 코드와 프로그램 표(물·안료·종이 계수)는 `studio-wet-paper-runtime.ts` 동적 import 뒤에 있어 Studio 진입 청크에 실리지 않는다. 진입 그래프에는 호스트, 프로그램 id·요청 키(`studio-wet-paper-program-ids.ts`), 정착 표면 해석만 실린다.
  - WebGPU 준비 확인: 첫 굽기 요청 때 호스트가 `navigator.gpu` 장치를 얻으면, 동적 import 한 LBM 런타임(`studio-wet-paper-lbm-webgpu-runtime.ts`)이 그 장치에서 흐름층 커널의 계산 파이프라인을 실제로 만들어 본다. 만들면 `ready`, 장치가 없거나 만들지 못하거나 장치를 잃으면 `cpu-fallback` 이다. 런타임은 아직 버퍼를 올리거나 디스패치하지 않으므로 어느 쪽이든 굽기는 CPU 솔버가 한다. 균일 버퍼는 CPU 물 패스와 같은 커널 상수(`createWetPaperKernel`, 기본 먹 번짐 확산 프로그램)로 채운다. 이 기본 커널은 환경을 받지 않으므로 패널 상태와 관계없이 중립(기울기 0, 자동 건조)이다.
  - 캐시는 두 층이다. 굽기 결과(색과 무관한 광학 밀도)는 dab 서명으로, 합성 래스터는 색별로(항목당 2개) LRU로 보관한다. 색만 바뀐 획은 다시 풀지 않고 합성만 한다. 소프트 상한(결과 48개·400만 셀, 래스터 600만 픽셀)을 넘으면 핀이 아닌 오래된 것부터 버린다.
  - 핀: 최근 2초 안에 요청됐거나 막 보관한 결과·래스터와 합성 중인 결과는 버리지 않는다. 예전에는 대칭 획처럼 한 화면이 소프트 상한보다 많이 쓰면 하나를 넣을 때마다 다른 것을 버려, 서로 밀어내며 합성을 끝없이 되풀이했다. 핀 때문에 하드 상한(소프트의 2배)을 넘겨야 하면 새 것을 보관하지도 알리지도 않고(베이스 워시 유지), 그 키는 5초 동안 다시 걸지 않는다.
  - 요청자(획 노드 렌더 인스턴스 + 대칭 변형 번호): 같은 요청자가 다른 입력(두께 슬라이더·노드 끌기·색 미리보기)을 요청하면, 아무도 기다리지 않게 된 이전 풀이·합성을 버린다. 예전에는 중간 모양·색마다 전체 작업이 줄을 서 마지막 결과가 수십 초 늦었다. 요청자 없이 부른 요청과 다른 요청자도 기다리는 작업은 버리지 않는다.
  - 합성과 풀이는 단위마다 번갈아 진행한다. 예전에는 합성이 늘 먼저라 색을 여러 번 바꾸는 동안 다른 획의 풀이가 굶었다.
  - 합성하는 사이 결과가 LRU에서 밀려나면 래스터를 보관하지 않고 다시 요청하게 한다.
  - 굽기가 끝나 획 노드가 다시 렌더되면, 캐시된 조상 그룹(블렌드·마스크·조정)을 가장 가까운 캐시 소유자부터 다시 만든다(늦게 도착한 이미지와 같은 규칙). 예전에는 캐시된 조상이 베이스 워시 픽셀을 계속 그렸다.
  - 캡처 준비(`waitForStudioCaptureReady`)는 대기 중인 굽기나 아직 라이브 그림을 쓰는 커밋 획이 있으면 남은 시간의 절반 안에서 `waitForStudioWetPaperBakesIdle` 을 기다리고, 두 프레임을 더 그린 뒤 캡처한다. 이 함수는 먼저 라이브 그림을 끝내고 정착 결과를 기다리므로, 획을 긋자마자 저장해도 나중에 저장한 것과 같은 그림이 나온다. 그 안에 끝나지 않으면 베이스 워시로 캡처한다(굽기는 캡처 실패 사유가 아니다). 예전에는 페이지를 바꾼 직후 내보내면 굽기 전 베이스 워시가 찍혔다.
- **SVG 내보내기**
  - 같은 프로그램 해석과 같은 create → advance(1)·N → finish 순서를 동기로 돌린다. 같은 스레드의 호스트 캐시에 결과가 있으면 다시 쓴다. 제품 내보내기는 매번 새 Worker 에서 돌아 캐시가 비어 있으므로 모든 젖은 종이 획을 다시 굽는다.
  - 환경은 Canvas 와 같은 요소 필드(`wetPaperEnvironment`)를 같은 정규화로 읽어 같은 요청 키·캐시 키로 굽는다. 패널의 현재 상태는 읽지 않는다. Worker 내보내기는 페이지 요소를 구조적 복제로 받으므로 필드가 그대로 건너가고, 결과가 Canvas 와 같다.
  - 내보내기 한 번의 굽기 작업량은 격자 셀 × 스텝 1,000만으로 묶는다(`STUDIO_SVG_WET_PAPER_BAKE_CELL_STEP_BUDGET`, 개발 기기 최악 약 7초 — Worker 시간 한도 30초 안). 앞에서부터 한도까지 굽고, 넘는 획은 베이스 워시로 내보내며 근사(`wetPaperBakeBudget`)로 알린다. 캐시에 있던 결과는 작업량을 쓰지 않는다. 그래서 같은 문서는 Worker 내보내기에서 늘 같은 SVG 이고, 캐시가 있는 메인 스레드 경로는 더 많은 획을 구울 수 있다.
  - 렌더 경로에서 동기로 부르는 래스터 집계(인스펙터)와 목록 미리보기는 `wetPaperBake: "base-wash"` 로 굽지 않는다. 집계는 SVG 의 제외·근사 목록만 쓰고 픽셀은 쓰지 않는다. 예전에는 캐시에 없는 획마다 메인 스레드에서 풀어 획 40개 페이지의 집계 한 번이 약 8초 걸렸다.
  - 굽기가 다루지 않는 색 — 반투명·투명 색(알파 < 1), 가장 어두운 채널이 0.8 보다 밝은 거의 흰 안료 — 은 Canvas 와 SVG 모두 굽지 않고 베이스 워시를 낸다. 예전에는 'transparent' 가 검정 안료로 구워지고, 흰·파스텔 획이 굽고 나면 거의 투명해졌다.
  - 래스터는 무손실 PNG `<image>`로 싣는다(`data-brush-engine="wet-paper-bake-v1"`). PNG는 순수 JS `fflate` zlib(레벨 6, 필터 0)으로 만들어 플랫폼과 관계없이 바이트가 같다.
  - 다른 레인의 내보내기 출력은 바이트 그대로다.
- **저장 형식**: 굽기 결과는 저장하지 않고 렌더할 때 다시 만든다. 획에는 브러시 id 와 함께, 그을 때 고정한 젖은 종이 환경 `wetPaperEnvironment` 가 저장될 수 있다.
  - 네 필드: `tiltXDeg`·`tiltYDeg`(정수 −60..60, 양수면 물감이 페이지 오른쪽·아래쪽으로 흐른다), `gravityStrength`(0..1, 소수 둘째 자리, 기본 0.5), `dryingMode`(`auto`·`dry`·`rewet`). 정규화 규칙은 공유 계약 `normalizeStudioWetPaperEnvironment` 하나다. 기울기가 0·0 이거나 중력이 0 이면 기울기·중력을 중립으로 접고, 기울기 0·자동 건조인 중립 환경은 키를 두지 않는다.
  - 키가 없으면 중립이고, 이 키가 생기기 전의 모든 획과 바이트가 같다. 젖은 종이 레인으로 굽는 획에만 쓴다.
  - 협업(CRDT)에서는 획 확장 필드로 싣는다. 일반 화이트리스트(`EXTENSION_KEYS`) 밖에서 쓰는 쪽과 읽는 쪽(웹 페이지 브리지, 서버 공유 투영)이 모두 같은 규칙으로 정규화하므로, 협업 상대가 값을 망가뜨려도 두 클라이언트와 서버가 같은 획을 같은 환경으로 굽는다. 외부 혼색 원본 보관 v7 획의 허용 키 목록(`STROKE_EXTENSION_KEYS`)에도 들어 있다. 획 페이로드 버전과 프로젝트 파일 버전은 바꾸지 않았다.

## 4. 모델

물리 모델은 아래 논문을 바탕으로 이 저장소에서 독립적으로 구현했다.

- **종이**: 문서 좌표에 고정된 시드 종이. 제품 종이 높이 샘플러에 4층 섬유 능선 노이즈를 더한다. 링크별 차단 계수 κ(섬유 나란/가로 이방성), 모세관 용량, 흡수율을 둔다.
- **물**: MoXi(Chu & Tai, SIGGRAPH 2005) D2Q9 격자 볼츠만. BGK τ=1, 링크별 κ의 다공성 부분 bounce-back, 젖음 전선 고정, 모세관 흡입·종이 기울기·가장자리 바깥 흐름 가속. Curtis et al.(SIGGRAPH 1997) 표면·흐름·모세관 3층 교환(흡수 분배, 문턱 모세관 확산, 전선 가중 증발, 건조 가속).
- **안료**: 굵은 입자와 고운 염료 두 종의 링크 단위 보존 수송(확산·상류 이류·가장자리 이동·골 미끄러짐·모세관 운반). 마를수록 빨라지는 흡착, 탈착, 착색, 지연 경화를 둔다. 가장자리 이동은 3×3 젖음 비율의 기울기만 따라 워시 안쪽에 dab 간격 줄무늬가 생기지 않는다.
- **갈필**: Chu & Tai(IEEE CG&A 2004)의 마른 붓 개념. 강모·다발 지도와 문턱 수식은 Sumi(MIT)에서 이식했다(5절).
- **합성**: Beer–Lambert(K = −ln C / D_ref, 직선 알파 변환). 문서 약 1.25 px 래스터로 굽는다. 젖음 전선은 덮임(0/1)을 [1,2,1] 이항 필터로 가로·세로 두 번 편 장(σ ≈ 1 셀, 결과의 `edge`)의 0.5 등고선이다. 안티앨리어스 반 폭은 그 점의 장 기울기(래스터 픽셀당)의 절반이라 전선 둘레가 늘 한 픽셀 폭이다.

## 5. 상한·결정성·출처

- **상한**: 셀 65,536개, 한 변 512셀, 추정 활성 셀 16,384개, 스텝 96 이하, 래스터 약 100만 픽셀. 긴 획은 셀을 굵게 잡아 격자에 맞추고, 래스터는 배율을 낮춰 상한 안에 맞춘다.
- **굽지 않는 경우(베이스 워시)**: dab 이 없을 때, 런타임 청크를 불러오지 못했을 때, 그리고 아래 두 경우다. 빈 래스터가 베이스 워시를 대신해 획이 사라지지 않게 한다.
  - 상한을 맞추려면 셀을 키워 core dab 평균 지름이 1.5셀보다 좁아지는 획(예: 굵기 4px 로 1,800px 를 그은 획). 셀 하한 1px 이 정한 해상도는 예외다. 셀이 dab 보다 굵으면 셀 중심 표본이 획을 놓치고, 셀 단위 물리가 획을 넓혔다.
  - 굽고 나서 들어간 안료가 0 이거나 덮인 셀이 없을 때.
- **셀보다 가는 dab**: 지름이 2셀보다 작은 dab 은 담긴 셀 하나에 넣는다. 물은 선이 셀을 덮는 비율(2r)만큼, 안료는 큰 dab 의 현 정규화 적분과 같은 면적(π r², 간격이 있으면 2r·간격 중 작은 값)만큼이다. 셀 경계를 따라가는 가는 가로·세로 직선이 비지 않는다.
- **메모리·시간**: 상태는 `Float32Array`다. 스텝 안에서 할당하지 않고, 4×4 타일 단위로 정확히 건너뛰며, 바깥 벽 타일로 경계 검사를 없앴다. 최대 격자 실행 시간은 성능 예산 시험(`studio-wet-paper-runtime-budget.test.ts`)이 지킨다.
  - 타일 생략은 모든 타일을 매 스텝 처리한 결과와 비트 단위로 같다. 한 번도 젖지 않은 셀의 마른 시점을 "스텝 0부터 마름"으로 두어, 지연 경화가 타일이 깬 순서에 따르지 않는다(시험이 고정한다).
  - 갈필 강모 지도는 처음 한 번 만드는 데 수십 ms 가 걸린다. 호스트는 다발 지도 32행·강모 8가닥·잡음·평활화를 한 단위씩 나눠 만들고, 동기 경로(SVG 내보내기)는 한 번에 만든다. 결과 바이트는 같다. 결정적 지수의 2^k 는 표로 구한다(반복 곱셈과 비트 단위로 같다).
- **결정성**: `Math.random`·`Date.now`를 쓰지 않고, 결과 경로에서 `Math.exp`·`Math.log`·`Math.sin` 대신 결정적 근사를 쓴다. 종이 기울기의 사인도 이 폴더의 `detSin` 으로 구한다. 커널은 모듈 상태(패널 저장소)를 읽지 않고 획에 기록된 환경만 읽는다. 한 번에 굽든 조각으로 나눠 굽든, 언제 어느 기기에서 굽든 바이트가 같다. 라이브 그림은 이 약속 밖이다. 그은 빠르기와 기기 속도에 따라 번진 정도가 달라지고, 화면에만 쓴다.
- **획 방향**: 첫 core dab 과 그 앞 dab 도 획의 첫 진행 방향을 쓴다(현 정규화·강모 좌표). 예전에는 자리 표시 방향 (1, 0)을 받아 +x 가 아닌 획의 시작 끝이 비뚤었다.
- **이식(MIT)**: `brush/wet-paper/studio-wet-paper-bristle.ts`는 [Sumi](https://github.com/Aureliaar/sumi) 커밋 `89b8c443`의 `public/sumi.js` `buildBristleTexture`·`equalize`·`pnoise`와 `FS_DAB` 셰이더의 갈필 문턱 수식을 옮겼다. 지도 크기(128×512, 강모 64가닥, 다발 6개), 결정적 다항식, `Float32Array`와 쌍선형 샘플러로 바꿨다. 라이선스 사본과 이식 범위는 [`../../third_party/sumi/README.md`](../../third_party/sumi/README.md), 고지는 [`../../THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)에 있다.
- **개념만 참고**: Sumi의 dab 현(chord) 정규화·물 MAX 블렌딩·섬유 결 노이즈·Beer–Lambert 합성이라는 선택, `volcomix/ink-drop`(MIT)의 안정 유체 단계 구성, `AndrewVoirol/watercolor-workbook`(MIT)의 WGSL 단계 분할. 코드는 쓰지 않았다.

## 6. 한계와 미구현

- 썸네일과 옮기거나 변형하는 중의 획은 언제나 베이스 워시다.
- 라이브 그림과 정착 결과는 같은 모델이지만 놓는 때와 마르는 때가 달라 똑같지는 않다.
  - 굵기 24·43px, 필압 0.35·0.95, 길이 24~960px 를 초당 60~2,000px 로 그은 획에서 번진 넓이의 차이는 레인마다 평균 3~5%, 최대 17%(960px 획)이고 진하기 차이는 평균 1~2%다.
  - 긴 획은 정착 굽기가 격자 상한 때문에 셀을 굵게 잡으므로(5절) 라이브 그림이 최종보다 섬세해 보일 수 있다.
  - 빠르고 긴 획에서는 앞부분이 아직 젖은 채 계산 창을 벗어나 일찍 굳는다.
- 젖은 종이 환경의 한계:
  - 종이 기울기는 페이지 축이다. 획을 옮기거나 돌려도 흐르는 방향은 돌지 않는다.
  - 그리는 동안의 번짐도 획에 기록된 환경을 따른다. 갈필은 라이브에서 물을 풀지 않아 기울기와 건조가 정착 결과에서만 보인다.
  - 이 키를 모르는 이전 앱 버전은 중립으로 그린다. 그런 버전의 협업 상대가 획을 다시 인코딩하면 키가 빠진다. 서버도 같은 이유로 웹과 같은 커밋(또는 먼저)으로 배포해야 한다.
  - 스마트 도형(`quickShapeActive`)이 획을 도형으로 바꿔도 키는 남는다. 도형은 굽지 않으므로 쓰이지 않는 바이트다.
- 저장된 원고를 열면 굽기가 끝나기 전 프레임은 베이스 워시라, 결과가 잠깐 늦게 바뀐다. 방금 그은 획은 라이브 그림이 그 사이를 잇는다.
- 흐름층 WGSL 커널은 단위 시험에서 CPU 미러와 12스텝 동안 분포·밀도·속도가 상대 오차 1e-5 안에서 같다. 2026-11-29 소프트웨어 WebGPU(Chromium 158, SwiftShader 어댑터, xvfb 위 헤드 모드)에서 실제로 디스패치해 제품 CPU 물 패스(`stepWetPaperWater`, 교환·증발을 끈 구성)와 비교했다.
  - 처음 돌렸을 때 커널이 저장 버퍼 11개를 묶어, 호스트처럼 한도를 올려 달라고 하지 않은 장치(maxStorageBuffersPerShaderStage 8)에서 파이프라인을 만들지 못했다. 그런데도 런타임은 `ready` 라고 했고, 균일 버퍼 상수도 제품 커널과 달랐다(100스텝 뒤 밀도 차이 최대 0.3). 읽기 전용 평면을 `fields` 하나로 묶어 저장 버퍼를 7개로 줄이고, 런타임이 파이프라인을 만들어 본 뒤에만 `ready` 가 되며 제품 커널 상수를 쓰도록 고쳤다.
  - 고친 뒤 같은 장치에서 셰이더 컴파일 메시지와 검증 오류가 없고, `prepare()` 와 호스트 prewarm 이 `ready` 가 된다(약 0.4초). 같은 장치에서 예전 11버퍼 커널은 거부된다.
  - 격자 8종(40×32~132×100, κ 장벽·표면·모세관 물·잔량 접힘·속도 상한 포함)에서 lock-step 1~100스텝 매 스텝과 free-run 1·10·100스텝이 분포 상대 1e-5, 밀도·속도 절대 1e-6, 총량 상대 1e-5 안에서 같다. 최악은 lock-step 분포 상대 8.2e-7·속도 9.7e-8, free-run 100스텝 분포 상대 2.9e-6·속도 6.5e-7 이다. GPU 결과는 예전 11버퍼 커널의 결과와 비트 단위로 같다. 커널 상수 하나를 바꾼 변형(힘 이동 τ 1→0.9, `fields` 구역 번호 등)은 같은 문턱에서 실패해 검출된다.
  - 한계: 런타임은 아직 버퍼를 올리거나 디스패치하지 않는다. 호스트 기본 커널은 먹 번짐 확산 프로그램 상수라, 디스패치를 붙일 때는 획의 프로그램과 환경으로 만든 커널을 넘겨야 한다(백런 프로그램은 고정 문턱·표면 장력·모세관 힘·가장자리 흐름이 달라 기본 커널로 돌리면 100스텝 뒤 밀도가 0.16 다르다). 하드웨어 GPU 에서는 실행하지 않았다.
  - 잃은(파괴된) 장치에서도 계산 파이프라인 생성이 오류 없이 끝나는 것을 확인해, 런타임이 장치의 `lost` 약속을 직접 구독하게 했다. 이미 잃은 장치는 `ready` 가 되지 않고, 나중에 잃으면 작업 그룹을 내지 않는다.
- 젖음 전선은 셀 계단 대신 계단 가운데를 지나는 매끄러운 곡선을 따른다(실브라우저에서 먹 번짐 후광이 셀 크기 계단으로 보여 고침). 기울기 1/4 전선에서 곧은 선과의 최대 차이가 이진 덮임 1.3 px 에서 0.47 px 로 줄었다. 대신 셀 하나 폭보다 작은 돌출·구멍은 둥글게 줄어든다. 전선 안쪽 밀도는 셀 해상도의 쌍선형 보간이라, 굵은 붓에서는 셀 크기의 얼룩 결이 보일 수 있다. 백런·입자 침전 레인은 보이는 가장자리가 밀도가 0 으로 내려가는 곳이라 이번 변경의 영향이 거의 없다.
- 브러시 스튜디오 컴포저의 물리 노드 "물리 없음"·"웻 확산"은 레인에 고정된 젖은 종이 굽기를 끄지 않는다(다른 수채 레인의 레인 고정 효과와 같은 기존 의미). 컴포저 덮어쓰기가 굽기를 바꾸는 경우는 물리 "Inkwash 리빙 유체"(리빙잉크 `sumi-flow-bake`)와 표면 "섬유 방향 필드"(가장자리 번짐 `fiber-feather`)뿐이다. 굽기를 끄려면 다른 레인을 고른다.
- 내보내기 Worker 는 메인 스레드 캐시를 넘겨받지 않아, 화면에 이미 구운 획도 다시 굽고 작업량 한도를 넘으면 베이스 워시로 내보낸다. 결과를 Worker 로 넘기는 일은 남아 있다.
- 실브라우저 확인(2026-11-29, Playwright·Chromium, 게스트 `/studio/canvas` 1440×900): 브러시 전체 라이브러리에서
  네 레인을 골라 획을 그었다. 먹 번짐 확산은 부드러운 후광, 백런·가장자리 짙어짐은 짙은 테두리와 획 끝 백런, 입자 침전은
  얼룩진 입자 결, 갈필은 획이 진행할수록 강모 줄무늬와 비백으로 그려졌다. 획을 놓고 4초 뒤와 24초 뒤 화면이 같아 굽기가
  몇 초 안에 끝났고, 페이지 오류는 없었다. 다른 기기·GPU·느린 환경에서의 굽기 시간은 재지 않았다.
- 실브라우저 확인(2026-12-23, Playwright·Chromium 소프트웨어 렌더링, 게스트 `/studio/canvas` 1100×700, 마우스, 굵기 43px): 같은 물결 획을 7~11초에 걸쳐 그으며 화면을 재고, 뗀 뒤 7초까지 지켜봤다.
  - 갈필이 긋는 동안 밝기가 6(0~255) 넘게 뒤집힌 횟수는 예전 50번에서 0번이 됐다.
  - 다 마른 라이브의 넓이는 최종의 0.94~0.96배(먹 번짐, 두 번), 0.97배(백런), 1.00배(입자 침전·갈필)였다. 예전 먹 번짐 획은 긋는 동안 고른 회색이다가 뗀 뒤 한 프레임에 넓이가 15.8%에서 38.0%로 뛰었다.
  - 프레임 간격은 네 레인 모두 중앙값 17 ms, 상위 5% 33 ms 이하였다. 펜을 댈 때와 뗄 때 0.15~0.24초짜리 긴 작업이 있다. 예전 코드에서도 같은 자리에 0.14~0.21초로 나타났고, 라이브 그림이 첫 획에 더하는 몫은 15~20 ms 다.
  - 획을 긋자마자 저장한 PNG 와 9초 뒤 저장한 PNG 가 모든 화소에서 같았다(먹 번짐·백런). 투명색으로 지우기, 좌우 대칭, 펜 필압 0.12·0.5·1.0 에서도 번졌고 페이지 오류는 없었다.
- Sumi 업스트림 `LICENSE`의 저작권 줄은 템플릿 자리 표시자(`YOUR NAME`)다. 허가 문구를 바꾸지 않으려고 사본을 그대로 두었다. 저작권자 표기가 정해지면 사본을 바꾼다.

## 7. 시험과 다시 재는 법

```bash
pnpm exec vitest run apps/web/src/domains/creator/brush/wet-paper apps/web/src/domains/creator/brush/studio-brush-listed-uniqueness.test.ts apps/web/src/domains/creator/brush/studio-brush-variant-group-manifest.test.ts
```

```bash
pnpm exec vitest run --config vitest.perf.config.ts apps/web/src/domains/creator/brush/wet-paper/studio-wet-paper-runtime-budget.test.ts apps/web/src/domains/creator/brush/studio-long-stroke-per-move-cost.test.ts
```

```bash
pnpm exec vitest run packages/contracts/src/studio-wet-paper-environment.test.ts packages/contracts/src/studio-legacy-pigment-archive.test.ts apps/web/src/domains/creator/live/studio-crdt-wet-paper-environment.test.ts apps/web/src/domains/creator/live/studio-crdt-authoring-projection.test.ts apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-admission.test.ts apps/web/src/domains/creator/brush/StudioWetMixPanel.test.tsx
```

시험이 고정하는 것: 결정성(반복·시분할 바이트 일치), 물·안료 장부 보존, 가장자리 짙어짐, 재적심 백런, 갈필 줄무늬 틈, MoXi 번짐, 격자 상한, 레인 등록·탭 노출·실험 단계, 커밋 렌더만 굽기 요청, SVG PNG 결정성, Studio 진입 그래프에서 솔버 제외, WGSL 커널과 CPU 미러 일치. 리뷰 확정 결함 회귀(`studio-wet-paper-review-fixes.test.ts`): 긴 가는 획의 굽지 않음, 셀보다 가는 직선의 연속 침착, 타일 생략의 비트 동일성, 첫 dab 방향, 2^k 표의 비트 동일성, 강모 지도 시분할의 비트 동일성. 내보내기 방식(`studio-wet-paper-export-modes.test.ts`): 집계·미리보기의 굽지 않음, 작업량 한도와 근사 표시·결정성, 굽지 않는 색. 젖음 전선(`studio-wet-paper-wet-front.test.ts`): 완만한 전선의 곧음, 안쪽 바이트 불변, 결정적 전선 장. 호스트 스케줄링(`studio-wet-paper-host-scheduling.test.ts`): 같은 요청자의 지나간 풀이 버림(다른 요청자·익명 요청은 유지), 색 미리보기의 마지막 합성만 남김, 핀으로 대칭 획의 되풀이 합성 없음, 하드 상한 거절과 재요청 억제, 합성·풀이 번갈아 진행, 대기 완료 약속과 중단. 캡처 준비(`studio-capture-readiness.test.ts`): 굽기 대기 예산(남은 시간의 절반)과 추가 프레임. 획별 젖은 종이 환경: 공유 정규화 규칙의 표·멱등·−0 없음·상속 속성 무시(`packages/contracts/src/studio-wet-paper-environment.test.ts`), 중립 커널의 동일성·`detSin` 가속도·건조 배율·패널 저장소와 무관(`studio-wet-paper-kernel.test.ts`), 요청 키 모양·환경이 있는 Canvas 바이트와 동기 풀이의 일치·환경별 캐시 항목(`studio-wet-paper-host.test.ts`), 중립 SVG 바이트 동일·환경이 있는 SVG 의 결정성과 저장소 무관(`studio-wet-paper-export-modes.test.ts`), 기록 게이트(`studio-wet-paper-lanes.test.ts`), 포인터를 누를 때 기록(`studio-cuttoon-stage-pointers-admission.test.ts`), CRDT 쓰기·읽기 정규화와 v7 허용(`live/studio-crdt-wet-paper-environment.test.ts`, `packages/contracts/src/studio-legacy-pigment-archive.test.ts`), 웹·서버 투영 일치(`live/studio-crdt-authoring-projection.test.ts`), 패널 안내 문구와 칩 끄기(`brush/StudioWetMixPanel.test.tsx`).

그리는 동안의 라이브 그림: 계산 창의 이동과 굳는 자리(`studio-wet-live-window.test.ts`), 놓는 즉시 보임·안료 보존·펜 빠르기와 무관한 먹 양·뗀 뒤 넓이와 안료가 정착 결과와 맞음·아주 느린 획의 후광 상한·먼저 그은 자리부터 마름(`studio-wet-live-spread.test.ts`), 타일별 증발(`studio-wet-paper-tile-evaporation.test.ts`), 바뀐 블록만 다시 그린 표면이 정착 합성과 같음(`studio-wet-live-surface.test.ts`), 갈필 침착의 이어 붙이기와 정착 침착과의 일치(`studio-dry-live-stroke.test.ts`), 세션 이어받기·바꾸기·버리기와 최종 캐시 불변(`studio-wet-live-host.test.ts`), 늦게 받은 코드와 받지 못한 경우(`studio-wet-live.test.ts`·`studio-wet-live-loading.test.ts`), 획 노드 연결과 다시 그리기(`StudioDrawNode.wet-live.test.tsx`), 획이 길어져도 늘지 않는 이동당 시간(`brush/studio-long-stroke-per-move-cost.test.ts`).
