#![forbid(unsafe_code)]
//! 스튜디오 스킬 라우터 정적 카탈로그 및 시크릿·이메일·홈 경로 마스킹 유틸리티.

pub(crate) const ENGINE_LABEL: &str =
    "SKR4+ v6.3 29-Format-Envelopes + 80-AST/54-Diag/60-CLI + Realized-Save Idle-Slot LPT CPM WorkPackets";

pub(crate) struct SkillCatalogEntry {
    pub name: &'static str,
    pub folder: &'static str,
    pub phase_order: u32,
    pub phase_id: &'static str,
    pub phase_ko: &'static str,
    pub role: &'static str,
    pub read_only_audit: bool,
    pub verify_cmd: &'static str,
    pub est_tokens: u32,
    pub est_sec: u32,
    pub description: &'static str,
    pub keywords: &'static [&'static str],
    pub gate_ko: &'static str,
}

pub(crate) const CATALOG: &[SkillCatalogEntry] = &[
    SkillCatalogEntry {
        name: "postgres-drizzle-migrations",
        folder: "postgres-drizzle-migrations",
        phase_order: 1,
        phase_id: "design",
        phase_ko: "설계·스키마",
        role: "architect-planner",
        read_only_audit: false,
        verify_cmd: "pnpm --filter api test",
        est_tokens: 920,
        est_sec: 45,
        description: "PostgreSQL + Drizzle 추가형 마이그레이션과 RLS 정책 설계",
        keywords: &[
            "postgres", "postgresql", "drizzle", "드리즐", "수파베이스", "supabase", "스키마",
            "schema", "migration", "마이그레이션", "pgtable", "rls", "42p01", "sql",
        ],
        gate_ko: "추가형 마이그레이션·롤백 안전성 및 RLS 정책 검증",
    },
    SkillCatalogEntry {
        name: "c4-architecture",
        folder: "c4-architecture",
        phase_order: 1,
        phase_id: "design",
        phase_ko: "설계·아키텍처",
        role: "architect-planner",
        read_only_audit: false,
        verify_cmd: "pnpm run validate:architecture",
        est_tokens: 760,
        est_sec: 35,
        description: "C4 컨테이너·컴포넌트 아키텍처 다이어그램 설계",
        keywords: &["mermaid", "c4container", "c4", "아키텍처", "다이어그램", "설계"],
        gate_ko: "컨테이너 경계와 의존성 방향 검증",
    },
    SkillCatalogEntry {
        name: "webgpu-impl-performance",
        folder: "webgpu-impl-performance",
        phase_order: 2,
        phase_id: "implement",
        phase_ko: "핵심 구현",
        role: "core-implementer",
        read_only_audit: false,
        verify_cmd: "pnpm --filter web test",
        est_tokens: 1120,
        est_sec: 60,
        description: "WebGPU WGSL 컴퓨트 셰이더 렌더링 병목 및 GPU 장치 복구 최적화",
        keywords: &[
            "webgpu", "wgsl", "셰이더", "컴퓨트", "렌더링", "병목", "최적화", "gpu",
            "gpudevicelost", "device.lost", "브러시",
        ],
        gate_ko: "GPU 프레임 예산과 장치 손실 복구 검증",
    },
    SkillCatalogEntry {
        name: "toonstudio-2d-brush-canvas-engine",
        folder: "toonstudio-2d-brush-canvas-engine",
        phase_order: 2,
        phase_id: "implement",
        phase_ko: "핵심 구현",
        role: "core-implementer",
        read_only_audit: false,
        verify_cmd: "pnpm --filter web test",
        est_tokens: 1050,
        est_sec: 55,
        description: "웹툰 2D 브러시 캔버스·필압·스트로크 엔진 구현",
        keywords: &["웹툰", "브러시", "캔버스", "스트로크", "brush", "pen", "선화"],
        gate_ko: "브러시 입력 지연 및 캔버스 회귀 검증",
    },
    SkillCatalogEntry {
        name: "toonstudio-opfs-sqlite-durability",
        folder: "toonstudio-opfs-sqlite-durability",
        phase_order: 2,
        phase_id: "implement",
        phase_ko: "핵심 구현",
        role: "core-implementer",
        read_only_audit: false,
        verify_cmd: "pnpm --filter web test",
        est_tokens: 960,
        est_sec: 50,
        description: "SQLite WASM + OPFS 오프라인 PWA 동기화 및 SharedArrayBuffer 워커 내구성",
        keywords: &[
            "opfs", "sqlite", "pwa", "오프라인", "동기화", "sharedarraybuffer", "coop",
            "worker", "내구성", "저장", "복구",
        ],
        gate_ko: "OPFS 저장·복구 및 COOP/COEP 격리 검증",
    },
    SkillCatalogEntry {
        name: "rust-review",
        folder: "rust-review",
        phase_order: 2,
        phase_id: "implement",
        phase_ko: "핵심 구현",
        role: "core-implementer",
        read_only_audit: false,
        verify_cmd: "cargo clippy --all-targets -- -D warnings",
        est_tokens: 880,
        est_sec: 45,
        description: "Rust 소유권·빌림·메모리 레이아웃 및 무안전(forbid unsafe) 최적화",
        keywords: &[".rs", "rust", "cargo", "e0502", "borrow", "crates/", "메모리", "레이아웃"],
        gate_ko: "cargo test 및 clippy -D warnings 통과",
    },
    SkillCatalogEntry {
        name: "korean-typography",
        folder: "korean-typography",
        phase_order: 3,
        phase_id: "polish",
        phase_ko: "UX·다듬기",
        role: "ux-prose-polisher",
        read_only_audit: false,
        verify_cmd: "pnpm --filter web typecheck",
        est_tokens: 700,
        est_sec: 30,
        description: "한글 타이포그래피·서브셋 폰트(pyftsubset)·word-break:keep-all 최적화",
        keywords: &["pyftsubset", "pretendard", "타이포그래피", "한글", "폰트", "woff2", "서체"],
        gate_ko: "한글 어절 줄바꿈 및 웹폰트 서브셋 용량 확인",
    },
    SkillCatalogEntry {
        name: "unslop",
        folder: "unslop",
        phase_order: 3,
        phase_id: "polish",
        phase_ko: "UX·다듬기",
        role: "ux-prose-polisher",
        read_only_audit: false,
        verify_cmd: "pnpm --filter web typecheck",
        est_tokens: 720,
        est_sec: 35,
        description: "UI 슬롭 제거, 간격·위계 정리 및 자연스러운 한국어 카피 다듬기",
        keywords: &["unslop", "슬롭", "간격", "대시보드", "다듬", "바이브코딩", "ui"],
        gate_ko: "시각적 위계와 안티슬롭 체크리스트 통과",
    },
    SkillCatalogEntry {
        name: "startup-financial-modeler",
        folder: "startup-financial-modeler",
        phase_order: 1,
        phase_id: "design",
        phase_ko: "기획·모델링",
        role: "architect-planner",
        read_only_audit: false,
        verify_cmd: "pnpm harness:check",
        est_tokens: 820,
        est_sec: 40,
        description: "사업계획서 PSST·단위 경제성·재무 모델링",
        keywords: &["사업계획서", "재무모델", "psst", "bep", "ltv", "cac"],
        gate_ko: "수치 근거 및 단위 경제성 정합성 확인",
    },
    SkillCatalogEntry {
        name: "playwright-ux-verification",
        folder: "playwright-ux-verification",
        phase_order: 4,
        phase_id: "verify",
        phase_ko: "검증·감사",
        role: "readonly-verifier",
        read_only_audit: true,
        verify_cmd: "pnpm test:a11y",
        est_tokens: 840,
        est_sec: 50,
        description: "Playwright 실브라우저 UX·axe-core WCAG 접근성·LCP 검증",
        keywords: &[
            "playwright", "플레이라이트", "접근성", "axe-core", "wcag", "a11y", "lcp",
            "lighthouse", "hydration", "aria", "color-contrast", "e2e", "검증",
        ],
        gate_ko: "가로 오버플로 0px·axe-core 위반 0건 확인",
    },
    SkillCatalogEntry {
        name: "adversarial-fresh-verifier",
        folder: "adversarial-fresh-verifier",
        phase_order: 4,
        phase_id: "verify",
        phase_ko: "검증·감사",
        role: "readonly-verifier",
        read_only_audit: true,
        verify_cmd: "pnpm harness:verify",
        est_tokens: 860,
        est_sec: 60,
        description: "독립 레드팀 적대적 검증 및 보안·회귀 감사",
        keywords: &[
            "레드팀", "적대적", "보안", "감사", "vuln", "ghsa", "pip-audit", "rekey",
            "algorand", "cosmos", "ibc", "consensus",
        ],
        gate_ko: "독립 공격 시나리오 및 회귀 차단 검증",
    },
    SkillCatalogEntry {
        name: "service-completeness-gate",
        folder: "service-completeness-gate",
        phase_order: 4,
        phase_id: "verify",
        phase_ko: "검증·감사",
        role: "readonly-verifier",
        read_only_audit: true,
        verify_cmd: "pnpm harness:verify",
        est_tokens: 780,
        est_sec: 40,
        description: "프로덕션 준비도·서비스 완성도·모바일/네이티브 진단 게이트",
        keywords: &[
            "프로덕션", "준비도", "완성도", "게이트", "swiftui", "swift", "memgraph",
            "kotlin", "compose", "scrna", "h5ad", "ts2322", "tsx", "감사",
        ],
        gate_ko: "빌드·타입·런타임 완성도 게이트 통과",
    },
];

