/** 배경 편집기의 포즈와 소품 원본. 표시 이름을 바꿔도 모델 ID, 저장 파일명, 배포 경로는 유지한다. */
export type StudioBg3dEssentialAssetCategory =
  | "pose-3d"
  | "essential-prop-3d"
  | "refined-v8-prop-3d"
  | "kitbash-v9-prop-3d"
  | "kitbash-v10-prop-3d"
  | "kitbash-v11-prop-3d"
  | "blender-hero-v12-prop-3d"
  | "blender-modeler-kit-v13-prop-3d"
  | "blender-precision-bg-v14-prop-3d"
  | "blender-artisan-v15-prop-3d"
  | "blender-lumiere-v16-prop-3d"
  | "meshy-hero-v1-prop-3d"
  | "original-scene-prop-3d"
  | "original-hand-wear-prop-3d";

export interface StudioBg3dEssentialCategoryMeta {
  readonly id: StudioBg3dEssentialAssetCategory;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
}

export const STUDIO_BG3D_ESSENTIAL_ASSET_CATEGORIES: readonly StudioBg3dEssentialCategoryMeta[] =
  Object.freeze([
    {
      id: "pose-3d",
      labelKo: "인체 포즈 마네킹",
      labelEn: "3D Pose Mannequins",
      descriptionKo: "웹툰 구도·투시 데생 확인용 8종 인체 포즈 마네킹 (3면도 SVG 동반)",
    },
    {
      id: "essential-prop-3d",
      labelKo: "건축 기본 소품",
      labelEn: "Architectural Basics",
      descriptionKo: "책상, 의자, 벤치, 책장, 가로등, 창문벽, 문틀, 계단 8종 경량 배경 모듈",
    },
    {
      id: "refined-v8-prop-3d",
      labelKo: "정밀 소품",
      labelEn: "Detailed Props",
      descriptionKo: "칠판, 신호등, 우체통, 소파, 버블티, 여우가면, 로봇펫 등 11종 디테일 소품",
    },
    {
      id: "kitbash-v9-prop-3d",
      labelKo: "상점·거리·조형물",
      labelEn: "Storefronts, Streets & Sculptures",
      descriptionKo: "편의점 파사드·전신주 변압기·옥상 공조기·카페 어닝 부스·각성 포털·캐릭터 조형 흉상 6종",
    },
    {
      id: "kitbash-v10-prop-3d",
      labelKo: "생활 공간·설비",
      labelEn: "Interiors & Fixtures",
      descriptionKo: "골목 2단 실외기·지하철 개찰구·듀얼모니터 데스크, 분리수거함, 교실 칠판사물함·한옥 장독대·병원 대기석·판타지 서가 8종",
    },
    {
      id: "kitbash-v11-prop-3d",
      labelKo: "천장·벽면 소품",
      labelEn: "Ceiling & Wall Fixtures",
      descriptionKo: "천장 공조·레일 조명·1500mm 블라인드·돌출 간판·교실 방송 스피커와 프로젝터·한옥 처마 6종",
    },
    {
      id: "blender-hero-v12-prop-3d",
      labelKo: "흉상·카페·판타지",
      labelEn: "Busts, Cafes & Fantasy",
      descriptionKo: "웹툰 두상 흉상·판타지 각성 룬 대검 제단·모던 에스프레소 카페 바·헌터 홀로 게이트 터미널 4종",
    },
    {
      id: "blender-modeler-kit-v13-prop-3d",
      labelKo: "조형·건축 모듈",
      labelEn: "Sculpting & Architecture",
      descriptionKo: "웹툰 조형 두상 베이스·모듈러 석조 아치 창문·나선 계단 코어·거리 벤치 및 가로등 세트 8종",
    },
    {
      id: "blender-precision-bg-v14-prop-3d",
      labelKo: "건물·복도·승강장",
      labelEn: "Buildings, Hallways & Platforms",
      descriptionKo: "베이커리 카페 파사드·고등학교 창측 복도·로판 볼트 열주 회랑·오피스텔 복층 코너·지하철 승강장 스크린도어·옥상 계단실 난간 6종",
    },
    {
      id: "blender-artisan-v15-prop-3d",
      labelKo: "인물·작업실·무대",
      labelEn: "Characters, Studios & Stages",
      descriptionKo: "스타일라이즈 주인공 흉상·천상 먹빛 아스트롤라베·로열 온실 돔 가제보·작업 책상, 티파티, 마도서, 마이크 8종",
    },
    {
      id: "blender-lumiere-v16-prop-3d",
      labelKo: "궁전·도서관·정자",
      labelEn: "Palaces, Libraries & Pavilions",
      descriptionKo: "귀족 티아라 흉상·분산 크리스탈 제단·나선 대도서관 로툰다·파리 파티세리 카트·천체 오러리·달빛 한옥 연꽃 정자 6종",
    },
    {
      id: "meshy-hero-v1-prop-3d",
      labelKo: "작가 책상·학생 가방",
      labelEn: "Artist Desk & Student Backpack",
      descriptionKo: "펜 태블릿이 있는 웹툰 작가 책상과 학생 백팩 2종",
    },
    {
      id: "original-scene-prop-3d",
      labelKo: "배경·가구·탈것",
      labelEn: "Scenery, Furniture & Vehicles",
      descriptionKo: "칠판, 원형테이블, 자판기, 포장마차, 벽난로, 호버바이크, 비행선 등 33종 배경 배치용 소품",
    },
    {
      id: "original-hand-wear-prop-3d",
      labelKo: "일상·착용·무기",
      labelEn: "Everyday Items, Wearables & Weapons",
      descriptionKo: "스마트폰, 머그컵, 아틀리에 모자/가방/카메라·사이버 카타나·마법 지팡이 등 35종 소품",
    },
  ]);

