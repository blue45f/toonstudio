/**
 * 글로벌·동남아 원격 웹툰 어시스턴트 소싱 광장의 정적 카탈로그·구역·용어집·트라이얼 기준 데이터.
 *
 * - 기존 국내 시드(`av-1`, `av-2`, `av-3`)를 100% 보존하면서 동남아·글로벌 예시 부스 5인을 추가한다.
 * - 모든 시드 프로필은 `isSeedShowcase: true`로 표시해 실제 온라인 사용자와 구분한다.
 */

import type { PlazaTrustBadgeView } from "@/platform/studio-ecosystem-client";

import type {
  ExtendedWebtoonRoleCode,
  PlazaAssistantAvatar,
} from "./mmorpg-plaza-matching";

export type PlazaLanguageCode = "ko" | "en" | "ja" | "id" | "vi" | "th" | "ph" | "es";

export type PlazaFloorZoneId =
  | "lineart"
  | "coloring"
  | "bg3d"
  | "lettering"
  | "sea-onboarding"
  | "pd-lounge";

export interface PlazaLanguageOption {
  readonly code: PlazaLanguageCode;
  readonly shortCode: string;
  readonly labelKo: string;
  /** 영어 화면에서 쓰는 이름. */
  readonly labelEn: string;
  readonly nativeLabel: string;
  readonly defaultUtcOffset: number;
  readonly referenceCurrency: "KRW" | "USD" | "JPY" | "IDR" | "VND" | "THB" | "PHP";
  /** 1 KRW당 참고 환산 배율 (실시간 금융 고시가 아닌 작업 견적 참고 기준치). */
  readonly approxPerKrw: number;
}

export const PLAZA_LANGUAGE_OPTIONS: readonly PlazaLanguageOption[] = Object.freeze([
  { code: "ko", shortCode: "KO", labelKo: "한국어 (서울 KST)", labelEn: "Korean (Seoul)", nativeLabel: "한국어", defaultUtcOffset: 9, referenceCurrency: "KRW", approxPerKrw: 1 },
  { code: "en", shortCode: "EN", labelKo: "영어 (글로벌)", labelEn: "English", nativeLabel: "English", defaultUtcOffset: -8, referenceCurrency: "USD", approxPerKrw: 0.00074 },
  { code: "ja", shortCode: "JA", labelKo: "일본어 (도쿄)", labelEn: "Japanese (Tokyo)", nativeLabel: "日本語", defaultUtcOffset: 9, referenceCurrency: "JPY", approxPerKrw: 0.112 },
  { code: "id", shortCode: "ID", labelKo: "인도네시아어 (자카르타)", labelEn: "Indonesian (Jakarta)", nativeLabel: "Bahasa Indonesia", defaultUtcOffset: 7, referenceCurrency: "IDR", approxPerKrw: 11.6 },
  { code: "vi", shortCode: "VI", labelKo: "베트남어 (하노이)", labelEn: "Vietnamese (Hanoi)", nativeLabel: "Tiếng Việt", defaultUtcOffset: 7, referenceCurrency: "VND", approxPerKrw: 18.4 },
  { code: "th", shortCode: "TH", labelKo: "태국어 (방콕)", labelEn: "Thai (Bangkok)", nativeLabel: "ภาษาไทย", defaultUtcOffset: 7, referenceCurrency: "THB", approxPerKrw: 0.0255 },
  { code: "ph", shortCode: "PH", labelKo: "필리핀어·영어 (마닐라)", labelEn: "Filipino & English (Manila)", nativeLabel: "Filipino / EN", defaultUtcOffset: 8, referenceCurrency: "PHP", approxPerKrw: 0.042 },
  { code: "es", shortCode: "ES", labelKo: "스페인어 (중남미·스페인)", labelEn: "Spanish (Latin America & Spain)", nativeLabel: "Español", defaultUtcOffset: -6, referenceCurrency: "USD", approxPerKrw: 0.00074 },
]);

export interface PlazaFloorZoneSpec {
  readonly id: PlazaFloorZoneId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly shortLabelKo: string;
  readonly shortLabelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly centerX: number;
  readonly centerY: number;
  readonly roleCodes: readonly ExtendedWebtoonRoleCode[];
}

