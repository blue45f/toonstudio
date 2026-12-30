# 캐릭터 선택용 웹툰 원화

2026-12-30에 헤어 스타일 21종과 배역 3종을 구분할 수 있도록 제작했다. 스타일 목록, 사진과 비슷한 스타일 추천, 새 캐릭터 만들기, 배역 선택에서 같은 인물에 같은 그림을 쓴다. 메뉴 이름과 설명은 화면 언어에 맞춰 표시한다. 민트 보브는 진한 청록에서 민트로 밝아지는 단발, 골드 포니는 높이 묶은 금발, 잉크 트윈은 낮게 묶은 양갈래로 구별한다.

## 제작과 사용 범위

OpenAI ImageGen에 툰스튜디오의 스타일별 머리 모양, 색, 역할을 알려 한국 웹툰 풍의 인물을 그렸다. 타인의 사진이나 작가의 원고를 입력하지 않았다. 가로 1,536 × 세로 1,024 픽셀 원본 4장에서 왼쪽 위부터 한 줄에 세 명씩 두 줄을 나눴다. 각 칸의 테두리 4픽셀씩을 걷어내고 288 × 288 픽셀 WebP로 저장했다.

원화는 선택을 돕는 그림이다. 얼굴 비율, 표현식, 머리색과 옷을 고친 결과는 현재 조형값으로 그린다. 라이브러리 저장과 VRM 내보내기에는 편집 중인 캐릭터의 썸네일을 쓴다. 원화는 내보내는 모델, 원고나 CC0 소재 목록에 넣지 않는다.

## 확인과 복구

스타일을 넘겨도 선택한 캐릭터가 바뀌지 않아야 한다. 세로로 긴 화면에서 두 줄, 짧은 화면에서 한 줄을 보여 준다. 화면 높이가 바뀌면 방금 보고 있던 스타일을 따라간다. 기본 스타일을 고르면 해당 카드의 체크 표시와 선택 상자가 함께 바뀐다.

원화를 못 읽은 스타일은 머리 모양과 색을 설정값으로 그린다. 배역은 옷 아이콘과 색상표, 이름으로 고를 수 있다. 캐릭터 생성은 이미지 로딩을 기다리지 않는다. 원화 파일이나 이름을 바꿀 땐 아래 목록과 `studio-vrm-character-workshop-boundary.test.ts`에서 빠진 항목, 중복과 규격을 확인한다.

## 원본 기록

| 원본 | 파일 순서 | SHA-256 |
| --- | --- | --- |
| 1 | natural-short, soft-bob, romance-long, action-pony, pop-twin, elegant-bun | `3c9aca44f17a06d1faeefee07b6bcc0eed19f3295fe4602df578f7c3d8ecefc4` |
| 2 | androgynous-crop, silver-senior, fiery-long, mint-bob, gold-pony, ink-twin | `c052458657a8b6901595f8b6781558cdfe359f3ca72f2d01cd551e2e26e3d1c3` |
| 3 | sakura-bun, hero-crop, wave-diva, braid-scholar, twin-braid-village, hime-noble | `d4dc2140eeaf6e9f1ec9c04f692424684881d594999cbc70cd0e6a35c5fee375` |
| 4 | wolf-rebel, halfup-idol, pixie-sport, florist, chestnut-vendor, rain-traveler | `8441fbf547d4e2372981ab761af7fa189e5dd3ebde896d4e358637ee7deca075` |

## 배포용 파일

총 24장, 590,558바이트