pub(crate) const IME_REPLACEMENTS: &[(&str, &str)] = &[
    ("ㅈ듀헤ㅕ", "webgpu"),
    ("ㅈ듀혀", "webgpu"),
    ("qmfjtl", "브러시"),
    ("tkdjqrpghlrtj", "사업계획서"),
    ("ㅍㄹㅇㄹㅇㅌ", "플레이라이트"),
];

pub(crate) const FUZZY_REPLACEMENTS: &[(&str, &str)] = &[
    ("브러쉬", "브러시"),
    ("쉐이더", "셰이더"),
    ("수파배이스", "수파베이스"),
    ("드리쥴", "드리즐"),
    ("플래이라이트", "플레이라이트"),
];

pub(crate) fn redact_text(raw: &str) -> String {
    let mut s = redact_private_key_headers(raw);
    s = redact_prefixed_tokens(&s);
    s = redact_bearer_tokens(&s);
    s = redact_emails(&s);
    s = redact_home_skill_paths(&s, "/Users/");
    redact_home_skill_paths(&s, "/home/")
}

fn is_word_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn find_pem_private_key_end(after_begin: &str, label: &str) -> Option<usize> {
    let exact_end = format!("-----END {label}PRIVATE KEY-----");
    if let Some(pos) = after_begin.find(&exact_end) {
        return Some(pos + exact_end.len());
    }
    let mut scan_offset = 0;
    while let Some(rel) = after_begin[scan_offset..].find("-----END ") {
        let start = scan_offset + rel;
        let tail = &after_begin[start + 9..];
        if let Some(end_key) = tail.find("PRIVATE KEY-----") {
            let end_label = &tail[..end_key];
            if end_label.len() <= 40
                && end_label
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b' ')
            {
                return Some(start + 9 + end_key + 16);
            }
        }
        scan_offset = start + 9;
    }
    None
}