export interface StudioBg3dEssentialAssetEntry {
  readonly id: string;
  readonly category: StudioBg3dEssentialAssetCategory;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly glbUrl: string;
  readonly previewUrl: string | null;
  /** 3D 포즈 마네킹 전용 3면도(정면·측면·후면) 데생 가이드 SVG 경로. */
  readonly turnaround2dUrl: string | null;
  readonly fileName: string;
  readonly license: "CC0-1.0";
  readonly classification?: "prop";
  readonly mount?: "floor";
  readonly tags: readonly string[];
}

type RawAssetRow = readonly [slug: string, labelKo: string, labelEn: string];
type OriginalPropRow = readonly [...RawAssetRow, mount?: "floor", keywords?: readonly string[]];

const RAW_POSE_ROWS: readonly RawAssetRow[] = [
  ["neutral", "기본 서기 마네킹", "Neutral Standing Pose"],
  ["weight-shift", "한쪽 체중 싣기 마네킹", "Weight Shift Pose"],
  ["walking", "걷기 키 포즈 마네킹", "Walking Key Pose"],
  ["running", "달리기 키 포즈 마네킹", "Running Key Pose"],
  ["seated", "앉기 참고 마네킹", "Seated Study Pose"],
  ["reaching", "위로 팔 뻗기 마네킹", "Overhead Reach Pose"],
  ["crouching", "웅크리기 참고 마네킹", "Crouching Study Pose"],
  ["arm-extension", "옆으로 팔 뻗기 마네킹", "Side Arm Extension Pose"],
];

const RAW_ESSENTIAL_PROP_ROWS: readonly RawAssetRow[] = [
  ["desk", "작업 책상", "Work Desk"],
  ["chair", "등받이 의자", "Slatted Chair"],
  ["bench", "공원 벤치", "Park Bench"],
  ["bookshelf", "모듈 책장", "Modular Bookshelf"],
  ["streetlamp", "거리 가로등", "Street Lamp"],
  ["window-wall", "창문이 있는 벽 모듈", "Window Wall Module"],
  ["doorway", "출입문 틀", "Doorway Frame"],
  ["stairs", "6단 계단 모듈", "Six-Step Staircase"],
];

const RAW_REFINED_V8_ROWS: readonly RawAssetRow[] = [
  ["blackboard", "교실 칠판", "Classroom Blackboard"],
  ["desk", "교실·서재 책상", "Study Desk"],
  ["chair", "원목 의자", "Wooden Chair"],
  ["sofa", "라운지 소파", "Lounge Sofa"],
  ["hanging_sign", "상점 돌출 간판", "Hanging Shop Sign"],
  ["traffic_light", "보행자 신호등", "Traffic Light"],
  ["mailbox", "거리 우체통", "Street Mailbox"],
  ["bubble_tea", "버블티 컵", "Bubble Tea Cup"],
  ["ice_cream_cone", "아이스크림 콘", "Ice Cream Cone"],
  ["fox_mask", "축제 여우 가면", "Festival Fox Mask"],
  ["robot_pet", "반려 로봇", "Companion Robot Pet"],
];

const RAW_KITBASH_V9_ROWS: readonly RawAssetRow[] = [
  ["convenience_storefront_v9", "편의점·상가 파사드 모듈", "Convenience Storefront Facade"],
  ["urban_utility_pole_cluster_v9", "도심 전신주, 변압기, 가로등", "Urban Utility Pole Cluster"],
  ["rooftop_hvac_watertank_rig_v9", "옥상 공조기, 물탱크, 배관 설비", "Rooftop HVAC & Water Tank Rig"],
  ["cafe_terrace_kiosk_set_v9", "오픈 카페 어닝 부스·테라스", "Open Cafe Terrace Kiosk"],
  ["arcane_portal_sanctum_v9", "각성 룬 관문·성소 제단", "Arcane Portal Sanctum"],
  ["stylized_hero_mannequin_bust_v9", "8등신 캐릭터 조형 마네킹 흉상", "Stylized Hero Mannequin Bust"],
];

