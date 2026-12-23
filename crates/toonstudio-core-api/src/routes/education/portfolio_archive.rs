#![forbid(unsafe_code)]
//! 교육 포트폴리오 무압축(Stored) ZIP 생성기 및 개인·반 요약 문서 빌더.

use std::collections::HashSet;

use serde_json::{json, Value};
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::{format_iso8601_utc, sha256_hex};

use super::model::{
    AssignmentRecord, ClassRecord, EducationLedger, GradeRecord, RubricScores, SubmissionRecord,
};
use super::policy::{format_clean_f64, rubric_axis_label_ko, submission_status_label, RUBRIC_AXES};

const MAX_ARCHIVE_BYTES: usize = 20 * 1024 * 1024;
const MAX_FILES: usize = 201;
const UTF8_FLAG: u16 = 0x0800;
const DOS_DATE_1980_01_01: u16 = 0x0021;

pub(super) struct PortfolioZipEntry {
    pub path: String,
    pub bytes: Vec<u8>,
}

pub(super) struct PortfolioZipResult {
    pub bytes: Vec<u8>,
    pub sha256: String,
}

pub(super) fn is_allowed_portfolio_zip_path(path: &str) -> bool {
    if matches!(
        path,
        "portfolio.json" | "portfolio.md" | "manifest.json" | "README.md"
    ) {
        return true;
    }
    let Some(rest) = path.strip_prefix("students/") else {
        return false;
    };
    let Some(student_id) = rest
        .strip_suffix("/portfolio.json")
        .or_else(|| rest.strip_suffix("/portfolio.md"))
    else {
        return false;
    };
    let uuid_part = student_id.strip_prefix("usr_").unwrap_or(student_id);
    let b = uuid_part.as_bytes();
    b.len() == 36
        && b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && b.iter().enumerate().all(|(idx, ch)| {
            matches!(idx, 8 | 13 | 18 | 23)
                || ch.is_ascii_digit()
                || matches!(ch, b'a'..=b'f')
        })
}

