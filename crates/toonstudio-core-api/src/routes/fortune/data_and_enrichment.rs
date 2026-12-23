#![forbid(unsafe_code)]
//! 운세 정적 데이터(캐릭터 4종 · 메이저 아르카나 22장), UTF-16 FNV-1a + Mulberry32 PRNG,
//! 결정적 콘티·패널 파서.

use serde::Serialize;
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FortuneCharacter {
    pub id: &'static str,
    pub name: &'static str,
    pub origin: &'static str,
    pub greeting: &'static str,
    pub avatar_url: &'static str,
}

pub(super) const CHARACTERS: [FortuneCharacter; 4] = [
    FortuneCharacter {
        id: "ara",
        name: "사서 아라",
        origin: "ToonStudio",
        greeting: "어서 오세요. 당신의 운명이 적힌 기록을 찾고 계셨나요? 차분하게 한 장씩 읽어드릴게요.",
        avatar_url: "/images/characters/ara.jpg",
    },
    FortuneCharacter {
        id: "danwoo",
        name: "도깨비 단우",
        origin: "ToonStudio",
        greeting: "오호라, 인간이 내 소문을 듣고 찾아왔나? 오늘 네 운이 대박인지 쪽박인지 내가 한번 봐주지!",
        avatar_url: "/images/characters/danwoo.jpg",
    },
    FortuneCharacter {
        id: "leona",
        name: "점술가 레오나",
        origin: "ToonStudio",
        greeting: "별들이 오늘 밤 유난히 반짝이네요. 당신의 별자리가 가리키는 미래를 엿볼 준비가 되셨나요?",
        avatar_url: "/images/characters/leona.jpg",
    },
    FortuneCharacter {
        id: "gaon",
        name: "검객 가온",
        origin: "ToonStudio",
        greeting: "운명 따위, 칼 한 자루로 베어버릴 뿐. 하지만 굳이 길을 묻겠다면 검끝이 가리키는 곳을 말해주지.",
        avatar_url: "/images/characters/gaon.jpg",
    },
];

pub(super) struct MajorArcanaDef {
    pub id: u8,
    pub name: &'static str,
    pub name_en: &'static str,
    pub keywords: &'static [&'static str],
    pub reversed: &'static [&'static str],
}