const RAW_KITBASH_V10_ROWS: readonly RawAssetRow[] = [
  ["alley_ac_meter_pipe_wall_v10", "골목 2단 실외기·가스배관 세트", "Alley Dual AC & Gas Meter Rig"],
  ["subway_turnstile_gate_set_v10", "지하철 개찰구·교통카드 플랩 게이트", "Subway Turnstile Flap Gate Set"],
  ["creator_dual_monitor_desk_v10", "웹툰 작업실 듀얼모니터·액정태블릿 데스크", "Creator Dual Monitor & Pen Display Desk"],
  ["street_recycling_station_a_board_v10", "도심 분리수거 스테이션, 입간판, 볼라드", "Street Recycling Station & A-Board"],
  ["classroom_podium_locker_wall_v10", "교실 와이드 칠판, 교탁, 3×3 사물함", "Classroom Blackboard Podium & Lockers"],
  ["hanok_jangdokdae_courtyard_v10", "한옥 장독대 석단·옹기 군락, 석등, 기와담장", "Hanok Jangdokdae Courtyard & Lantern"],
  ["hospital_corridor_station_v10", "병원 복도 대기석·수액 폴대·호출 보드", "Hospital Corridor Bench & IV Pole Set"],
  ["fantasy_alchemy_bookshelf_rack_v10", "판타지 마탑 아치 서가, 포션, 촛대 세트", "Fantasy Gothic Bookshelf & Alchemy Rack"],
];

const RAW_KITBASH_V11_ROWS: readonly RawAssetRow[] = [
  ["ceiling-hvac-cassette-duct", "4방향 시스템 에어컨·노출 스파이럴 덕트", "Ceiling HVAC Cassette & Spiral Duct"],
  ["ceiling-track-spotlight-rig", "천장 트랙 레일·스팟 조명 세트", "Ceiling Track & Spotlights"],
  ["window-venetian-blind-pelmet", "2400×1500 창문 커튼박스·블라인드", "2400×1500 Window Blind & Pelmet"],
  ["alley-projecting-sign-wires", "골목 돌출 간판, 애자, 전선군", "Alley Projecting Sign & Wires"],
  ["classroom-ceiling-speaker-projector", "교실 천장 빔프로젝터·방송 스피커·형광등", "Classroom Projector, Broadcast Speaker & Light"],
  ["hanok-rafter-choma-lantern", "한옥 서까래 처마·추녀 사각 초롱등", "Hanok Rafters, Eaves & Lantern"],
];

const RAW_BLENDER_HERO_V12_ROWS: readonly RawAssetRow[] = [
  ["webtoon-shaper-anime-bust-v12", "웹툰 주인공 두상·흉상", "Webtoon Hero Bust"],
  ["fantasy-runic-sword-altar-v12", "로판·판타지 각성 룬 대검 제단", "Fantasy Runic Greatsword Altar"],
  ["modern-cafe-espresso-bar-v12", "모던 에스프레소 카페 바·쇼케이스", "Modern Cafe Espresso Bar & Showcase"],
  ["hunter-gate-holo-terminal-v12", "헌터 각성 포털 링·홀로 터미널", "Hunter Gate Portal & Holo Terminal"],
];

const RAW_BLENDER_MODELER_KIT_V13_ROWS: readonly RawAssetRow[] = [
  ["webtoon-sculpt-head-basemesh-v13", "웹툰 캐릭터 두상·흉상 조형 베이스메시", "Webtoon Sculpt Head & Bust Basemesh"],
  ["webtoon-modular-arch-window-v13", "아카데미·로판 고딕 아치 석조 창호 모듈", "Modular Gothic Stone Arch Window"],
  ["webtoon-spiral-stair-core-v13", "모듈러 나선형 계단·황동 난간 코어", "Spiral Stair & Brass Handrail Core"],
  ["webtoon-street-bench-lamp-v13", "유럽풍 거리 원목 벤치·빅토리안 가로등 세트", "Street Teak Bench & Victorian Lamp"],
  ["webtoon-ornate-clocktower-gear-core-v13", "오르골·시계탑 정밀 기어 아스트롤라베 코어", "Ornate Clocktower Gear & Astrolabe Core"],
  ["webtoon-hanok-paljak-pavilion-bay-v13", "전통 한옥 배흘림기둥·처마 정자 모듈", "Traditional Hanok Paljak Pavilion Bay"],
  ["webtoon-creator-ergonomic-chair-desk-v13", "웹툰 작가 모션데스크·인체공학 체어 세트", "Creator Motion Desk & Ergonomic Chair"],
  ["webtoon-fantasy-potion-apothecary-cabinet-v13", "판타지 연금술 포션 진열장·약재함", "Fantasy Potion Apothecary Cabinet"],
];