export const PLAZA_FLOOR_ZONES: readonly PlazaFloorZoneSpec[] = Object.freeze([
  {
    id: "lineart",
    labelKo: "선화·펜선 존",
    labelEn: "Line art zone",
    shortLabelKo: "선화·펜선",
    shortLabelEn: "Line art",
    descriptionKo: "주선·펜선 정리·긴급 마감 선화 대타 부스",
    descriptionEn: "Booths for line cleanup and last-minute line art",
    centerX: 18,
    centerY: 26,
    roleCodes: ["001.003", "001.027", "001.020"],
  },
  {
    id: "coloring",
    labelKo: "채색·보정 존",
    labelEn: "Color zone",
    shortLabelKo: "채색·보정",
    shortLabelEn: "Color",
    descriptionKo: "밑색 분리·명암·이펙트·로판 원꾸 부스",
    descriptionEn: "Booths for flats, shading, effects and costume detail",
    centerX: 50,
    centerY: 26,
    roleCodes: ["001.004", "001.005", "001.011", "001.017", "001.019"],
  },
  {
    id: "bg3d",
    labelKo: "3D 배경·포즈 존",
    labelEn: "3D background zone",
    shortLabelKo: "3D 배경·포즈",
    shortLabelEn: "3D backgrounds",
    descriptionKo: "3D 건축·인테리어 추출·VRM 포징 부스",
    descriptionEn: "Booths for 3D sets, interiors and VRM posing",
    centerX: 82,
    centerY: 26,
    roleCodes: ["001.007", "001.008", "001.021", "001.022"],
  },
  {
    id: "lettering",
    labelKo: "식자·글로벌 번역 존",
    labelEn: "Lettering zone",
    shortLabelKo: "식자·번역",
    shortLabelEn: "Lettering",
    descriptionKo: "말풍선 식자·효과음 리드로잉·다국어 현지화 부스",
    descriptionEn: "Booths for balloons, sound effects and translation",
    centerX: 18,
    centerY: 74,
    roleCodes: ["001.012", "001.013", "001.014", "001.024"],
  },
  {
    id: "sea-onboarding",
    labelKo: "동남아·글로벌 어시 온보딩 존",
    labelEn: "Overseas assistants zone",
    shortLabelKo: "동남아·글로벌",
    shortLabelEn: "Overseas",
    descriptionKo: "하노이·자카르타·마닐라·방콕 시차 1~2시간 실시간 협업 부스",
    descriptionEn: "Booths in Hanoi, Jakarta, Manila and Bangkok, 1–2 hours from Seoul",
    centerX: 50,
    centerY: 74,
    roleCodes: ["001.003", "001.004", "001.011", "001.021"],
  },
  {
    id: "pd-lounge",
    labelKo: "PD 오퍼 라운지",
    labelEn: "PD lounge",
    shortLabelKo: "PD 라운지",
    shortLabelEn: "PD lounge",
    descriptionKo: "3컷 트라이얼 검수·직접 정산 조건 합의·SHA-256 인계 라운지",
    descriptionEn: "Review 3-cut trials, agree on direct payment terms, hand off files",
    centerX: 82,
    centerY: 74,
    roleCodes: ["001.015", "001.026"],
  },
]);

export interface PlazaAvatarGeoMeta {
  readonly avatarId: string;
  readonly cityLabelKo: string;
  readonly countryCode: string;
  readonly utcOffsetHours: number;
  readonly languages: readonly PlazaLanguageCode[];
  readonly isSeedShowcase: true;
  readonly floorZoneId: PlazaFloorZoneId;
  readonly floorX: number;
  readonly floorY: number;
  readonly threeCutTrialPassed: boolean;
  readonly threeCutTrialNoteKo: string;
}

