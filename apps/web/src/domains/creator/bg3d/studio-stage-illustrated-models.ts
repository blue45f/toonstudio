/**
 * 장면에 배치할 원본의 실제 크기와 기기별 무결성 정보.
 * waistContact는 두 해상도의 겉옷·손끝이 닿는 거리 중 큰 값을 위팔과 아래팔 길이의 합으로 나눈 값이다.
 * freeArmDegrees는 짝다리 자세로 손을 펴거나 쥘 때 옷을 스치지 않도록 반대쪽 위팔을 바깥으로 여는 각도다.
 * thumbContact는 브이 자세에서 약지 마디와 엄지 끝 사이를 손바닥 너비로 나눈 값이다(왼손, 오른손).
 * 손가락 두께가 달라 기본값으로 밀착하기 어려운 손만 두 해상도의 피부 사이 거리를 재서 보정한다.
 * 모델을 교체할 때는 두 원본에서 손 자세별 겹침을 다시 검수한 뒤에만 값을 지정한다.
 */
export const illustrated = {
  seoyun: {
    waistContact: 0.712, freeArmDegrees: 12,
    kind: "rigged-character", height: 1.65, labelKo: "서윤", labelEn: "Seoyun",
    summaryKo: "산호색 카디건", summaryEn: "Coral cardigan",
    desktop: { byteLength: 1833808, triangles: 79800, sha256: "e92799a1fe2a29c7e07924a1b5d5250d3023e44a415a250aa5232cd59444a3e7" },
    mobile: { byteLength: 1127400, triangles: 51600, sha256: "aa8571c1f42227361af8c9db0d412aaee5be6f70e1b6ffc75bac79d21e56c71f" },
  },
  dojin: {
    waistContact: 0.670, freeArmDegrees: 7,
    kind: "rigged-character", height: 1.75, labelKo: "도진", labelEn: "Dojin",
    summaryKo: "딥 그린 재킷", summaryEn: "Forest jacket",
    desktop: { byteLength: 1887800, triangles: 79800, sha256: "5c1a316303855988682f3f5ae3038e04da1177db235dd742af6ce4c4ee05648e" },
    mobile: { byteLength: 1109232, triangles: 51600, sha256: "0eca7a12c9a90ff216a8720f83d57cd437b70f0ee1745b1c82183b67b8cb82af" },
  },
  station: {
    kind: "stage-prop", height: 2.7, labelKo: "노을 정류장", labelEn: "Sunset bus stop",
    summaryKo: "벤치와 지붕", summaryEn: "Sheltered bench",
    desktop: { byteLength: 1130368, triangles: 27400, sha256: "45661e7ab816a08a4984b7cc1778d90d14bd3892400c9196d03b0378e12c59d3" },
    mobile: { byteLength: 741492, triangles: 27400, sha256: "1312f1ca0723d86615aed8cf5f5df20ff1a491facddd1296d91a72294addfe37" },
  },
  mint: {
    kind: "stage-prop", height: 1.8, labelKo: "달빛 자판기", labelEn: "Moonlit vending machine",
    summaryKo: "민트색 음료 자판기", summaryEn: "Mint drinks machine",
    desktop: { byteLength: 535372, triangles: 8215, sha256: "d6eb2bbc2326cf0ef2a1b0cc326b16c47a75c182757d2a0474528098262fc08a" },
    mobile: { byteLength: 261100, triangles: 8215, sha256: "b7144e5f71ee63163364800b655eac84bb939b35348e29a4d02f93479cad0896" },
  },
  garden: {
    kind: "stage-prop", height: 2.2, labelKo: "장미 가판대", labelEn: "Rose stall",
    summaryKo: "줄무늬 차양과 장미", summaryEn: "Striped awning and roses",
    desktop: { byteLength: 1506060, triangles: 25035, sha256: "0bbe81922b8f9a603fbddc04b6cdf6307d5832a394d7e8353a42fdb685efdf2c" },
    mobile: { byteLength: 819104, triangles: 25035, sha256: "0d1c6eb8d5d77b482289b12531e6f2661eaaf5ed262234c971616d86042d8d4b" },
  },
  miryeo: {
    waistContact: 0.546, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.69, labelKo: "미려", labelEn: "Miryeo",
    summaryKo: "비취색 승마복과 금빛 자수", summaryEn: "Jade riding outfit",
    desktop: { byteLength: 1734604, triangles: 79800, sha256: "88f583f0e4b081a1cf49e5b4305aeb3835ea70f51496c0bf4640b384dd5c5bd2" },
    mobile: { byteLength: 1033292, triangles: 51600, sha256: "794577d2bce9547c618217035d5cd162ecee8688305ffbd91123313db24d8ede" },
  },
  hajun: {
    waistContact: 0.516, freeArmDegrees: 5,
    kind: "rigged-character", height: 1.84, labelKo: "하준", labelEn: "Hajun",
    summaryKo: "은발과 남색 제복", summaryEn: "Navy court uniform",
    desktop: { byteLength: 1985744, triangles: 79800, sha256: "409a0472b9536f0187019506d5d3a23cf594ec783666021cadd509371158e53f" },
    mobile: { byteLength: 1163140, triangles: 51600, sha256: "ba217ef5201bf65a2e5d80c8cf430df5e702f0bea8ca81052f5ace2c07400fa6" },
  },
  patisserie: {
    kind: "stage-prop", height: 3.2, labelKo: "달빛 제과점", labelEn: "Moonlight bakery",
    summaryKo: "유리 진열창과 작은 테라스", summaryEn: "Pastry shop and terrace",
    desktop: { byteLength: 937092, triangles: 22178, sha256: "fd09d46f849ddcc88121cfa262686f5976b53078ead40f00a8f0adfaf4eb0f5a" },
    mobile: { byteLength: 539084, triangles: 22178, sha256: "b86a80a0dcf51d05ac5d0ff186f4f29bc629d876a0cce0619ec8d4773a25946f" },
  },
  camellia: {
    kind: "stage-prop", height: 3.45, labelKo: "동백 한옥 대문", labelEn: "Camellia gate",
    summaryKo: "기와지붕과 돌담", summaryEn: "Tiled roof and stone walls",
    desktop: { byteLength: 1473456, triangles: 26991, sha256: "f047755d588f1f2218b92c2cd3009dc22537752875422aa149ae33b2b10f0bf5" },
    mobile: { byteLength: 785456, triangles: 26991, sha256: "ac1f8cf56e882b5f6658f4308e3cfe94c4d820d55448db1ad31643754ed4aafa" },
  },
  orangerie: {
    kind: "stage-prop", height: 4.1, labelKo: "장미 온실 회랑", labelEn: "Rose gallery",
    summaryKo: "아치형 유리창과 장미 덩굴", summaryEn: "Glass arches and roses",
    desktop: { byteLength: 2258300, triangles: 62756, sha256: "c6ba204a6b172b9f09d2ecc8b11698ae58cdd6c73944615df37201329f5d5589" },
    mobile: { byteLength: 1213996, triangles: 50854, sha256: "19dd91634a27b67ac93814147caf388f71e5d27ac7b68c31f8bb6c44ddfe74f9" },
  },
  eunha: {
    waistContact: 0.601, freeArmDegrees: 8,
    kind: "rigged-character", height: 1.72, labelKo: "은하", labelEn: "Eunha",
    summaryKo: "구름 웨이브와 아이보리 재킷", summaryEn: "Curly bob and ivory blazer",
    desktop: { byteLength: 1862308, triangles: 79800, sha256: "b1a3cf34105b6814a2d35244718e51fa57e153826fe7b3f84be0ddb3864b7a8c" },
    mobile: { byteLength: 1120420, triangles: 51600, sha256: "119d2f6ebf3777de66388c6d3cb85c43b9baeae1d72c72e2243c8dcbe249affa" },
  },
  coffeehouse: {
    kind: "stage-prop", height: 2.81, labelKo: "창가의 카페", labelEn: "Window café",
    summaryKo: "세이지색 카운터와 나무 선반", summaryEn: "Sage counter and oak shelves",
    desktop: { byteLength: 1378316, triangles: 24685, sha256: "f00c3f854695d82f9260d008f3b10befa6b13f5f91d549218566b34d0648913e" },
    mobile: { byteLength: 718480, triangles: 24685, sha256: "6ca56a6dbcf6a0b145081bb2ed1e8df92729e85204a295cf4607e7526d0a074f" },
  },
  nightmart: {
    kind: "stage-prop", height: 2.35, labelKo: "심야 마트", labelEn: "Late-night market",
    summaryKo: "음료·간식 냉장 진열대", summaryEn: "Drinks and snacks",
    desktop: { byteLength: 1174708, triangles: 27715, sha256: "eb0d17effdbfa0b6f012ee40a4b1fb40d0e625ffd69b4584d2cd0b7e6a29fea2" },
    mobile: { byteLength: 702872, triangles: 27715, sha256: "24166af95a92ceb6f0d1980f8fdde093416bd63a6e0d58cd02c76a1f4bb39a73" },
  },
  archive: {
    kind: "stage-prop", height: 3.65, labelKo: "달빛 서가", labelEn: "Moonlight library",
    summaryKo: "아치형 창가와 월넛 서가", summaryEn: "Arched window and walnut shelves",
    desktop: { byteLength: 1188500, triangles: 28666, sha256: "87d7cae7fa62f4d3a81e1bd3647d6174e6c1f2ed859de014c47b4c8d271249f9" },
    mobile: { byteLength: 696664, triangles: 28666, sha256: "dad26b825f1dd61d4da321271d29de09134d6ce31e640367b2488850a052c802" },
  },
  atelier: {
    kind: "stage-prop", height: 2.52, labelKo: "작가의 작업실", labelEn: "Artist’s studio",
    summaryKo: "그림 도구와 넓은 작업 책상", summaryEn: "Drawing tools and desk",
    desktop: { byteLength: 1061888, triangles: 25154, sha256: "edc2c3f35af63c8647a4b1a9fe3cac41a89ad26bff4c3d5a3c751005fa391bc9" },
    mobile: { byteLength: 667172, triangles: 25154, sha256: "bdf2801a499a8f5e96a4830d721c398a56c4522e9b33db712d836e72ec2644e4" },
  },
  rooftop: {
    kind: "stage-prop", height: 3.18, labelKo: "바람 부는 옥상", labelEn: "Breezy rooftop",
    summaryKo: "계단실과 민트색 난간", summaryEn: "Stairwell and railings",
    desktop: { byteLength: 1095408, triangles: 15455, sha256: "4755d220f7911f0c3be0a6ff0d14f908b312c31fdbc1fd64fc174dda40b5bb86" },
    mobile: { byteLength: 478228, triangles: 15455, sha256: "7112ab7af5396a89d0253be1f11fbce527543e6f7df10363dc9e53371cce0acb" },
  },
  "linden-stool": {
    kind: "stage-prop", height: 0.46, labelKo: "청자빛 스툴", labelEn: "Sage stool",
    summaryKo: "금빛 테두리와 둥근 방석", summaryEn: "Round velvet seat with gold piping",
    desktop: { byteLength: 328856, triangles: 5416, sha256: "e6b9a2da098d0294c9371c3136a3d033d2fa5195de1ba40a17dae66f8bdbe954" },
    mobile: { byteLength: 126252, triangles: 5416, sha256: "3d90eabdb26e12970fd6e77422abeb5f5035e09d1a981549b91db64a8d5aba80" },
  },
  "linden-tea": {
    kind: "stage-prop", height: 0.79, labelKo: "딸기 케이크 찻상", labelEn: "Tea for two",
    summaryKo: "마주 놓인 찻잔과 딸기 케이크", summaryEn: "Tea and strawberry cake",
    desktop: { byteLength: 596672, triangles: 13775, sha256: "ee419e6b5151756ee0135af2378ce6495549d9eebf7c4bc8c14f4dbb1dcdba80" },
    mobile: { byteLength: 316744, triangles: 13775, sha256: "4ea0b9bd759cb607c7b3642d53c9e8d6d5b98bca572d1f99aeaefc52df04ec38" },
  },
  taeoh: {
    thumbContact: [0.132, 0.132],
    waistContact: 0.608, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.83, labelKo: "태오", labelEn: "Taeoh",
    summaryKo: "밤색 정장과 하늘색 셔츠", summaryEn: "Coffee suit and blue shirt",
    desktop: { byteLength: 2555104, triangles: 79206, sha256: "e31149e4810d88fad37c6b9a7cbaaf3edb0329a01cb6e6633841520a231b79cf" },
    mobile: { byteLength: 1766092, triangles: 53006, sha256: "2d8b0f8ff4b9f1b0affe0b9e31425f187964fe2a0f37b4931eca61ed705ca893" },
  },
  seoha: {
    thumbContact: [0.275, 0.385],
    waistContact: 0.584, freeArmDegrees: 13,
    kind: "rigged-character", height: 1.62, labelKo: "서하", labelEn: "Seoha",
    summaryKo: "민트색 앞치마와 올림머리", summaryEn: "Mint apron and updo",
    desktop: { byteLength: 1131404, triangles: 92900, sha256: "2594274e214b0dc7fdc4bf8e1ea0449b3de1405f8cd5d94c03ac5ee28f18d8cc" },
    mobile: { byteLength: 642060, triangles: 50500, sha256: "bdc8f0d7a4641877d39c9fc22f7b7bfcddbf8439f66f7eef752a90f00e6c9900" },
  },
  yugyeom: {
    thumbContact: [0.275, 0.275],
    waistContact: 0.541, freeArmDegrees: 4,
    kind: "rigged-character", height: 1.78, labelKo: "유겸", labelEn: "Yugyeom",
    summaryKo: "남색 데님 셔츠", summaryEn: "Indigo denim shirt",
    desktop: { byteLength: 1229764, triangles: 92688, sha256: "80677c28807a410029ccbabbda3615fed3127443e0fdaf1280ac66d97eb6143f" },
    mobile: { byteLength: 696372, triangles: 50288, sha256: "d0db0877a52d7553e850e5bea0439ef35869c4e41ecd2ec7673f79ae7f27130f" },
  },
  haeri: {
    waistContact: 0.474, freeArmDegrees: 10,
    kind: "rigged-character", height: 1.58, labelKo: "해리", labelEn: "Haeri",
    summaryKo: "노란 니트와 초승달 핀", summaryEn: "Lemon sweater and crescent pin",
    desktop: { byteLength: 1230952, triangles: 91502, sha256: "b3ff1ff7028385a3ad0e8ff35f56d5ee90252db4c4b282bf5281607216dc02d8" },
    mobile: { byteLength: 682420, triangles: 49048, sha256: "e888de232ef85e6f9e04806225bef67d08fbb37826cc861ab4b37c1cbaf18f36" },
  },
  dohun: {
    thumbContact: [0.035, 0.395],
    waistContact: 0.587, freeArmDegrees: 8,
    kind: "rigged-character", height: 1.72, labelKo: "도훈", labelEn: "Dohun",
    summaryKo: "하늘색 조끼와 은빛 머리", summaryEn: "Blue vest and silver hair",
    desktop: { byteLength: 1212488, triangles: 91200, sha256: "33a98b4dfbeae47609dfd3b2b1e2b8bd97ba3b536d1d002e6b751661db37cc1b" },
    mobile: { byteLength: 637216, triangles: 48800, sha256: "6c70f6a42f274b9a8e916a0badb4c0d391114223684845a1e19b59994d1f7510" },
  },
  hyeonju: {
    waistContact: 0.398, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.68, labelKo: "현주", labelEn: "Hyeonju",
    summaryKo: "네이비 정장과 흰 폴라", summaryEn: "Navy suit and white turtleneck",
    desktop: { byteLength: 1065748, triangles: 89090, sha256: "7c4037eeb96cf948e9e5de2d4b5736bf19026764aad1d015aa77ed7a5313e1d8" },
    mobile: { byteLength: 596172, triangles: 46690, sha256: "7733fa49b90a249fc78b34e45e99f86b370df47c65cc24c6ff92b4a73293a63a" },
  },
  harim: {
    thumbContact: [0.155, 0.215],
    waistContact: 0.606, freeArmDegrees: 7,
    kind: "rigged-character", height: 1.76, labelKo: "하림", labelEn: "Harim",
    summaryKo: "아이보리 야구 점퍼", summaryEn: "Ivory varsity jacket",
    desktop: { byteLength: 1139196, triangles: 91200, sha256: "f451d9ee1bd0531bed4d79fa38dad9e5d120262437f3243aa80567029fb52b92" },
    mobile: { byteLength: 622192, triangles: 48800, sha256: "7a7ca3b53652847d19ad5190b0526ce16013a60162ff75539cc7965bd8a4360e" },
  },
  "chaeon-ink": {
    thumbContact: [0.155, 0.235],
    waistContact: 0.492, freeArmDegrees: 9,
    kind: "rigged-character", height: 1.64, labelKo: "채온", labelEn: "Chaeon",
    summaryKo: "라벤더 단발과 궁정 제복", summaryEn: "Lilac bob and palace uniform",
    desktop: { byteLength: 1135760, triangles: 91200, sha256: "9a4d3d23f2dcbf040536967385c1382399c26cb9f9fda9c609f3c0fc5430b012" },
    mobile: { byteLength: 608376, triangles: 48800, sha256: "3b4a3ff2455187ed13719eb299bc3ec7fe83048e4136e238737d3f225a7b9c44" },
  },
  "kyohan-ink": {
    thumbContact: [0.125, 0.215],
    waistContact: 0.454, freeArmDegrees: 7,
    kind: "rigged-character", height: 1.81, labelKo: "교한", labelEn: "Gyohan",
    summaryKo: "와인색 연미복과 브로치", summaryEn: "Burgundy tailcoat and brooch",
    desktop: { byteLength: 1159264, triangles: 91200, sha256: "3da0555a77496b97d97a98eb576bb4e92f133b5f66e556458d550e25de9eb521" },
    mobile: { byteLength: 638012, triangles: 48800, sha256: "a417eb89e6a47e7c3562d31d829e7566dfe7c971fca21aef9960d1c7192c59ba" },
  },
  hyeon: {
    thumbContact: [0.275, 0.335],
    waistContact: 0.485, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.86, labelKo: "현", labelEn: "Hyeon",
    summaryKo: "갈색 재킷과 청색 셔츠", summaryEn: "Brown jacket and blue shirt",
    desktop: { byteLength: 1131928, triangles: 91198, sha256: "f21a9e76dc4ce7eecd3a59f469ef5121b9595416c21a63295c5dfe43ae6278b2" },
    mobile: { byteLength: 615868, triangles: 48800, sha256: "997c1419943b2d934364906aac94c323b7d2e3d5319d9e443ee11978b1e10ab0" },
  },
  sian: {
    thumbContact: [0.275, 0.385],
    waistContact: 0.462, freeArmDegrees: 9,
    kind: "rigged-character", height: 1.66, labelKo: "시안", labelEn: "Sian",
    summaryKo: "청록색 재킷과 단발", summaryEn: "Teal jacket and bob",
    desktop: { byteLength: 1151944, triangles: 91200, sha256: "83dd0ef0b40fd550bb5ba202e825a7884ab9fd062f412659351a0ce70e435361" },
    mobile: { byteLength: 636300, triangles: 48800, sha256: "731b358705be640a28c8949ba67828008be33f576a5aa37d785cb799a90147ca" },
  },
  dahye: {
    waistContact: 0.547, freeArmDegrees: 21,
    kind: "rigged-character", height: 1.67, labelKo: "다혜", labelEn: "Dahye",
    summaryKo: "꽃 자수 저고리와 남색 치마", summaryEn: "Floral jeogori and navy skirt",
    desktop: { byteLength: 1176996, triangles: 91198, sha256: "4f77ba5130c35ec245e10f3a65eff9849742add2b4f788f26e65af36bee6b7e6" },
    mobile: { byteLength: 651020, triangles: 48798, sha256: "ccf5315d16bc22cefab3212be00de839821aadd94286a3e3b7636be3f417b821" },
  },
  taekyung: {
    thumbContact: [0.245, 0.275],
    waistContact: 0.421, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.85, labelKo: "태경", labelEn: "Taekyung",
    summaryKo: "금사 장식의 푸른 예복", summaryEn: "Blue formal coat with gold trim",
    desktop: { byteLength: 1368356, triangles: 95974, sha256: "eb5cb01c00a41a69d7e15d9b70384ddf9d5201be95fca53bfc36b02c88d81c67" },
    mobile: { byteLength: 774552, triangles: 53574, sha256: "ed85d49e20c72e216b0640e4d03ffa203d8eac0691d73aa48552365d41de8514" },
  },
  hwayun: {
    waistContact: 0.422, freeArmDegrees: 11,
    kind: "rigged-character", height: 1.705, labelKo: "화윤", labelEn: "Hwayun",
    summaryKo: "청록 블라우스와 롱부츠", summaryEn: "Teal blouse and tall boots",
    desktop: { byteLength: 1251972, triangles: 89610, sha256: "a8b9544fa17c225890df2bba317fbd91f2043edd6f7a4cff2c2069a9a53f358a" },
    mobile: { byteLength: 667856, triangles: 47094, sha256: "9354c7c03f565cf9b77cdb38531576b67ef8016fd521987e226d3b35a627c908" },
  },
  minjun: {
    thumbContact: [0.245, 0.275],
    waistContact: 0.443, freeArmDegrees: 6,
    kind: "rigged-character", height: 1.83, labelKo: "민준", labelEn: "Minjun",
    summaryKo: "버건디 조끼와 걷어 올린 소매", summaryEn: "Wine waistcoat and rolled sleeves",
    desktop: { byteLength: 1137724, triangles: 91198, sha256: "3ac5a9e2720dfcf250321523858388b38f027cb58a2c41fd5a8c3d4e9f6226a4" },
    mobile: { byteLength: 621304, triangles: 48800, sha256: "750ec030eb16e6cb93fccb0e490e8345e1c02cc4be7c6b6baec5a163040f6dd8" },
  },
  yeonhwa: {
    thumbContact: [0.275, 0.275],
    waistContact: 0.476, freeArmDegrees: 9,
    kind: "rigged-character", height: 1.615, labelKo: "연화", labelEn: "Yeonhwa",
    summaryKo: "은빛 웨이브와 자주색 블라우스", summaryEn: "Silver waves and plum blouse",
    desktop: { byteLength: 1236784, triangles: 88902, sha256: "750a803d0a11d40050816356d3193cb7b4861a0fcc1548ca10a7657152a2a200" },
    mobile: { byteLength: 655188, triangles: 46502, sha256: "b7f1a5f0f839ec4f3b895d2629ed0e3482c5ba22e5f8ba585e3fba9a65ca4c78" },
  },
  wonjae: {
    thumbContact: [0.375, 0.395],
    waistContact: 0.505, freeArmDegrees: 0,
    kind: "rigged-character", height: 1.765, labelKo: "원재", labelEn: "Wonjae",
    summaryKo: "회색 재킷과 밤색 폴라", summaryEn: "Charcoal jacket and chestnut turtleneck",
    desktop: { byteLength: 1327588, triangles: 86886, sha256: "8fd0bd28255bfb47cfe47ce37631b6000193dfda9f6b4874ff857493d4271be8" },
    mobile: { byteLength: 653180, triangles: 44486, sha256: "be79b410ef6850823c9745467045e81ffdd822f4265c89496c01e628f81a42f5" },
  },
  "comic-loft": {
    kind: "stage-prop", height: 2.85, labelKo: "새벽 작업실", labelEn: "Dawn art studio",
    summaryKo: "창가 책상과 원고", summaryEn: "Drawing desk at dawn",
    desktop: { byteLength: 1671536, triangles: 74206, sha256: "115b727b5203ef71b26cadf9737d4436085aa9edb824b3142c9aa91e579fee66" },
    mobile: { byteLength: 996120, triangles: 48176, sha256: "dcdf65ce47f397c0b5f02cbfa1d19b16b3eee2c56cf1303067b6399685ad4863" },
  },
  "persimmon-yard": {
    kind: "stage-prop", height: 3.6, labelKo: "감나무 한옥", labelEn: "Persimmon house",
    summaryKo: "기와지붕과 가을 마당", summaryEn: "Tiled roof and autumn garden",
    desktop: { byteLength: 1039852, triangles: 50524, sha256: "f56cf563caacb5c3058c61ab134e0ec20d45e711a7759a50e899265cd87cc833" },
    mobile: { byteLength: 531772, triangles: 29200, sha256: "1b61679324d20a1ea799a9f20b9ff1a96ccadd43cbc5f2a92793fba646688c49" },
  },
  "record-arcade": {
    kind: "stage-prop", height: 3.14, labelKo: "레코드 가게", labelEn: "Record store",
    summaryKo: "음반 진열대와 민트색 차양", summaryEn: "Vinyl display and mint canopy",
    desktop: { byteLength: 802584, triangles: 46260, sha256: "7469f813b6e3b324090d434dba8d450acbbeb51a3a14516cae9ef225f9a38b7f" },
    mobile: { byteLength: 449132, triangles: 29200, sha256: "c1fd9c998f249aab7b94d307f06b2d8c68703a8baab3c4d791e0b8c58d035ffa" },
  },
  "riverside-promenade": {
    kind: "stage-prop", height: 5.14, labelKo: "벚꽃 핀 한강", labelEn: "Han River in bloom",
    summaryKo: "벚나무와 벤치, 다리 너머 서울 야경", summaryEn: "Cherry trees, riverside bench and city skyline",
    desktop: { byteLength: 2451496, triangles: 99321, sha256: "3c53f53c2a58f8b1bf587e3a06c4d0bdb411080336b16b66b16d3ee995479a43" },
    mobile: { byteLength: 1495200, triangles: 59398, sha256: "f788293627e964e27cff242f3bfb0481c5a7c6e487b2d4cd9319389bd1b0cb3d" },
  },
  "starlit-pass": {
    kind: "stage-prop", height: 4.65, labelKo: "달빛 별궁", labelEn: "Moonlit palace",
    summaryKo: "별과 금빛 달이 걸린 문", summaryEn: "Gilded moon and stars",
    desktop: { byteLength: 1411604, triangles: 61000, sha256: "34ac087e7d37bf8204f3392afd6c264ab964e3b09945fa19ff4b75cf4d28ab43" },
    mobile: { byteLength: 686048, triangles: 29200, sha256: "4240c65915ab37e4888953473b1c2dbcad765ba8543fa84d79be7ec9e703e058" },
  },
  "tavern-wall": {
    kind: "stage-prop", height: 3.12, labelKo: "벽난로가 있는 여관", labelEn: "Hearthside inn",
    summaryKo: "장작불과 나무 선반", summaryEn: "Wood fire and timber shelves",
    desktop: { byteLength: 841612, triangles: 60998, sha256: "a6cd339a79867e05cca951b6d34f6c27c3af69d6e93f89f90ef84935ae133691" },
    mobile: { byteLength: 405772, triangles: 29192, sha256: "b47591e277b0c76c584e3a81cc7abd188ab0c80c7463a7d3aa87c4e3987d8c29" },
  },
  "gilded-balcony": {
    kind: "stage-prop", height: 4.1, labelKo: "등꽃 테라스", labelEn: "Wisteria terrace",
    summaryKo: "등꽃과 대리석 아치", summaryEn: "Wisteria and marble arches",
    desktop: { byteLength: 1265804, triangles: 60998, sha256: "492b8a47f70373374f9deca3f097f3f90e4b26ecc37ff7ea4c3fab9d81355bcb" },
    mobile: { byteLength: 632512, triangles: 33468, sha256: "a37bd17c61bd083068be999344910b5f2ca416ece60ab74f73d31a7eb899b73b" },
  },
  "station-rain": {
    kind: "stage-prop", height: 5.86, labelKo: "시골 간이역", labelEn: "Country station",
    summaryKo: "매표소와 초록색 지붕", summaryEn: "Ticket counter and green roof",
    desktop: { byteLength: 1034396, triangles: 61000, sha256: "e8fc5b0f5cdbca9e8b26cdad09392138530c70f8fedc49b48ff08df34ebfa591" },
    mobile: { byteLength: 509536, triangles: 29200, sha256: "a5ec833689e3a326c2a65cdc30dc7f902f1ef86351e64866eab9ad9616957b79" },
  },
  "spring-metro": {
    kind: "stage-prop", height: 2.56, labelKo: "퇴근길 지하철", labelEn: "Subway ride",
    summaryKo: "벚꽃이 보이는 전동차", summaryEn: "Train carriage with a spring view",
    desktop: { byteLength: 671308, triangles: 41664, sha256: "2c7290178e94afd7a797564a926b9f53c7cd738724eb9d8edcfc4c99b42e4135" },
    mobile: { byteLength: 385632, triangles: 26168, sha256: "f3e73622dbd3be3bf98f43d7eab79503f487d5ba1b7fa801b6d15faf42a5e97d" },
  },
  "roof-tower": {
    kind: "stage-prop", height: 3.04, labelKo: "파란 지붕 옥탑방", labelEn: "Blue rooftop flat",
    summaryKo: "낮은 창과 옥상 출입문", summaryEn: "Rooftop door and low window",
    desktop: { byteLength: 972608, triangles: 60990, sha256: "47d55e3f96d498058db3553d7c6dc1a0a2802a16bf2cad508d282f09a3162afc" },
    mobile: { byteLength: 468576, triangles: 29196, sha256: "9773e8af9d5b02d26589ec1ee381dd4a5a73dc7a19e87071db56fd5393c28ca3" },
  },
  "cloud-balcony": {
    kind: "stage-prop", height: 2.68, labelKo: "아침 창가", labelEn: "Morning window",
    summaryKo: "아침 햇살과 창가 화분", summaryEn: "Sunlight and a window garden",
    desktop: { byteLength: 1128456, triangles: 76516, sha256: "147894b892d1220a2ac7a782a7a41c2ec73bf99b70ba43d2934927e49e0adf14" },
    mobile: { byteLength: 682064, triangles: 51116, sha256: "1e18fbbaf27c6d4e68f4736aebeab5feefda0f00a7936e26b285e6d3bdc6d0b8" },
  },
  "medical-corridor": {
    kind: "stage-prop", height: 2.92, labelKo: "병원 복도", labelEn: "Hospital corridor",
    summaryKo: "병실 문과 복도 난간", summaryEn: "Ward doors and corridor rail",
    desktop: { byteLength: 858508, triangles: 61000, sha256: "3d13bd12d71a47c5f93f0d5704152e2a1bda84f8fdd9d01d44e3a702ac98e187" },
    mobile: { byteLength: 443164, triangles: 29200, sha256: "57de835f4aaf4e094449828ab16215687c51f9c5d2fc39d05d3333de195391fd" },
  },
  "evening-school": {
    kind: "stage-prop", height: 3.25, labelKo: "하굣길 교문", labelEn: "After-school gates",
    summaryKo: "벽돌 기둥과 철제 교문", summaryEn: "Brick pillars and school gate",
    desktop: { byteLength: 1308832, triangles: 61000, sha256: "c61396ca7c1a35cdad7f93fcca3caeda83571a61fafa03c4f3879f1d7fab95c0" },
    mobile: { byteLength: 767012, triangles: 43082, sha256: "9b9599e5206a46885a6a45251f7f13b5348137300fb58c2a4cb5a544dba24244" },
  },
  "night-walk": {
    kind: "stage-prop", height: 6.28, labelKo: "달밤 골목집", labelEn: "Moonlit alley house",
    summaryKo: "불빛이 새는 푸른 대문", summaryEn: "Blue gate and warm windows",
    desktop: { byteLength: 946104, triangles: 60994, sha256: "8c8e5b8c01692046e818e54ff8f5866e01cb9d6b4cb8d8a8876d87be011611bb" },
    mobile: { byteLength: 459732, triangles: 29200, sha256: "cc15d6160e4a866091c98cc23969e8f324b2b0f76c72ba3381d5013ba7cb90c6" },
  },
  "sunset-books": {
    kind: "stage-prop", height: 3.1, labelKo: "노을빛 책방", labelEn: "Sunset bookstore",
    summaryKo: "붉은 벽돌과 책방 쇼윈도", summaryEn: "Red brick and a book display",
    desktop: { byteLength: 947212, triangles: 61000, sha256: "50bfaf2e40738f09462472559baf867ef02bc4d1ad512a8623e073bd5a93b461" },
    mobile: { byteLength: 460616, triangles: 29200, sha256: "93353c646ba86d157cb30a60e9d6c188de1ae82d097c1ac068ce81cef2f6e632" },
  },
} as const;

