//! 동일 텍스트 코퍼스의 글리프 배치와 CPU RGBA를 버전별로 기록한다.
//! 비교 판정은 scripts/compare-vello-text-output.mjs가 담당한다.

use std::error::Error;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use serde::Deserialize;
use serde_json::{json, Value};
use studio_engine_vello::{
    parse_scene, render_scene, shape_text, shape_text_vertical, shaped_text_to_json,
    shaped_text_vertical_to_json,
};

#[derive(Deserialize)]
struct Canvas {
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    mode: String,
    font: String,
    text: String,
    font_size_px: f32,
    max_extent_px: f32,
}

#[derive(Deserialize)]
struct Corpus {
    version: u32,
    canvas: Canvas,
    cases: Vec<Case>,
}

fn locked_versions(lockfile: &str, name: &str) -> Vec<String> {
    let name_line = format!("name = \"{name}\"");
    lockfile
        .split("[[package]]")
        .filter(|package| package.lines().any(|line| line == name_line))
        .filter_map(|package| {
            package.lines().find_map(|line| {
                line.strip_prefix("version = \"")
                    .and_then(|version| version.strip_suffix('"'))
                    .map(str::to_string)
            })
        })
        .collect()
}

fn sha256(bytes: &[u8]) -> Result<String, Box<dyn Error>> {
    // 비교 도구가 사용하는 프로젝트 Node 런타임으로 실제 입력 바이트를 해시한다.
    // Cargo 의존성이나 검증 대상 엔진의 lockfile은 바꾸지 않는다.
    let mut child = Command::new("node")
        .args([
            "-e",
            "const h = require('node:crypto').createHash('sha256'); process.stdin.on('data', d => h.update(d)); process.stdin.on('end', () => process.stdout.write(h.digest('hex')));",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    child
        .stdin
        .take()
        .ok_or("폰트 해시 입력을 열지 못했습니다")?
        .write_all(bytes)?;
    let result = child.wait_with_output()?;
    if !result.status.success() {
        return Err("Node crypto의 폰트 SHA-256 계산이 실패했습니다".into());
    }
    let hash = String::from_utf8(result.stdout)?;
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("폰트 SHA-256 출력이 유효하지 않습니다".into());
    }
    Ok(hash)
}

fn main() -> Result<(), Box<dyn Error>> {
    let output = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("사용법: cargo run --example text_compatibility -- <출력 디렉터리>")?;
    let crate_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let corpus_root = crate_root.join("../../tests/corpus/text");
    let corpus: Corpus = serde_json::from_slice(&std::fs::read(
        corpus_root.join("compatibility-corpus.json"),
    )?)?;
    if corpus.version != 1 || corpus.canvas.width == 0 || corpus.canvas.height == 0 {
        return Err("지원하지 않는 텍스트 코퍼스입니다".into());
    }
    std::fs::create_dir_all(&output)?;
    let mut evidence = Vec::new();
    for case in corpus.cases {
        if !case
            .id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        {
            return Err("텍스트 사례 이름에는 소문자·숫자·하이픈만 허용합니다".into());
        }
        let font = std::fs::read(corpus_root.join("fonts").join(&case.font))?;
        let font_sha256 = sha256(&font)?;
        let shaped: Value = match case.mode.as_str() {
            "horizontal" => serde_json::from_str(&shaped_text_to_json(&shape_text(
                &case.text,
                &font,
                case.font_size_px,
                case.max_extent_px,
            )?))?,
            "vertical" => serde_json::from_str(&shaped_text_vertical_to_json(
                &shape_text_vertical(&case.text, &font, case.font_size_px, case.max_extent_px)?,
            ))?,
            _ => return Err("지원하지 않는 텍스트 방향입니다".into()),
        };
        let glyphs = shaped["glyphs"]
            .as_array()
            .ok_or("글리프 결과가 없습니다")?;
        if glyphs.is_empty() || glyphs.iter().any(|glyph| glyph["id"].as_u64() == Some(0)) {
            return Err(format!("{}: 글리프 누락 또는 .notdef가 발생했습니다", case.id).into());
        }
        let nodes: Vec<_> = glyphs
            .iter()
            .filter(|glyph| {
                glyph["path"]["verbs"]
                    .as_array()
                    .is_some_and(|verbs| !verbs.is_empty())
            })
            .enumerate()
            .map(|(index, glyph)| {
                json!({
                    "id": format!("glyph-{index}"), "kind": "fill-path", "path": glyph["path"],
                    "paint": { "kind": "solid", "color": { "r": 0, "g": 0, "b": 0, "a": 1 } },
                    "opacity": 1, "blend": "src-over", "fillRule": "nonzero"
                })
            })
            .collect();
        let scene_json = json!({
            "version": 11, "width": corpus.canvas.width, "height": corpus.canvas.height,
            "background": { "r": 1, "g": 1, "b": 1, "a": 1 }, "nodes": nodes
        });
        let pixels = render_scene(&parse_scene(&scene_json.to_string())?)?;
        if !pixels
            .as_chunks::<4>()
            .0
            .iter()
            .any(|pixel| pixel[0] < 200 && pixel[3] == 255)
        {
            return Err(format!("{}: 윤곽이 CPU 화면에 그려지지 않았습니다", case.id).into());
        }
        let pixels_file = format!("{}.rgba", case.id);
        std::fs::write(output.join(&pixels_file), &pixels)?;
        evidence.push(json!({
            "id": case.id, "mode": case.mode, "font": case.font, "fontBytes": font.len(),
            "fontSha256": font_sha256,
            "text": case.text, "fontSizePx": case.font_size_px, "maxExtentPx": case.max_extent_px,
            "output": shaped, "canvas": { "width": corpus.canvas.width, "height": corpus.canvas.height },
            "pixelsFile": pixels_file
        }));
    }
    let lockfile = std::fs::read_to_string(crate_root.join("Cargo.lock"))?;
    let mut versions = serde_json::Map::new();
    for name in ["parley", "harfrust", "skrifa", "vello_cpu"] {
        versions.insert(name.to_string(), json!(locked_versions(&lockfile, name)));
    }
    let commit = std::process::Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&crate_root)
        .output()?;
    if !commit.status.success() {
        return Err("검증 대상 Git SHA를 읽지 못했습니다".into());
    }
    let commit = String::from_utf8(commit.stdout)?.trim().to_string();
    let worktree_status = std::process::Command::new("git")
        .args(["status", "--porcelain", "--untracked-files=no"])
        .current_dir(&crate_root)
        .output()?;
    if !worktree_status.status.success() {
        return Err("검증 작업본 상태를 읽지 못했습니다".into());
    }
    let report = json!({
        "schemaVersion": 1, "sourceCommit": commit,
        "worktreeDirty": !worktree_status.stdout.is_empty(), "versions": versions, "cases": evidence
    });
    std::fs::write(
        output.join("text-compatibility.json"),
        serde_json::to_vec_pretty(&report)?,
    )?;
    println!(
        "텍스트 {}건의 글리프·RGBA 기록: {}",
        report["cases"].as_array().unwrap().len(),
        output.display()
    );
    Ok(())
}