export const GLOBAL_PLAZA_SAMPLE_AVATARS: readonly PlazaAssistantAvatar[] = Object.freeze([
  {
    id: "av-1",
    nickname: "펜선장인_루나",
    roleCode: "001.003",
    secondaryRoleCodes: ["001.027"],
    tier: "veteran",
    status: "urgent-sub-ready",
    preferredGenres: ["modern-fantasy", "action-shonen"],
    tools: ["clip-studio-ex"],
    cutRateKrw: 17000,
    weeklyCapacityCuts: 65,
    responseMinutes: 6,
    completedEpisodes: 112,
    urgentSubAvailable: true,
  },
  {
    id: "av-2",
    nickname: "아케인VFX_카이",
    roleCode: "001.011",
    secondaryRoleCodes: ["001.017", "001.019"],
    tier: "pro",
    status: "online-ready",
    preferredGenres: ["modern-fantasy", "romance-fantasy"],
    tools: ["clip-studio-ex", "photoshop"],
    cutRateKrw: 14500,
    weeklyCapacityCuts: 70,
    responseMinutes: 10,
    completedEpisodes: 54,
    urgentSubAvailable: true,
  },
  {
    id: "av-3",
    nickname: "블렌더건축_하율",
    roleCode: "001.021",
    secondaryRoleCodes: ["001.008", "001.022"],
    tier: "master",
    status: "online-ready",
    preferredGenres: ["modern-fantasy", "romance-fantasy"],
    tools: ["blender", "sketchup", "snaptoon"],
    cutRateKrw: 21000,
    weeklyCapacityCuts: 50,
    responseMinutes: 12,
    completedEpisodes: 140,
    urgentSubAvailable: false,
  },
  {
    id: "av-sea-vn",
    nickname: "하노이밑색_린(Linh)",
    roleCode: "001.004",
    secondaryRoleCodes: ["001.005", "001.003"],
    tier: "pro",
    status: "urgent-sub-ready",
    preferredGenres: ["modern-fantasy", "romance-fantasy", "action-shonen"],
    tools: ["clip-studio-ex", "photoshop"],
    cutRateKrw: 12000,
    weeklyCapacityCuts: 85,
    responseMinutes: 8,
    completedEpisodes: 68,
    urgentSubAvailable: true,
  },
  {
    id: "av-sea-id",
    nickname: "자카르타채색_라피(Rafi)",
    roleCode: "001.011",
    secondaryRoleCodes: ["001.005", "001.019"],
    tier: "pro",
    status: "online-ready",
    preferredGenres: ["modern-fantasy", "romance-fantasy"],
    tools: ["clip-studio-ex", "photoshop"],
    cutRateKrw: 13000,
    weeklyCapacityCuts: 75,
    responseMinutes: 11,
    completedEpisodes: 46,
    urgentSubAvailable: true,
  },
  {
    id: "av-sea-ph",
    nickname: "마닐라선화_마야(Maya)",
    roleCode: "001.003",
    secondaryRoleCodes: ["001.027"],
    tier: "veteran",
    status: "urgent-sub-ready",
    preferredGenres: ["modern-fantasy", "action-shonen", "modern-romance"],
    tools: ["clip-studio-ex"],
    cutRateKrw: 14000,
    weeklyCapacityCuts: 70,
    responseMinutes: 9,
    completedEpisodes: 82,
    urgentSubAvailable: true,
  },
  {
    id: "av-jp-tokyo",
    nickname: "도쿄식자_하루(Haru)",
    roleCode: "001.024",
    secondaryRoleCodes: ["001.012", "001.013"],
    tier: "veteran",
    status: "online-ready",
    preferredGenres: ["romance-fantasy", "modern-romance", "drama-daily"],
    tools: ["photoshop", "illustrator"],
    cutRateKrw: 15500,
    weeklyCapacityCuts: 90,
    responseMinutes: 7,
    completedEpisodes: 96,
    urgentSubAvailable: false,
  },
  {
    id: "av-sea-th",
    nickname: "방콕3D_민트(Mint)",
    roleCode: "001.021",
    secondaryRoleCodes: ["001.022", "001.008"],
    tier: "pro",
    status: "online-ready",
    preferredGenres: ["modern-fantasy", "romance-fantasy"],
    tools: ["blender", "sketchup"],
    cutRateKrw: 17500,
    weeklyCapacityCuts: 55,
    responseMinutes: 15,
    completedEpisodes: 29,
    urgentSubAvailable: true,
  },
]);

