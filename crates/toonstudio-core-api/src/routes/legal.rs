//! `legal` 모듈 핸들러 (`/api/legal/policies/:slug`).

use bytes::Bytes;
use serde_json::{json, Value};
use std::sync::OnceLock;

use crate::catalog_store::etag_matches;
use crate::crypto::sha256_hex;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::ApiError;

const POLICY_PREFIX: &str = "/api/legal/policies/";
const LEGAL_CACHE_CONTROL: &str = "public, max-age=300, s-maxage=86400";

struct CachedPolicyPayload {
    body: Bytes,
    etag: String,
}

static TERMS_OF_SERVICE_PAYLOAD: OnceLock<CachedPolicyPayload> = OnceLock::new();
static PRIVACY_POLICY_PAYLOAD: OnceLock<CachedPolicyPayload> = OnceLock::new();

pub fn handle(req: &HttpRequest) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Get && req.method != HttpMethod::Head {
        return Ok(None);
    }
    if !req.normalized_lower_path.starts_with(POLICY_PREFIX) {
        return Ok(None);
    }
    let Some(slug) = req.path.get(POLICY_PREFIX.len()..) else {
        return Ok(None);
    };
    if slug.is_empty() || slug.contains('/') {
        return Ok(None);
    }
    let Some(cached) = resolve_cached_policy(slug) else {
        return Err(ApiError::new(404, json!({ "error": "policy_not_found" })));
    };
    let mut res = if matches_if_none_match(req, &cached.etag) {
        HttpResponse::empty(304)
    } else {
        HttpResponse::text(200, "application/json; charset=utf-8", cached.body.clone())
    };
    res.set_static_header("Cache-Control", LEGAL_CACHE_CONTROL);
    res.set_static_header("Vary", "Accept-Encoding");
    res.set_static_name_header("ETag", &cached.etag);
    Ok(Some(res))
}

fn matches_if_none_match(req: &HttpRequest, etag: &str) -> bool {
    req.headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("if-none-match"))
        .any(|(_, v)| etag_matches(v, etag))
}

fn build_cached_policy(doc: Value) -> CachedPolicyPayload {
    let json_bytes = serde_json::to_vec(&doc).unwrap_or_else(|_| b"{}".to_vec());
    let digest = sha256_hex(&json_bytes);
    let etag = format!("W/\"{}\"", &digest[..24]);
    CachedPolicyPayload {
        body: Bytes::from(json_bytes),
        etag,
    }
}

fn resolve_cached_policy(slug: &str) -> Option<&'static CachedPolicyPayload> {
    match slug {
        "terms-of-service" => Some(TERMS_OF_SERVICE_PAYLOAD.get_or_init(|| {
            build_cached_policy(json!({
                "policySlug": "terms-of-service",
                "name": "이용약관",
                "versionLabel": "내장본 v2026.12.17 · 베타·사업 결정 반영",
                "contentHash": "static-terms-20261217-beta-business-decisions",
                "effectiveAt": "2026-12-02T00:00:00.000+09:00",
                "source": "static",
                "body": TERMS_OF_SERVICE_BODY,
            }))
        })),
        "privacy-policy" => Some(PRIVACY_POLICY_PAYLOAD.get_or_init(|| {
            build_cached_policy(json!({
                "policySlug": "privacy-policy",
                "name": "개인정보처리방침",
                "versionLabel": "내장본 v2026.12.09 · AI 전송 안내 보완",
                "contentHash": "static-privacy-20261209-ai-transmission-notice",
                "effectiveAt": "2026-12-02T00:00:00.000+09:00",
                "source": "static",
                "body": PRIVACY_POLICY_BODY,
            }))
        })),
        _ => None,
    }
}

