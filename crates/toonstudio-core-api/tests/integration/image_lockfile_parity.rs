//! Core API 이미지 잠금 파일은 워크스페이스 루트 없이 13개 크레이트만 복사하는
//! Docker 컨텍스트에서 `--locked`로 해석된다. `r2-tls`처럼 이미지 매니페스트가
//! 켠 선택 의존성이 이미지 잠금에 빠지면 운영 이미지 빌드가 실패한다.

use std::fs;
use std::path::PathBuf;

fn crates_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("core-api crate lives under crates/")
        .to_path_buf()
}

fn package_dependencies(lock_text: &str, package_name: &str) -> Vec<String> {
    for block in lock_text.split("[[package]]").skip(1) {
        let mut name = None;
        let mut dependencies = Vec::new();
        let mut in_dependencies = false;
        for raw in block.lines() {
            let line = raw.trim();
            if let Some(value) = line.strip_prefix("name = ") {
                name = Some(unquote(value));
            } else if line == "dependencies = [" {
                in_dependencies = true;
            } else if in_dependencies {
                if line == "]" {
                    break;
                }
                dependencies.push(unquote(line.trim_end_matches(',')));
            }
        }
        if name.as_deref() == Some(package_name) {
            return dependencies;
        }
    }
    panic!("잠금 파일에 {package_name} 패키지가 없습니다");
}

fn unquote(value: &str) -> String {
    value.trim().trim_matches('"').to_string()
}

#[test]
fn image_lockfile_records_rust_db_r2_tls_dependencies() {
    let crates = crates_dir();
    let image_lock = fs::read_to_string(crates.join("toonstudio-core-api/Cargo.lock"))
        .expect("이미지 전용 Cargo.lock을 읽어야 합니다");
    let workspace_lock = fs::read_to_string(crates.join("Cargo.lock"))
        .expect("워크스페이스 Cargo.lock을 읽어야 합니다");

    let image_deps = package_dependencies(&image_lock, "toonstudio-rust-db");
    let workspace_deps = package_dependencies(&workspace_lock, "toonstudio-rust-db");

    for required in ["rustls", "rustls-pki-types", "url", "webpki-roots"] {
        assert!(
            image_deps.iter().any(|dep| dep == required),
            "이미지 잠금의 toonstudio-rust-db는 r2-tls 의존성 {required}를 기록해야 합니다"
        );
        assert!(
            image_lock.contains(&format!("name = \"{required}\"")),
            "이미지 잠금에 {required} 패키지가 있어야 합니다"
        );
        assert!(
            workspace_deps.iter().any(|dep| dep == required),
            "워크스페이스 잠금의 toonstudio-rust-db도 {required}를 기록해야 합니다"
        );
    }
}

#[test]
fn image_lockfile_matches_core_api_direct_dependencies() {
    let crates = crates_dir();
    let direct_dependencies = |path: PathBuf| {
        let lock = fs::read_to_string(path).expect("Core API 잠금 파일을 읽어야 합니다");
        // 같은 이름의 여러 버전이 있으면 Cargo가 패키지명 뒤에 버전을 붙인다.
        package_dependencies(&lock, "toonstudio-core-api")
            .into_iter()
            .map(|dep| dep.split_whitespace().next().expect("패키지명").to_owned())
            .collect::<std::collections::BTreeSet<_>>()
    };

    assert_eq!(
        direct_dependencies(crates.join("toonstudio-core-api/Cargo.lock")),
        direct_dependencies(crates.join("Cargo.lock")),
        "이미지 빌드에 사용하는 Core API의 직접 의존성이 워크스페이스와 다릅니다"
    );
}