export const GLOBAL_PLAZA_GEO_META: Readonly<Record<string, PlazaAvatarGeoMeta>> = Object.freeze({
  "av-1": {
    avatarId: "av-1",
    cityLabelKo: "서울",
    countryCode: "KR",
    utcOffsetHours: 9,
    languages: ["ko"],
    isSeedShowcase: true,
    floorZoneId: "lineart",
    floorX: 20,
    floorY: 28,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3컷 선화 샘플(1440px·300dpi) 무수정 통과",
  },
  "av-2": {
    avatarId: "av-2",
    cityLabelKo: "부산",
    countryCode: "KR",
    utcOffsetHours: 9,
    languages: ["ko", "en"],
    isSeedShowcase: true,
    floorZoneId: "coloring",
    floorX: 52,
    floorY: 24,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3컷 역광·VFX 레이어 분리 검증 완료",
  },
  "av-3": {
    avatarId: "av-3",
    cityLabelKo: "대전",
    countryCode: "KR",
    utcOffsetHours: 9,
    languages: ["ko", "en"],
    isSeedShowcase: true,
    floorZoneId: "bg3d",
    floorX: 80,
    floorY: 28,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3D 건축 추출 + Rights BOM 라이선스 검증 완료",
  },
  "av-sea-vn": {
    avatarId: "av-sea-vn",
    cityLabelKo: "하노이",
    countryCode: "VN",
    utcOffsetHours: 7,
    languages: ["vi", "en", "ko"],
    isSeedShowcase: true,
    floorZoneId: "sea-onboarding",
    floorX: 43,
    floorY: 72,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3컷 밑색 폴더 분리·경계선 누수 0건 검증",
  },
  "av-sea-id": {
    avatarId: "av-sea-id",
    cityLabelKo: "자카르타",
    countryCode: "ID",
    utcOffsetHours: 7,
    languages: ["id", "en"],
    isSeedShowcase: true,
    floorZoneId: "coloring",
    floorX: 56,
    floorY: 36,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3컷 채색·이펙트 톤 일치 검증 완료",
  },
  "av-sea-ph": {
    avatarId: "av-sea-ph",
    cityLabelKo: "마닐라",
    countryCode: "PH",
    utcOffsetHours: 8,
    languages: ["ph", "en"],
    isSeedShowcase: true,
    floorZoneId: "sea-onboarding",
    floorX: 55,
    floorY: 78,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "3컷 G펜 선화 필압·안티에일리어싱 규격 통과",
  },
  "av-jp-tokyo": {
    avatarId: "av-jp-tokyo",
    cityLabelKo: "도쿄",
    countryCode: "JP",
    utcOffsetHours: 9,
    languages: ["ja", "ko", "en"],
    isSeedShowcase: true,
    floorZoneId: "lettering",
    floorX: 22,
    floorY: 74,
    threeCutTrialPassed: true,
    threeCutTrialNoteKo: "한·일·영 말풍선 식자 및 효과음 리드로잉 검증",
  },
  "av-sea-th": {
    avatarId: "av-sea-th",
    cityLabelKo: "방콕",
    countryCode: "TH",
    utcOffsetHours: 7,
    languages: ["th", "en"],
    isSeedShowcase: true,
    floorZoneId: "bg3d",
    floorX: 84,
    floorY: 38,
    threeCutTrialPassed: false,
    threeCutTrialNoteKo: "유료 3컷 트라이얼 대기 중 (포트폴리오 제출 완료)",
  },
});

export const GLOBAL_DEFAULT_TRUST_BADGES: Readonly<Record<string, PlazaTrustBadgeView>> = Object.freeze({
  "av-1": {
    avatarId: "av-1",
    nickname: "펜선장인_루나",
    verifiedHandoffCount: 112,
    onTimeDeliveryRatePct: 98,
    cleanPassRatePct: 91,
    medianResponseMinutes: 6,
    badgeTier: "studio-anchor",
    badgeLabelKo: "안정 마감 마스터",
  },
  "av-2": {
    avatarId: "av-2",
    nickname: "아케인VFX_카이",
    verifiedHandoffCount: 54,
    onTimeDeliveryRatePct: 93,
    cleanPassRatePct: 83,
    medianResponseMinutes: 10,
    badgeTier: "clean-finisher",
    badgeLabelKo: "1회 승인 우수",
  },
  "av-3": {
    avatarId: "av-3",
    nickname: "블렌더건축_하율",
    verifiedHandoffCount: 140,
    onTimeDeliveryRatePct: 97,
    cleanPassRatePct: 90,
    medianResponseMinutes: 12,
    badgeTier: "studio-anchor",
    badgeLabelKo: "안정 마감 마스터",
  },
  "av-sea-vn": {
    avatarId: "av-sea-vn",
    nickname: "하노이밑색_린(Linh)",
    verifiedHandoffCount: 68,
    onTimeDeliveryRatePct: 96,
    cleanPassRatePct: 88,
    medianResponseMinutes: 8,
    badgeTier: "clean-finisher",
    badgeLabelKo: "동남아 실시간 우수",
  },
  "av-sea-id": {
    avatarId: "av-sea-id",
    nickname: "자카르타채색_라피(Rafi)",
    verifiedHandoffCount: 46,
    onTimeDeliveryRatePct: 92,
    cleanPassRatePct: 85,
    medianResponseMinutes: 11,
    badgeTier: "clean-finisher",
    badgeLabelKo: "채색 1회 승인 우수",
  },
  "av-sea-ph": {
    avatarId: "av-sea-ph",
    nickname: "마닐라선화_마야(Maya)",
    verifiedHandoffCount: 82,
    onTimeDeliveryRatePct: 97,
    cleanPassRatePct: 90,
    medianResponseMinutes: 9,
    badgeTier: "studio-anchor",
    badgeLabelKo: "1시간 시차 선화 앵커",
  },
  "av-jp-tokyo": {
    avatarId: "av-jp-tokyo",
    nickname: "도쿄식자_하루(Haru)",
    verifiedHandoffCount: 96,
    onTimeDeliveryRatePct: 98,
    cleanPassRatePct: 92,
    medianResponseMinutes: 7,
    badgeTier: "studio-anchor",
    badgeLabelKo: "동일 시차 식자 앵커",
  },
  "av-sea-th": {
    avatarId: "av-sea-th",
    nickname: "방콕3D_민트(Mint)",
    verifiedHandoffCount: 29,
    onTimeDeliveryRatePct: 89,
    cleanPassRatePct: 80,
    medianResponseMinutes: 15,
    badgeTier: "verified-handoff",
    badgeLabelKo: "3컷 트라이얼 대기",
  },
});

