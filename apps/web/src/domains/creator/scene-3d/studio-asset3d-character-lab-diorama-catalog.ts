/**
 * 작업실에서 체형·포즈와 배경 구도를 계획할 때 쓰는 로컬 프리셋이다.
 * 원고에 쓰는 식별자와 배치 값만 유지한다. 외부 작업 정보로 파일이나 권리를 추정하지 않는다.
 */
export type StudioAsset3dCharacterLabSlot =
  | "head-hair"
  | "outfit-set"
  | "head-accessory"
  | "weapon-r"
  | "weapon-l"
  | "back-wings";

export type StudioAsset3dWebtoonGenre =
  | "daily-school"
  | "romance-fantasy"
  | "murim"
  | "hunter-action"
  | "cyberpunk"
  | "joseon-historical";

export type StudioAsset3dTurnaroundAngle = "front" | "back" | "left" | "right";

export type StudioAsset3dAttachBoneName =
  | "mixamorig:Head"
  | "mixamorig:Spine2"
  | "mixamorig:RightHand"
  | "mixamorig:LeftHand";

export interface StudioAsset3dCharacterLabModularItem {
  readonly id: string;
  readonly slot: StudioAsset3dCharacterLabSlot;
  readonly availability: "plan-only";
  readonly genre: StudioAsset3dWebtoonGenre;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly attachBoneName: StudioAsset3dAttachBoneName;
  readonly polygonBudget: number;
  readonly pbrRoughness: number;
  readonly pbrMetallic: number;
}

export interface StudioAsset3dCharacterArchetypeEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly genre: StudioAsset3dWebtoonGenre;
  readonly headTallRatio: number;
}

export interface StudioAsset3dIsometricDioramaEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly genre: StudioAsset3dWebtoonGenre;
  readonly cameraFovDeg: number;
  readonly cameraElevationDeg: number;
  readonly cameraAzimuthDeg: number;
  readonly ambientKelvin: number;
}

export type StudioAsset3dPropCategory =
  | "school"
  | "street"
  | "traditional"
  | "vehicle"
  | "interior";

export interface StudioAsset3dWebtoonPropEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly category: StudioAsset3dPropCategory;
  readonly footprintMeters: readonly [number, number, number];
}

function defineModularItem(
  id: string,
  slot: StudioAsset3dCharacterLabSlot,
  genre: StudioAsset3dWebtoonGenre,
  labelKo: string,
  labelEn: string,
  attachBoneName: StudioAsset3dAttachBoneName,
  polygonBudget: number,
  pbrRoughness: number,
  pbrMetallic: number,
): StudioAsset3dCharacterLabModularItem {
  return {
    id,
    slot,
    availability: "plan-only",
    genre,
    labelKo,
    labelEn,
    attachBoneName,
    polygonBudget,
    pbrRoughness,
    pbrMetallic,
  };
}