const RAW_BLENDER_PRECISION_BG_V14_ROWS: readonly RawAssetRow[] = [
  ["modern-corner-bakery-cafe-bay-v14", "모던 코너 베이커리·카페 통창 파사드 베이", "Modern Corner Bakery & Cafe Facade Bay"],
  ["korean-highschool-window-corridor-bay-v14", "한국 고등학교 교실·복도 창측 정밀 베이", "Korean High-School Classroom & Corridor Bay"],
  ["rofan-grand-vault-colonnade-bay-v14", "로판 황궁 리브 볼트·코린트 열주 회랑 베이", "Imperial Rib-Vault Colonnade Bay"],
  ["modern-officetel-studio-loft-bay-v14", "현대 오피스텔·원룸 복층 창가 코너 베이", "Modern Officetel Studio Corner Bay"],
  ["subway-platform-screen-door-bay-v14", "도시 지하철 승강장 스크린도어·안전선 정밀 베이", "Subway Platform Screen-Door Bay"],
  ["rooftop-sunset-parapet-stairhouse-v14", "학교·빌딩 옥상 계단실·난간 펜스 베이", "Rooftop Stairhouse & Parapet Fence Bay"],
];

const RAW_BLENDER_ARTISAN_V15_ROWS: readonly RawAssetRow[] = [
  ["webtoon-stylized-protagonist-bust-v15", "웹툰 스타일라이즈 여주인공 두상·흉상", "Webtoon Stylized Protagonist Bust"],
  ["webtoon-male-lead-hunter-bust-v15", "판타지 헌터 남주인공 두상·흉상", "Webtoon Male-Lead Hunter Bust"],
  ["webtoon-celestial-ink-astrolabe-turntable-v15", "천상 먹빛 아스트롤라베 회전대", "Celestial Ink Astrolabe Turntable"],
  ["webtoon-royal-conservatory-dome-gazebo-v15", "로열 온실 돔 가제보 정자", "Royal Conservatory Dome Gazebo"],
  ["webtoon-artisan-drafting-easel-lamp-v15", "웹툰 작업 책상 · 액정 태블릿과 황동 작업등", "Webtoon Drawing Desk, Pen Display, Stylus & Articulated Task Lamp"],
  ["webtoon-rofan-imperial-tea-carriage-table-v15", "로판 황실 3단 티파티 다과 테이블", "Rofan Imperial Tea-Party Table"],
  ["webtoon-arcane-grimoire-magic-circle-pedestal-v15", "아케인 마도서·마법진 성소 제단", "Arcane Grimoire Magic-Circle Pedestal"],
  ["webtoon-kpop-stage-crown-mic-stand-v15", "아이돌 크라운 스탠드 마이크 세트", "K-Pop Stage Crown Mic Stand"],
];

const RAW_BLENDER_LUMIERE_V16_ROWS: readonly RawAssetRow[] = [
  ["webtoon-aristocrat-tiara-bust-v16", "로판 귀족 티아라 여주인공 두상·흉상", "Webtoon Aristocrat Tiara Heroine Bust"],
  ["webtoon-crystal-prism-sanctum-altar-v16", "오픈PBR 크리스탈 프리즘 성소 제단", "OpenPBR Crystal Prism Sanctum Altar"],
  ["webtoon-grand-spiral-library-rotunda-v16", "나선 대도서관 로툰다 2층 아치 서가", "Grand Spiral Library Rotunda"],
  ["webtoon-parisian-patisserie-display-cart-v16", "파리지앵 파티세리 디저트 유리 쇼케이스 카트", "Parisian Patisserie Display Cart"],
  ["webtoon-celestial-chrono-orrery-clock-v16", "천체 크로노 오러리 아밀러리 시계탑 코어", "Celestial Chrono Orrery Clock"],
  ["webtoon-moonlight-hanok-lotus-lantern-pavilion-v16", "달빛 한옥 연꽃 등롱 팔작 정자", "Moonlight Hanok Lotus Lantern Pavilion"],
];