fn redact_private_key_headers(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find("-----BEGIN ") {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + 11..];
        if let Some(end) = after.find("PRIVATE KEY-----") {
            let label = &after[..end];
            if label.len() <= 40
                && label
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b' ')
            {
                out.push_str("[비밀값 마스킹됨]");
                let after_begin = &after[end + 16..];
                if let Some(block_end) = find_pem_private_key_end(after_begin, label) {
                    rest = &after_begin[block_end..];
                } else {
                    rest = "";
                }
                continue;
            }
        }
        out.push_str("-----BEGIN ");
        rest = after;
    }
    out.push_str(rest);
    out
}

fn redact_prefixed_tokens(input: &str) -> String {
    const SPECS: &[(&str, usize, bool)] = &[
        ("github_pat_", 20, true),
        ("ghp_", 20, false),
        ("AIza", 24, true),
        ("sk-", 16, true),
    ];
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let at_boundary = i == 0 || !is_word_char(bytes[i - 1]);
        let mut matched = false;
        if at_boundary {
            for &(prefix, min_tail, allow_dash_under) in SPECS {
                if input[i..].starts_with(prefix) {
                    let mut j = i + prefix.len();
                    while j < bytes.len()
                        && (bytes[j].is_ascii_alphanumeric()
                            || (allow_dash_under && matches!(bytes[j], b'_' | b'-')))
                    {
                        j += 1;
                    }
                    let tail_len = j - (i + prefix.len());
                    let end_boundary = j == bytes.len() || !is_word_char(bytes[j]);
                    if tail_len >= min_tail && end_boundary {
                        out.push_str("[비밀값 마스킹됨]");
                        i = j;
                        matched = true;
                        break;
                    }
                }
            }
        }
        if !matched {
            let ch = input[i..].chars().next().unwrap_or('\0');
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

fn redact_bearer_tokens(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let at_boundary = i == 0 || !is_word_char(bytes[i - 1]);
        if at_boundary
            && i + 6 <= bytes.len()
            && bytes[i..i + 6].eq_ignore_ascii_case(b"bearer")
        {
            let mut ws = i + 6;
            while ws < bytes.len() && matches!(bytes[ws], b' ' | b'\t') {
                ws += 1;
            }
            if ws > i + 6 {
                let mut end = ws;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric()
                        || matches!(bytes[end], b'.' | b'_' | b'-'))
                {
                    end += 1;
                }
                let end_boundary = end == bytes.len() || !is_word_char(bytes[end]);
                if end - ws >= 16 && end_boundary {
                    out.push_str("[비밀값 마스킹됨]");
                    i = end;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_email_local(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'%' | b'+' | b'-')
}

fn redact_emails(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if is_email_local(bytes[i]) && (i == 0 || !is_email_local(bytes[i - 1])) {
            let mut local_end = i;
            while local_end < bytes.len() && is_email_local(bytes[local_end]) {
                local_end += 1;
            }
            let local_len = local_end - i;
            if (1..=64).contains(&local_len) && bytes.get(local_end) == Some(&b'@') {
                let mut dom_end = local_end + 1;
                while dom_end < bytes.len()
                    && (bytes[dom_end].is_ascii_alphanumeric() || matches!(bytes[dom_end], b'-' | b'.'))
                {
                    dom_end += 1;
                }
                let domain = &input[local_end + 1..dom_end];
                let parts: Vec<&str> = domain.split('.').collect();
                let valid_dom = parts.len() >= 2
                    && parts.len() <= 9
                    && parts[..parts.len() - 1]
                        .iter()
                        .all(|p| !p.is_empty() && p.len() <= 63)
                    && parts.last().is_some_and(|tld| {
                        (2..=24).contains(&tld.len())
                            && tld.bytes().all(|b| b.is_ascii_alphabetic())
                    });
                if valid_dom {
                    out.push_str("[이메일 비공개]");
                    i = dom_end;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_home_skill_paths(input: &str, prefix: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find(prefix) {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + prefix.len()..];
        let seg_end = after
            .find(['/', '"', ' ', '\t', '\n', '\r'])
            .unwrap_or(after.len());
        let tail = &after[seg_end..];
        if seg_end > 0 && tail.starts_with("/.agents/skills/") {
            out.push_str("~/.agents/skills/");
            rest = &tail["/.agents/skills/".len()..];
        } else {
            out.push_str(prefix);
            rest = after;
        }
    }
    out.push_str(rest);
    out
}