export const STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS: readonly StudioAsset3dCharacterLabModularItem[] =
  Object.freeze([
    defineModularItem("charlab_wig_idol_twintails", "head-hair", "daily-school", "아이돌 리본 트윈테일 가발", "K-Pop Idol Ribbon Twin-Tails Wig", "mixamorig:Head", 18500, 0.42, 0.05),
    defineModularItem("charlab_wig_male_wolfcut", "head-hair", "daily-school", "남주 시스루 울프컷 가발", "Male Lead Layered Wolf-Cut Wig", "mixamorig:Head", 14200, 0.48, 0.04),
    defineModularItem("charlab_wig_rofan_hime_wave", "head-hair", "romance-fantasy", "로판 황녀 진주 히메웨이브 가발", "Rofan Noblewoman Pearl Hime-Wave Wig", "mixamorig:Head", 22400, 0.36, 0.12),
    defineModularItem("charlab_wig_murim_jade_ponytail", "head-hair", "murim", "무림 옥관 하이 포니테일 가발", "Murim Jade-Crown High Ponytail Wig", "mixamorig:Head", 19600, 0.4, 0.18),
    defineModularItem("charlab_wig_cyber_neon_bob", "head-hair", "cyberpunk", "사이버펑크 네온 옴브레 단발 가발", "Cyberpunk Neon Ombre Asymmetric Bob", "mixamorig:Head", 15800, 0.32, 0.25),
    defineModularItem("charlab_outfit_school_blazer", "outfit-set", "daily-school", "네이비 금장 블레이저 교복 세트", "High School Navy Gold-Crest Blazer Uniform", "mixamorig:Spine2", 34000, 0.65, 0.1),
    defineModularItem("charlab_outfit_rofan_crimson_gown", "outfit-set", "romance-fantasy", "로판 황실 크림슨 금사 자수 드레스", "Rofan Imperial Crimson & Gold Ballgown", "mixamorig:Spine2", 48000, 0.38, 0.35),
    defineModularItem("charlab_outfit_northern_duke_cape", "outfit-set", "romance-fantasy", "북부대공 흑은 모피 하프케이프 제복", "Northern Grand Duke Fur-Collar Cape Uniform", "mixamorig:Spine2", 44500, 0.45, 0.42),
    defineModularItem("charlab_outfit_murim_mount_hua_robe", "outfit-set", "murim", "화산파 매화 자수 도포 & 가죽완갑", "Mount Hua Sect Plum-Blossom Martial Robe", "mixamorig:Spine2", 39200, 0.54, 0.16),
    defineModularItem("charlab_outfit_hunter_raid_armor", "outfit-set", "hunter-action", "S급 헌터 마나코어 전술 레이드 아머", "S-Rank Hunter Mana-Core Tactical Raid Armor", "mixamorig:Spine2", 46800, 0.28, 0.68),
    defineModularItem("charlab_outfit_cyber_techwear", "outfit-set", "cyberpunk", "사이버펑크 홀로그램 크롭 테크웨어", "Cyberpunk Holographic Cropped Techwear Set", "mixamorig:Spine2", 37400, 0.34, 0.44),
    defineModularItem("charlab_outfit_joseon_royal_durumagi", "outfit-set", "joseon-historical", "조선 왕실 금박 운문단 두루마기 한복", "Joseon Royal Indigo-Gold Embroidered Durumagi", "mixamorig:Spine2", 41200, 0.46, 0.24),
    defineModularItem("charlab_acc_rofan_ruby_tiara", "head-accessory", "romance-fantasy", "로판 황실 루비 필리그리 티아라", "Rofan Imperial Ruby & Diamond Filigree Tiara", "mixamorig:Head", 12400, 0.16, 0.88),
    defineModularItem("charlab_weapon_paladin_greatsword", "weapon-r", "romance-fantasy", "성기사 태양문양 사파이어 대검", "Holy Paladin Sunburst Sapphire Greatsword", "mixamorig:RightHand", 16800, 0.2, 0.85),
    defineModularItem("charlab_weapon_shadow_twin_daggers", "weapon-l", "hunter-action", "S급 그림자 암살자 마나 쌍단검", "S-Rank Shadow Assassin Purple-Mana Twin Daggers", "mixamorig:LeftHand", 14500, 0.24, 0.78),
    defineModularItem("charlab_weapon_archmage_astrolabe_staff", "weapon-r", "romance-fantasy", "대마법사 아스트롤라베 마나 지팡이", "Archmage Celestial Astrolabe Mana Staff", "mixamorig:RightHand", 19200, 0.22, 0.82),
    defineModularItem("charlab_weapon_murim_jade_sword", "weapon-r", "murim", "무림 천옥 청련 장검 & 검집", "Murim Heavenly Jade Longsword & Scabbard", "mixamorig:RightHand", 15600, 0.26, 0.74),
    defineModularItem("charlab_acc_cyber_ar_visor", "head-accessory", "cyberpunk", "사이버펑크 네온 HUD 전술 바이저 헤드셋", "Cyberpunk Neon HUD Tactical AR Visor Headset", "mixamorig:Head", 11800, 0.18, 0.64),
    defineModularItem("charlab_wings_archangel_six", "back-wings", "romance-fantasy", "대천사 순백 금빛 깃털 날개 파츠", "Archangel White & Gold Feathered Back Wings", "mixamorig:Spine2", 28400, 0.44, 0.22),
    defineModularItem("charlab_wings_demon_lord_dragon", "back-wings", "hunter-action", "마왕 흑요석 홍염 드래곤 날개 파츠", "Demon Lord Obsidian & Crimson Vein Dragon Wings", "mixamorig:Spine2", 29600, 0.35, 0.38),
  ]);

function defineArchetype(
  id: string,
  labelKo: string,
  genre: StudioAsset3dWebtoonGenre,
  headTallRatio: number,
): StudioAsset3dCharacterArchetypeEntry {
  return {
    id,
    labelKo,
    genre,
    headTallRatio,
  };
}