/** `apps/web/public/assets/3d/*.glb` 배경·가구·거대 소품 33종 (Core Furniture v1 5종 포함). */
const RAW_ORIGINAL_SCENE_PROP_ROWS: readonly OriginalPropRow[] = [
  ["blackboard", "이동식 교실 칠판", "Mobile Classroom Blackboard", "floor"],
  ["desk", "교실·작업용 표준 책상", "Standard Classroom & Work Desk", "floor"],
  ["chair", "교실·카페용 표준 의자", "Standard Classroom & Cafe Chair", "floor"],
  ["round_table", "카페 원형 테이블", "Cafe Round Table", "floor"],
  ["sofa", "2인용 패브릭 소파", "Two-Seater Fabric Sofa", "floor"],
  ["school_desk", "학교 책상", "School Desk", "floor", ["수납 선반", "desk with shelf"]],
  ["vending_machine", "편의점 자판기", "Vending Machine", "floor", ["음료 진열", "beverage"]],
  ["fantasy_magic_chest", "마법 보물상자", "Magic Chest", "floor", ["룬 보물상자", "rune treasure chest"]],
  ["adaptive_power_wheelchair", "어댑티브 전동 휠체어", "Adaptive Power Wheelchair", "floor"],
  ["neom_bench_prop", "네온 벤치", "Neon Bench", "floor", ["카본", "carbon"]],
  ["arcade_game_cabinet", "레트로 아케이드 게임기", "Retro Arcade Game Cabinet", "floor"],
  ["cyberpunk_hoverbike", "SF 리프트 포드 호버바이크", "Sci-Fi Lift-Pod Hoverbike"],
  ["steampunk_airship", "스팀펑크 프로펠러 비행선", "Steampunk Propeller Airship"],
  ["cyberpunk_motorcycle", "사이버펑크 네온 바이크", "Cyberpunk Neon Motorcycle", "floor"],
  ["street_lamp", "쌍등 유리 글로브 가로등", "Twin-Globe Street Lamp", "floor"],
  ["royal_throne", "벨벳 쿠션 황실 왕좌", "Velvet Royal Throne", "floor"],
  ["scifi_drone_bot", "4기 리프트 링 탐사 드론", "Quad-Ring Sci-Fi Recon Drone"],
  ["bathtub", "실내 욕조", "Indoor Bathtub", "floor"],
  ["bonsai_tree", "선반용 분재 나무", "Shelf Bonsai Tree"],
  ["campfire", "야영 모닥불", "Outdoor Campfire", "floor"],
  ["fireplace", "벽돌 벽난로", "Hearth Fireplace", "floor"],
  ["grandfather_clock", "진자 괘종시계", "Pendulum Grandfather Clock", "floor"],
  ["hanging_sign", "가게 돌출 현판", "Hanging Shop Signboard"],
  ["kitchen_stove", "4구 가스레인지 오븐", "Four-Burner Kitchen Stove", "floor"],
  ["mailbox", "거리 우편함", "Street Post Mailbox", "floor"],
  ["mech_turret", "메카 에너지 터렛", "Mech Energy Turret", "floor"],
  ["paper_lantern", "전통 종이 등롱", "Paper Lantern"],
  ["potted_monstera", "인테리어 몬스테라 화분", "Potted Monstera Plant", "floor"],
  ["robot_pet", "SF 로봇 반려견", "Sci-Fi Companion Robot Pet", "floor"],
  ["street_food_cart", "거리 노점 포장마차", "Street Food Stall Cart", "floor"],
  ["tea_set", "찻주전자 티 세트", "Porcelain Tea Set"],
  ["traffic_light", "도시 신호등", "Urban Traffic Light", "floor"],
  ["wishing_well", "판타지 소원 우물", "Fantasy Wishing Well", "floor"],
];

const RAW_MESHY_HERO_V1_ROWS: readonly RawAssetRow[] = [
  ["artist_desk", "웹툰 작가 액정타블렛 풀 데스크", "Korean Webtoon Artist Studio Desk Set"],
  ["student_backpack", "교복용 학생 백팩", "Student Casual Backpack"],
];

