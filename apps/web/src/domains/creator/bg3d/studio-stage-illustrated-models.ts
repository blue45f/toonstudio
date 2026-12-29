import { ILLUSTRATED_STAGE_FILES } from "../contracts/studio-stage-licensed-models";

/**
 * 장면에 배치할 원본의 실제 크기와 기기별 무결성 정보.
 * waistContact는 두 해상도의 겉옷·손끝이 닿는 거리 중 큰 값을 위팔과 아래팔 길이의 합으로 나눈 값이다.
 * freeArmDegrees는 짝다리 자세로 손을 펴거나 쥘 때 옷을 스치지 않도록 반대쪽 위팔을 바깥으로 여는 각도다.
 * armClearance는 기본 서기 양팔, 대화와 지목의 빈팔을 여는 각도다.
 * lap은 앉은 자세에서 왼쪽, 오른쪽 순으로 위팔(X·Z)과 손목(X·Y·Z)을 따로 맞추는 각도다.
 * 두 기기에서 같은 관절을 쓰도록 각 의상과 손 표면을 실측해 더 큰 여유가 필요한 값을 쓴다.
 * crossedSleeves는 팔짱을 꼈을 때 손과 반대 소매 사이를 1~5mm로 맞춘 관절별 X·Z 회전(도)이다.
 * 아래팔의 길이 축(Y)은 비틀지 않고, 소매나 손과 옷이 겹칠 때만 위팔도 조정한다.
 * thumbContact는 브이 자세에서 약지 마디와 엄지 끝 사이를 손바닥 너비로 나눈 값이다(왼손, 오른손).
 * 손가락 두께가 달라 기본값으로 밀착하기 어려운 손만 두 해상도의 피부 사이 거리를 재서 보정한다.
 * 모델을 교체할 때는 두 원본에서 손 자세별 겹침을 다시 검수한 뒤에만 값을 지정한다.
 */