export const STUDIO_ASSET3D_CHARACTER_ARCHETYPES: readonly StudioAsset3dCharacterArchetypeEntry[] =
  Object.freeze([
    defineArchetype("char_highschool_girl_rigged", "한국 웹툰 여고생", "daily-school", 8.0),
    defineArchetype("char_shounen_student_rigged", "소년만화 남학생", "daily-school", 7.5),
    defineArchetype("char_highschool_boy_hoodie_rigged", "웹툰 남고생 후드 교복", "daily-school", 8.0),
    defineArchetype("char_gym_uniform_girl_rigged", "학교 체육복 여학생", "daily-school", 7.5),
    defineArchetype("char_office_worker_male_rigged", "오피스 웹툰 남성 직장인", "daily-school", 8.5),
    defineArchetype("char_office_worker_female_rigged", "오피스 웹툰 여성 직장인", "daily-school", 8.0),
    defineArchetype("char_street_fashion_male_rigged", "스트릿 캐주얼 청년", "daily-school", 8.0),
    defineArchetype("char_street_fashion_female_rigged", "스트릿 캐주얼 여성", "daily-school", 8.0),
    defineArchetype("char_barista_woman_rigged", "카페 바리스타 여성", "daily-school", 7.5),
    defineArchetype("char_convenience_clerk_rigged", "편의점 알바생 청년", "daily-school", 8.0),
    defineArchetype("char_kpop_idol_female_rigged", "K-POP 여자 아이돌 무대의상", "daily-school", 8.5),
    defineArchetype("char_kpop_idol_male_rigged", "K-POP 남자 아이돌 무대의상", "daily-school", 8.5),
    defineArchetype("char_doctor_male_rigged", "한국 대학병원 남성 의사", "daily-school", 8.5),
    defineArchetype("char_nurse_female_rigged", "한국 대학병원 여성 간호사", "daily-school", 8.0),
    defineArchetype("char_police_officer_male_rigged", "한국 남성 경찰관 제복", "daily-school", 8.5),
    defineArchetype("char_firefighter_female_rigged", "한국 여성 소방관 기동복", "daily-school", 8.0),
    defineArchetype("char_anime_chef_male_rigged", "레스토랑 남성 셰프 조리복", "daily-school", 7.5),
    defineArchetype("char_highschool_teacher_female_rigged", "고등학교 여성 교사 정장", "daily-school", 8.0),
    defineArchetype("char_elderly_grandfather_rigged", "한국 인자한 할아버지 일상복", "daily-school", 7.5),
    defineArchetype("char_elderly_grandmother_rigged", "한국 다정한 할머니 일상복", "daily-school", 7.0),
    defineArchetype("char_chibi_elementary_boy_rigged", "SD 초등학생 남자아이", "daily-school", 4.5),
    defineArchetype("char_chibi_elementary_girl_rigged", "SD 초등학생 여자아이", "daily-school", 4.5),
    defineArchetype("char_soccer_player_male_rigged", "스포츠 웹툰 남성 축구선수", "daily-school", 8.0),
    defineArchetype("char_basketball_player_female_rigged", "스포츠 웹툰 여성 농구선수", "daily-school", 7.5),
    defineArchetype("char_watercolor_village_girl_rigged", "수채화 동화풍 마을 소녀", "romance-fantasy", 7.0),
    defineArchetype("char_watercolor_fisherman_rigged", "수채화 동화풍 노인 어부", "daily-school", 7.0),
    defineArchetype("char_inkwash_wandering_swordsman_rigged", "수묵담채화 유랑 검객", "murim", 8.5),
    defineArchetype("char_inkwash_noblewoman_rigged", "수묵담채화 동양 귀부인", "joseon-historical", 8.0),
    defineArchetype("char_comic_vigilante_hero_rigged", "아메리칸 코믹스 마스크 히어로", "hunter-action", 8.5),
    defineArchetype("char_comic_noir_detective_female_rigged", "하드보일드 누아르 여성 탐정", "hunter-action", 8.0),
    defineArchetype("char_retro90s_teen_girl_rigged", "90년대 레트로 애니풍 소녀", "daily-school", 7.5),
    defineArchetype("char_retro90s_mecha_pilot_rigged", "90년대 레트로 메카 파일럿 소년", "cyberpunk", 7.5),
    defineArchetype("char_lowpoly_knight_rigged", "로우폴리 플랫셰이딩 기사", "romance-fantasy", 7.5),
    defineArchetype("char_lowpoly_elf_archer_rigged", "로우폴리 플랫셰이딩 엘프 궁수", "romance-fantasy", 7.5),
    defineArchetype("char_painterly_korean_male_lead_rigged", "반실사 일러스트풍 한국 남주인공", "romance-fantasy", 8.5),
    defineArchetype("char_painterly_korean_female_lead_rigged", "반실사 일러스트풍 한국 여주인공", "romance-fantasy", 8.0),
    defineArchetype("char_stylized3d_cheerful_girl_rigged", "스타일라이즈드 3D 애니풍 소녀", "daily-school", 6.5),
    defineArchetype("char_stylized3d_chubby_man_rigged", "스타일라이즈드 3D 친근한 청년", "daily-school", 6.5),
    defineArchetype("char_flatvector_pro_woman_rigged", "플랫 벡터 일러스트 커리어우먼", "daily-school", 8.0),
    defineArchetype("char_flatvector_young_man_rigged", "플랫 벡터 일러스트 청년", "daily-school", 8.0),
    defineArchetype("char_plussize_korean_man_rigged", "한국 플러스사이즈 체형 청년", "daily-school", 7.5),
    defineArchetype("char_plussize_korean_woman_rigged", "한국 플러스사이즈 체형 여성", "daily-school", 7.5),
    defineArchetype("char_taekwondo_athlete_male_rigged", "한국 태권도 도복 청년 선수", "daily-school", 8.0),
    defineArchetype("char_kendo_practitioner_female_rigged", "검도 호구·하카마 여성 검사", "daily-school", 7.5),
    defineArchetype("char_joseon_scholar_seonbi_rigged", "조선시대 젊은 선비 도포·갓", "joseon-historical", 8.0),
    defineArchetype("char_joseon_modern_hanbok_woman_rigged", "모던 개량한복 한국 여성", "joseon-historical", 8.0),
    defineArchetype("char_shounen_samurai_rigged", "소년만화풍 일본 사무라이 무사", "murim", 8.0),
    defineArchetype("char_anime_shrine_maiden_miko_rigged", "애니풍 신사 무녀 미코", "romance-fantasy", 7.5),
    defineArchetype("char_korean_chaebol_heir_rigged", "한국 재벌 3세 수트 후계자", "daily-school", 8.5),
    defineArchetype("char_fantasy_female_mage_rigged", "판타지 웹툰 여성 대마법사", "romance-fantasy", 8.5),
    defineArchetype("char_fantasy_male_knight_rigged", "판타지 웹툰 남성 성기사", "romance-fantasy", 8.5),
    defineArchetype("char_anime_catgirl_rigged", "애니풍 고양이귀 네코미미 소녀", "romance-fantasy", 7.5),
    defineArchetype("char_webtoon_demon_lord_rigged", "판타지 웹툰 마왕", "hunter-action", 9.0),
    defineArchetype("char_vampire_noblewoman_rigged", "뱀파이어 귀족 영애", "romance-fantasy", 9.0),
    defineArchetype("char_dark_elf_ranger_rigged", "다크엘프 레인저 궁수", "hunter-action", 8.0),
    defineArchetype("char_dragon_horned_girl_rigged", "용족 뿔 드래곤걸 소녀", "romance-fantasy", 7.5),
    defineArchetype("char_cyber_ninja_rigged", "사이버 닌자 전술 슈트", "cyberpunk", 8.0),
    defineArchetype("char_scifi_space_marine_rigged", "SF 스페이스 마린 강화복", "cyberpunk", 8.5),
    defineArchetype("char_steampunk_inventor_girl_rigged", "스팀펑크 발명가 소녀", "romance-fantasy", 7.5),
    defineArchetype("char_pirate_captain_rigged", "소년만화 해적선장 코트", "romance-fantasy", 8.0),
    defineArchetype("char_student_council_president", "학생회장 여고생", "daily-school", 8.0),
    defineArchetype("char_delinquent_highschool_boy_rigged", "학원 액션 웹툰 터프 남고생", "hunter-action", 8.5),
    defineArchetype("char_maid_cafe_waitress_rigged", "메이드 카페 프릴 웨이트리스", "daily-school", 7.5),
    defineArchetype("char_elderly_butler_rigged", "노련한 저택 노집사 연미복", "romance-fantasy", 8.0),
    defineArchetype("char_korean_game_streamer_rigged", "한국 게임 스트리머 청년", "cyberpunk", 8.0),
    defineArchetype("char_tired_webtoon_artist_rigged", "마감 중인 웹툰 작가 여성", "daily-school", 7.5),
    defineArchetype("char_rofan_northern_grand_duke", "로판 북부대공 남주인공", "romance-fantasy", 9.0),
    defineArchetype("char_rofan_villainess_empress", "로판 악녀 황후 여주인공", "romance-fantasy", 8.5),
    defineArchetype("char_hunter_shadow_necromancer", "S급 그림자 군주 네크로맨서 헌터", "hunter-action", 8.5),
    defineArchetype("char_murim_mount_hua_sword_saint", "화산파 매화검존 청년 무사", "murim", 8.5),
    defineArchetype("char_murim_heavenly_demon", "천마신교 교주 (9등신 무림 절대자)", "murim", 9.0),
    defineArchetype("char_magical_girl_starlight_idol", "마법소녀 스타라이트 아이돌", "romance-fantasy", 7.5),
    defineArchetype("char_apocalypse_scout_girl", "아포칼립스 생존 정찰병 소녀", "hunter-action", 8.0),
    defineArchetype("char_royal_academy_alchemist", "왕립 아카데미 연금술사 소년", "romance-fantasy", 7.5),
    defineArchetype("char_chibi_azure_dragon_mascot", "SD 치비 청룡 신수 마스코트", "romance-fantasy", 2.5),
    defineArchetype("char_chibi_ninetail_spirit_fox", "SD 치비 백구미호 영수 마스코트", "murim", 2.5),
    defineArchetype("char_hunter_guild_master_turnaround", "헌터 길드마스터 화이트골드 코트 (턴어라운드 아키타입)", "hunter-action", 8.5),
  ]);

