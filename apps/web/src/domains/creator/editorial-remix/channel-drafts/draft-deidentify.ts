const CORP_SENTINEL = "\uE000CORP\uE001";
const PARTNER_SENTINEL = "\uE000PARTNER\uE001";
const PROJECT_SENTINEL = "\uE000PROJECT\uE001";
const KRW_SENTINEL = "\uE000KRW\uE001";
const CONTACT_SENTINEL = "\uE000CONTACT\uE001";

const DEIDENTIFY_FAST_TRIGGER_RE =
  /파트너사|고객사|거래처|주식회사|\(주\)|㈜|\[내부 프로젝트 비식별화\]|\[비공개 매출·비용 구간\]|\[담당자 연락처 비식별화\]|\bProject\s+[A-Z]|₩|원|@|0\d/;
const SENTINEL_RESTORE_RE = /\uE000(?:CORP|PARTNER|PROJECT|KRW|CONTACT)\uE001/g;
const SENTINEL_RESTORE_MAP: Readonly<Record<string, string>> = {
  [CORP_SENTINEL]: "국내 기업 파트너사",
  [PARTNER_SENTINEL]: "국내 중견 파트너사",
  [PROJECT_SENTINEL]: "[내부 프로젝트 비식별화]",
  [KRW_SENTINEL]: "[비공개 매출·비용 구간]",
  [CONTACT_SENTINEL]: "[담당자 연락처 비식별화]",
};

/**
 * 사내 기밀·개인정보 자동 비식별화 필터 (REQ-088).
 * 빠른 트리거 프리체크와 단일 패스 센티넬 복원으로 원문을 전역 캐시에 남기지 않고 즉시 비식별화한다.
 */
export function deidentifyInternalDraftText(rawText: string): string {
  if (!rawText || !DEIDENTIFY_FAST_TRIGGER_RE.test(rawText)) {
    return rawText;
  }

  const masked = rawText
    .replace(/국내 기업 파트너사/g, CORP_SENTINEL)
    .replace(/국내 중견 파트너사/g, PARTNER_SENTINEL)
    .replace(/\[내부 프로젝트 비식별화\]/g, PROJECT_SENTINEL)
    .replace(/\[비공개 매출·비용 구간\]/g, KRW_SENTINEL)
    .replace(/\[담당자 연락처 비식별화\]/g, CONTACT_SENTINEL)
    .replace(/\bProject\s+[A-Z][A-Za-z0-9_-]*/g, PROJECT_SENTINEL)
    .replace(
      /(?:(?:\(주\)|㈜|주식회사)\s*)?[가-힣A-Za-z0-9]{1,20}\s*(?:고객사|파트너사|거래처)/g,
      PARTNER_SENTINEL,
    )
    .replace(/(?:\(주\)|㈜|주식회사)\s*[가-힣A-Za-z0-9]{1,20}/g, CORP_SENTINEL)
    .replace(/[가-힣A-Za-z0-9]{2,20}\s*(?:\(주\)|㈜)/g, CORP_SENTINEL)
    .replace(
      /₩\s*\d[\d,.]*(?:\s*(?:조|억|천만|백만|만))?(?:\s*\d[\d,.]*\s*(?:억|천만|백만|만))?\s*원?/g,
      KRW_SENTINEL,
    )
    .replace(
      /\d[\d,.]*\s*(?:조|억|천만|백만|만)(?:\s*\d[\d,.]*\s*(?:억|천만|백만|만))*\s*(?:\d{1,3}(?:,\d{3})+\s*)?원/g,
      KRW_SENTINEL,
    )
    .replace(/\d{1,3}(?:,\d{3})+\s*원/g, KRW_SENTINEL)
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, CONTACT_SENTINEL)
    .replace(/(?<!\d)01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, CONTACT_SENTINEL)
    .replace(/(?<!\d)0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}(?!\d)/g, CONTACT_SENTINEL);

  return masked.includes("\uE000")
    ? masked.replace(SENTINEL_RESTORE_RE, (tok) => SENTINEL_RESTORE_MAP[tok] ?? tok)
    : masked;
}