pub(super) fn build_education_portfolio_zip(
    entries: &[PortfolioZipEntry],
) -> Result<PortfolioZipResult, &'static str> {
    if entries.is_empty() || entries.len() > MAX_FILES {
        return Err("education_portfolio_zip_entries");
    }
    let mut unique_paths = HashSet::with_capacity(entries.len());
    for entry in entries {
        if !unique_paths.insert(entry.path.as_str()) {
            return Err("education_portfolio_zip_entries");
        }
    }
    let mut local_buf = Vec::new();
    let mut central_buf = Vec::new();
    let mut source_bytes: usize = 0;

    for entry in entries {
        if !is_allowed_portfolio_zip_path(&entry.path) {
            return Err("education_portfolio_zip_path");
        }
        let name = entry.path.as_bytes();
        if name.is_empty() || name.len() > 240 {
            return Err("education_portfolio_zip_path");
        }
        if entry.bytes.is_empty() {
            return Err("education_portfolio_zip_empty");
        }
        source_bytes = source_bytes.saturating_add(entry.bytes.len());
        if source_bytes > MAX_ARCHIVE_BYTES {
            return Err("education_portfolio_zip_budget");
        }
        let checksum = crc32_ieee(&entry.bytes);
        let offset = local_buf.len() as u32;
        let data_len = entry.bytes.len() as u32;
        let name_len = name.len() as u16;

        local_buf.extend_from_slice(&0x0403_4b50_u32.to_le_bytes());
        local_buf.extend_from_slice(&20_u16.to_le_bytes());
        local_buf.extend_from_slice(&UTF8_FLAG.to_le_bytes());
        local_buf.extend_from_slice(&0_u16.to_le_bytes());
        local_buf.extend_from_slice(&0_u16.to_le_bytes());
        local_buf.extend_from_slice(&DOS_DATE_1980_01_01.to_le_bytes());
        local_buf.extend_from_slice(&checksum.to_le_bytes());
        local_buf.extend_from_slice(&data_len.to_le_bytes());
        local_buf.extend_from_slice(&data_len.to_le_bytes());
        local_buf.extend_from_slice(&name_len.to_le_bytes());
        local_buf.extend_from_slice(&0_u16.to_le_bytes());
        local_buf.extend_from_slice(name);
        local_buf.extend_from_slice(&entry.bytes);

        central_buf.extend_from_slice(&0x0201_4b50_u32.to_le_bytes());
        central_buf.extend_from_slice(&20_u16.to_le_bytes());
        central_buf.extend_from_slice(&20_u16.to_le_bytes());
        central_buf.extend_from_slice(&UTF8_FLAG.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&DOS_DATE_1980_01_01.to_le_bytes());
        central_buf.extend_from_slice(&checksum.to_le_bytes());
        central_buf.extend_from_slice(&data_len.to_le_bytes());
        central_buf.extend_from_slice(&data_len.to_le_bytes());
        central_buf.extend_from_slice(&name_len.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&0_u16.to_le_bytes());
        central_buf.extend_from_slice(&0_u32.to_le_bytes());
        central_buf.extend_from_slice(&offset.to_le_bytes());
        central_buf.extend_from_slice(name);
    }

    let central_offset = local_buf.len() as u32;
    let central_bytes = central_buf.len() as u32;
    let count = entries.len() as u16;
    let mut bytes = Vec::with_capacity(local_buf.len() + central_buf.len() + 22);
    bytes.extend_from_slice(&local_buf);
    bytes.extend_from_slice(&central_buf);
    bytes.extend_from_slice(&0x0605_4b50_u32.to_le_bytes());
    bytes.extend_from_slice(&0_u16.to_le_bytes());
    bytes.extend_from_slice(&0_u16.to_le_bytes());
    bytes.extend_from_slice(&count.to_le_bytes());
    bytes.extend_from_slice(&count.to_le_bytes());
    bytes.extend_from_slice(&central_bytes.to_le_bytes());
    bytes.extend_from_slice(&central_offset.to_le_bytes());
    bytes.extend_from_slice(&0_u16.to_le_bytes());

    if bytes.len() > MAX_ARCHIVE_BYTES {
        return Err("education_portfolio_zip_budget");
    }
    let sha256 = sha256_hex(&bytes);
    Ok(PortfolioZipResult { bytes, sha256 })
}

struct PortfolioGradeEntry {
    scores: RubricScores,
    total_score: u8,
    grade: String,
    feedback: String,
    graded_at: String,
}

struct PortfolioAssignmentEntry {
    id: String,
    title: String,
    week: u8,
    due_date: String,
    status: String,
    status_label: String,
    content_ref: String,
    submitted_at: Option<String>,
    grade: Option<PortfolioGradeEntry>,
}

impl PortfolioAssignmentEntry {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "title": self.title,
            "week": self.week,
            "dueDate": self.due_date,
            "status": self.status,
            "statusLabel": self.status_label,
            "contentRef": self.content_ref,
            "submittedAt": self.submitted_at,
            "grade": self.grade.as_ref().map(|g| json!({
                "scores": g.scores,
                "totalScore": g.total_score,
                "grade": g.grade,
                "feedback": g.feedback,
                "gradedAt": g.graded_at,
            })),
        })
    }
}

fn collect_student_entries(
    data: &EducationLedger,
    student_id: &str,
    assignments: &[AssignmentRecord],
) -> Vec<PortfolioAssignmentEntry> {
    assignments
        .iter()
        .map(|assignment| {
            let submission: Option<&SubmissionRecord> = data
                .submissions
                .values()
                .find(|s| s.assignment_id == assignment.id && s.student_id == student_id);
            let grade: Option<&GradeRecord> =
                submission.and_then(|s| data.find_grade_by_submission(&s.id));
            let status = submission.map(|s| s.status.as_str()).unwrap_or("assigned");
            PortfolioAssignmentEntry {
                id: assignment.id.clone(),
                title: assignment.title.clone(),
                week: assignment.week,
                due_date: assignment.due_date.clone(),
                status: status.to_string(),
                status_label: submission_status_label(status).to_string(),
                content_ref: submission.map(|s| s.content_ref.clone()).unwrap_or_default(),
                submitted_at: submission
                    .and_then(|s| s.submitted_at_ms)
                    .map(format_iso8601_utc),
                grade: grade.map(|g| PortfolioGradeEntry {
                    scores: g.scores,
                    total_score: g.total_score,
                    grade: g.grade.clone(),
                    feedback: g.feedback.clone(),
                    graded_at: format_iso8601_utc(g.graded_at_ms),
                }),
            }
        })
        .collect()
}