const TERMS_OF_SERVICE_BODY: &str = concat!(
    "정책 시행일: 2026-12-02 / AI 전송 안내 보완일: 2026-12-09 / 베타 상태와 사업 결정 반영일: 2026-12-17. OpenRouter의 개정 데이터 처리계약 시행일인 2027-01-10은 이 약관의 기존 시행일과 구별됩니다.\n",
    "\n",
    "제1조 (목적)\n",
    "본 약관은 툰스튜디오(에이치준랩스)가 제공하는 웹툰·웹소설 통합 색인, 검색, 랭킹, 리뷰, 커뮤니티 및 창작 도구 이용과 관련하여 서비스와 이용자 간의 권리·의무 및 책임사항을 정합니다.\n",
    "\n",
    "제2조 (서비스의 성격)\n",
    "서비스는 공개 카탈로그 정보를 정리해 작품 발견을 돕는 색인·추천 도구이자 로컬 우선 웹툰 창작 스튜디오입니다. 서비스는 타사 작품의 본편 이미지나 텍스트를 호스팅하거나 재배포하지 않으며, 실제 열람은 각 원 플랫폼 링크를 통해 이루어집니다.\n",
    "\n",
    "제2조의2 (베타·시범 서비스 상태)\n",
    "현재 툰스튜디오는 정식 서비스 전, 상업화 이전의 베타·시범 서비스 기간입니다. 베타 기간에는 실결제가 없으며 유료 구독·크레딧 충전·소재 거래·API 과금은 개시하지 않습니다. 이 약관에 적힌 상업 이용, 크레딧 만료, 서비스 종료 보장, 소재 마켓 배분, API 한도 규정은 정식 서비스 기준의 확정 규정으로, 실제 적용은 정식 서비스 개시와 함께 별도 안내 후 시작합니다. 베타 기간 중 기능과 화면은 예고 없이 바뀔 수 있습니다.\n",
    "\n",
    "제3조 (계정과 이용자 책임)\n",
    "이용자는 정확한 계정 정보를 유지해야 하며 타인의 권리 침해, 서비스 운영 방해, 불법 정보 게시, 자동화 남용을 해서는 안 됩니다.\n",
    "\n",
    "제4조 (커뮤니티와 창작물)\n",
    "이용자가 게시한 리뷰, 댓글, 창작물의 책임은 이용자에게 있습니다. 비방, 차별, 저작권 침해, 불법 정보, 스팸은 숨김·삭제·이용 제한 대상이 될 수 있습니다.\n",
    "\n",
    "제5조 (콘텐츠 권리 및 창작물 100% 창작자 귀속)\n",
    "작품 메타데이터와 표지 등 원천 콘텐츠 권리는 각 플랫폼과 권리자에게 있습니다. 툰스튜디오가 제작한 UI, 데이터 가공 결과, 편집 콘텐츠의 권리는 서비스 또는 정당한 권리자에게 귀속됩니다. 이용자가 툰스튜디오에서 직접 제작·작성·업로드한 웹툰 원고, 시놉시스, 캐릭터 설정, 브러시·리소스 등 모든 창작물의 저작권과 지식재산권은 100% 창작자 본인에게 귀속되며, 서비스는 이용자의 명시적 사전 동의 없이 미공개 창작물을 외부 AI 모델 학습에 제공하지 않습니다. 정식 서비스 기준 규정으로, 무료·유료 플랜 모두 생성물의 상업 이용을 허용합니다. 다만 연재 플랫폼별 AI 정책 확인과 회차별 AI 사용 기록 제출은 이용자 책임이며, 배경·폰트 등 소재의 권리는 소재별 라이선스를 따릅니다.\n",
    "\n",
    "제5조의2 (생성형 AI 이용 사전 고지 및 AI 생성물 저작권 안내 — AI 기본법 제31조)\n",
    "2026년 1월 22일 시행된 「인공지능 발전과 신뢰 기반 조성 등에 관한 기본법(AI 기본법)」 제31조에 따라, 서비스 내 텍스트 보조, 이미지 생성, 음성 전사·합성, 3D 보조 기능이 생성형 인공지능 기반으로 동작함을 사전에 고지합니다. 클라우드 AI를 실행하면 해당 기능에 필요한 입력이 선택한 처리 경로로 전송됩니다. 생성형 AI 결과물을 외부로 반출·다운로드할 때 기계 판독 가능한 생성 표시 메타데이터(예: PNG tEXt 청크·Rights BOM 기록)가 포함될 수 있으며, 현행 저작권법상 인간의 창작적 기여 없이 AI가 단독 생성한 산출물은 배타적 저작권 보호나 등록이 제한될 수 있으므로 상업 연재·출판 전 권리 범위를 확인해야 합니다.\n",
    "\n",
    "제5조의3 (외부 AI 전송과 원고 보호)\n",
    "학습 비사용과 처리 후 무보관은 서로 다른 조건입니다. 개인 API 키(BYOK) 등록이나 유료 사용 동의만으로 외부 제공업체의 데이터 처리 조건을 확인한 것으로 보지 않습니다. OpenRouter를 통한 텍스트 요청은 계정 데이터 설정 재확인, 허용한 하위 제공업체, 요청별 자료 구분과 정책 확인이 갖춰진 경우에만 사용할 수 있습니다. 기존 연결에도 재확인이 필요하며, 확인되지 않은 요청이나 지원하지 않는 개인정보·민감정보 포함 요청은 이 경로에서 처리하지 않습니다. 데이터 보호 조건을 충족하는 경로가 없으면 조건을 낮춰 다른 업체로 보내지 않고 해당 경로를 중지합니다. 자세한 전송 항목, 보관 예외와 이용 거부 방법은 개인정보처리방침에서 안내합니다. 입력은 학습에 쓰지 않는 것이 원칙이며, 명시 동의한 경우에만 사용합니다. 동의를 철회하면 원본 삭제와 다음 학습부터의 제외, 해당 데이터로 만든 개인 모델 폐기를 30일 안에 처리합니다.\n",
    "\n",
    "제6조 (서비스 변경과 중단)\n",
    "서비스는 운영상 필요에 따라 기능을 변경하거나 일시 중단할 수 있습니다. 중요한 변경은 서비스 내 공지 또는 정책 페이지를 통해 안내합니다. 정식 서비스 기준 규정으로, 서비스를 종료할 때는 종료 90일 전에 공지하고, 종료 후 180일간 작품·캐릭터·소재 내보내기를 제공하며, 미사용 구매 크레딧은 환불합니다.\n",
    "\n",
    "제6조의2 (유료 결제·청약철회 및 디지털 콘텐츠 예외 — 전자상거래법)\n",
    "현재 서비스는 무료 베타로 운영되며 유료 결제·구독·크레딧 기능은 관할 구청 통신판매업 신고 및 별도 안내 완료 후 개시합니다. 유료 서비스 개시 후 이용자는 「전자상거래 등에서의 소비자보호에 관한 법률」 제17조에 따라 결제일(또는 제공 개시일)로부터 7일 이내에 청약철회를 요청할 수 있습니다. 다만 같은 법 제17조 제2항 제5호에 따라 결제 직전 별도 안내·동의 또는 시험 사용 제공을 거쳐 용역이나 디지털 콘텐츠의 제공이 개시된 경우에는 청약철회가 제한될 수 있습니다. 정식 서비스 기준 규정으로, 구매한 크레딧은 만료되지 않고 구독에 포함된 크레딧은 90일 이월 후 만료됩니다. 생성이 실패하면 예약한 크레딧은 자동으로 해제·환불됩니다. 만 19세 미만 미성년자가 법정대리인 동의 없이 체결한 유료 결제는 본인 또는 법정대리인이 취소할 수 있습니다.\n",
    "\n",
    "제6조의3 (소재 마켓 배분과 API 한도 — 정식 서비스 기준)\n",
    "소재 마켓이 정식 개시되면 판매 금액은 창작자 70%, 플랫폼 30%로 배분하며 플랫폼 몫에는 검수·결제·정산 비용이 포함됩니다. API는 Free 플랜에는 제공하지 않고, 개인 플랜은 분당 10회·일 200회, 팀 플랜은 분당 60회·일 2,000회까지 제공하며 제작사 플랜은 협의로 정합니다. 모든 API 호출은 크레딧 견적·승인 게이트를 거칩니다. 베타 기간에는 마켓 거래와 API 과금이 없습니다.\n",
    "\n",
    "제7조 (약관 변경)\n",
    "약관 변경 시 시행일과 변경 내용을 서비스 내에서 고지합니다. 이용자는 변경된 약관에 동의하지 않을 경우 서비스 이용을 중단할 수 있습니다.",
);

