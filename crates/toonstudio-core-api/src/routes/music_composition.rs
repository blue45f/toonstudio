//! `studio-music` 곡 구조·브리프 검증 및 작곡 프롬프트 빌더.

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use crate::security_middleware::ApiError;

pub(super) struct MoodSpec {
    pub id: &'static str,
    pub style: &'static str,
}

pub(super) const MOODS: &[MoodSpec] = &[
    MoodSpec { id: "romance", style: "tender romantic piano, warm strings, delicate hopeful melody" },
    MoodSpec { id: "action", style: "driving cinematic percussion, tight bass, heroic rhythmic motif" },
    MoodSpec { id: "fantasy", style: "magical orchestral celesta, airy woodwinds, expansive wonder" },
    MoodSpec { id: "thriller", style: "sparse dark suspense, muted pulses, evolving tension without jump-scare peaks" },
    MoodSpec { id: "healing", style: "cozy acoustic guitar, mellow piano, gentle relaxed rhythm" },
    MoodSpec { id: "sad", style: "intimate felt piano, restrained cello, bittersweet unresolved harmony" },
    MoodSpec { id: "comedy", style: "playful pizzicato strings, bouncy clarinet, light comic timing" },
    MoodSpec { id: "epic", style: "triumphant orchestral crescendo, bold brass, emotional soaring melody" },
    MoodSpec { id: "noir", style: "smoky noir jazz, brushed drums, muted trumpet, nocturnal atmosphere" },
    MoodSpec { id: "youth", style: "bright indie pop, uplifting guitar, youthful energetic original hook" },
    MoodSpec { id: "royal", style: "elegant chamber orchestra, harp, graceful waltz pulse, romantic courtly intrigue" },
    MoodSpec { id: "regression", style: "dark clockwork pulses opening into determined cinematic strings and rising synth" },
    MoodSpec { id: "hunter", style: "hybrid orchestral electronics, tactical percussion, heavy low strings, controlled battle energy" },
    MoodSpec { id: "martial", style: "cinematic East Asian ensemble, bamboo flute, plucked zither, powerful frame drums" },
    MoodSpec { id: "horror", style: "minimal horror ambience, bowed textures, distant metallic resonance, slow dread" },
    MoodSpec { id: "school", style: "fresh pop rock, clean guitar, bright drums, innocent melodic lift" },
    MoodSpec { id: "office", style: "polished city pop, warm electric piano, restrained groove, sophisticated romantic tension" },
    MoodSpec { id: "mystery", style: "precise chamber mystery, ticking percussion, evolving motif, revelation without bombast" },
];

pub(super) const PURPOSES: &[(&str, &str)] = &[
    ("bgm", "Understated scene underscore; preserve a clear center and leave space for dialogue and reading concentration."),
    ("ost", "Memorable emotional theme with a clear beginning, development and resolution."),
    ("opening", "Compact opening theme with an original memorable chorus and a decisive ending."),
    ("ending", "Reflective ending theme that extends the final panel's emotion with a gentle resolution."),
    ("trailer", "Build anticipation towards a short climax, a reveal beat and a clean ending."),
];

const INSTRUMENTS: &[(&str, &str)] = &[
    ("piano", "piano"),
    ("strings", "orchestral strings"),
    ("guitar", "acoustic and clean electric guitar"),
    ("synth", "modern synthesizer"),
    ("drums", "drums and cinematic percussion"),
    ("brass", "brass ensemble"),
    ("woodwind", "woodwinds"),
    ("bass", "acoustic or electric bass"),
    (
        "traditional",
        "tasteful Korean and East Asian traditional instruments",
    ),
    ("choir", "wordless cinematic choir texture"),
    ("bells", "celesta and delicate bells"),
    (
        "electronic",
        "precise electronic percussion and sound design",
    ),
];

const INTENSITIES: &[(&str, &str)] = &[
    ("subtle", "Restrained dynamics and sparse arrangement; never compete with dialogue or visual focus."),
    ("balanced", "Balanced arrangement with a readable lead motif and controlled dynamics."),
    ("cinematic", "Layered cinematic arrangement with strong depth while retaining clean separation and safe loudness."),
];

