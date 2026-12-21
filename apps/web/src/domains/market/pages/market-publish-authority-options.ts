import type {
  MarketPublishLicenseTierId,
  MarketPublishValidatorTrackId,
} from "./market-publish-preflight-csv";

export type MarketPublishTranslate = (ko: string, en: string) => string;

export interface ValidatorTrackOption {
  readonly id: MarketPublishValidatorTrackId;
  readonly label: string;
  readonly checklist: string;
}

export interface LicenseTierOption {
  readonly id: MarketPublishLicenseTierId;
  readonly label: string;
  readonly scope: string;
}

export function parseValidatorTrack(raw: string | null): MarketPublishValidatorTrackId {
  return raw === "unity-fab-package-hash" || raw === "booth-vrm-springbone" || raw === "c2pa-no-ai-royalty"
    ? raw
    : "csp-layer-lt-compat";
}

export function parseLicenseTier(raw: string | null): MarketPublishLicenseTierId {
  return raw === "studio-team-5seat" || raw === "enterprise-ip-unlimited"
    ? raw
    : "indie-single";
}

export function getValidatorTrackOptions(t: MarketPublishTranslate): readonly ValidatorTrackOption[] {
  return [
    {
      id: "csp-layer-lt-compat",
      label: t("선화·브러시·레이어 호환 점검", "Line-Art, Brush & Layer Compatibility"),
      checklist: t(
        "브러시 필압·벡터 레이어·3D 외곽선 추출 항목을 공개 명세서와 함께 점검해요.",
        "Checks brush dynamics, vector layers, and 3D outline extraction against the public manifest.",
      ),
    },
    {
      id: "unity-fab-package-hash",
      label: t("3D 패키지·해시 무결성 점검", "3D Package & SHA-256 Integrity Check"),
      checklist: t(
        "텍스처 용량 규격과 공개 명세서의 SHA-256 해시 일치 여부를 서버 게시 시 검증해요.",
        "Verifies texture budgets and manifest SHA-256 integrity hashes on server publish.",
      ),
    },
    {
      id: "booth-vrm-springbone",
      label: t("VRM·캐릭터 본 리깅 점검", "VRM & Humanoid Bone Rigging Check"),
      checklist: t(
        "휴머노이드 본 매핑과 물리 본 관절 한계각을 게시 전 체크리스트로 확인해요.",
        "Reviews humanoid bone mapping and secondary physics joint limits before publishing.",
      ),
    },
    {
      id: "c2pa-no-ai-royalty",
      label: t("창작 출처·AI 표기·권리 점검", "Provenance, AI Disclosure & Rights Check"),
      checklist: t(
        "공개 명세서의 출처(provenance)·AI 포함 여부(containsAi)·사용권(license) 필드를 확인해요.",
        "Reviews provenance, AI disclosure (containsAi), and license fields in the manifest.",
      ),
    },
  ];
}

export function getLicenseTierOptions(t: MarketPublishTranslate): readonly LicenseTierOption[] {
  return [
    {
      id: "indie-single",
      label: t("개인·인디 작가 1인권", "Indie Single-Creator Seat"),
      scope: t(
        "1인 작가 상업 웹툰·단행본 무제한 연재 허용",
        "Unlimited commercial webtoon & print serialization for 1 creator",
      ),
    },
    {
      id: "studio-team-5seat",
      label: t("스튜디오·어시 협업 5인권", "Studio Team 5-Seat License"),
      scope: t(
        "메인 작가 + 선화·채색·배경 어시스턴트 5인 공동 프로젝트 공유 허용",
        "Shared across main artist + up to 5 line/color/background assistants on joint projects",
      ),
    },
    {
      id: "enterprise-ip-unlimited",
      label: t("엔터프라이즈·제작사 무제한", "Enterprise Studio Unlimited IP"),
      scope: t(
        "제작사 전 작품·외주 파이프라인·2차 영상화 파생 소재 무제한 사용권",
        "Unlimited studio-wide titles, outsource pipeline & secondary media adaptation rights",
      ),
    },
  ];
}