/** `apps/web/public/assets/3d/*.glb` 일상·착용·무기 소품 35종 (Story/Mapped/Everyday/Atelier/V6). */
const RAW_ORIGINAL_HAND_WEAR_PROP_ROWS: readonly RawAssetRow[] = [
  ["modern_smartphone_prop", "모던 OLED 스마트폰", "Modern OLED Smartphone"],
  ["cyber_glasses", "HUD 사이버 고글 안경", "HUD Cyber Visor Glasses"],
  ["everyday_mug", "일상 도자기 머그컵", "Everyday Ceramic Mug"],
  ["everyday_book", "일상 하드커버 단행본 책", "Everyday Hardcover Book"],
  ["everyday_cap", "일상 캐주얼 캡모자", "Everyday Casual Baseball Cap"],
  ["everyday_glasses", "일상 뿔테 안경", "Everyday Eyeglasses"],
  ["everyday_backpack", "일상 학생 백팩", "Everyday Student Backpack"],
  ["medical_stethoscope", "의료용 이중 튜빙 청진기", "Medical Dual-Tube Stethoscope"],
  ["atelier_beanie", "아틀리에 니트 비니", "Atelier Knit Beanie"],
  ["atelier_beret", "아틀리에 울 베레모", "Atelier Wool Beret"],
  ["atelier_camera", "아틀리에 미러리스 카메라", "Atelier Mirrorless Camera"],
  ["atelier_headphones", "아틀리에 오버이어 헤드폰", "Atelier Over-Ear Headphones"],
  ["atelier_medical_bag", "아틀리에 응급 의료 가방", "Atelier First-Aid Medical Bag"],
  ["atelier_microphone", "아틀리에 보컬 마이크", "Atelier Vocal Microphone"],
  ["atelier_ribbon", "아틀리에 헤어 리본", "Atelier Hair Ribbon"],
  ["atelier_shoulder_bag", "아틀리에 가죽 숄더백", "Atelier Leather Shoulder Bag"],
  ["atelier_sunglasses", "아틀리에 틴트 선글라스", "Atelier Tinted Sunglasses"],
  ["cyber_katana", "플라즈마 날 사이버 카타나", "Plasma-Edge Cyber Katana"],
  ["magic_staff_crystal", "수정 코어 마법 지팡이", "Crystal-Core Magic Staff"],
  ["cyber_helmet_visor", "센서 모듈 사이버 헬멧 바이저", "Sensor Cyber Helmet Visor"],
  ["hologram_tablet", "투영 코어 홀로그램 태블릿", "Projection Hologram Tablet"],
  ["ancient_rune_shield", "고대 룬 원형 방패", "Ancient Rune Shield"],
  ["medieval_greatsword", "중세 룬 양손 대검", "Medieval Rune Greatsword"],
  ["cyber_sniper_rifle", "광학 조준 사이버 저격 소총", "Optical Cyber Sniper Rifle"],
  ["fantasy_magic_wand_staff", "오각 별 궤도 요술봉", "Star-Ring Fantasy Magic Wand"],
  ["scifi_laser_gun", "플라즈마 코일 SF 레이저 건", "Plasma-Coil Sci-Fi Laser Gun"],
  ["magic_grimoire", "소울 젬 룬 마도서", "Soul-Gem Rune Grimoire"],
  ["medieval_shield", "문장 철제 중세 방패", "Crested Iron Medieval Shield"],
  ["crystal_orb", "이중 궤도 마법 수정구", "Dual-Orbit Crystal Orb"],
  ["tactical_helmet", "장갑판 SF 택티컬 헬멧", "Armored Sci-Fi Tactical Helmet"],
  ["bubble_tea", "타피오카 펄 버블티 컵", "Tapioca Pearl Bubble Tea"],
  ["fox_mask", "축제 전통 여우 가면", "Festival Fox Mask"],
  ["ice_cream_cone", "3단 스쿱 아이스크림 콘", "Triple-Scoop Ice Cream Cone"],
  ["ramen_bowl", "고명 라면 그릇", "Garnished Ramen Bowl"],
  ["wizard_hat", "가죽 밴드 펠트 마법사 모자", "Felt Wizard Hat"],
];

// 요소 목록도 원본 장면 소품의 바닥 배치 여부를 사용한다. 같은 모델의 정밀형도 이 값을 공유한다.
const SCENE_PLACEMENT_BY_SLUG = new Map(
  RAW_ORIGINAL_SCENE_PROP_ROWS.map(([slug, , , mount]) =>
    [slug, { classification: "prop", ...(mount && { mount }) }] as const,
  ),
);

function mapOriginal3dRows(
  rows: readonly OriginalPropRow[],
  category: "original-scene-prop-3d" | "original-hand-wear-prop-3d",
  defaultTags: readonly string[],
): readonly StudioBg3dEssentialAssetEntry[] {
  return rows.map(([slug, labelKo, labelEn, , keywords = []]): StudioBg3dEssentialAssetEntry => {
    const normalizedSlug = slug.replace(/_/gu, "-");
    return Object.freeze({
      id: `original-3d-${normalizedSlug}`,
      category,
      labelKo,
      labelEn,
      glbUrl: `/assets/3d/${slug}.glb`,
      ...SCENE_PLACEMENT_BY_SLUG.get(slug),
      // 전용 사진이 없는 원본은 목록에서 선택한 GLB만 직접 미리 본다.
      previewUrl: null,
      turnaround2dUrl: null,
      fileName: `ToonStudio-original-3d-${normalizedSlug}.glb`,
      license: "CC0-1.0",
      tags: Object.freeze([...defaultTags, slug, normalizedSlug, labelKo, labelEn, ...keywords]),
    });
  });
}