fn render_student_markdown(
    title: &str,
    student_id: &str,
    entries: &[PortfolioAssignmentEntry],
) -> String {
    let mut lines = vec![
        format!("# {title}"),
        String::new(),
        format!("학습자: {student_id}"),
        String::new(),
    ];
    if entries.is_empty() {
        lines.push("포함된 과제가 없어요.".into());
        return lines.join("\n");
    }
    let graded: Vec<&PortfolioGradeEntry> =
        entries.iter().filter_map(|e| e.grade.as_ref()).collect();
    let avg_suffix = if graded.is_empty() {
        String::new()
    } else {
        let sum: u64 = graded.iter().map(|g| u64::from(g.total_score)).sum();
        let avg = (sum as f64) / (graded.len() as f64);
        format!(" · 평균 {avg:.1}점 / 25점")
    };
    lines.push(format!(
        "과제 {}건 · 채점 {}건{avg_suffix}",
        entries.len(),
        graded.len()
    ));
    lines.push(String::new());
    for entry in entries {
        lines.push(format!("## {}주차 · {}", entry.week, entry.title));
        lines.push(String::new());
        lines.push(format!("- 상태: {}", entry.status_label));
        if !entry.due_date.is_empty() {
            lines.push(format!("- 마감일: {}", entry.due_date));
        }
        if !entry.content_ref.is_empty() {
            lines.push(format!("- 제출물: {}", entry.content_ref));
        }
        if let Some(ref submitted_at) = entry.submitted_at {
            lines.push(format!(
                "- 제출 시각: {}",
                submitted_at.get(..10).unwrap_or(submitted_at)
            ));
        }
        if let Some(ref g) = entry.grade {
            lines.push(format!("- 채점: {}점 / 25점 · 등급 {}", g.total_score, g.grade));
            for axis in RUBRIC_AXES {
                lines.push(format!(
                    "  - {}: {}점",
                    rubric_axis_label_ko(axis),
                    g.scores.score_for(axis)
                ));
            }
            if !g.feedback.is_empty() {
                lines.push(format!("- 피드백: {}", g.feedback));
            }
        }
        lines.push(String::new());
    }
    lines.join("\n")
}

pub(super) fn build_personal_entries(
    data: &EducationLedger,
    class_row: &ClassRecord,
    institution_name: &str,
    student_id: &str,
    assignments: &[AssignmentRecord],
    generated_at: &str,
    expires_at: &str,
) -> Vec<PortfolioZipEntry> {
    let entries = collect_student_entries(data, student_id, assignments);
    let doc = json!({
        "version": 1,
        "kind": "personal",
        "classId": class_row.id,
        "className": class_row.name,
        "institutionName": institution_name,
        "studentId": student_id,
        "generatedAt": generated_at,
        "expiresAt": expires_at,
        "assignments": entries.iter().map(PortfolioAssignmentEntry::to_json).collect::<Vec<_>>(),
    });
    let json_bytes = serde_json::to_vec_pretty(&doc).unwrap_or_else(|_| b"{}".to_vec());
    let md = render_student_markdown(&format!("{} 포트폴리오", class_row.name), student_id, &entries);
    vec![
        PortfolioZipEntry {
            path: "portfolio.json".into(),
            bytes: json_bytes,
        },
        PortfolioZipEntry {
            path: "portfolio.md".into(),
            bytes: md.into_bytes(),
        },
    ]
}

