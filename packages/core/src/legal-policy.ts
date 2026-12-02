/** Shared first-party legal policy contract. */
export type PolicySlug = "terms-of-service" | "privacy-policy";

export interface PolicyDocument {
  policySlug: string;
  name: string;
  versionLabel: string;
  contentHash: string;
  body: string;
  effectiveAt: string | null;
  /** `static` means reviewed content bundled with the first-party release. */
  source?: "static";
}

export function isPolicySlug(slug: string): slug is PolicySlug {
  return slug === "terms-of-service" || slug === "privacy-policy";
}

// Reviewed legal copy. Do not change it as an infrastructure outage fix.
const STATIC_POLICY_DOCUMENTS: Record<PolicySlug, PolicyDocument> = {
  "terms-of-service": {
    policySlug: "terms-of-service",
    name: "이용약관",
    versionLabel: "내장본 v2026.12.02",
    contentHash: "static-terms-20261202-toonstudio-ai-ecommerce",
    effectiveAt: "2026-12-02T00:00:00.000+09:00",
    source: "static",
    body: [
      "제1조 (목적)",
      "본 약관은 툰스튜디오(에이치준랩스)가 제공하는 웹툰·웹소설 통합 색인, 검색, 랭킹, 리뷰, 커뮤니티 및 창작 도구 이용과 관련하여 서비스와 이용자 간의 권리·의무 및 책임사항을 정합니다.",
      "",
      "제2조 (서비스의 성격)",
      "서비스는 공개 카탈로그 정보를 정리해 작품 발견을 돕는 색인·추천 도구이자 로컬 우선 웹툰 창작 스튜디오입니다. 서비스는 타사 작품의 본편 이미지나 텍스트를 호스팅하거나 재배포하지 않으며, 실제 열람은 각 원 플랫폼 링크를 통해 이루어집니다.",
      "",
      "제3조 (계정과 이용자 책임)",
      "이용자는 정확한 계정 정보를 유지해야 하며 타인의 권리 침해, 서비스 운영 방해, 불법 정보 게시, 자동화 남용을 해서는 안 됩니다.",
      "",
      "제4조 (커뮤니티와 창작물)",
      "이용자가 게시한 리뷰, 댓글, 창작물의 책임은 이용자에게 있습니다. 비방, 차별, 저작권 침해, 불법 정보, 스팸은 숨김·삭제·이용 제한 대상이 될 수 있습니다.",
      "",
      "제5조 (콘텐츠 권리 및 창작물 100% 창작자 귀속)",
      "작품 메타데이터와 표지 등 원천 콘텐츠 권리는 각 플랫폼과 권리자에게 있습니다. 툰스튜디오가 제작한 UI, 데이터 가공 결과, 편집 콘텐츠의 권리는 서비스 또는 정당한 권리자에게 귀속됩니다. 이용자가 툰스튜디오에서 직접 제작·작성·업로드한 웹툰 원고, 시놉시스, 캐릭터 설정, 브러시·리소스 등 모든 창작물의 저작권과 지식재산권은 100% 창작자 본인에게 귀속되며, 서비스는 이용자의 명시적 사전 동의 없이 미공개 창작물을 외부 AI 모델 학습에 제공하지 않습니다.",
      "",
      "제5조의2 (생성형 AI 이용 사전 고지 및 AI 생성물 저작권 안내 — AI 기본법 제31조)",
      "2026년 1월 22일 시행된 「인공지능 발전과 신뢰 기반 조성 등에 관한 기본법(AI 기본법)」 제31조에 따라, 서비스 내 텍스트 보조, 이미지 생성, 음성 전사·합성, 3D 보조 기능이 생성형 인공지능 기반으로 동작함을 사전에 고지합니다. 기본 원고 보호 경로는 로컬 모델과 학습 비사용 API만 자동 호출하며, 학습이 허용된 무료 티어는 별도 동의 없이 차단합니다. 생성형 AI 결과물을 외부로 반출·다운로드할 때 기계 판독 가능한 생성 표시 메타데이터(예: PNG tEXt 청크·Rights BOM 기록)가 포함될 수 있으며, 현행 저작권법상 인간의 창작적 기여 없이 AI가 단독 생성한 산출물은 배타적 저작권 보호나 등록이 제한될 수 있으므로 상업 연재·출판 전 권리 범위를 확인해야 합니다.",
      "",
      "제6조 (서비스 변경과 중단)",
      "서비스는 운영상 필요에 따라 기능을 변경하거나 일시 중단할 수 있습니다. 중요한 변경은 서비스 내 공지 또는 정책 페이지를 통해 안내합니다.",
      "",
      "제6조의2 (유료 결제·청약철회 및 디지털 콘텐츠 예외 — 전자상거래법)",
      "현재 서비스는 무료 베타로 운영되며 유료 결제·구독·크레딧 기능은 관할 구청 통신판매업 신고 및 별도 안내 완료 후 개시합니다. 유료 서비스 개시 후 이용자는 「전자상거래 등에서의 소비자보호에 관한 법률」 제17조에 따라 결제일(또는 제공 개시일)로부터 7일 이내에 청약철회를 요청할 수 있습니다. 다만 같은 법 제17조 제2항 제5호에 따라 결제 직전 별도 안내·동의 또는 시험 사용 제공을 거쳐 용역이나 디지털 콘텐츠의 제공이 개시된 경우에는 청약철회가 제한될 수 있습니다. 유상 충전 크레딧은 상사소멸시효(5년) 및 잔여분 환불 기준을 따르며, 이벤트·활동으로 무상 지급된 크레딧은 별도 안내 기간(90일) 만료 시 소멸하고 환불되지 않습니다. 만 19세 미만 미성년자가 법정대리인 동의 없이 체결한 유료 결제는 본인 또는 법정대리인이 취소할 수 있습니다.",
      "",
      "제7조 (약관 변경)",
      "약관 변경 시 시행일과 변경 내용을 서비스 내에서 고지합니다. 이용자는 변경된 약관에 동의하지 않을 경우 서비스 이용을 중단할 수 있습니다.",
    ].join("\n"),
  },
  "privacy-policy": {
    policySlug: "privacy-policy",
    name: "개인정보처리방침",
    versionLabel: "내장본 v2026.12.02",
    contentHash: "static-privacy-20261202-toonstudio-pipa-compliance",
    effectiveAt: "2026-12-02T00:00:00.000+09:00",
    source: "static",
    body: [
      "## 1. 수집하는 항목",
      "- 계정 정보: 이메일, 닉네임, 프로필 이미지 또는 소셜 로그인 식별자(Google·GitHub·Kakao·Naver)",
      "- 이용 활동: 리뷰, 별점, 컬렉션, 커뮤니티 게시물, 창작 게시물 등 이용자가 작성한 콘텐츠",
      "- 비즈니스 문의 정보: 담당자 이름, 회신 이메일, 문의 내용과 이용자가 선택해 입력한 회사·기관명 및 웹사이트 주소",
      "- 선택적 미디어·협업 권한 정보: 사용자가 직접 켠 경우의 웹캠 영상 프레임(기기 내 포즈 추적), 마이크 음성 입력(브라우저 음성 인식 또는 서버 경유 음성 전사), WebRTC 실시간 허들 접속용 네트워크 정보(STUN 경유 공인 IP), 외주 링크 열람 시 유출 방지 포렌식 워터마크 세션 식별 해시",
      "- 유료·정산 개시 시(현재 무료 베타 비활성): 결제 승인 식별자, 환불 계좌·정산용 사업자/원천징수 최소 항목(유료화 전 별도 동의 수집)",
      "- 자동 수집 정보: 서비스 운영과 보안에 필요한 최소한의 접속 기록(IP, 요청 시각, 오류 로그)",
      "",
      "## 2. 이용 목적",
      "수집한 정보는 회원 식별, 로그인 유지, 리뷰·커뮤니티·창작 기능 제공, 맞춤 추천, 취향 분석, 운영·보안, 저작권 침해 신고 처리, 일반 문의 응대에 사용합니다. 비즈니스 문의 정보는 투자·IR, 사업 제휴, 콘텐츠·IP 협업, 후원·스폰서십, 자료 및 미팅 요청을 접수·검토하고 필요한 경우 회신하는 데 사용합니다.",
      "",
      "## 3. 브라우저 저장 정보",
      "원고 작업물(OPFS·SQLite WASM), 읽음 상태, 관심 작품, 일부 필터와 표시 설정은 이용자 브라우저 로컬 저장소에 저장되며 명시적 동기화·전송 조작 전까지 서버로 전송되지 않습니다.",
      "",
      "## 4. 기기 내 AI 기능과 MediaPipe",
      "- MediaPipe 포즈·참고 프리셋: 3D 캐릭터 참고 이미지 프리셋 추천 및 웹캠 VRM/마네킹 포즈 추적은 이용자가 화면에서 직접 활성화·동의한 경우에만 Google MediaPipe API를 사용합니다. 웹캠 영상·이미지 픽셀은 기기 메모리 Worker에서 처리되며 툰스튜디오 서버나 영구 저장소에 보관하지 않습니다. MediaPipe API는 앱 식별자, 처리 매체의 일반적 특성, 추론·세션 수, 호스트 환경 등 이용·성능 메타데이터를 처리할 수 있으며, 이용자는 동의하지 않고 수동 프리셋을 사용할 수 있습니다.",
      "- 마이크·음성 전사: 브라우저 내 음성 인식(SpeechRecognition)은 브라우저 제공 엔진을 사용하며, 사용자가 서버 음성 전사 기능을 명시적으로 실행한 경우에만 오디오가 Groq Whisper 또는 Deepgram API로 전송되어 텍스트 변환 후 즉시 폐기됩니다.",
      "- WebRTC 실시간 허들 IP 노출 사전 고지: 실시간 음성·화상 허들 및 P2P 협업은 서버가 통화 내용을 녹음·저장하지 않고 WebRTC DTLS-SRTP 전송 암호화를 사용합니다. 다만 STUN 기반 P2P 연결 특성상 참여자 브라우저 간에 이용자의 실제 공인 IP 주소가 직접 노출될 수 있으므로 참여 전 이 점을 확인하시기 바랍니다.",
      "- 포렌식 워터마크 사전 고지: 외주 검토용 스코프 링크에서 이미지 열람·다운로드를 수행할 때 유출 방지를 위해 열람자 세션 식별 해시가 비가시(LSB) 워터마크로 삽입될 수 있으며, 열람 직전 화면에서 이를 사전 고지합니다.",
      "",
      "## 5. 보유 및 파기",
      "개인정보는 수집 목적 달성 또는 회원 탈퇴 시 지체 없이 파기합니다. 비회원 비즈니스 문의 정보와 저작권 신고 처리 기록은 처리 완료 후 관련 법령(전자상거래법·통신비밀보호법·저작권 분쟁 대응 보존 기준)이 정한 기간 동안만 분리 보관한 뒤 복구 불가능한 방법으로 파기합니다.",
      "",
      "## 6. 개인정보 처리위탁 (개인정보 보호법 제26조)",
      "- onpod (대한민국 서울 리전): Core API 서버 및 PostgreSQL 데이터베이스 호스팅·운영",
      "- Cloudflare, Inc.: 정적 웹·R2 자산 전송, DDoS 방어 및 엣지 보안",
      "- Toss Payments(주) (유료 결제 기능 활성 시): 결제 승인·취소·환불 및 서브몰 정산 처리(현재 무료 베타 비활성)",
      "- Google LLC / GitHub, Inc. / (주)카카오 / 네이버(주): 이용자가 선택한 소셜 로그인 OAuth 본인 인증 연동",
      "",
      "## 7. 개인정보의 국외 이전 (개인정보 보호법 제28조의8)",
      "- Cloudflare, Inc. (미국·글로벌 엣지 / privacyquestions@cloudflare.com): 접속 로그·요청 헤더·선택적 AI 요청 프롬프트(Workers AI)를 TLS 암호화 네트워크로 실시간 전송 / 목적: 웹 전송·보안·학습 비사용(Zero Data Retention) AI 추론 / 보유: 처리 완료 후 즉시 폐기(보안 로그 단기 보관)",
      "- Groq, Inc. (미국 / privacy@groq.com): 사용자가 AI 보조·음성 전사 호출 시 입력 텍스트·오디오를 TLS 암호화 API로 전송 / 목적: 학습 비사용(No-Training) 텍스트 추론·음성 전사 / 보유: 응답 반환 후 즉시 폐기",
      "- Anthropic, PBC (미국 / privacy@anthropic.com · 운영 프리미엄 경로 활성 시): 사용자가 AI 보조 호출 시 입력 프롬프트를 TLS 암호화 API로 전송 / 목적: 상용 학습 비사용 AI 응답 생성 / 보유: API 약관상 남용 모니터링 단기 보관 후 폐기",
      "- Google LLC · GitHub, Inc. (미국): 사용자가 Google 또는 GitHub 소셜 로그인을 직접 선택한 경우 인증 토큰·이메일·프로필 식별자를 OAuth로 전송 / 목적: 회원 로그인 인증 / 보유: 회원 탈퇴 또는 연동 해제 시까지",
      "- 학습 허용 무료 AI 티어 및 외부 BYOK API 안내: 기본 원고 보호 경로는 학습 비사용 API만 자동 호출하며, 학습이 허용된 외부 무료 티어나 중국 리전 API는 기본 차단합니다. 이용자가 별도로 명시 동의(opt-in)하거나 개인 BYOK 키를 연결한 경우 해당 공급자 약관에 따라 국외 이전 및 학습이 적용될 수 있습니다.",
      "- 국외 이전 거부 방법 및 불이익: 이용자는 브라우저 로컬 전용 창작 모드(오프라인/로컬 AI)를 사용하거나 소셜 로그인·클라우드 AI 기능을 이용하지 않음으로써 국외 이전을 거부할 수 있으며, 이 경우 클라우드 AI 보조 및 해외 소셜 로그인 기능만 제한됩니다.",
      "",
      "## 8. 만 14세 미만 아동의 개인정보 보호 (개인정보 보호법 제22조의2)",
      "서비스는 만 14세 미만 아동의 회원가입 또는 개인정보 수집 시 법정대리인의 동의를 확인하는 절차를 거치며, 법정대리인의 동의 없이 만 14세 미만 아동의 개인정보를 수집하지 않습니다. 법정대리인은 아동의 개인정보 열람·정정·삭제·처리정지를 언제든 요청할 수 있습니다.",
      "",
      "## 9. 개인정보의 안전성 확보조치 (개인정보 보호법 제29조)",
      "- 전송 구간 암호화(HTTPS TLS 1.3, WebRTC DTLS-SRTP) 및 인증 토큰·비밀번호 단방향 해시·상수시간 검증 적용",
      "- 최소 권한 기반 접근 통제, 시크릿 분리 관리, 접속 기록 보관 및 위·변조 방지",
      "- 원고·작품 데이터의 브라우저 로컬 우선(OPFS/SQLite) 처리로 서버 개인정보 보관 최소화",
      "",
      "## 10. 이용자의 권리",
      "이용자는 언제든지 자신의 개인정보 열람, 정정, 삭제, 처리정지 및 국외 이전 거부를 요청할 수 있으며, 설정 페이지에서 프로필과 공개 범위를 직접 관리하거나 회원 탈퇴를 진행할 수 있습니다.",
      "",
      "## 11. 개인정보보호책임자(CPO) 및 권익침해 구제기관",
      "- 개인정보보호책임자(CPO): 김희준 (에이치준랩스 대표) / 이메일: blue45f@gmail.com / 전화: 010-3873-4197 / 주소: 서울특별시 송파구 가락로34길 13, 101호(방이동)",
      "- 권익침해 구제기관: 개인정보침해신고센터(한국인터넷진흥원, 국번 없이 118, privacy.kisa.or.kr), 개인정보 분쟁조정위원회(1833-6972, www.kopico.go.kr), 대검찰청 사이버수사과(국번 없이 1301), 경찰청 사이버수사국(국번 없이 182)",
    ].join("\n"),
  },
};

Object.values(STATIC_POLICY_DOCUMENTS).forEach(Object.freeze);
Object.freeze(STATIC_POLICY_DOCUMENTS);

/** Stable frozen identity is needed by consumers and integrity tests. */
export function getStaticPolicyDocument(slug: PolicySlug): PolicyDocument {
  return STATIC_POLICY_DOCUMENTS[slug];
}

/**
 * Decode only an exact copy of the reviewed first-party policy.
 * Arbitrary remote payloads can no longer be promoted to policy authority.
 */
export function parsePolicyDocument(
  payload: unknown,
  slug: PolicySlug,
  allowStatic = false,
): PolicyDocument {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("policy_payload_malformed");
  }

  const doc = payload as Record<string, unknown>;
  const expected = getStaticPolicyDocument(slug);
  if (
    !allowStatic ||
    doc.source !== "static" ||
    doc.policySlug !== slug ||
    doc.name !== expected.name ||
    doc.versionLabel !== expected.versionLabel ||
    doc.contentHash !== expected.contentHash ||
    doc.body !== expected.body ||
    doc.effectiveAt !== expected.effectiveAt
  ) {
    throw new Error("policy_payload_malformed");
  }
  return expected;
}