const ARCS: &[(&str, &str)] = &[
    ("steady", "Maintain a stable emotional state with small organic variation."),
    ("build", "Begin lightly and build in clear stages toward the final third."),
    ("twist", "Establish one emotional reading, then pivot convincingly near two-thirds without becoming chaotic."),
    ("resolve", "Carry tension in the first half and resolve it into a lingering, emotionally complete ending."),
];

const LYRIC_LANGUAGES: &[(&str, &str)] = &[("ko", "Korean"), ("en", "English"), ("ja", "Japanese")];

const VOCAL_STYLES: &[(&str, &str)] = &[
    ("bright-heroine", "clear youthful female lead vocal, bright upper register, confident but natural delivery"),
    ("emotional-heroine", "warm expressive female lead vocal, intimate verses, emotionally lifted chorus"),
    ("youthful-hero", "clean youthful male lead vocal, energetic phrasing, open and optimistic chorus"),
    ("power-vocal", "powerful lead vocal with controlled belts, dramatic dynamics and precise diction"),
    ("dreamy-air", "airy ethereal lead vocal, soft breath texture, floating sustained notes without whispering"),
    ("duet", "original male and female duet, alternating lines and a blended chorus with balanced presence"),
];

struct SongStructure {
    id: &'static str,
    label: &'static str,
    hint: &'static str,
    flow15: &'static [&'static str],
    flow30: &'static [&'static str],
    flow45: &'static [&'static str],
    flow60: &'static [&'static str],
}