export interface WebtoonGlossaryTerm {
  readonly id: string;
  readonly ko: string;
  readonly aliasesKo: readonly string[];
  readonly translations: Readonly<Record<PlazaLanguageCode, string>>;
}

export const WEBTOON_GLOSSARY_TERMS: readonly WebtoonGlossaryTerm[] = Object.freeze([
  {
    id: "base-color",
    ko: "밑색 분리",
    aliasesKo: ["밑색", "플랫", "채색 분리"],
    translations: {
      ko: "밑색 분리",
      en: "Flat color separation (clean closed folders)",
      ja: "下塗りレイヤー分け",
      id: "Pemisahan warna dasar (flat color per layer)",
      vi: "Tách lớp màu nền (flat color theo thư mục)",
      th: "แยกเลเยอร์ลงสีพื้น (Flat color)",
      ph: "Flat color layer separation (malinis na folders)",
      es: "Separación de color plano por capas",
    },
  },
  {
    id: "lineart-clean",
    ko: "펜선 정리",
    aliasesKo: ["선화", "펜선", "주선"],
    translations: {
      ko: "펜선 정리",
      en: "Clean ink lineart pass",
      ja: "ペン入れ・線画清書",
      id: "Perapian garis tinta (clean lineart)",
      vi: "Đi nét mực sạch (clean lineart)",
      th: "ตัดเส้นหมึกสะอาด (Clean lineart)",
      ph: "Clean ink lineart pass",
      es: "Entintado y limpieza de línea",
    },
  },
  {
    id: "tone-backlight",
    ko: "톤·역광 보정",
    aliasesKo: ["역광", "보정", "후보정", "명암"],
    translations: {
      ko: "톤·역광 보정",
      en: "Tone grading & rim/backlight finishing",
      ja: "トーン・逆光仕上げ補正",
      id: "Koreksi tone & pencahayaan rim/backlight",
      vi: "Chỉnh tông màu & ánh sáng ngược (rim light)",
      th: "ปรับโทนสีและแสงย้อน (Rim/Backlight)",
      ph: "Tone grading at backlight finishing",
      es: "Ajuste de tono y contraluz final",
    },
  },
  {
    id: "bg3d-extract",
    ko: "3D 배경 추출",
    aliasesKo: ["3D 배경", "배경 추출", "스케치업", "블렌더"],
    translations: {
      ko: "3D 배경 추출",
      en: "3D background line/shadow extraction",
      ja: "3D背景の線画・影抽出",
      id: "Ekstraksi garis & bayangan latar 3D",
      vi: "Trích xuất nét & bóng nền 3D",
      th: "ดึงเส้นและเงาฉากหลัง 3D",
      ph: "3D background line at shadow extraction",
      es: "Extracción de línea y sombra de fondo 3D",
    },
  },
  {
    id: "balloon-lettering",
    ko: "말풍선 식자",
    aliasesKo: ["식자", "말풍선", "현지화"],
    translations: {
      ko: "말풍선 식자",
      en: "Speech balloon typesetting & SFX placement",
      ja: "フキダシ写植・擬音配置",
      id: "Typesetting balon dialog & penataan SFX",
      vi: "Chèn chữ bong bóng thoại & hiệu ứng SFX",
      th: "จัดวางตัวอักษรในบอลลูนคำพูดและ SFX",
      ph: "Speech balloon typesetting at SFX layout",
      es: "Rotulación de globos de diálogo y SFX",
    },
  },
  {
    id: "urgent-sub",
    ko: "긴급 대타",
    aliasesKo: ["대타", "긴급 투입", "마감 대타"],
    translations: {
      ko: "긴급 대타",
      en: "Urgent deadline fill-in support",
      ja: "締切緊急代打サポート",
      id: "Bantuan darurat pengganti deadline",
      vi: "Hỗ trợ thế gấp kịp deadline",
      th: "งานด่วนเสริมทีมก่อนเดดไลน์",
      ph: "Urgent deadline fill-in support",
      es: "Refuerzo urgente para cierre de episodio",
    },
  },
  {
    id: "source-layer-lock",
    ko: "원본 레이어 잠금",
    aliasesKo: ["레이어 잠금", "원본 잠금", ".clip", ".psd"],
    translations: {
      ko: "원본 레이어 잠금",
      en: "Keep master source layers locked (.clip/.psd)",
      ja: "原本レイヤー構造ロック厳守 (.clip/.psd)",
      id: "Kunci struktur layer sumber asli (.clip/.psd)",
      vi: "Giữ khóa cấu trúc layer gốc (.clip/.psd)",
      th: "ล็อกโครงสร้างเลเยอร์ต้นฉบับ (.clip/.psd)",
      ph: "Panatilihing naka-lock ang master layers (.clip/.psd)",
      es: "Mantener bloqueadas las capas maestras (.clip/.psd)",
    },
  },
  {
    id: "rights-bom-check",
    ko: "저작권/Rights BOM 확인",
    aliasesKo: ["Rights BOM", "저작권", "라이선스"],
    translations: {
      ko: "저작권/Rights BOM 확인",
      en: "Verify commercial license & Rights BOM log",
      ja: "商用ライセンス・Rights BOM確認",
      id: "Verifikasi lisensi komersial & Rights BOM",
      vi: "Xác nhận bản quyền thương mại & Rights BOM",
      th: "ตรวจสอบลิขสิทธิ์เชิงพาณิชย์และ Rights BOM",
      ph: "I-verify ang commercial license at Rights BOM",
      es: "Verificar licencia comercial y registro Rights BOM",
    },
  },
]);