const PRIVACY_POLICY_BODY: &str = concat!(
    "정책 시행일: 2026-12-02 / AI 전송 안내 보완일: 2026-12-09 / 베타 상태와 사업 결정 반영일: 2026-12-17. OpenRouter의 개정 데이터 처리계약은 2027-01-10 시행 예정이며, 이 방침의 기존 시행일을 변경하는 표기가 아닙니다.\n",
    "\n",
    "## 1. 수집하는 항목\n",
    "- 계정 정보: 이메일, 닉네임, 프로필 이미지 또는 소셜 로그인 식별자(Google·GitHub·Kakao·Naver)\n",
    "- 이용 활동: 리뷰, 별점, 컬렉션, 커뮤니티 게시물, 창작 게시물 등 이용자가 작성한 콘텐츠\n",
    "- 비즈니스 문의 정보: 담당자 이름, 회신 이메일, 문의 내용과 이용자가 선택해 입력한 회사·기관명 및 웹사이트 주소\n",
    "- 선택적 미디어·협업 권한 정보: 사용자가 직접 켠 경우의 웹캠 영상 프레임(기기 내 포즈 추적), 마이크 음성 입력(브라우저 음성 인식 또는 서버 경유 음성 전사), WebRTC 실시간 허들 접속용 네트워크 정보(STUN 경유 공인 IP), 외주 링크 열람 시 유출 방지 포렌식 워터마크 세션 식별 해시\n",
    "- 선택적 클라우드 AI 입력: 이용자가 실행한 기능에 따라 지시문, 대화 문맥, 선택한 원고·이미지·참고자료 또는 음성. 실제 전송 항목은 해당 기능의 안내와 선택한 처리 경로에 따릅니다.\n",
    "- 유료·정산 개시 시(현재 무료 베타 비활성): 결제 승인 식별자, 환불 계좌·정산용 사업자/원천징수 최소 항목(유료화 전 별도 동의 수집)\n",
    "- 자동 수집 정보: 서비스 운영과 보안에 필요한 최소한의 접속 기록(IP, 요청 시각, 오류 로그)\n",
    "\n",
    "## 2. 이용 목적\n",
    "수집한 정보는 회원 식별, 로그인 유지, 리뷰·커뮤니티·창작 기능 제공, 맞춤 추천, 취향 분석, 운영·보안, 저작권 침해 신고 처리, 일반 문의 응대에 사용합니다. 비즈니스 문의 정보는 투자·IR, 사업 제휴, 콘텐츠·IP 협업, 후원·스폰서십, 자료 및 미팅 요청을 접수·검토하고 필요한 경우 회신하는 데 사용합니다.\n",
    "\n",
    "## 3. 브라우저 저장 정보\n",
    "원고 작업물(OPFS·SQLite WASM), 읽음 상태, 관심 작품, 일부 필터와 표시 설정은 이용자 브라우저 로컬 저장소에 저장되며 명시적 동기화·전송 조작 전까지 서버로 전송되지 않습니다.\n",
    "\n",
    "## 4. 기기 내 AI 기능과 MediaPipe\n",
    "- MediaPipe 포즈·참고 프리셋: 3D 캐릭터 참고 이미지 프리셋 추천 및 웹캠 VRM/마네킹 포즈 추적은 이용자가 화면에서 직접 활성화·동의한 경우에만 Google MediaPipe API를 사용합니다. 웹캠 영상·이미지 픽셀은 기기 메모리 Worker에서 처리되며 툰스튜디오 서버나 영구 저장소에 보관하지 않습니다. MediaPipe API는 앱 식별자, 처리 매체의 일반적 특성, 추론·세션 수, 호스트 환경 등 이용·성능 메타데이터를 처리할 수 있으며, 이용자는 동의하지 않고 수동 프리셋을 사용할 수 있습니다.\n",
    "- 마이크·음성 전사: 브라우저 내 음성 인식(SpeechRecognition)은 브라우저 제공 엔진을 사용하며, 사용자가 서버 음성 전사 기능을 명시적으로 실행한 경우에만 오디오가 Groq Whisper 또는 Deepgram API로 전송되어 텍스트로 변환됩니다. 외부 제공업체의 보관·삭제 조건은 선택한 서비스의 약관과 계정 설정에 따르며, 응답 반환만으로 모든 외부 사본이 즉시 삭제됐다고 보장하지 않습니다.\n",
    "- WebRTC 실시간 허들 IP 노출 사전 고지: 실시간 음성·화상 허들 및 P2P 협업은 서버가 통화 내용을 녹음·저장하지 않고 WebRTC DTLS-SRTP 전송 암호화를 사용합니다. 다만 STUN 기반 P2P 연결 특성상 참여자 브라우저 간에 이용자의 실제 공인 IP 주소가 직접 노출될 수 있으므로 참여 전 이 점을 확인하시기 바랍니다.\n",
    "- 포렌식 워터마크 사전 고지: 외주 검토용 스코프 링크에서 이미지 열람·다운로드를 수행할 때 유출 방지를 위해 열람자 세션 식별 해시가 비가시(LSB) 워터마크로 삽입될 수 있으며, 열람 직전 화면에서 이를 사전 고지합니다.\n",
    "\n",
    "## 5. 보유 및 파기\n",
    "개인정보는 수집 목적 달성 또는 회원 탈퇴 시 지체 없이 파기합니다. 비회원 비즈니스 문의 정보와 저작권 신고 처리 기록은 처리 완료 후 관련 법령(전자상거래법·통신비밀보호법·저작권 분쟁 대응 보존 기준)이 정한 기간 동안만 분리 보관한 뒤 복구 불가능한 방법으로 파기합니다.\n",
    "\n",
    "## 6. 개인정보 처리위탁 (개인정보 보호법 제26조)\n",
    "- onpod (대한민국 서울 리전): Core API 서버 및 PostgreSQL 데이터베이스 호스팅·운영\n",
    "- Cloudflare, Inc.: 정적 웹·R2 자산 전송, DDoS 방어 및 엣지 보안\n",
    "- Toss Payments(주) (유료 결제 기능 활성 시): 결제 승인·취소·환불 및 서브몰 정산 처리(현재 무료 베타 비활성)\n",
    "- Google LLC / GitHub, Inc. / (주)카카오 / 네이버(주): 이용자가 선택한 소셜 로그인 OAuth 본인 인증 연동\n",
    "\n",
    "## 7. 개인정보의 국외 이전 (개인정보 보호법 제28조의8)\n",
    "- Cloudflare, Inc. (미국·글로벌 엣지 / privacyquestions@cloudflare.com): 접속 로그·요청 헤더·선택적 AI 요청 프롬프트(Workers AI)를 TLS 암호화 네트워크로 실시간 전송 / 목적: 웹 전송·보안 및 선택한 AI 추론 / 보유: 접속·보안 기록과 AI 입력·출력에 적용되는 각각의 약관 및 계정 설정에 따름\n",
    "- Groq, Inc. (미국 / privacy@groq.com): 사용자가 AI 보조·음성 전사 호출 시 입력 텍스트·오디오를 TLS 암호화 API로 전송 / 목적: 텍스트 추론·음성 전사 / 보유: 해당 API 약관 및 계정의 보관·보안 설정에 따름. 학습 비사용이 모든 기록의 즉시 삭제를 의미하지는 않음\n",
    "- Anthropic, PBC (미국 / privacy@anthropic.com · 운영 프리미엄 경로 활성 시): 사용자가 AI 보조 호출 시 입력 프롬프트를 TLS 암호화 API로 전송 / 목적: 상용 학습 비사용 AI 응답 생성 / 보유: API 약관상 남용 모니터링 단기 보관 후 폐기\n",
    "- OpenRouter, Inc. 및 요청을 처리하는 하위 AI 제공업체(연결·정책 확인 후 활성화한 경우): 사용자가 요청한 텍스트 생성·분석에 필요한 지시문과 대화 문맥을 TLS 암호화 API로 전송합니다. OpenRouter는 미국 사업자이며 실제 처리 지역은 선택한 엔드포인트와 하위 제공업체에 따라 달라집니다. 일반 openrouter.ai 경로는 global 경로로, 미국 전용 또는 국내 처리로 보장되지 않습니다. 제공업체별 처리 정보는 https://openrouter.ai/providers, OpenRouter의 개인정보처리방침은 https://openrouter.ai/privacy 에서 확인할 수 있습니다.\n",
    "- Google LLC · GitHub, Inc. (미국): 사용자가 Google 또는 GitHub 소셜 로그인을 직접 선택한 경우 인증 토큰·이메일·프로필 식별자를 OAuth로 전송 / 목적: 회원 로그인 인증 / 보유: 회원 탈퇴 또는 연동 해제 시까지\n",
    "- 외부 무료 AI 티어 및 BYOK 안내: 기본 원고 보호 경로에서 학습이 허용되거나 데이터 조건이 확인되지 않은 무료 제공업체는 별도 선택 없이 사용하지 않습니다. 별도 선택이나 개인 키 연결 후에도 해당 경로의 데이터 보호 조건을 충족해야 합니다. 특히 OpenRouter 연결은 기존 무료 티어 동의나 비용 동의와 별도로 계정 설정과 하위 제공업체를 다시 확인해야 합니다.\n",
    "- 국외 이전 거부 방법 및 불이익: 이용자는 해당 클라우드 AI 기능 또는 해외 소셜 로그인을 사용하지 않을 수 있습니다. 이 경우 관련 온라인 기능은 제한되지만 브라우저에 보관한 원고의 로컬 편집은 계속 사용할 수 있습니다. 로컬 편집 가능 여부와 기기 내 LLM 제공 여부는 별개입니다.\n",
    "\n",
    "## 7.1. OpenRouter 전송 조건과 보관 범위\n",
    "- 연결을 설정하는 이용자 또는 운영자는 학습 이용, 입력·출력 로깅, Safety Retention, 임시 결과 저장 등 계정 설정을 직접 확인해야 합니다. 설정 화면의 확인은 이 내용을 확인했다는 진술이며, 툰스튜디오가 외부 계정을 독립적으로 조사했거나 제공업체의 실제 삭제를 검증했다는 의미는 아닙니다.\n",
    "- 이 보호 경로는 공개 자료 또는 개인정보가 없는 비공개 창작 텍스트를 대상으로 합니다. 비밀번호·인증코드·API 키·결제카드 전체번호를 지시문이나 첨부자료에 넣을 수 없습니다. 개인정보·민감정보 요청, 확인되지 않은 자료 구분, 이미지·음성·영상·웹검색·플러그인·도구 요청은 별도 지원·검증 전까지 이 경로에서 제한됩니다. 자동 검사가 모든 개인정보를 찾아낸다고 보장하지 않으므로 입력 범위를 직접 확인해야 합니다.\n",
    "- OpenRouter의 학습 거부와 ZDR 요청을 함께 적용해도 계정에서 Safety Retention을 허용했거나 별도 로깅·저장을 켜면 보관 조건이 달라질 수 있습니다. API 요청 제한과 외부 계정 확인은 함께 필요합니다. 요청 수·토큰·지연시간 등 운영 메타데이터, 인메모리 처리와 법적 보존·CSAM 검토 예외까지 모두 없어지는 것은 아닙니다.\n",
    "- 2027-01-10 시행 예정 DPA는 생성 결과의 재접근 등을 위한 최대 48시간 임시 보관을 별도 조건으로 규정합니다. 이는 모든 요청이 48시간 저장된다는 뜻은 아니며, 이 보호 경로는 해당 저장 기능을 끈 상태를 확인하도록 요구합니다. 원문: https://openrouter.ai/assets/data-processing-agreement.pdf . 개인정보 보호 설정 안내: https://openrouter.ai/docs/guides/features/zdr .\n",
    "\n",
    "## 8. 만 14세 미만 아동의 개인정보 보호 (개인정보 보호법 제22조의2)\n",
    "서비스는 만 14세 미만 아동의 회원가입 또는 개인정보 수집 시 법정대리인의 동의를 확인하는 절차를 거치며, 법정대리인의 동의 없이 만 14세 미만 아동의 개인정보를 수집하지 않습니다. 법정대리인은 아동의 개인정보 열람·정정·삭제·처리정지를 언제든 요청할 수 있습니다.\n",
    "\n",
    "## 9. 개인정보의 안전성 확보조치 (개인정보 보호법 제29조)\n",
    "- 전송 구간 암호화(HTTPS TLS 1.3, WebRTC DTLS-SRTP) 및 인증 토큰·비밀번호 단방향 해시·상수시간 검증 적용\n",
    "- 최소 권한 기반 접근 통제, 시크릿 분리 관리, 접속 기록 보관 및 위·변조 방지\n",
    "- 원고·작품 데이터의 브라우저 로컬 우선(OPFS/SQLite) 처리로 서버 개인정보 보관 최소화\n",
    "\n",
    "## 10. 이용자의 권리\n",
    "이용자는 언제든지 자신의 개인정보 열람, 정정, 삭제, 처리정지 및 국외 이전 거부를 요청할 수 있으며, 설정 페이지에서 프로필과 공개 범위를 직접 관리하거나 회원 탈퇴를 진행할 수 있습니다.\n",
    "\n",
    "## 11. 개인정보보호책임자(CPO) 및 권익침해 구제기관\n",
    "- 개인정보보호책임자(CPO): 김희준 (에이치준랩스 대표) / 이메일: blue45f@gmail.com / 전화: 010-3873-4197 / 주소: 서울특별시 송파구 가락로34길 13, 101호(방이동)\n",
    "- 권익침해 구제기관: 개인정보침해신고센터(한국인터넷진흥원, 국번 없이 118, privacy.kisa.or.kr), 개인정보 분쟁조정위원회(1833-6972, www.kopico.go.kr), 대검찰청 사이버수사과(국번 없이 1301), 경찰청 사이버수사국(국번 없이 182)",
);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::ResponseBody;

    fn make_req(method: HttpMethod, path: &str, headers: &[(&str, &str)]) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.to_string(),
            path: path.to_string(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: Default::default(),
            headers: headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            body: Bytes::new(),
        }
    }

    fn header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers
            .iter()
            .find_map(|(k, v)| k.eq_ignore_ascii_case(name).then_some(v.as_ref()))
    }

    #[test]
    fn legal_policies_emit_deterministic_etag_and_handle_if_none_match_304() {
        let tos_path = "/api/legal/policies/terms-of-service";
        let priv_path = "/api/legal/policies/privacy-policy";
        let first = handle(&make_req(HttpMethod::Get, tos_path, &[]))
            .unwrap()
            .unwrap();
        let second = handle(&make_req(HttpMethod::Get, tos_path, &[]))
            .unwrap()
            .unwrap();
        let priv_res = handle(&make_req(HttpMethod::Get, priv_path, &[]))
            .unwrap()
            .unwrap();

        let tos_etag = header(&first, "etag").expect("terms etag").to_string();
        assert!(tos_etag.starts_with("W/\""));
        assert_eq!(header(&second, "etag"), Some(tos_etag.as_str()));
        assert_ne!(header(&priv_res, "etag"), Some(tos_etag.as_str()));
        assert_eq!(header(&first, "cache-control"), Some(LEGAL_CACHE_CONTROL));
        assert_eq!(header(&first, "vary"), Some("Accept-Encoding"));

        let strong = tos_etag.strip_prefix("W/").unwrap();
        for (method, hdrs) in [
            (HttpMethod::Get, vec![("if-none-match", tos_etag.as_str())]),
            (HttpMethod::Get, vec![("If-None-Match", strong)]),
            (HttpMethod::Get, vec![("if-none-match", "\"stale\", *")]),
            (
                HttpMethod::Get,
                vec![
                    ("if-none-match", "\"old\""),
                    ("if-none-match", tos_etag.as_str()),
                ],
            ),
            (HttpMethod::Head, vec![("if-none-match", tos_etag.as_str())]),
        ] {
            let res = handle(&make_req(method, tos_path, &hdrs))
                .unwrap()
                .unwrap();
            assert_eq!(res.status, 304);
            assert_eq!(header(&res, "etag"), Some(tos_etag.as_str()));
            assert_eq!(header(&res, "cache-control"), Some(LEGAL_CACHE_CONTROL));
            assert_eq!(header(&res, "vary"), Some("Accept-Encoding"));
            assert!(header(&res, "content-type").is_none());
            assert!(matches!(res.body, ResponseBody::Bytes(b) if b.is_empty()));
        }

        let stale = handle(&make_req(
            HttpMethod::Get,
            tos_path,
            &[("if-none-match", "\"stale\"")],
        ))
        .unwrap()
        .unwrap();
        assert_eq!(stale.status, 200);
        assert_eq!(header(&stale, "etag"), Some(tos_etag.as_str()));
        assert!(matches!(stale.body, ResponseBody::Bytes(b) if !b.is_empty()));

        let missing = handle(&make_req(
            HttpMethod::Get,
            "/api/legal/policies/unknown-slug",
            &[],
        ));
        assert!(matches!(missing, Err(err) if err.status == 404));
    }
}