pub(super) const MAJOR_ARCANA: [MajorArcanaDef; 22] = [
    MajorArcanaDef { id: 0, name: "광대", name_en: "The Fool", keywords: &["시작", "자유", "모험", "무모함"], reversed: &["경솔", "망설임", "무책임"] },
    MajorArcanaDef { id: 1, name: "마법사", name_en: "The Magician", keywords: &["창조", "재능", "기술", "자신감"], reversed: &["속임수", "미숙", "자만"] },
    MajorArcanaDef { id: 2, name: "여사제", name_en: "The High Priestess", keywords: &["직관", "지혜", "비밀", "침묵"], reversed: &["혼란", "직관 무시", "숨겨진 동기"] },
    MajorArcanaDef { id: 3, name: "여황제", name_en: "The Empress", keywords: &["풍요", "모성", "자연", "결실"], reversed: &["결핍", "의존", "정체"] },
    MajorArcanaDef { id: 4, name: "황제", name_en: "The Emperor", keywords: &["권력", "질서", "지배", "책임"], reversed: &["독선", "경직", "통제 상실"] },
    MajorArcanaDef { id: 5, name: "교황", name_en: "The Hierophant", keywords: &["전통", "교육", "동맹", "자비"], reversed: &["독단", "인습 거부", "위선"] },
    MajorArcanaDef { id: 6, name: "연인", name_en: "The Lovers", keywords: &["사랑", "선택", "조화", "관계"], reversed: &["불화", "잘못된 선택", "엇갈림"] },
    MajorArcanaDef { id: 7, name: "전차", name_en: "The Chariot", keywords: &["돌진", "승리", "통제", "극복"], reversed: &["폭주", "방향 상실", "조급함"] },
    MajorArcanaDef { id: 8, name: "힘", name_en: "Strength", keywords: &["인내", "용기", "부드러운 통제", "내면의 힘"], reversed: &["자기 의심", "충동", "소진"] },
    MajorArcanaDef { id: 9, name: "은둔자", name_en: "The Hermit", keywords: &["성찰", "고독", "탐구", "길잡이"], reversed: &["고립", "외로움", "회피"] },
    MajorArcanaDef { id: 10, name: "운명의 수레바퀴", name_en: "Wheel of Fortune", keywords: &["운명", "변화", "전환점", "순환"], reversed: &["불운", "정체", "통제 불가"] },
    MajorArcanaDef { id: 11, name: "정의", name_en: "Justice", keywords: &["균형", "공정", "결정", "원인과 결과"], reversed: &["불공정", "회피", "편견"] },
    MajorArcanaDef { id: 12, name: "매달린 사람", name_en: "The Hanged Man", keywords: &["희생", "관점의 전환", "정지", "인내"], reversed: &["정체", "집착", "무의미한 희생"] },
    MajorArcanaDef { id: 13, name: "죽음", name_en: "Death", keywords: &["종결", "새로운 시작", "이별", "재생"], reversed: &["변화 거부", "미련", "정체"] },
    MajorArcanaDef { id: 14, name: "절제", name_en: "Temperance", keywords: &["조화", "균형", "중용", "정화"], reversed: &["불균형", "과잉", "조급함"] },
    MajorArcanaDef { id: 15, name: "악마", name_en: "The Devil", keywords: &["집착", "유혹", "속박", "물욕"], reversed: &["해방", "집착 탈피", "각성"] },
    MajorArcanaDef { id: 16, name: "탑", name_en: "The Tower", keywords: &["급격한 붕괴", "갑작스러운 변화", "해방", "충격"], reversed: &["위기 모면", "지연된 변화", "점진적 회복"] },
    MajorArcanaDef { id: 17, name: "별", name_en: "The Star", keywords: &["희망", "영감", "치유", "미래"], reversed: &["실망", "자신감 상실", "비관"] },
    MajorArcanaDef { id: 18, name: "달", name_en: "The Moon", keywords: &["불안", "의혹", "무의식", "변덕"], reversed: &["혼란 해소", "진실 직면", "불안 완화"] },
    MajorArcanaDef { id: 19, name: "태양", name_en: "The Sun", keywords: &["성공", "기쁨", "활력", "명확함"], reversed: &["일시적 그늘", "지연", "과신"] },
    MajorArcanaDef { id: 20, name: "심판", name_en: "Judgement", keywords: &["부활", "깨달음", "결단", "평가"], reversed: &["자기 비판", "후회", "결단 지연"] },
    MajorArcanaDef { id: 21, name: "세계", name_en: "The World", keywords: &["완성", "통합", "조화", "여행의 끝"], reversed: &["미완성", "지연", "마무리 부족"] },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TarotCard {
    pub id: u8,
    pub name: &'static str,
    pub name_en: &'static str,
    #[serde(rename = "type")]
    pub orientation: &'static str,
    pub keywords: Vec<&'static str>,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<&'static str>,
}

/// JS `seededRandom`과 비트 단위 동일한 UTF-16 FNV-1a + Mulberry32 난수기.
pub(super) struct SeededRng {
    state: u32,
}

impl SeededRng {
    pub fn from_seed(seed: &str) -> Self {
        let h = seed.encode_utf16().fold(2_166_136_261_u32, |acc, unit| {
            (acc ^ u32::from(unit)).wrapping_mul(16_777_619)
        });
        Self { state: h }
    }

    pub fn next_u32(&mut self) -> u32 {
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let a = self.state;
        let t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        let t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        t ^ (t >> 14)
    }

    pub fn next_f64(&mut self) -> f64 {
        f64::from(self.next_u32()) / 4_294_967_296.0
    }
}

pub(super) fn character_of(character_id: &str) -> FortuneCharacter {
    CHARACTERS.iter().copied().find(|c| c.id == character_id).unwrap_or(CHARACTERS[0])
}

pub(super) fn build_tarot_card(seed: &str, position: Option<&'static str>) -> TarotCard {
    let mut rng = SeededRng::from_seed(seed);
    let idx = ((rng.next_f64() * MAJOR_ARCANA.len() as f64).floor() as usize).min(MAJOR_ARCANA.len() - 1);
    let base = &MAJOR_ARCANA[idx];
    let reversed = rng.next_f64() > 0.58;
    TarotCard {
        id: base.id,
        name: base.name,
        name_en: base.name_en,
        orientation: if reversed { "reversed" } else { "upright" },
        keywords: if reversed { base.reversed.to_vec() } else { base.keywords.to_vec() },
        description: format!("{} 카드 ({})", base.name, if reversed { "역방향" } else { "정방향" }),
        position,
    }
}

pub(super) fn genres_for_tarot(card_id: u8) -> &'static [&'static str] {
    if matches!(card_id, 13 | 15 | 16 | 18) {
        &["스릴러", "액션", "미스터리", "아포칼립스"]
    } else if matches!(card_id, 3 | 6 | 17 | 19 | 21) {
        &["로맨스", "로판", "드라마", "일상"]
    } else {
        &["판타지", "무협", "퓨전판타지", "현판"]
    }
}

