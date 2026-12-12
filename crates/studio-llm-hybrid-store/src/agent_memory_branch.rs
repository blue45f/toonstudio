//! Turso/Limbo 스타일 Copy-on-Write 에이전트 분기(`fork` / `merge` / `rollback`) 메모리 저장소.
//!
//! - 멀티에이전트가 여러 연출 대안("A안 급전개 콘티" vs "B안 감정선 클로즈업")을 병렬 탐색할 때
//!   전체 데이터를 복제하지 않고 O(1) 오버레이 맵으로 상태를 즉시 분기·검증·병합한다.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentMemoryFact {
    pub key: String,
    pub value_json: String,
    pub updated_by_branch: String,
}

#[derive(Debug, Clone)]
struct BranchOverlay {
    parent: Option<String>,
    writes: HashMap<String, Option<AgentMemoryFact>>,
}

#[derive(Debug, Clone)]
pub struct AgentBranchMemoryStore {
    branches: HashMap<String, BranchOverlay>,
}

impl Default for AgentBranchMemoryStore {
    fn default() -> Self {
        Self::new()
    }
}

impl AgentBranchMemoryStore {
    pub fn new() -> Self {
        let mut branches = HashMap::new();
        branches.insert(
            "main".to_string(),
            BranchOverlay {
                parent: None,
                writes: HashMap::new(),
            },
        );
        Self { branches }
    }

    /// 부모 브랜치로부터 O(1) 무복사 오버레이 브랜치를 즉시 생성한다.
    pub fn fork_branch(&mut self, parent_branch: &str, new_branch: &str) -> Result<(), String> {
        if !self.branches.contains_key(parent_branch) {
            return Err(format!("존재하지 않는 부모 브랜치: {parent_branch}"));
        }
        if self.branches.contains_key(new_branch) {
            return Err(format!("이미 존재하는 브랜치: {new_branch}"));
        }
        self.branches.insert(
            new_branch.to_string(),
            BranchOverlay {
                parent: Some(parent_branch.to_string()),
                writes: HashMap::new(),
            },
        );
        Ok(())
    }

    pub fn put_fact(
        &mut self,
        branch: &str,
        key: String,
        value_json: String,
    ) -> Result<(), String> {
        let Some(overlay) = self.branches.get_mut(branch) else {
            return Err(format!("존재하지 않는 브랜치: {branch}"));
        };
        overlay.writes.insert(
            key.clone(),
            Some(AgentMemoryFact {
                key,
                value_json,
                updated_by_branch: branch.to_string(),
            }),
        );
        Ok(())
    }

    pub fn delete_fact(&mut self, branch: &str, key: &str) -> Result<(), String> {
        let Some(overlay) = self.branches.get_mut(branch) else {
            return Err(format!("존재하지 않는 브랜치: {branch}"));
        };
        overlay.writes.insert(key.to_string(), None);
        Ok(())
    }

    /// 계보 체인을 거슬러 올라가며 브랜치 시점의 유효 상태(Copy-on-Write 뷰)를 조회한다.
    pub fn get_fact(&self, branch: &str, key: &str) -> Result<Option<AgentMemoryFact>, String> {
        if !self.branches.contains_key(branch) {
            return Err(format!("존재하지 않는 브랜치: {branch}"));
        }
        let mut cursor = Some(branch);
        while let Some(curr) = cursor {
            let Some(overlay) = self.branches.get(curr) else {
                break;
            };
            if let Some(slot) = overlay.writes.get(key) {
                return Ok(slot.clone());
            }
            cursor = overlay.parent.as_deref();
        }
        Ok(None)
    }

    /// 검증을 통과한 자식 브랜치의 변경분을 부모 브랜치로 원자 병합하고 자식 브랜치를 정리한다.
    pub fn merge_into_parent(&mut self, child_branch: &str) -> Result<usize, String> {
        if child_branch == "main" {
            return Err("main 루트 브랜치는 병합 대상 자식이 될 수 없습니다.".to_string());
        }
        let Some(child) = self.branches.remove(child_branch) else {
            return Err(format!("존재하지 않는 자식 브랜치: {child_branch}"));
        };
        let Some(parent_name) = child.parent else {
            return Err("부모 브랜치 정보가 없습니다.".to_string());
        };
        let Some(parent) = self.branches.get_mut(&parent_name) else {
            return Err(format!("부모 브랜치가 삭제되었습니다: {parent_name}"));
        };
        let count = child.writes.len();
        for (k, v) in child.writes {
            parent.writes.insert(k, v);
        }
        Ok(count)
    }

    /// 실패한 실험 브랜치를 O(1)로 즉시 폐기한다 (부모 상태 오염 0%).
    pub fn rollback_branch(&mut self, child_branch: &str) -> Result<(), String> {
        if child_branch == "main" {
            return Err("main 루트 브랜치는 폐기할 수 없습니다.".to_string());
        }
        self.branches
            .remove(child_branch)
            .map(|_| ())
            .ok_or_else(|| format!("존재하지 않는 브랜치: {child_branch}"))
    }
}