export const illustrated = {
  seoyun: {
    waistContact: 0.712, freeArmDegrees: 12,
    armClearance: { stand: [10.25, 6.75], dialogue: 10.5, point: 4.75, lap: [
      [1.7, 0.3, -14.9, 0.7, 3.9],
      [2.2, 4.05, -15.65, 5.1, -9.4],
    ] },
    crossedSleeves: { LeftForeArm: [2.44, 3.1], RightForeArm: [-3.07, -7.17] },
    kind: "rigged-character", height: 1.65, labelKo: "서윤", labelEn: "Seoyun",
    summaryKo: "산호색 카디건", summaryEn: "Coral cardigan",
    ...ILLUSTRATED_STAGE_FILES["seoyun"],
  },
  dojin: {
    waistContact: 0.670, freeArmDegrees: 7,
    armClearance: { stand: [4.25, 2.25], dialogue: 4.25, point: 0, lap: [
      [1.65, -2.5, -13.95, 8.1, 8.35],
      [2.55, 2.4, -16, -2.4, 4.85],
    ] },
    crossedSleeves: { LeftForeArm: [0.1, 1.79], RightForeArm: [-3.84, -4.09] },
    kind: "rigged-character", height: 1.75, labelKo: "도진", labelEn: "Dojin",
    summaryKo: "딥 그린 재킷", summaryEn: "Forest jacket",
    ...ILLUSTRATED_STAGE_FILES["dojin"],
  },
  station: {
    kind: "stage-prop", height: 2.7, labelKo: "노을 정류장", labelEn: "Sunset bus stop",
    summaryKo: "벤치와 지붕", summaryEn: "Sheltered bench",
    ...ILLUSTRATED_STAGE_FILES["station"],
  },
  mint: {
    kind: "stage-prop", height: 1.8, labelKo: "달빛 자판기", labelEn: "Moonlit vending machine",
    summaryKo: "민트색 음료 자판기", summaryEn: "Mint drinks machine",
    ...ILLUSTRATED_STAGE_FILES["mint"],
  },
  garden: {
    kind: "stage-prop", height: 2.2, labelKo: "장미 가판대", labelEn: "Rose stall",
    summaryKo: "줄무늬 차양과 장미", summaryEn: "Striped awning and roses",
    ...ILLUSTRATED_STAGE_FILES["garden"],
  },
  miryeo: {
    waistContact: 0.546, freeArmDegrees: 6,
    armClearance: { stand: [6.75, 4.25], dialogue: 5.25, point: 1.75, lap: [
      [1.35, 4.8, -10.25, -4.45, -1.6],
      [-0.7, -0.75, 3.25, -4.95, 5.8],
    ] },
    crossedSleeves: { LeftForeArm: [-0.51, 2.32], RightForeArm: [-2.19, -3.17] },
    kind: "rigged-character", height: 1.69, labelKo: "미려", labelEn: "Miryeo",
    summaryKo: "비취색 승마복과 금빛 자수", summaryEn: "Jade riding outfit",
    ...ILLUSTRATED_STAGE_FILES["miryeo"],
  },
  hajun: {
    waistContact: 0.516, freeArmDegrees: 5,
    armClearance: { stand: [6.25, 4.75], dialogue: 5.25, point: 1, lap: [
      [3.8, 0.2, -19.28, 3.05, 9.98],
      [3.57, 1.75, -15.91, 5.35, -10.2],
    ] },
    crossedSleeves: { LeftForeArm: [0.33, 0], RightForeArm: [-3.25, -4.58] },
    kind: "rigged-character", height: 1.84, labelKo: "하준", labelEn: "Hajun",
    summaryKo: "은발과 남색 제복", summaryEn: "Navy court uniform",
    ...ILLUSTRATED_STAGE_FILES["hajun"],
  },
  patisserie: {
    kind: "stage-prop", height: 3.2, labelKo: "달빛 제과점", labelEn: "Moonlight bakery",
    summaryKo: "유리 진열창과 작은 테라스", summaryEn: "Pastry shop and terrace",
    ...ILLUSTRATED_STAGE_FILES["patisserie"],
  },
  camellia: {
    kind: "stage-prop", height: 3.45, labelKo: "동백 한옥 대문", labelEn: "Camellia gate",
    summaryKo: "기와지붕과 돌담", summaryEn: "Tiled roof and stone walls",
    ...ILLUSTRATED_STAGE_FILES["camellia"],
  },
  orangerie: {
    kind: "stage-prop", height: 4.1, labelKo: "장미 온실 회랑", labelEn: "Rose gallery",
    summaryKo: "아치형 유리창과 장미 덩굴", summaryEn: "Glass arches and roses",
    ...ILLUSTRATED_STAGE_FILES["orangerie"],
  },
  eunha: {
    waistContact: 0.601, freeArmDegrees: 8,
    armClearance: { stand: [7.25, 5.75], dialogue: 6.75, point: 0, lap: [
      [2.1, 2.2, -6.6, 7.1, 1.6],
      [-0.95, -1.9, -5.6, -2.25, -5.15],
    ] },
    crossedSleeves: { LeftForeArm: [0.74, 1.42], RightForeArm: [-1.66, -4.87] },
    kind: "rigged-character", height: 1.72, labelKo: "은하", labelEn: "Eunha",
    summaryKo: "구름 웨이브와 아이보리 재킷", summaryEn: "Curly bob and ivory blazer",
    ...ILLUSTRATED_STAGE_FILES["eunha"],
  },
  coffeehouse: {
    kind: "stage-prop", height: 2.81, labelKo: "창가의 카페", labelEn: "Window café",
    summaryKo: "세이지색 카운터와 나무 선반", summaryEn: "Sage counter and oak shelves",
    ...ILLUSTRATED_STAGE_FILES["coffeehouse"],
  },
  nightmart: {
    kind: "stage-prop", height: 2.35, labelKo: "심야 마트", labelEn: "Late-night market",
    summaryKo: "음료·간식 냉장 진열대", summaryEn: "Drinks and snacks",
    ...ILLUSTRATED_STAGE_FILES["nightmart"],
  },
  archive: {
    kind: "stage-prop", height: 3.65, labelKo: "달빛 서가", labelEn: "Moonlight library",
    summaryKo: "아치형 창가와 월넛 서가", summaryEn: "Arched window and walnut shelves",
    ...ILLUSTRATED_STAGE_FILES["archive"],
  },
  atelier: {
    kind: "stage-prop", height: 2.52, labelKo: "작가의 작업실", labelEn: "Artist’s studio",
    summaryKo: "그림 도구와 넓은 작업 책상", summaryEn: "Drawing tools and desk",
    ...ILLUSTRATED_STAGE_FILES["atelier"],
  },
  rooftop: {
    kind: "stage-prop", height: 3.18, labelKo: "바람 부는 옥상", labelEn: "Breezy rooftop",
    summaryKo: "계단실과 민트색 난간", summaryEn: "Stairwell and railings",
    ...ILLUSTRATED_STAGE_FILES["rooftop"],
  },
  "linden-stool": {
    kind: "stage-prop", height: 0.46, labelKo: "청자빛 스툴", labelEn: "Sage stool",
    summaryKo: "금빛 테두리와 둥근 방석", summaryEn: "Round velvet seat with gold piping",
    ...ILLUSTRATED_STAGE_FILES["linden-stool"],
  },
  "linden-tea": {
    kind: "stage-prop", height: 0.79, labelKo: "딸기 케이크 찻상", labelEn: "Tea for two",
    summaryKo: "마주 놓인 찻잔과 딸기 케이크", summaryEn: "Tea and strawberry cake",
    ...ILLUSTRATED_STAGE_FILES["linden-tea"],
  },
  taeoh: {
    thumbContact: [0.132, 0.132],
    waistContact: 0.608, freeArmDegrees: 6,
    armClearance: { stand: [7.25, 5.25], dialogue: 5.5, point: 1.25, lap: [
      [3.05, 0.6, -16.48, -1.1, 6.95],
      [3.2, -3.8, -16, 8.25, -8.6],
    ] },
    crossedSleeves: { LeftForeArm: [-0.31, -0.55], RightForeArm: [-3.35, -3.39] },
    kind: "rigged-character", height: 1.83, labelKo: "태오", labelEn: "Taeoh",
    summaryKo: "밤색 정장과 하늘색 셔츠", summaryEn: "Coffee suit and blue shirt",
    ...ILLUSTRATED_STAGE_FILES["taeoh"],
  },
  seoha: {
    thumbContact: [0.275, 0.385],
    waistContact: 0.584, freeArmDegrees: 13,
    armClearance: { stand: [9, 12.5], dialogue: 8.25, point: 3, lap: [
      [0, 0, 0, 0, 0],
      [2.55, 1.75, -3.8, -1.55, 0.55],
    ] },
    crossedSleeves: { LeftForeArm: [2.68, -1.78], RightForeArm: [-4.14, 0.63] },
    kind: "rigged-character", height: 1.62, labelKo: "서하", labelEn: "Seoha",
    summaryKo: "민트색 앞치마와 올림머리", summaryEn: "Mint apron and updo",
    ...ILLUSTRATED_STAGE_FILES["seoha"],
  },
  yugyeom: {
    thumbContact: [0.275, 0.275],
    waistContact: 0.541, freeArmDegrees: 4,
    armClearance: { stand: [1.25, 3], dialogue: 0.5, point: 0 },
    crossedSleeves: { LeftForeArm: [-0.03, -0.42], RightForeArm: [-0.76, -6.86] },
    kind: "rigged-character", height: 1.78, labelKo: "유겸", labelEn: "Yugyeom",
    summaryKo: "남색 데님 셔츠", summaryEn: "Indigo denim shirt",
    ...ILLUSTRATED_STAGE_FILES["yugyeom"],
  },
  haeri: {
    waistContact: 0.474, freeArmDegrees: 10,
    armClearance: { stand: [7.5, 9], dialogue: 7.5, point: 6.75, lap: [
      [4.4, 0, -4.2, 5.65, -5.9],
      [5.63, 2.01, -6.25, -3.65, 1.87],
    ] },
    crossedSleeves: { LeftForeArm: [-9.63, -1.68], RightForeArm: [-3.07, -0.6], LeftArm: [2.12, -1.68], RightArm: [-0.31, 2.62] },
    kind: "rigged-character", height: 1.58, labelKo: "해리", labelEn: "Haeri",
    summaryKo: "노란 니트와 초승달 핀", summaryEn: "Lemon sweater and crescent pin",
    ...ILLUSTRATED_STAGE_FILES["haeri"],
  },
  dohun: {
    thumbContact: [0.035, 0.395],
    waistContact: 0.587, freeArmDegrees: 8,
    armClearance: { stand: [5.5, 5.5], dialogue: 5, point: 0.5, lap: [
      [0.65, -1.35, -0.45, 2.85, -1.3],
      [0, 0, 0, 0, 0],
    ] },
    crossedSleeves: { LeftForeArm: [-0.08, -0.04], RightForeArm: [-3.43, 1.76] },
    kind: "rigged-character", height: 1.72, labelKo: "도훈", labelEn: "Dohun",
    summaryKo: "하늘색 조끼와 은빛 머리", summaryEn: "Blue vest and silver hair",
    ...ILLUSTRATED_STAGE_FILES["dohun"],
  },
  hyeonju: {
    waistContact: 0.398, freeArmDegrees: 6,
    armClearance: { stand: [3.75, 3.75], dialogue: 3.25, point: 0, lap: [
      [0, 0, 0, 0, 0],
      [1.45, -0.8, -0.15, -4.55, 6.35],
    ] },
    crossedSleeves: { LeftForeArm: [-9.48, -8.06], RightForeArm: [5.97, 0.8], LeftArm: [3.18, -2.91], RightArm: [1.12, 3.69] },
    kind: "rigged-character", height: 1.68, labelKo: "현주", labelEn: "Hyeonju",
    summaryKo: "네이비 정장과 흰 폴라", summaryEn: "Navy suit and white turtleneck",
    ...ILLUSTRATED_STAGE_FILES["hyeonju"],
  },
  harim: {
    thumbContact: [0.155, 0.215],
    waistContact: 0.606, freeArmDegrees: 7,
    armClearance: { stand: [4.5, 4.25], dialogue: 4.75, point: 1.75, lap: [
      [1.5, -2.6, -1.45, 3.55, 0.9],
      [1.35, 1.55, -0.35, -5.8, 2.25],
    ] },
    crossedSleeves: { LeftForeArm: [5.55, -4.43], RightForeArm: [7.23, 0.45] },
    kind: "rigged-character", height: 1.76, labelKo: "하림", labelEn: "Harim",
    summaryKo: "아이보리 야구 점퍼", summaryEn: "Ivory varsity jacket",
    ...ILLUSTRATED_STAGE_FILES["harim"],
  },
  "chaeon-ink": {
    thumbContact: [0.155, 0.235],
    waistContact: 0.492, freeArmDegrees: 9,
    armClearance: { stand: [9, 10.25], dialogue: 9.25, point: 5.75, lap: [
      [1.65, -4.75, -4.2, 5, 3.25],
      [0, 0, 0, 0, 0],
    ] },
    crossedSleeves: { LeftForeArm: [-3.33, -0.28], RightForeArm: [-2.45, -1.34], LeftArm: [0.7, -0.57], RightArm: [-2.35, 0.1] },
    kind: "rigged-character", height: 1.64, labelKo: "채온", labelEn: "Chaeon",
    summaryKo: "라벤더 단발과 궁정 제복", summaryEn: "Lilac bob and palace uniform",
    ...ILLUSTRATED_STAGE_FILES["chaeon-ink"],
  },
  "kyohan-ink": {
    thumbContact: [0.125, 0.215],
    waistContact: 0.454, freeArmDegrees: 7,
    armClearance: { stand: [4.25, 5.25], dialogue: 4, point: 0, lap: [
      [0.05, -3.2, -0.1, 5.25, 5.05],
      [1.05, 3.35, -0.85, -6, -2.65],
    ] },
    crossedSleeves: { LeftForeArm: [8.82, -5.07], RightForeArm: [2.21, -0.54], LeftArm: [4.79, -1.76], RightArm: [2.61, 4.06] },
    kind: "rigged-character", height: 1.81, labelKo: "교한", labelEn: "Gyohan",
    summaryKo: "와인색 연미복과 브로치", summaryEn: "Burgundy tailcoat and brooch",
    ...ILLUSTRATED_STAGE_FILES["kyohan-ink"],
  },
  hyeon: {
    thumbContact: [0.275, 0.335],
    waistContact: 0.485, freeArmDegrees: 6,
    armClearance: { stand: [4.25, 4.5], dialogue: 3.25, point: 0, lap: [
      [0.85, -3.37, -0.89, 6.45, 4.55],
      [1.25, 1.9, -1.7, -4.6, -0.4],
    ] },
    crossedSleeves: { LeftForeArm: [1.41, -0.62], RightForeArm: [-2.95, 6.64] },
    kind: "rigged-character", height: 1.86, labelKo: "현", labelEn: "Hyeon",
    summaryKo: "갈색 재킷과 청색 셔츠", summaryEn: "Brown jacket and blue shirt",
    ...ILLUSTRATED_STAGE_FILES["hyeon"],
  },
  sian: {
    thumbContact: [0.275, 0.385],
    waistContact: 0.462, freeArmDegrees: 9,
    armClearance: { stand: [6.5, 7.5], dialogue: 6, point: 2.5, lap: [
      [0.9, -4.75, -2.4, 6.95, 4.85],
      [1.25, 4.8, -2.3, -5.2, -2.1],
    ] },
    crossedSleeves: { LeftForeArm: [-7.76, -9.12], RightForeArm: [7.6, -3.2], LeftArm: [5.95, -2.34], RightArm: [1.86, 5.66] },
    kind: "rigged-character", height: 1.66, labelKo: "시안", labelEn: "Sian",
    summaryKo: "청록색 재킷과 단발", summaryEn: "Teal jacket and bob",
    ...ILLUSTRATED_STAGE_FILES["sian"],
  },
  dahye: {
    waistContact: 0.547, freeArmDegrees: 21,
    armClearance: { stand: [20.25, 21.25], dialogue: 20.5, point: 15.5, lap: [
      [5.66, -3.15, -10.52, 0.67, -6],
      [9.9, 1.2, -13.41, -9, 8],
    ] },
    crossedSleeves: { LeftForeArm: [0.25, -7.53], RightForeArm: [3.57, 3.03], LeftArm: [2.75, -0.28], RightArm: [-1.36, 2.24] },
    kind: "rigged-character", height: 1.67, labelKo: "다혜", labelEn: "Dahye",
    summaryKo: "꽃 자수 저고리와 남색 치마", summaryEn: "Floral jeogori and navy skirt",
    ...ILLUSTRATED_STAGE_FILES["dahye"],
  },
  taekyung: {
    thumbContact: [0.245, 0.275],
    waistContact: 0.421, freeArmDegrees: 6,
    armClearance: { stand: [5, 6], dialogue: 4.5, point: 0 },
    crossedSleeves: { LeftForeArm: [-2.99, -9.65], RightForeArm: [0.66, -1.02], LeftArm: [1.08, -4.44], RightArm: [0.24, 4.25] },
    kind: "rigged-character", height: 1.85, labelKo: "태경", labelEn: "Taekyung",
    summaryKo: "금사 장식의 푸른 예복", summaryEn: "Blue formal coat with gold trim",
    ...ILLUSTRATED_STAGE_FILES["taekyung"],
  },
  hwayun: {
    waistContact: 0.422, freeArmDegrees: 11,
    armClearance: { stand: [7.75, 8.5], dialogue: 7.25, point: 5.5 },
    crossedSleeves: { LeftForeArm: [-5.91, 3.66], RightForeArm: [-3.24, 6.38], LeftArm: [4.45, -2.28], RightArm: [-2.77, 1.77] },
    kind: "rigged-character", height: 1.705, labelKo: "화윤", labelEn: "Hwayun",
    summaryKo: "청록 블라우스와 롱부츠", summaryEn: "Teal blouse and tall boots",
    ...ILLUSTRATED_STAGE_FILES["hwayun"],
  },
  minjun: {
    thumbContact: [0.245, 0.275],
    waistContact: 0.443, freeArmDegrees: 6,
    armClearance: { stand: [4.5, 5.25], dialogue: 3.5, point: 0, lap: [
      [0.95, -3.2, -1.35, 3.75, 3.25],
      [2.4, 3, -2.85, -6, 3.05],
    ] },
    crossedSleeves: { LeftForeArm: [1.81, 0.29], RightForeArm: [-1.42, 3.41] },
    kind: "rigged-character", height: 1.83, labelKo: "민준", labelEn: "Minjun",
    summaryKo: "버건디 조끼와 걷어 올린 소매", summaryEn: "Wine waistcoat and rolled sleeves",
    ...ILLUSTRATED_STAGE_FILES["minjun"],
  },
  yeonhwa: {
    thumbContact: [0.275, 0.275],
    waistContact: 0.476, freeArmDegrees: 9,
    armClearance: { stand: [5.5, 8], dialogue: 5.5, point: 2.5 },
    crossedSleeves: { LeftForeArm: [-2.04, -1.71], RightForeArm: [-2.77, -0.28] },
    kind: "rigged-character", height: 1.615, labelKo: "연화", labelEn: "Yeonhwa",
    summaryKo: "은빛 웨이브와 자주색 블라우스", summaryEn: "Silver waves and plum blouse",
    ...ILLUSTRATED_STAGE_FILES["yeonhwa"],
  },
  wonjae: {
    thumbContact: [0.375, 0.395],
    waistContact: 0.505, freeArmDegrees: 0,
    armClearance: { stand: [0.5, 0], dialogue: 0.5, point: 0, lap: [
      [0, 0, 0, 0, 0],
      [-0.5, 0, 0, 0, 0],
    ] },
    crossedSleeves: { LeftForeArm: [2.43, 2.34], RightForeArm: [-6.6, -0.91], LeftArm: [-0.32, 0.34], RightArm: [-0.94, -0.56] },
    kind: "rigged-character", height: 1.765, labelKo: "원재", labelEn: "Wonjae",
    summaryKo: "회색 재킷과 밤색 폴라", summaryEn: "Charcoal jacket and chestnut turtleneck",
    ...ILLUSTRATED_STAGE_FILES["wonjae"],
  },
  "comic-loft": {
    kind: "stage-prop", height: 2.85, labelKo: "새벽 작업실", labelEn: "Dawn art studio",
    summaryKo: "창가 책상과 원고", summaryEn: "Drawing desk at dawn",
    ...ILLUSTRATED_STAGE_FILES["comic-loft"],
  },
  "persimmon-yard": {
    kind: "stage-prop", height: 3.6, labelKo: "감나무 한옥", labelEn: "Persimmon house",
    summaryKo: "기와지붕과 가을 마당", summaryEn: "Tiled roof and autumn garden",
    ...ILLUSTRATED_STAGE_FILES["persimmon-yard"],
  },
  "record-arcade": {
    kind: "stage-prop", height: 3.14, labelKo: "레코드 가게", labelEn: "Record store",
    summaryKo: "음반 진열대와 민트색 차양", summaryEn: "Vinyl display and mint canopy",
    ...ILLUSTRATED_STAGE_FILES["record-arcade"],
  },
  "riverside-promenade": {
    kind: "stage-prop", height: 5.14, labelKo: "벚꽃 핀 한강", labelEn: "Han River in bloom",
    summaryKo: "벚나무와 벤치, 다리 너머 서울 야경", summaryEn: "Cherry trees, riverside bench and city skyline",
    ...ILLUSTRATED_STAGE_FILES["riverside-promenade"],
  },
  "starlit-pass": {
    kind: "stage-prop", height: 4.65, labelKo: "달빛 별궁", labelEn: "Moonlit palace",
    summaryKo: "별과 금빛 달이 걸린 문", summaryEn: "Gilded moon and stars",
    ...ILLUSTRATED_STAGE_FILES["starlit-pass"],
  },
  "tavern-wall": {
    kind: "stage-prop", height: 3.12, labelKo: "벽난로가 있는 여관", labelEn: "Hearthside inn",
    summaryKo: "장작불과 나무 선반", summaryEn: "Wood fire and timber shelves",
    ...ILLUSTRATED_STAGE_FILES["tavern-wall"],
  },
  "gilded-balcony": {
    kind: "stage-prop", height: 4.1, labelKo: "등꽃 테라스", labelEn: "Wisteria terrace",
    summaryKo: "등꽃과 대리석 아치", summaryEn: "Wisteria and marble arches",
    ...ILLUSTRATED_STAGE_FILES["gilded-balcony"],
  },
  "station-rain": {
    kind: "stage-prop", height: 5.86, labelKo: "시골 간이역", labelEn: "Country station",
    summaryKo: "매표소와 초록색 지붕", summaryEn: "Ticket counter and green roof",
    ...ILLUSTRATED_STAGE_FILES["station-rain"],
  },
  "spring-metro": {
    kind: "stage-prop", height: 2.56, labelKo: "퇴근길 지하철", labelEn: "Subway ride",
    summaryKo: "벚꽃이 보이는 전동차", summaryEn: "Train carriage with a spring view",
    ...ILLUSTRATED_STAGE_FILES["spring-metro"],
  },
  "roof-tower": {
    kind: "stage-prop", height: 3.04, labelKo: "파란 지붕 옥탑방", labelEn: "Blue rooftop flat",
    summaryKo: "낮은 창과 옥상 출입문", summaryEn: "Rooftop door and low window",
    ...ILLUSTRATED_STAGE_FILES["roof-tower"],
  },
  "cloud-balcony": {
    kind: "stage-prop", height: 2.68, labelKo: "아침 창가", labelEn: "Morning window",
    summaryKo: "아침 햇살과 창가 화분", summaryEn: "Sunlight and a window garden",
    ...ILLUSTRATED_STAGE_FILES["cloud-balcony"],
  },
  "medical-corridor": {
    kind: "stage-prop", height: 2.92, labelKo: "병원 복도", labelEn: "Hospital corridor",
    summaryKo: "병실 문과 복도 난간", summaryEn: "Ward doors and corridor rail",
    ...ILLUSTRATED_STAGE_FILES["medical-corridor"],
  },
  "evening-school": {
    kind: "stage-prop", height: 3.25, labelKo: "하굣길 교문", labelEn: "After-school gates",
    summaryKo: "벽돌 기둥과 철제 교문", summaryEn: "Brick pillars and school gate",
    ...ILLUSTRATED_STAGE_FILES["evening-school"],
  },
  "night-walk": {
    kind: "stage-prop", height: 6.28, labelKo: "달밤 골목집", labelEn: "Moonlit alley house",
    summaryKo: "불빛이 새는 푸른 대문", summaryEn: "Blue gate and warm windows",
    ...ILLUSTRATED_STAGE_FILES["night-walk"],
  },
  "sunset-books": {
    kind: "stage-prop", height: 3.1, labelKo: "노을빛 책방", labelEn: "Sunset bookstore",
    summaryKo: "붉은 벽돌과 책방 쇼윈도", summaryEn: "Red brick and a book display",
    ...ILLUSTRATED_STAGE_FILES["sunset-books"],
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