pub(super) fn genres_for_prescription(query: &str) -> &'static [&'static str] {
    if query.contains("우울") || query.contains("슬픈") || query.contains("울고") || query.contains("외롭") {
        &["로맨스", "성장", "드라마"]
    } else if query.contains("가벼운") || query.contains("시원한") || query.contains("웃고") || query.contains("킬링") {
        &["개그", "일상", "판타지"]
    } else if query.contains("스트레스") || query.contains("화나") || query.contains("답답") || query.contains("액션") {
        &["액션", "무협", "학원"]
    } else {
        &["일상", "드라마", "치유"]
    }
}

fn with_particle(word: &str, closed: &str, open: &str) -> String {
    let trimmed = match word.rfind('(') {
        Some(idx) if word.trim_end().ends_with(')') => word[..idx].trim_end(),
        _ => word,
    };
    let has_coda = trimmed.chars().last().is_some_and(|ch| {
        let cp = u32::from(ch);
        (0xac00..=0xd7a3).contains(&cp) && (cp - 0xac00) % 28 != 0
    });
    format!("{word}{}", if has_coda { closed } else { open })
}

pub(super) fn fallback_tarot_spread(cards: &[TarotCard], character: FortuneCharacter) -> String {
    let sn = character.name.split(' ').next_back().unwrap_or(character.name);
    let line = |c: &TarotCard| {
        let dir = if c.orientation == "upright" { "정방향" } else { "역방향" };
        let kw = c.keywords.iter().take(2).copied().collect::<Vec<_>>().join(", ");
        format!("{}의 {}({dir}) — {kw}", c.position.unwrap_or(""), c.name)
    };
    format!(
        "[1컷 - {} 카드 세 장을 과거·현재·미래로 나란히 펼친다]\n\
         {sn}: \"세 장의 흐름을 읽어볼게요. 과거엔 {}, 현재는 {}, 미래엔 {} 놓였네요.\"\n\
         효과음: 차르륵\n\n\
         [2컷 - 과거 카드를 짚는 {sn}]\n\
         {sn}: \"{}. 지나온 자리가 지금의 당신을 만들었어요.\"\n\n\
         [3컷 - 현재 카드를 짚는 {sn}]\n\
         {sn}: \"{}. 지금 이 기운을 어떻게 쓰느냐가 관건이에요.\"\n\n\
         [4컷 - 미래 카드를 가리키며 미소 짓는 {sn}]\n\
         {sn}: \"{}. 흐름을 믿고 한 걸음 내디뎌 보세요.\"",
        with_particle(sn, "이", "가"),
        cards[0].name,
        cards[1].name,
        with_particle(cards[2].name, "이", "가"),
        line(&cards[0]),
        line(&cards[1]),
        line(&cards[2]),
    )
}