const SONG_STRUCTURES: &[SongStructure] = &[
    SongStructure {
        id: "anime-op",
        label: "애니 OP 정석",
        hint: "짧은 훅 → 벌스 → 프리코러스 → 큰 후렴",
        flow15: &["Intro", "Chorus", "Outro"],
        flow30: &["Intro", "Verse", "Chorus", "Outro"],
        flow45: &["Intro", "Verse", "Pre-Chorus", "Chorus", "Outro"],
        flow60: &[
            "Intro",
            "Verse",
            "Pre-Chorus",
            "Chorus",
            "Bridge",
            "Final Chorus",
            "Outro",
        ],
    },
    SongStructure {
        id: "anime-ed",
        label: "감성 ED",
        hint: "담담한 벌스 → 감정 후렴 → 잔잔한 여운",
        flow15: &["Intro", "Chorus", "Outro"],
        flow30: &["Intro", "Verse", "Chorus", "Outro"],
        flow45: &["Intro", "Verse", "Chorus", "Bridge", "Outro"],
        flow60: &[
            "Intro",
            "Verse",
            "Chorus",
            "Verse 2",
            "Bridge",
            "Final Chorus",
            "Outro",
        ],
    },
    SongStructure {
        id: "character-song",
        label: "캐릭터 송",
        hint: "인물의 말투와 감정 → 기억에 남는 캐릭터 후렴",
        flow15: &["Intro", "Chorus", "Outro"],
        flow30: &["Intro", "Verse", "Chorus", "Outro"],
        flow45: &["Intro", "Verse", "Pre-Chorus", "Chorus", "Outro"],
        flow60: &[
            "Intro",
            "Verse",
            "Pre-Chorus",
            "Chorus",
            "Verse 2",
            "Final Chorus",
            "Outro",
        ],
    },
    SongStructure {
        id: "battle-insert",
        label: "전투 삽입곡",
        hint: "즉시 긴장 → 폭발적 후렴 → 각성 클라이맥스",
        flow15: &["Intro", "Chorus", "Outro"],
        flow30: &["Intro", "Verse", "Chorus", "Outro"],
        flow45: &["Intro", "Verse", "Chorus", "Bridge", "Final Chorus"],
        flow60: &[
            "Intro",
            "Verse",
            "Pre-Chorus",
            "Chorus",
            "Bridge",
            "Final Chorus",
            "Outro",
        ],
    },
    SongStructure {
        id: "city-pop",
        label: "시티팝 캐릭터 송",
        hint: "도시적 그루브 → 매끈한 벌스 → 밤공기 같은 후렴",
        flow15: &["Intro", "Chorus", "Outro"],
        flow30: &["Intro", "Verse", "Chorus", "Outro"],
        flow45: &["Intro", "Verse", "Pre-Chorus", "Chorus", "Outro"],
        flow60: &[
            "Intro",
            "Verse",
            "Pre-Chorus",
            "Chorus",
            "Bridge",
            "Final Chorus",
            "Outro",
        ],
    },
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawMusicBrief {
    title: String,
    scene: String,
    mood: String,
    purpose: String,
    seconds: i64,
    bpm: i64,
    instruments: Vec<String>,
    vocals: bool,
    lyrics: String,
    #[serde(default)]
    lyrics_language: Option<String>,
    #[serde(default)]
    vocal_style: Option<String>,
    #[serde(default)]
    song_structure: Option<String>,
    #[serde(default)]
    lyric_theme: Option<String>,
    #[serde(rename = "loop")]
    loop_seamless: bool,
    #[serde(default)]
    intensity: Option<String>,
    #[serde(default)]
    arc: Option<String>,
    work_id: String,
    #[serde(default)]
    episode_id: Option<String>,
    rights_confirmed: bool,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ValidMusicBrief {
    pub title: String,
    pub scene: String,
    pub mood: String,
    pub purpose: String,
    pub seconds: u64,
    pub bpm: u64,
    pub instruments: Vec<String>,
    pub vocals: bool,
    pub lyrics: String,
    pub lyrics_language: String,
    pub vocal_style: String,
    pub song_structure: String,
    pub lyric_theme: String,
    #[serde(rename = "loop")]
    pub loop_seamless: bool,
    pub intensity: String,
    pub arc: String,
    pub work_id: String,
    pub episode_id: String,
    pub rights_confirmed: bool,
}

fn clean_text(val: &str, label: &str, max: usize, required: bool) -> Result<String, ApiError> {
    let t = val.trim();
    let count = t.chars().count();
    if count > max || (required && count == 0) {
        let range = if required {
            format!("1~{max}")
        } else {
            format!("최대 {max}")
        };
        return Err(ApiError::bad_request(&format!(
            "{label}은 {range}자까지 입력해 주세요."
        )));
    }
    Ok(t.to_string())
}

fn is_valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn parse_brief(bytes: &[u8]) -> Result<ValidMusicBrief, ApiError> {
    let raw: RawMusicBrief = serde_json::from_slice(bytes)
        .map_err(|_| ApiError::bad_request("음악 설정을 확인해 주세요."))?;
    let title = clean_text(&raw.title, "제목", 80, true)?;
    let scene = clean_text(&raw.scene, "장면 설명", 600, true)?;
    let lyrics = clean_text(&raw.lyrics, "가사", 1200, false)?;
    let lyric_theme = clean_text(
        raw.lyric_theme.as_deref().unwrap_or(""),
        "가사 핵심 주제",
        180,
        false,
    )?;
    let work_id = clean_text(&raw.work_id, "작품 ID", 80, false)?;
    let episode_id = clean_text(
        raw.episode_id.as_deref().unwrap_or(""),
        "회차 ID",
        80,
        false,
    )?;
    let intensity = raw.intensity.unwrap_or_else(|| "balanced".into());
    let arc = raw.arc.unwrap_or_else(|| "steady".into());
    let lyrics_language = raw.lyrics_language.unwrap_or_else(|| "ko".into());
    let vocal_style = raw.vocal_style.unwrap_or_else(|| "bright-heroine".into());
    let song_structure = raw.song_structure.unwrap_or_else(|| "anime-op".into());

    if !work_id.is_empty() && !is_valid_id(&work_id) {
        return Err(ApiError::bad_request("작품 ID 형식을 확인해 주세요."));
    }
    if !episode_id.is_empty() && (!is_valid_id(&episode_id) || work_id.is_empty()) {
        return Err(ApiError::bad_request(if work_id.is_empty() {
            "회차 음악은 먼저 작품에 연결해 주세요."
        } else {
            "회차 ID 형식을 확인해 주세요."
        }));
    }
    if !MOODS.iter().any(|m| m.id == raw.mood) || !PURPOSES.iter().any(|(id, _)| *id == raw.purpose)
    {
        return Err(ApiError::bad_request("분위기와 음악 용도를 선택해 주세요."));
    }
    if !INTENSITIES.iter().any(|(id, _)| *id == intensity) || !ARCS.iter().any(|(id, _)| *id == arc)
    {
        return Err(ApiError::bad_request(
            "음악 강도와 감정 곡선을 선택해 주세요.",
        ));
    }
    if !LYRIC_LANGUAGES.iter().any(|(id, _)| *id == lyrics_language) {
        return Err(ApiError::bad_request("가사 언어를 선택해 주세요."));
    }
    if !VOCAL_STYLES.iter().any(|(id, _)| *id == vocal_style) {
        return Err(ApiError::bad_request("보컬 스타일을 선택해 주세요."));
    }
    if !SONG_STRUCTURES.iter().any(|s| s.id == song_structure) {
        return Err(ApiError::bad_request("곡 구조를 선택해 주세요."));
    }
    if !matches!(raw.seconds, 15 | 30 | 45 | 60) {
        return Err(ApiError::bad_request(
            "음악 길이는 15·30·45·60초 중 선택해 주세요.",
        ));
    }
    if !(60..=180).contains(&raw.bpm) {
        return Err(ApiError::bad_request("템포는 60~180 BPM 범위예요."));
    }
    let uniq: HashSet<&str> = raw.instruments.iter().map(String::as_str).collect();
    if raw.instruments.is_empty()
        || raw.instruments.len() > 4
        || uniq.len() != raw.instruments.len()
        || raw
            .instruments
            .iter()
            .any(|id| !INSTRUMENTS.iter().any(|(k, _)| k == id))
    {
        return Err(ApiError::bad_request(
            "서로 다른 악기를 1~4개 선택해 주세요.",
        ));
    }
    if !raw.rights_confirmed {
        return Err(ApiError::bad_request(
            "원본 콘텐츠 이용 권한과 외부 AI 전송 안내를 확인해 주세요.",
        ));
    }
    if !raw.vocals && !lyrics.is_empty() {
        return Err(ApiError::bad_request("보컬을 켜거나 가사를 지워 주세요."));
    }
    if raw.vocals && lyrics.is_empty() {
        return Err(ApiError::bad_request(
            "보컬 주제가에 사용할 직접 작성한 가사를 입력해 주세요.",
        ));
    }
    Ok(ValidMusicBrief {
        title,
        scene,
        mood: raw.mood,
        purpose: raw.purpose,
        seconds: raw.seconds as u64,
        bpm: raw.bpm as u64,
        instruments: raw.instruments,
        vocals: raw.vocals,
        lyrics,
        lyrics_language,
        vocal_style,
        song_structure,
        lyric_theme,
        loop_seamless: raw.loop_seamless,
        intensity,
        arc,
        work_id,
        episode_id,
        rights_confirmed: true,
    })
}

pub(super) fn build_prompt(b: &ValidMusicBrief) -> String {
    let mood_style = MOODS
        .iter()
        .find(|m| m.id == b.mood)
        .map(|m| m.style)
        .unwrap_or("");
    let purpose_dir = PURPOSES
        .iter()
        .find(|(id, _)| *id == b.purpose)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let int_dir = INTENSITIES
        .iter()
        .find(|(id, _)| *id == b.intensity)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let arc_dir = ARCS
        .iter()
        .find(|(id, _)| *id == b.arc)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let lang = LYRIC_LANGUAGES
        .iter()
        .find(|(id, _)| *id == b.lyrics_language)
        .map(|(_, l)| *l)
        .unwrap_or("Korean");
    let vocal = VOCAL_STYLES
        .iter()
        .find(|(id, _)| *id == b.vocal_style)
        .map(|(_, v)| *v)
        .unwrap_or("");
    let structure = SONG_STRUCTURES.iter().find(|s| s.id == b.song_structure);
    let instr_list: Vec<&str> = b
        .instruments
        .iter()
        .filter_map(|id| INSTRUMENTS.iter().find(|(k, _)| k == id).map(|(_, p)| *p))
        .collect();
    let theme = if b.lyric_theme.is_empty() {
        "derive an original theme from the scene"
    } else {
        b.lyric_theme.as_str()
    };
    let mut lines = vec![
        "Compose a fully original soundtrack for a Korean webtoon.".to_string(),
        "Do not imitate or reference any existing artist, song, franchise theme, copyrighted melody or identifiable voice.".to_string(),
        purpose_dir.to_string(),
        format!("Mood and genre language: {mood_style}. Tempo: approximately {} BPM.", b.bpm),
        int_dir.to_string(),
        arc_dir.to_string(),
        format!("Featured instruments: {}.", instr_list.join(", ")),
        format!("Scene context (creative reference, not literal sound-effect instructions): {}", b.scene),
    ];
    if b.vocals {
        if let Some(st) = structure {
            lines.push(format!(
                "Song structure: {} — {}. Lyric theme or hook idea: {theme}.",
                st.label, st.hint
            ));
        }
        lines.push(format!(
            "Use an original singing voice with clear natural {lang} diction. Vocal direction: {vocal}. For opening, ending and OST uses, shape the song like a concise original animation soundtrack: immediate hook, readable verse-to-chorus lift and a memorable but non-derivative refrain. Sing only these user-provided original lyrics; do not add quoted or copyrighted lyrics:\n{}",
            b.lyrics
        ));
    } else {
        lines.push(
            "Strictly instrumental. No singing, spoken words, chants, humming or vocal samples."
                .into(),
        );
    }
    lines.push(if b.loop_seamless {
        "Create a musically seamless loop: match the ending energy, harmony and ambience to the opening; avoid a final hit or long tail.".into()
    } else {
        "Give the piece an intentional musical ending without cutting off a note.".into()
    });
    lines.push("Keep loudness controlled, transitions smooth and the mix clean for long-form mobile webtoon reading.".into());
    lines.join("\n")
}

pub(super) fn build_composition_plan(b: &ValidMusicBrief) -> Value {
    let mood_style = MOODS
        .iter()
        .find(|m| m.id == b.mood)
        .map(|m| m.style)
        .unwrap_or("");
    let purpose_dir = PURPOSES
        .iter()
        .find(|(id, _)| *id == b.purpose)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let int_dir = INTENSITIES
        .iter()
        .find(|(id, _)| *id == b.intensity)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let arc_dir = ARCS
        .iter()
        .find(|(id, _)| *id == b.arc)
        .map(|(_, d)| *d)
        .unwrap_or("");
    let vocal = VOCAL_STYLES
        .iter()
        .find(|(id, _)| *id == b.vocal_style)
        .map(|(_, v)| *v)
        .unwrap_or("");
    let st = SONG_STRUCTURES
        .iter()
        .find(|s| s.id == b.song_structure)
        .unwrap_or(&SONG_STRUCTURES[0]);
    let flow = match b.seconds {
        0..=15 => st.flow15,
        16..=30 => st.flow30,
        31..=45 => st.flow45,
        _ => st.flow60,
    };
    let weights: Vec<f64> = flow
        .iter()
        .map(|s| {
            if s.contains("Final Chorus") {
                1.5
            } else if s.contains("Chorus") {
                1.35
            } else if s.contains("Verse") {
                1.15
            } else if s.contains("Pre-Chorus") {
                0.8
            } else if s.contains("Bridge") {
                0.95
            } else {
                0.65
            }
        })
        .collect();
    let total_ms = b.seconds * 1_000;
    let dist = total_ms.saturating_sub((flow.len() as u64) * 3_000) as f64;
    let w_sum: f64 = weights.iter().sum();
    let mut durations: Vec<u64> = weights
        .iter()
        .map(|w| 3_000 + ((dist * w / w_sum).floor() as u64))
        .collect();
    let allocated: u64 = durations.iter().sum();
    if let Some(last) = durations.last_mut() {
        *last += total_ms.saturating_sub(allocated);
    }

    let mut section_lines: HashMap<String, Vec<String>> = HashMap::new();
    let mut active = "verse".to_string();
    let has_explicit = b.lyrics.lines().any(|l| {
        let t = l.trim();
        t.starts_with('[') && t.ends_with(']') && t.len() >= 3
    });
    let mut all_lines = Vec::new();
    for raw in b.lyrics.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') && line.len() <= 62 {
            active = norm_section_name(&line[1..line.len() - 1]);
            continue;
        }
        all_lines.push(line.to_string());
        section_lines
            .entry(active.clone())
            .or_default()
            .push(line.to_string());
    }
    let vocal_secs = flow
        .iter()
        .filter(|s| !s.contains("Intro") && !s.contains("Outro"))
        .count()
        .max(1);
    let mut vocal_idx = 0usize;
    let chunks: Vec<Value> = flow.iter().enumerate().map(|(idx, &section)| {
        let key = norm_section_name(section);
        let instr = key == "intro" || key == "outro";
        let mut lines = if instr { Vec::new() } else { section_lines.get(&key).cloned().unwrap_or_default() };
        if !instr && !has_explicit && !all_lines.is_empty() {
            let start = all_lines.len() * vocal_idx / vocal_secs;
            let end = (all_lines.len() * (vocal_idx + 1) / vocal_secs).max(start + 1).min(all_lines.len());
            lines = all_lines.get(start..end).unwrap_or(&[]).to_vec();
        }
        if !instr { vocal_idx += 1; }
        let sec_instr = instr || lines.is_empty();
        let text = if sec_instr {
            let kind = if key == "intro" { "hook" } else if key == "outro" { "ending" } else { "transition" };
            format!("[{section}]\n{{instrumental {kind}}}")
        } else {
            format!("[{section}]\n{}", lines.join("\n"))
        };
        let mut pos_styles: Vec<String> = if idx == 0 {
            let mut v = vec!["fully original animation soundtrack".into(), mood_style.into(), purpose_dir.into(), int_dir.into(), arc_dir.into(), vocal.into(), format!("{} BPM", b.bpm)];
            for id in &b.instruments {
                if let Some((_, p)) = INSTRUMENTS.iter().find(|(k, _)| k == id) { v.push((*p).into()); }
            }
            v.push("polished studio production".into());
            v
        } else { vec![vocal.into(), format!("{} BPM", b.bpm)] };
        for s in section_styles(section) { pos_styles.push((*s).into()); }
        let neg_styles: Vec<&str> = if sec_instr { vec!["vocals", "spoken narration", "new improvised lyrics"] }
        else { vec!["spoken narration", "celebrity voice imitation", "copyrighted melody imitation", "new lyrics not written in the section"] };
        json!({ "text": text, "duration_ms": durations[idx], "positive_styles": pos_styles, "negative_styles": neg_styles, "context_adherence": "high" })
    }).collect();
    json!({ "chunks": chunks })
}