export interface StudioAsset3dMotionPreset {
  readonly id: string;
  readonly archetypeId: string;
  readonly motion: string;
  readonly labelKo: string;
}

export const STUDIO_ASSET3D_MOTION_PRESETS: readonly StudioAsset3dMotionPreset[] =
  Object.freeze([
    { id: "char_student_council_president:standing_idle_1", archetypeId: "char_student_council_president", motion: "standing_idle_1", labelKo: "기본 스탠딩 아이들" },
    { id: "char_student_council_president:walk", archetypeId: "char_student_council_president", motion: "walk", labelKo: "자연스러운 보행 루프" },
    { id: "char_student_council_president:run", archetypeId: "char_student_council_president", motion: "run", labelKo: "경쾌한 러닝 루프" },
    { id: "char_student_council_president:sprint", archetypeId: "char_student_council_president", motion: "sprint", labelKo: "전력 질주 스프린트" },
    { id: "char_student_council_president:jump_in_place", archetypeId: "char_student_council_president", motion: "jump_in_place", labelKo: "제자리 점프" },
    { id: "char_student_council_president:kneel_combat_idle", archetypeId: "char_student_council_president", motion: "kneel_combat_idle", labelKo: "전투 무릎 대기 자세" },
    { id: "char_highschool_girl_rigged:standing_idle_1", archetypeId: "char_highschool_girl_rigged", motion: "standing_idle_1", labelKo: "여고생 스탠딩 아이들" },
    { id: "char_kpop_idol_female_rigged:shuffle_dance", archetypeId: "char_kpop_idol_female_rigged", motion: "shuffle_dance", labelKo: "K-POP 여돌 셔플 댄스" },
    { id: "char_kpop_idol_male_rigged:arm_wave_dance", archetypeId: "char_kpop_idol_male_rigged", motion: "arm_wave_dance", labelKo: "K-POP 남돌 암웨이브 댄스" },
    { id: "char_inkwash_wandering_swordsman_rigged:forward_roll", archetypeId: "char_inkwash_wandering_swordsman_rigged", motion: "forward_roll", labelKo: "무림 검객 전방 구르기" },
    { id: "char_fantasy_female_mage_rigged:gesture_talk", archetypeId: "char_fantasy_female_mage_rigged", motion: "gesture_talk", labelKo: "대마법사 제스처 대화" },
    { id: "char_fantasy_male_knight_rigged:crouch_kneel_idle", archetypeId: "char_fantasy_male_knight_rigged", motion: "crouch_kneel_idle", labelKo: "성기사 충성 서약 무릎 자세" },
    { id: "char_webtoon_demon_lord_rigged:dragon_wing_idle", archetypeId: "char_webtoon_demon_lord_rigged", motion: "dragon_wing_idle", labelKo: "판타지 마왕 드래곤윙 위압" },
    { id: "char_cyber_ninja_rigged:rope_swing_down", archetypeId: "char_cyber_ninja_rigged", motion: "rope_swing_down", labelKo: "사이버 닌자 와이어 강하" },
    { id: "char_joseon_scholar_seonbi_rigged:explain_talk", archetypeId: "char_joseon_scholar_seonbi_rigged", motion: "explain_talk", labelKo: "조선 선비 강론 대화" },
    { id: "char_basketball_player_female_rigged:basketball_shot", archetypeId: "char_basketball_player_female_rigged", motion: "basketball_shot", labelKo: "스포츠 농구 슛 점프" },
    { id: "char_barista_woman_rigged:drink", archetypeId: "char_barista_woman_rigged", motion: "drink", labelKo: "카페 바리스타 시음" },
    { id: "char_office_worker_male_rigged:sit_on_chair", archetypeId: "char_office_worker_male_rigged", motion: "sit_on_chair", labelKo: "오피스 직장인 착석" },
  ]);