pub(super) fn fallback_tarot_one(card: &TarotCard, character: FortuneCharacter) -> String {
    let dir = if card.orientation == "upright" { "정방향" } else { "역방향" };
    let kw = card.keywords.iter().take(3).copied().collect::<Vec<_>>().join(", ");
    match character.id {
        "ara" => format!(
            "[1컷 - 아라가 먼지 쌓인 책장 사이에서 카드 한 장을 조심스레 집어 든다]\n\
             아라: \"당신을 기다리던 카드는 {}({dir})이네요.\"\n효과음: 사르륵\n\n\
             [2컷 - 카드를 펼쳐 보이는 아라]\n아라: \"여기 적힌 구절은 [{kw}]. 잠시 숨을 고르라는 기록이에요.\"\n\n\
             [3컷 - 따뜻하게 미소 짓는 아라]\n아라: \"급히 페이지를 넘기지 않아도 다음 이야기는 멋지게 펼쳐질 테니, 마음 편히 가지세요.\"",
            card.name
        ),
        "danwoo" => format!(
            "[1컷 - 단우가 카드를 휙 뒤집으며 눈을 동그랗게 뜬다]\n\
             단우: \"오호라! 네가 뽑은 게 {}({dir})이라고?\"\n효과음: 뚝딱!\n\n\
             [2컷 - 방망이를 빙글 돌리는 단우]\n단우: \"기운이 [{kw}]… 보물 상자 열기 직전 같은 설렘이 어른거리는걸.\"\n\n\
             [3컷 - 씩 웃으며 엄지를 치켜드는 단우]\n단우: \"머리 굴리지 말고 내 방망이 믿고 신나게 한 판 놀아봐!\"",
            card.name
        ),
        "leona" => format!(
            "[1컷 - 레오나가 별빛 감도는 테이블 위로 카드를 미끄러뜨린다]\n\
             레오나: \"별빛을 따라가니, 당신의 카드는 {}({dir})이었군요.\"\n효과음: 반짝\n\n\
             [2컷 - 카드를 손끝으로 어루만지는 레오나]\n레오나: \"우주가 보낸 신호는 [{kw}]…\"\n\n\
             [3컷 - 매혹적으로 속삭이는 레오나]\n레오나: \"은하수의 흐름이 잠시 혼란스러워도 결국 당신만의 궤도를 찾아줘요. 직관을 조금 더 믿어요.\"",
            card.name
        ),
        "gaon" => format!(
            "[1컷 - 가온이 카드를 내려다보며 눈을 가늘게 뜬다]\n가온: \"{}({dir})…\"\n\n\
             [2컷 - 검을 고쳐 쥐는 가온]\n가온: \"검끝을 스치는 바람 같은 기운이군. 바로 [{kw}].\"\n효과음: 스릉\n\n\
             [3컷 - 등을 돌려 앞을 응시하는 가온]\n가온: \"망설임이 칼날을 흔든다. 오늘은 중심을 굳건히 잡고 눈앞의 수련에만 집중하라.\"",
            card.name
        ),
        _ => format!(
            "[1컷 - 에이전트가 카드를 펼친다]\n에이전트: \"뽑으신 카드는 {}({dir}). '{}'의 에너지가 흘러요.\"\n\n\
             [2컷 - 차분히 조언하는 에이전트]\n에이전트: \"오늘은 차분하고 지혜로운 선택을 하세요.\"",
            card.name,
            card.keywords.first().copied().unwrap_or("")
        ),
    }
}