pub(super) fn build_class_entries(
    data: &EducationLedger,
    class_row: &ClassRecord,
    institution_name: &str,
    assignments: &[AssignmentRecord],
    generated_at: &str,
    expires_at: &str,
) -> Vec<PortfolioZipEntry> {
    let student_ids = data.active_student_ids(&class_row.id);
    let mut summaries = Vec::with_capacity(student_ids.len());
    let mut files = Vec::with_capacity(student_ids.len() * 2 + 2);
    let mut readme_lines = vec![
        format!("# {} 반 포트폴리오", class_row.name),
        String::new(),
        format!("기관: {institution_name}"),
        format!("학습자 {}명 · 과제 {}건", student_ids.len(), assignments.len()),
        format!(
            "생성: {} · 다운로드 기한: 24시간",
            generated_at.get(..10).unwrap_or(generated_at)
        ),
        String::new(),
        "## 학습자별 요약".into(),
        String::new(),
    ];

    let mut student_files = Vec::with_capacity(student_ids.len() * 2);
    for student_id in &student_ids {
        let entries = collect_student_entries(data, student_id, assignments);
        let submitted = entries
            .iter()
            .filter(|e| {
                matches!(
                    e.status.as_str(),
                    "submitted" | "critiqued" | "revised" | "passed"
                )
            })
            .count();
        let critiqued = entries
            .iter()
            .filter(|e| matches!(e.status.as_str(), "critiqued" | "revised" | "passed"))
            .count();
        let passed = entries.iter().filter(|e| e.status == "passed").count();
        let graded: Vec<&PortfolioGradeEntry> =
            entries.iter().filter_map(|e| e.grade.as_ref()).collect();
        let average = if graded.is_empty() {
            None
        } else {
            let sum: u64 = graded.iter().map(|g| u64::from(g.total_score)).sum();
            Some((((sum as f64) / (graded.len() as f64)) * 10.0).round() / 10.0)
        };
        let avg_val = match average {
            None => Value::Null,
            Some(v) if v.fract() == 0.0 => json!(v as i64),
            Some(v) => json!(v),
        };
        summaries.push(json!({
            "studentId": student_id,
            "submitted": submitted,
            "critiqued": critiqued,
            "passed": passed,
            "averageTotalScore": avg_val,
        }));
        let avg_text = average
            .map(|v| format!(" · 평균 {}점 / 25점", format_clean_f64(v)))
            .unwrap_or_default();
        readme_lines.push(format!(
            "- {student_id}: 제출 {submitted}건 · 채점 {critiqued}건 · 통과 {passed}건{avg_text}"
        ));
        let doc = json!({
            "version": 1,
            "kind": "personal",
            "classId": class_row.id,
            "className": class_row.name,
            "institutionName": institution_name,
            "studentId": student_id,
            "generatedAt": generated_at,
            "expiresAt": expires_at,
            "assignments": entries.iter().map(PortfolioAssignmentEntry::to_json).collect::<Vec<_>>(),
        });
        let md = render_student_markdown(
            &format!("{} 포트폴리오", class_row.name),
            student_id,
            &entries,
        );
        student_files.push(PortfolioZipEntry {
            path: format!("students/{student_id}/portfolio.json"),
            bytes: serde_json::to_vec_pretty(&doc).unwrap_or_else(|_| b"{}".to_vec()),
        });
        student_files.push(PortfolioZipEntry {
            path: format!("students/{student_id}/portfolio.md"),
            bytes: md.into_bytes(),
        });
    }
    let manifest = json!({
        "version": 1,
        "kind": "class",
        "classId": class_row.id,
        "className": class_row.name,
        "institutionName": institution_name,
        "generatedAt": generated_at,
        "expiresAt": expires_at,
        "students": student_ids,
        "studentSummaries": summaries,
    });
    files.push(PortfolioZipEntry {
        path: "manifest.json".into(),
        bytes: serde_json::to_vec_pretty(&manifest).unwrap_or_else(|_| b"{}".to_vec()),
    });
    files.push(PortfolioZipEntry {
        path: "README.md".into(),
        bytes: readme_lines.join("\n").into_bytes(),
    });
    files.extend(student_files);
    files
}