function defineDiorama(
  id: string,
  labelKo: string,
  genre: StudioAsset3dWebtoonGenre,
  cameraFovDeg: number,
  cameraElevationDeg: number,
  cameraAzimuthDeg: number,
  ambientKelvin: number,
): StudioAsset3dIsometricDioramaEntry {
  return {
    id,
    labelKo,
    genre,
    cameraFovDeg,
    cameraElevationDeg,
    cameraAzimuthDeg,
    ambientKelvin,
  };
}

export const STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES: readonly StudioAsset3dIsometricDioramaEntry[] =
  Object.freeze([
    defineDiorama("diorama_school_hallway", "한국 고등학교 복도 아이소메트릭 디오라마", "daily-school", 32, 30, 45, 5400),
    defineDiorama("diorama_school_rooftop", "학교 옥상 펜스 & 물탱크 디오라마", "daily-school", 35, 28, 40, 5800),
    defineDiorama("diorama_subway_car", "한국 지하철 객차 내부 디오라마", "daily-school", 30, 26, 35, 4800),
    defineDiorama("diorama_modern_cafe", "모던 브런치 카페 인테리어 디오라마", "daily-school", 34, 32, 45, 3800),
    defineDiorama("diorama_studio_oneroom", "한국 자취방 원룸 오피스텔 디오라마", "daily-school", 34, 34, 45, 4200),
    defineDiorama("diorama_residential_alley", "한국 주택가 골목길 전신주 디오라마", "daily-school", 36, 28, 50, 4600),
    defineDiorama("diorama_joseon_palace_hall", "조선 궁궐 근정전 어좌 대전 디오라마", "joseon-historical", 32, 30, 45, 4900),
    defineDiorama("diorama_traditional_market", "한국 전통시장 먹자골목 디오라마", "daily-school", 35, 30, 42, 3900),
    defineDiorama("diorama_hospital_room", "대학병원 입원실 병동 디오라마", "daily-school", 32, 32, 45, 5600),
    defineDiorama("diorama_open_office", "현대 오픈플랜 IT 오피스 디오라마", "daily-school", 33, 32, 45, 5200),
    defineDiorama("diorama_pc_bang", "한국 게이밍 PC방 네온 부스 디오라마", "cyberpunk", 34, 30, 45, 6200),
    defineDiorama("diorama_school_gymnasium", "학교 실내 체육관 농구코트 디오라마", "daily-school", 36, 28, 45, 5300),
    defineDiorama("diorama_rofan_imperial_ballroom", "로판 황궁 대연회장 샹들리에 디오라마", "romance-fantasy", 32, 30, 45, 3600),
    defineDiorama("diorama_hunter_boss_dungeon", "헌터물 고대 보스 던전 마나 제단 디오라마", "hunter-action", 35, 32, 40, 6800),
    defineDiorama("diorama_murim_sect_courtyard", "무림 문파 연무장 청기와 정원 디오라마", "murim", 34, 30, 45, 5100),
    defineDiorama("diorama_cyberpunk_neon_alley", "사이버펑크 네온 야시장 골목 디오라마", "cyberpunk", 35, 28, 48, 6500),
    defineDiorama("diorama_webtoon_creator_studio", "웹툰 작가 작업실 신티크 데스크 디오라마", "daily-school", 32, 34, 45, 4400),
    defineDiorama("diorama_chaebol_penthouse", "재벌 3세 럭셔리 펜트하우스 라운지 디오라마", "daily-school", 32, 30, 45, 4100),
    defineDiorama("diorama_magic_academy_library", "판타지 마법 아카데미 원형 서고 디오라마", "romance-fantasy", 34, 32, 45, 3900),
    defineDiorama("diorama_convenience_store_patio", "한국 편의점 야외 파라솔 테라스 디오라마", "daily-school", 34, 30, 45, 5000),
    defineDiorama("diorama_kpop_concert_stage", "K-POP 음악방송 LED 콘서트 스테이지 디오라마", "cyberpunk", 36, 26, 45, 6400),
    defineDiorama("diorama_apocalypse_overpass_camp", "아포칼립스 붕괴 고가도로 생존캠프 디오라마", "hunter-action", 35, 30, 42, 4700),
  ]);