fn norm_section_name(raw: &str) -> String {
    let cleaned: String = raw
        .to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '_' && *c != '-' && !c.is_ascii_digit())
        .collect();
    match cleaned.as_str() {
        "intro" => "intro",
        "verse" | "벌스" => "verse",
        "prechorus" | "프리코러스" => "prechorus",
        "chorus" | "후렴" | "finalchorus" => "chorus",
        "bridge" | "브리지" => "bridge",
        "outro" | "아웃트로" => "outro",
        other => return other.to_string(),
    }
    .to_string()
}

fn section_styles(section: &str) -> &'static [&'static str] {
    if section.contains("Final Chorus") {
        &[
            "largest emotional peak",
            "full-band final chorus",
            "layered backing harmonies",
            "decisive original hook",
        ]
    } else if section.contains("Chorus") {
        &[
            "memorable original chorus",
            "clear melodic lift",
            "fuller arrangement",
            "singable hook",
        ]
    } else if section.contains("Pre-Chorus") {
        &["rising harmony", "building intensity", "drums opening up"]
    } else if section.contains("Bridge") {
        &[
            "contrasting bridge",
            "fresh harmonic color",
            "brief emotional turn",
        ]
    } else if section.contains("Verse") {
        &[
            "clear lead vocal",
            "story-forward phrasing",
            "lighter arrangement than chorus",
        ]
    } else if section.contains("Intro") {
        &["immediate instrumental hook", "recognizable opening motif"]
    } else {
        &["resolved instrumental ending", "clean final cadence"]
    }
}