pub(super) fn fallback_prescription(query: &str, character: FortuneCharacter) -> String {
    match character.id {
        "ara" => format!(
            "[1컷 - 아라가 당신의 사연이 적힌 쪽지를 두 손으로 감싸 읽는다]\n\
             아라: \"보내주신 마음의 결, ‘{query}’을 조심스레 읽어 보았어요.\"\n효과음: 사르륵\n\n\
             [2컷 - 서가에서 책 몇 권을 골라 품에 안는 아라]\n아라: \"지친 날엔 자극적인 바람보다, 따뜻한 차처럼 스며드는 이야기가 필요하죠.\"\n\n\
             [3컷 - 책을 책상에 가만히 내려놓으며 미소 짓는 아라]\n아라: \"가장 다정한 책들을 얹어둘게요. 이 온기가 당신의 오늘 밤을 포근히 안아주길.\""
        ),
        "danwoo" => format!(
            "[1컷 - 단우가 사연을 읽다 눈썹을 찡그리며 안타까워한다]\n단우: \"오늘 힘든 일 있었어? ‘{query}’… 읽으니까 내가 다 속상하네!\"\n\n\
             [2컷 - 방망이를 번쩍 들어 올리는 단우]\n단우: \"이럴 땐 머리 복잡하게 굴리지 말고, 유쾌한 친구들이랑 노는 게 정답이야.\"\n효과음: 뚝딱!\n\n\
             [3컷 - 작품 더미를 안겨주며 활짝 웃는 단우]\n단우: \"활력 뿜뿜한 꿀잼 작품들 골라왔어. 바로 읽어봐, 기분이 확 좋아질걸!\""
        ),
        "leona" => format!(
            "[1컷 - 레오나가 사연을 별빛에 비춰 가만히 응시한다]\n레오나: \"보내주신 별빛의 방황, ‘{query}’을 들여다봐요.\"\n효과음: 반짝\n\n\
             [2컷 - 손끝으로 흔들리는 별을 어루만지는 레오나]\n레오나: \"궤도가 흔들리는 건, 당신이 성장의 은하수를 지나는 중이기 때문이에요.\"\n\n\
             [3컷 - 작품의 주파수를 건네는 레오나]\n레오나: \"혼란한 파동을 평온으로 정화해 줄 이야기를 우주에서 엿들었어요. 별의 신호가 당신을 밝히길.\""
        ),
        "gaon" => format!(
            "[1컷 - 가온이 사연을 읽고 잠시 눈을 감는다]\n가온: \"적어준 번민 ‘{query}’의 고단함이 내게까지 전해지는군.\"\n\n\
             [2컷 - 검을 내려놓고 바람 소리에 귀 기울이는 가온]\n가온: \"수련이 막힐 땐, 검을 내려놓고 바람 소리를 들어야 하는 법이다.\"\n효과음: 스으…\n\n\
             [3컷 - 작품 몇 권을 검끝으로 가리키는 가온]\n가온: \"날선 마음을 다듬고 다시 나아갈 힘을 길러줄 것들을 골라뒀다. 잡념을 비우고 마음의 힘을 길러라.\""
        ),
        _ => format!(
            "[1컷 - 에이전트가 당신의 고민을 헤아린다]\n에이전트: \"보내 주신 고민 ‘{query}’에 깊이 공감해요.\"\n\n\
             [2컷 - 추천 도서를 건네는 에이전트]\n에이전트: \"지친 마음을 위로해 줄 작품들과 함께 기분 전환의 시간을 가져보세요.\""
        ),
    }
}

fn clean_line(text: &str) -> String {
    let open = ['"', '“', '\'', '『', '「'];
    let close = ['"', '”', '\'', '』', '」'];
    text.trim().trim_start_matches(|c| open.contains(&c)).trim_end_matches(|c| close.contains(&c)).trim().into()
}