function defineProp(
  id: string,
  labelKo: string,
  category: StudioAsset3dPropCategory,
  footprintMeters: readonly [number, number, number],
): StudioAsset3dWebtoonPropEntry {
  return {
    id,
    labelKo,
    category,
    footprintMeters,
  };
}

export const STUDIO_ASSET3D_WEBTOON_PROP_ASSETS: readonly StudioAsset3dWebtoonPropEntry[] =
  Object.freeze([
    defineProp("prop_school_desk_chair", "한국 학교 교실 책걸상 세트", "school", [0.7, 0.8, 0.78]),
    defineProp("prop_school_steel_lockers", "교실 후면 3연동 철제 사물함", "school", [1.2, 0.5, 1.85]),
    defineProp("prop_commuter_bicycle", "통학용 바구니 시티 자전거", "vehicle", [1.75, 0.58, 1.05]),
    defineProp("prop_bus_stop_shelter", "한국 도심 유리 버스정류장 쉘터", "street", [3.6, 1.6, 2.5]),
    defineProp("prop_street_lamp_post", "가로수길 아치형 가로등", "street", [0.6, 0.6, 4.2]),
    defineProp("prop_wooden_park_bench", "공원 주물 팔걸이 원목 벤치", "street", [1.6, 0.68, 0.82]),
    defineProp("prop_hanok_main_gate", "전통 한옥 기와 솟을대문", "traditional", [3.4, 1.4, 3.2]),
    defineProp("prop_red_torii_gate", "신사 붉은 도리이 게이트", "traditional", [3.2, 0.8, 3.6]),
    defineProp("prop_cherry_blossom_tree", "만개한 봄 벚꽃나무", "street", [3.8, 3.8, 4.5]),
    defineProp("prop_autumn_ginkgo_tree", "가을 황금빛 은행나무", "street", [3.5, 3.5, 4.8]),
    defineProp("prop_apartment_keypad_door", "한국 아파트 디지털 도어락 현관문", "interior", [1.05, 0.18, 2.15]),
    defineProp("prop_convenience_snack_shelf", "편의점 진열 매대 (과자·음료)", "interior", [1.4, 0.55, 1.75]),
    defineProp("prop_pojangmacha_cart", "한국 포장마차 주황 천막 리어카", "street", [2.6, 1.9, 2.3]),
    defineProp("prop_city_bus", "한국 시내버스 차량", "vehicle", [9.2, 2.45, 3.1]),
    defineProp("prop_yellow_sedan_taxi", "도심 영업용 세단 택시", "vehicle", [4.75, 1.84, 1.48]),
    defineProp("prop_white_hatchback_car", "화이트 컴팩트 해치백 승용차", "vehicle", [4.15, 1.78, 1.52]),
    defineProp("prop_delivery_scooter", "배달통 장착 배달 스쿠터 오토바이", "vehicle", [1.92, 0.72, 1.15]),
    defineProp("prop_cafe_table_set", "카페 원목 원형 테이블 & 의자 2석 세트", "interior", [1.5, 0.9, 0.76]),
    defineProp("prop_teal_fabric_sofa", "거실 3인용 틸 패브릭 소파", "interior", [2.1, 0.92, 0.84]),
    defineProp("prop_wooden_single_bed", "원룸 원목 프레임 싱글 침대", "interior", [1.05, 2.08, 0.88]),
    defineProp("prop_dual_monitor_office_desk", "듀얼 모니터 오피스 데스크 세트", "interior", [1.4, 0.75, 1.18]),
  ]);