| 파일 | 바이트 | SHA-256 |
| --- | ---: | --- |
| [natural-short](../../apps/web/public/brand/ink-tide/characters/natural-short.webp) | 21,644 | `10fbfc79fe1dab3f05b639cea53188bc35e07903bc8026791c2273c0dacc0fc7` |
| [soft-bob](../../apps/web/public/brand/ink-tide/characters/soft-bob.webp) | 24,860 | `23f2ca3445cf424f9338c06a6bad8fb274c912aa1df45d876f9db0eb0cbac115` |
| [romance-long](../../apps/web/public/brand/ink-tide/characters/romance-long.webp) | 25,948 | `28ecec92469201adbbd8b21bad989b884f29bfd409cc9e3978c5be592cfc1d05` |
| [action-pony](../../apps/web/public/brand/ink-tide/characters/action-pony.webp) | 24,938 | `d76da4c00bccdcf982018e2f1bc845506ed55404edd7259d700fa6b77bb83443` |
| [pop-twin](../../apps/web/public/brand/ink-tide/characters/pop-twin.webp) | 31,724 | `990e8d35ad3293d791000a62e8780082628520a7a154c0e0e462ee10a66da376` |
| [elegant-bun](../../apps/web/public/brand/ink-tide/characters/elegant-bun.webp) | 20,086 | `a3668f4767fe00b627da36cb519b0b277e922874a085616c5caad39f26f30cc7` |
| [androgynous-crop](../../apps/web/public/brand/ink-tide/characters/androgynous-crop.webp) | 18,544 | `d900ee5ab1b31b53b4136917462f3ad1c53c1671ce3f17116ebfcbad37fa8083` |
| [silver-senior](../../apps/web/public/brand/ink-tide/characters/silver-senior.webp) | 23,304 | `3cfa1a8028b61224efb2729c59cd0a269c888955ca3064182c75e448aa279984` |
| [fiery-long](../../apps/web/public/brand/ink-tide/characters/fiery-long.webp) | 26,974 | `8385178a48d74565685458cb3e38bb2b0b704baf8f792beffa9d9a228224f413` |
| [mint-bob](../../apps/web/public/brand/ink-tide/characters/mint-bob.webp) | 23,300 | `5fd4f104451d02e05e30b2e9b1a59c2b782d39be2aefc47105e07ab05149c890` |
| [gold-pony](../../apps/web/public/brand/ink-tide/characters/gold-pony.webp) | 30,382 | `abcd2ec89552bc84c073559e5c22dd38a1d6346c1a751d2fb6662ca39254aed9` |
| [ink-twin](../../apps/web/public/brand/ink-tide/characters/ink-twin.webp) | 25,104 | `1b4cd27f6a27a4d479c9ff4588113622e8b9bbd380fc147bd221a7a492caa6f0` |
| [sakura-bun](../../apps/web/public/brand/ink-tide/characters/sakura-bun.webp) | 24,390 | `ac154f4258b41d9ba1893d0054424b3728a568c63e5247bdc47dd7dc2786a65b` |
| [hero-crop](../../apps/web/public/brand/ink-tide/characters/hero-crop.webp) | 18,208 | `5eab02256d50c84e7efd669c5fcf3d6e42af0c7148c621d6827bc1d965c82b8a` |
| [wave-diva](../../apps/web/public/brand/ink-tide/characters/wave-diva.webp) | 26,822 | `d82515ca03fd623a5921e4c825e4b6b5c4b3af95d09be2f17efb263bdcc5ef8f` |
| [braid-scholar](../../apps/web/public/brand/ink-tide/characters/braid-scholar.webp) | 21,898 | `3c034d8e940fa66f4def91f56900c2664a0a9ead7f45270c2191bed8fcbcbd51` |
| [twin-braid-village](../../apps/web/public/brand/ink-tide/characters/twin-braid-village.webp) | 26,200 | `4091759c227ab859c6cba276ed635e57365456b0910b52aa6687affeacc39c99` |
| [hime-noble](../../apps/web/public/brand/ink-tide/characters/hime-noble.webp) | 20,310 | `6630c886b8f69204403cfb30135322d94cd52a159f89105db50ad35d96fbfa3d` |
| [wolf-rebel](../../apps/web/public/brand/ink-tide/characters/wolf-rebel.webp) | 24,952 | `98e84fd33afbc79c4669fb60a8e57fbfa00e56608476876e9929ba07b69bdf2d` |
| [halfup-idol](../../apps/web/public/brand/ink-tide/characters/halfup-idol.webp) | 26,940 | `21ddc53618d8169ee187ea5e488ab5991a9bfd3a405ddc4893be127253c2ffe0` |
| [pixie-sport](../../apps/web/public/brand/ink-tide/characters/pixie-sport.webp) | 19,958 | `81613f4bc7a891fba47e50fa343cf73abc9206f230a9ad4a7070c16c3e120acf` |
| [florist](../../apps/web/public/brand/ink-tide/characters/florist.webp) | 26,596 | `8940ad75abb2e0c3fae3f7498cb48ec0cd1644fcd07b2c8684e10a730070082d` |
| [chestnut-vendor](../../apps/web/public/brand/ink-tide/characters/chestnut-vendor.webp) | 26,530 | `a82a980925127816408efbfc3a42eabf50135328b80e7615958140d79ef0f358` |
| [rain-traveler](../../apps/web/public/brand/ink-tide/characters/rain-traveler.webp) | 30,946 | `fc32cc80e3ce57dda14d47a1cf6ff08fdf70a952f03389b215ba7d780079ad69` |