fn match_character_id(speaker: &str) -> Option<&'static str> {
    let s = speaker.trim();
    if s.is_empty() { return None; }
    CHARACTERS.iter().find_map(|c| {
        let short = c.name.split(' ').next_back().unwrap_or(c.name);
        (s == c.name || s == short || s.contains(short)).then_some(c.id)
    })
}

fn scene_description(line: &str) -> Option<String> {
    let inner = line.strip_prefix('[')?.strip_suffix(']')?.trim();
    let rest = inner.strip_prefix('제').map(str::trim_start).unwrap_or(inner);
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    if digits == 0 { return None; }
    let after = rest[digits..].trim_start().strip_prefix('컷')?.trim_start();
    let body = after.strip_prefix(|c| matches!(c, '-' | '–' | '—' | ':' | '|')).map(str::trim_start).unwrap_or(after);
    Some(body.into())
}

fn extract_sfx(line: &str) -> Option<&str> {
    let lower = line.to_ascii_lowercase();
    for marker in ["효과음", "sfx"] {
        if let Some(pos) = lower.find(marker) {
            let after = line[pos + marker.len()..].trim_start();
            if let Some(rest) = after.strip_prefix(':').or_else(|| after.strip_prefix('：')) {
                let s = rest.trim_start();
                if !s.is_empty() { return Some(s); }
            }
        }
    }
    None
}

pub(super) fn parse_panels(text: &str, fallback_char_id: &str) -> Vec<Value> {
    let mut panels: Vec<(Option<String>, Vec<Value>)> = Vec::new();
    let push_line = |panels: &mut Vec<(Option<String>, Vec<Value>)>, line_val: Value| {
        if panels.is_empty() { panels.push((None, Vec::new())); }
        if let Some(last) = panels.last_mut() { last.1.push(line_val); }
    };
    for raw in text.replace('\r', "").split('\n') {
        let line = raw.trim();
        if line.is_empty() { continue; }
        if let Some(scene) = scene_description(line) {
            let cleaned = clean_line(&scene);
            panels.push(((!cleaned.is_empty()).then_some(cleaned), Vec::new()));
            continue;
        }
        if line.chars().count() < 40 {
            if let Some(sound) = extract_sfx(line) {
                push_line(&mut panels, json!({ "speaker": "", "characterId": Value::Null, "text": "", "sfx": clean_line(sound) }));
                continue;
            }
        }
        if line.chars().count() > 2 && line.starts_with('[') && line.ends_with(']') && !line.contains([':', '：']) {
            let cleaned = clean_line(&line[1..line.len() - 1]);
            panels.push(((!cleaned.is_empty()).then_some(cleaned), Vec::new()));
            continue;
        }
        if let Some(colon_idx) = line.find([':', '：']) {
            let clen = line[colon_idx..].chars().next().map_or(1, char::len_utf8);
            let speaker = line[..colon_idx].trim_end();
            let dialogue = line[colon_idx + clen..].trim_start();
            let sp_len = speaker.chars().count();
            if !speaker.is_empty() && sp_len <= 18 && !speaker.contains(['"', '“', '\'', '『', '「']) && !dialogue.is_empty() {
                let cid = match_character_id(speaker);
                let has_quote = dialogue.contains(['"', '“', '\'', '『', '「']);
                let looks_name = sp_len <= 8 && !speaker.contains(['.', '!', '?', '…']);
                if cid.is_some() || has_quote || looks_name {
                    push_line(&mut panels, json!({ "speaker": speaker, "characterId": cid, "text": clean_line(dialogue) }));
                    continue;
                }
            }
        }
        push_line(&mut panels, json!({ "speaker": "", "characterId": Value::Null, "text": clean_line(line) }));
    }
    if panels.is_empty() {
        return vec![json!({ "scene": Value::Null, "lines": [{ "speaker": "", "characterId": fallback_char_id, "text": clean_line(text) }] })];
    }
    panels.into_iter().map(|(scene, lines)| json!({ "scene": scene, "lines": lines })).collect()
}