export const STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG: readonly StudioBg3dEssentialAssetEntry[] =
  Object.freeze([
    ...RAW_POSE_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `pose-${slug}-3d`,
        category: "pose-3d",
        labelKo,
        labelEn,
        glbUrl: `/creator-essentials/pose-${slug}-3d.glb`,
        previewUrl: `/creator-essentials/pose-${slug}-3d.preview.svg`,
        turnaround2dUrl: `/creator-essentials/pose-${slug}-2d.svg`,
        fileName: `ToonStudio-pose-${slug}-3d.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["character", "pose", "mannequin", "포즈", "마네킹", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_ESSENTIAL_PROP_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `prop-${slug}`,
        category: "essential-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/creator-essentials/prop-${slug}.glb`,
        previewUrl: `/creator-essentials/prop-${slug}.preview.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-prop-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "prop", "essential", "배경", "소품", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_REFINED_V8_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry => {
      const normalizedSlug = slug.replace(/_/gu, "-");
      return Object.freeze({
        id: `refined-v8-${normalizedSlug}`,
        category: "refined-v8-prop-3d",
        ...SCENE_PLACEMENT_BY_SLUG.get(slug),
        labelKo,
        labelEn,
        glbUrl: `/assets/3d/refined-v8/${slug}.glb`,
        previewUrl: `/assets/3d/refined-v8/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-refined-v8-${normalizedSlug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "prop", "refined-v8", "정밀 소품", "히어로소품", slug, normalizedSlug, labelKo, labelEn]),
      });
    }),
    ...RAW_KITBASH_V9_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry => {
      const normalizedSlug = slug.replace(/_/gu, "-");
      return Object.freeze({
        id: `kitbash-v9-${normalizedSlug}`,
        category: "kitbash-v9-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/assets/3d/kitbash-v9/${slug}.glb`,
        previewUrl: `/assets/3d/kitbash-v9/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${normalizedSlug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "character", "kitbash-v9", "킷배시", "배경모델링", "캐릭터조형", slug, normalizedSlug, labelKo, labelEn]),
      });
    }),
    ...RAW_KITBASH_V10_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry => {
      const normalizedSlug = slug.replace(/_/gu, "-");
      return Object.freeze({
        id: `kitbash-v10-${normalizedSlug}`,
        category: "kitbash-v10-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/assets/3d/kitbash-v10/${slug}.glb`,
        previewUrl: `/assets/3d/kitbash-v10/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${normalizedSlug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "bg-object", "kitbash-v10", "배경오브젝트", "생활감소품", slug, normalizedSlug, labelKo, labelEn]),
      });
    }),
    ...RAW_KITBASH_V11_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `kitbash-v11-${slug}`,
        category: "kitbash-v11-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/kitbash-v11/${slug}.glb`,
        previewUrl: `/studio-assets/kitbash-v11/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "upper", "kitbash-v11", "상부배경", "천장", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_BLENDER_HERO_V12_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `blender-hero-v12-${slug}`,
        category: "blender-hero-v12-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/blender-hero-v12/${slug}.glb`,
        previewUrl: `/studio-assets/blender-hero-v12/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "character", "hero", "blender-v12", "셰이퍼", "히어로모델", "카페", "판타지", "헌터", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_BLENDER_MODELER_KIT_V13_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `blender-modeler-kit-v13-${slug}`,
        category: "blender-modeler-kit-v13-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/blender-modeler-kit-v13/${slug}.glb`,
        previewUrl: `/studio-assets/blender-modeler-kit-v13/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "character", "modeler-kit", "blender-v13", "모델러", "조형", "아치", "나선계단", "벤치", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_BLENDER_PRECISION_BG_V14_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `blender-precision-bg-v14-${slug}`,
        category: "blender-precision-bg-v14-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/blender-precision-bg-v14/${slug}.glb`,
        previewUrl: `/studio-assets/blender-precision-bg-v14/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["background", "architecture", "precision-bay", "blender-v14", "정밀배경", "베이", "카페", "교실", "로판", "오피스텔", "지하철", "옥상", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_BLENDER_ARTISAN_V15_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `blender-artisan-v15-${slug}`,
        category: "blender-artisan-v15-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/blender-artisan-v15/${slug}.glb`,
        previewUrl: `/studio-assets/blender-artisan-v15/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["character", "fantasy", "architecture", "artisan-atelier", "blender-v15", "아티잔", "아틀리에", "흉상", "아스트롤라베", "온실", "이젤", slug, labelKo, labelEn]),
      }),
    ),
    ...RAW_BLENDER_LUMIERE_V16_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `blender-lumiere-v16-${slug}`,
        category: "blender-lumiere-v16-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/studio-assets/blender-lumiere-v16/${slug}.glb`,
        previewUrl: `/studio-assets/blender-lumiere-v16/thumbnails/${slug}.png`,
        turnaround2dUrl: null,
        fileName: `ToonStudio-${slug}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["character", "fantasy", "architecture", "lumiere-atelier", "blender-v16", "뤼미에르", "티아라", "크리스탈", "도서관", "파티세리", "오러리", "한옥", slug, labelKo, labelEn]),
      }),
    ),
    ...mapOriginal3dRows(RAW_ORIGINAL_SCENE_PROP_ROWS, "original-scene-prop-3d", [
      "background",
      "furniture",
      "scene-prop",
      "original-3d",
      "가구",
      "배경소품",
    ]),
    ...mapOriginal3dRows(RAW_ORIGINAL_HAND_WEAR_PROP_ROWS, "original-hand-wear-prop-3d", [
      "prop",
      "everyday",
      "wearable",
      "weapon",
      "original-3d",
      "일상소품",
      "착용소품",
    ]),
    ...RAW_MESHY_HERO_V1_ROWS.map(([slug, labelKo, labelEn]): StudioBg3dEssentialAssetEntry =>
      Object.freeze({
        id: `meshy-hero-v1-${slug.replaceAll("_", "-")}`,
        category: "meshy-hero-v1-prop-3d",
        labelKo,
        labelEn,
        glbUrl: `/assets/3d/meshy-hero-v1/${slug}.glb`,
        previewUrl: null,
        turnaround2dUrl: null,
        fileName: `ToonStudio-meshy-${slug.replaceAll("_", "-")}.glb`,
        license: "CC0-1.0",
        tags: Object.freeze(["meshy", "pbr", "hero", "background", "prop", slug, labelKo, labelEn]),
      }),
    ),
  ]);

const ESSENTIAL_BY_ID = new Map(
  STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG.map((entry) => [entry.id, entry] as const),
);

export function findStudioBg3dEssentialAsset(
  id: string,
): StudioBg3dEssentialAssetEntry | undefined {
  return ESSENTIAL_BY_ID.get(id);
}

export function listStudioBg3dEssentialAssetsByCategory(
  category: StudioBg3dEssentialAssetCategory | null,
): readonly StudioBg3dEssentialAssetEntry[] {
  if (category === null) return STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG;
  return STUDIO_BG3D_ESSENTIAL_POSE_PROP_CATALOG.filter((entry) => entry.category === category);
}

export function searchStudioBg3dEssentialAssets(
  category: StudioBg3dEssentialAssetCategory | null,
  query: string,
): readonly StudioBg3dEssentialAssetEntry[] {
  const base = listStudioBg3dEssentialAssetsByCategory(category);
  const normalized = query.trim().toLocaleLowerCase("ko-KR");
  if (!normalized) return base;
  return base.filter((entry) =>
    [entry.id, entry.labelKo, entry.labelEn, entry.glbUrl, ...entry.tags].some((token) =>
      token.toLocaleLowerCase("ko-KR").includes(normalized),
    ),
  );
}

/**
 * 원본 `/assets/3d/<slug>.glb` 소품에 대응하는 정밀형
 * (`/assets/3d/refined-v8/<slug>.glb`, 11종)이 존재하면 반환한다.
 */
export function resolveStudioBg3dRefinedV8PropCounterpart(
  entryOrId: StudioBg3dEssentialAssetEntry | string,
): StudioBg3dEssentialAssetEntry | null {
  const entry = typeof entryOrId === "string" ? findStudioBg3dEssentialAsset(entryOrId) : entryOrId;
  if (!entry) return null;
  if (entry.category === "refined-v8-prop-3d") return null;
  const match = /^\/assets\/3d\/([a-z0-9_]+)\.glb$/iu.exec(entry.glbUrl);
  if (!match?.[1]) return null;
  const normalizedSlug = match[1].replaceAll("_", "-");
  return ESSENTIAL_BY_ID.get(`refined-v8-${normalizedSlug}`) ?? null;
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_MAX_BYTES = 16 * 1024 * 1024;

/**
 * 카탈로그 항목의 GLB 바이너리를 가져와 GLB 헤더를 검증한 뒤 `File` 객체로 반환한다.
 */
export async function fetchStudioBg3dEssentialGlbAsFile(
  entry: StudioBg3dEssentialAssetEntry,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<File> {
  const response = await fetchImpl(entry.glbUrl, { signal });
  if (!response.ok) {
    throw new Error(`3D 소재를 불러오지 못했어요 (${response.status}): ${entry.labelKo}`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength < 24 || bytes.byteLength > GLB_MAX_BYTES) {
    throw new Error(`유효하지 않은 GLB 파일 크기예요: ${entry.labelKo}`);
  }
  const header = new DataView(bytes);
  if (header.getUint32(0, true) !== GLB_MAGIC || header.getUint32(4, true) !== 2) {
    throw new Error(`유효한 glTF 2.0 바이너리(GLB) 헤더가 아니에요: ${entry.labelKo}`);
  }
  if (entry.classification === "prop") {
    const { findStageCatalogProp } = await import("./studio-stage-prop-search");
    const model = findStageCatalogProp(entry.id);
    if (model) {
      const { sha256HexInBackground } = await import("../studio-sha256");
      if (entry.glbUrl !== model.assetUrl || bytes.byteLength !== model.byteLength
        || await sha256HexInBackground(new Uint8Array(bytes)) !== model.sha256) {
        throw new Error(`등록한 원본과 내려받은 파일이 일치하지 않아요. ${entry.labelKo}`);
      }
    }
    signal?.throwIfAborted();
  }
  return new File([bytes], entry.fileName, { type: "model/gltf-binary" });
}