export interface StudioAsset3dCharacterLabLoadoutSummary {
  readonly archetype: StudioAsset3dCharacterArchetypeEntry;
  readonly selectedItems: readonly StudioAsset3dCharacterLabModularItem[];
  readonly totalPolygonBudget: number;
  readonly anchorBones: readonly string[];
  readonly genreSynergyScore: number;
}

export function composeAsset3dCharacterLabLoadout(input: {
  readonly archetypeId: string;
  readonly itemIds: readonly string[];
}): StudioAsset3dCharacterLabLoadoutSummary {
  const archetype =
    STUDIO_ASSET3D_CHARACTER_ARCHETYPES.find((entry) => entry.id === input.archetypeId) ??
    STUDIO_ASSET3D_CHARACTER_ARCHETYPES[0]!;

  const bySlot = new Map<StudioAsset3dCharacterLabSlot, StudioAsset3dCharacterLabModularItem>();
  for (const itemId of input.itemIds) {
    const item = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.find((entry) => entry.id === itemId);
    if (item) {
      bySlot.set(item.slot, item);
    }
  }

  const selectedItems = [...bySlot.values()];
  const baseCharacterPolygons = 65000;
  const totalPolygonBudget = selectedItems.reduce(
    (sum, item) => sum + item.polygonBudget,
    baseCharacterPolygons,
  );
  const anchorBones = [...new Set(selectedItems.map((item) => item.attachBoneName))];
  const matchingGenreCount = selectedItems.filter((item) => item.genre === archetype.genre).length;
  const genreSynergyScore = selectedItems.length ? Math.round(matchingGenreCount * 100 / selectedItems.length) : 0;

  return {
    archetype,
    selectedItems,
    totalPolygonBudget,
    anchorBones,
    genreSynergyScore,
  };
}

export interface StudioAsset3dDioramaPlacementPlan {
  readonly diorama: StudioAsset3dIsometricDioramaEntry;
  readonly props: readonly StudioAsset3dWebtoonPropEntry[];
  readonly totalFootprintAreaSqMeters: number;
  readonly recommendedShadowBias: number;
  readonly mappedBg3dTemplateId: string;
}

export function mapAsset3dDioramaToBg3dTemplateId(dioramaId: string): string {
  const diorama =
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.find((entry) => entry.id === dioramaId) ??
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES[0]!;
  if (diorama.id === "diorama_school_hallway") return "corridor";
  if (
    diorama.id === "diorama_modern_cafe" ||
    diorama.id === "diorama_studio_oneroom" ||
    diorama.id === "diorama_chaebol_penthouse" ||
    diorama.id === "diorama_webtoon_creator_studio" ||
    diorama.id === "diorama_open_office"
  ) {
    return "modern-cafe-terrace";
  }
  if (
    diorama.id === "diorama_convenience_store_patio" ||
    diorama.id === "diorama_residential_alley" ||
    diorama.id === "diorama_traditional_market" ||
    diorama.id === "diorama_subway_car" ||
    diorama.id === "diorama_hospital_room"
  ) {
    return "convenience-store-night";
  }
  switch (diorama.genre) {
    case "romance-fantasy":
      return "rofan-palace-ballroom";
    case "murim":
      return "murim-bamboo-pavilion";
    case "hunter-action":
      return "hunter-dungeon-boss-gate";
    case "cyberpunk":
      return "cyberpunk-neon-alley";
    case "joseon-historical":
      return "joseon-palace-courtyard";
    case "daily-school":
    default:
      return "school-classroom-sunset";
  }
}

/** 직접 고르기 전에는 장소에 맞는 소품만 제안한다. 임의로 다른 장르의 가구를 채우지 않는다. */
export function suggestDioramaProps(id: string): readonly string[] {
  switch (id) {
    case "diorama_school_hallway": return ["prop_school_desk_chair", "prop_school_steel_lockers"];
    case "diorama_school_rooftop": return ["prop_wooden_park_bench"];
    case "diorama_school_gymnasium": return ["prop_school_steel_lockers"];
    case "diorama_open_office":
    case "diorama_webtoon_creator_studio":
    case "diorama_pc_bang": return ["prop_dual_monitor_office_desk"];
    case "diorama_modern_cafe":
    case "diorama_convenience_store_patio": return ["prop_cafe_table_set"];
    case "diorama_rofan_imperial_ballroom":
    case "diorama_chaebol_penthouse": return ["prop_teal_fabric_sofa", "prop_cafe_table_set"];
    case "diorama_studio_oneroom": return ["prop_wooden_single_bed", "prop_dual_monitor_office_desk"];
    case "diorama_traditional_market": return ["prop_pojangmacha_cart"];
    case "diorama_residential_alley": return ["prop_commuter_bicycle", "prop_street_lamp_post"];
    default: return [];
  }
}