export const WEBTOON_STAGE_FOLDER = "/assets/3d/webtoon-scenes";

/** 촬영 도구에서 같은 구도로 만든 장르 묶음 전용 확대본이다. */
export const stageLocationPreview = (id: string) => `${WEBTOON_STAGE_FOLDER}/previews/location-${id}.webp`;
export const stageBundlePreview = (id: string) => `${WEBTOON_STAGE_FOLDER}/previews/bundle-${id}.webp`;

/** 장면 도우미와 장르 묶음이 기기별로 같은 파일과 실측 높이를 쓴다. */
export function illustratedStageEntry(model: keyof typeof illustrated, profile: "desktop" | "mobile") {
  const spec = illustrated[model];
  const cast = spec.kind === "rigged-character";
  const height = `${Math.round(spec.height * 100)} cm`;
  return {
    ...spec[profile],
    id: `webtoon-${model}`,
    assetUrl: `${WEBTOON_STAGE_FOLDER}/${model}-${profile}.glb`,
    thumbnailUrl: `${WEBTOON_STAGE_FOLDER}/${model}.webp`,
    kind: spec.kind,
    labelKo: spec.labelKo, labelEn: spec.labelEn,
    summaryKo: spec.summaryKo, summaryEn: spec.summaryEn,
    badgeKo: cast ? `${height} · 65관절` : height,
    badgeEn: cast ? `${height} · 65 joints` : height,
    defaultHeightMeters: cast ? spec.height : null,
    ...(!cast ? { furnitureHeightMeters: spec.height } : {}),
    rightsLicenseTier: "paid-api-commercial" as const,
  };
}