export interface ThreeCutTrialCheckpoint {
  readonly id: "resolution" | "flat-layers" | "source-compat" | "rights-bom";
  readonly labelKo: string;
  readonly detailKo: string;
  readonly labelEn: string;
  readonly detailEn: string;
}

export const THREE_CUT_TRIAL_CHECKLIST: readonly ThreeCutTrialCheckpoint[] = Object.freeze([
  {
    id: "resolution",
    labelKo: "해상도 300dpi · 폭 800px 이상 (권장 1440px)",
    detailKo: "국내·글로벌 종스크롤 규격 이탈 여부 확인",
    labelEn: "300 dpi, at least 800 px wide (1440 px recommended)",
    detailEn: "Matches the vertical-scroll spec used at home and abroad",
  },
  {
    id: "flat-layers",
    labelKo: "밑색·선화·효과 레이어 폴더 분리",
    detailKo: "수정 핀 반영 시 인접 파츠 침범 없이 즉시 교체 가능",
    labelEn: "Flats, line art and effects in separate folders",
    detailEn: "A fix can be swapped in without touching the parts next to it",
  },
  {
    id: "source-compat",
    labelKo: "원본 .clip / .psd 무손실 호환 및 sRGB",
    detailKo: "CMYK 이탈·병합 손실 없는 원본 파일 인계 확인",
    labelEn: "Original .clip / .psd opens cleanly, in sRGB",
    detailEn: "Handed over as the source file, not flattened or converted to CMYK",
  },
  {
    id: "rights-bom",
    labelKo: "3D·브러시·폰트 Rights BOM 상업 출처 확인",
    detailKo: "비상업(NC) 소재 혼입 0건 및 출처 명세 첨부",
    labelEn: "3D models, brushes and fonts cleared for commercial use",
    detailEn: "No non-commercial assets, with a list of sources attached",
  },
]);

export function getPlazaAvatarGeoMeta(avatarId: string): PlazaAvatarGeoMeta | null {
  return GLOBAL_PLAZA_GEO_META[avatarId] ?? null;
}

export function getPlazaLanguageOption(code: PlazaLanguageCode): PlazaLanguageOption {
  return PLAZA_LANGUAGE_OPTIONS.find((item) => item.code === code) ?? PLAZA_LANGUAGE_OPTIONS[1];
}