export function evaluateAsset3dDioramaScenePlacement(input: {
  readonly dioramaId: string;
  readonly propIds: readonly string[];
}): StudioAsset3dDioramaPlacementPlan {
  const diorama =
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.find((entry) => entry.id === input.dioramaId) ??
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES[0]!;

  const props = input.propIds
    .map((propId) => STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find((entry) => entry.id === propId))
    .filter((entry): entry is StudioAsset3dWebtoonPropEntry => Boolean(entry));

  const totalFootprintAreaSqMeters = Number(
    props
      .reduce((sum, prop) => sum + prop.footprintMeters[0] * prop.footprintMeters[1], 0)
      .toFixed(2),
  );

  return {
    diorama,
    props,
    totalFootprintAreaSqMeters,
    recommendedShadowBias: diorama.cameraElevationDeg >= 32 ? -0.0004 : -0.0006,
    mappedBg3dTemplateId: mapAsset3dDioramaToBg3dTemplateId(diorama.id),
  };
}

export type StudioAsset3dMannequinPosePresetId =
  | "standing"
  | "walking"
  | "running"
  | "sitting"
  | "action"
  | "contrapposto"
  | "dramatic"
  | "webtoon-lookback";

export interface StudioAsset3dArchetypeMannequinApplication {
  readonly archetype: StudioAsset3dCharacterArchetypeEntry;
  readonly motionPreset: StudioAsset3dMotionPreset | null;
  readonly posePresetId: StudioAsset3dMannequinPosePresetId;
  readonly mannequinSliders: {
    readonly heightCm: number;
    readonly headCount: number;
    readonly build: number;
    readonly shoulderWidth: number;
    readonly hipWidth: number;
  };
  readonly bodySliders: {
    readonly heightHeads: number;
    readonly shoulderWidthRatio: number;
    readonly waistRatio: number;
    readonly hipRatio: number;
    readonly legLengthRatio: number;
    readonly armLengthRatio: number;
    readonly muscleMass: number;
    readonly neckLengthRatio: number;
  };
}

export function resolveAsset3dArchetypeMannequinApplication(input: {
  readonly archetypeId: string;
  readonly motionId?: string | null;
}): StudioAsset3dArchetypeMannequinApplication {
  const archetype =
    STUDIO_ASSET3D_CHARACTER_ARCHETYPES.find((entry) => entry.id === input.archetypeId) ??
    STUDIO_ASSET3D_CHARACTER_ARCHETYPES[0]!;
  const motionPreset = input.motionId
    ? (STUDIO_ASSET3D_MOTION_PRESETS.find((entry) => entry.id === input.motionId) ??
      null)
    : (STUDIO_ASSET3D_MOTION_PRESETS.find((entry) => entry.archetypeId === archetype.id) ??
      null);

  const motion = motionPreset?.motion ?? "standing_idle_1";
  let posePresetId: StudioAsset3dMannequinPosePresetId = "standing";
  if (motion === "walk") posePresetId = "walking";
  else if (motion === "run" || motion === "sprint") posePresetId = "running";
  else if (motion === "sit_on_chair" || motion === "crouch_kneel_idle") posePresetId = "sitting";
  else if (
    motion === "kneel_combat_idle" ||
    motion === "forward_roll" ||
    motion === "rope_swing_down" ||
    motion === "basketball_shot" ||
    motion === "jump_in_place"
  ) {
    posePresetId = "action";
  } else if (motion === "dragon_wing_idle" || motion === "shuffle_dance" || motion === "arm_wave_dance") {
    posePresetId = "dramatic";
  } else if (motion === "gesture_talk" || motion === "explain_talk" || motion === "drink") {
    posePresetId = "contrapposto";
  }

  const clampedHeads = Math.min(9.5, Math.max(3.0, archetype.headTallRatio));
  const isAthletic =
    archetype.genre === "hunter-action" ||
    archetype.genre === "murim" ||
    archetype.headTallRatio >= 8.5;
  const heightCm =
    archetype.headTallRatio <= 4.5
      ? 125
      : archetype.headTallRatio >= 8.5
        ? 185
        : archetype.headTallRatio >= 8.0
          ? 176
          : 168;

  return {
    archetype,
    motionPreset,
    posePresetId,
    mannequinSliders: {
      heightCm,
      headCount: clampedHeads,
      build: isAthletic ? 1.8 : 0.9,
      shoulderWidth: isAthletic ? 1.16 : 0.98,
      hipWidth: isAthletic ? 0.96 : 1.0,
    },
    bodySliders: {
      heightHeads: clampedHeads,
      shoulderWidthRatio: isAthletic ? 1.16 : 1.02,
      waistRatio: isAthletic ? 0.88 : 0.92,
      hipRatio: 0.98,
      legLengthRatio: clampedHeads >= 8.5 ? 0.56 : clampedHeads <= 6.5 ? 0.46 : 0.52,
      armLengthRatio: clampedHeads >= 8.5 ? 1.05 : 1.0,
      muscleMass: isAthletic ? 0.62 : 0.32,
      neckLengthRatio: clampedHeads >= 8.5 ? 1.08 : 1.0,
    },
  };
}
