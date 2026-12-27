use super::{
    quality_schema::{document, mutation},
    validation::*,
    Board,
};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    security_middleware::{database_unavailable_503, ApiError},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

// Retain the original baseline on first save, so a new release's seed cannot
// retroactively change the before-image of revision one.
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Quality {
    baseline: Option<Value>,
    revisions: Vec<Revision>,
}
#[derive(Serialize, Deserialize)]
struct Revision {
    actor: String,
    mutation: String,
    digest: String,
    reason: String,
    at: String,
    changed: Vec<Value>,
    snapshot_changed: bool,
    after: Value,
}
impl Revision {
    fn summary(&self, n: usize) -> Value {
        json!({
            "revision": n,
            "actorId": self.actor,
            "createdAt": self.at,
            "reason": self.reason,
            "changedTaskIds": self.changed,
            "snapshotChanged": self.snapshot_changed
        })
    }
}
impl Board for Quality {
    const NAME: &'static str = "admin_nestjs_quality";
    fn valid(&self) -> bool {
        let now = unix_timestamp_ms() as i64;
        self.revisions.is_empty() == self.baseline.is_none()
            && self
                .baseline
                .iter()
                .chain(self.revisions.iter().map(|r| &r.after))
                .all(|doc| document(&mut doc.clone(), now).is_some())
    }
}
impl Quality {
    fn current(&self) -> Result<Value, ApiError> {
        if let Some(r) = self.revisions.last() {
            return Ok(r.after.clone());
        }
        // packages/contracts/src/admin-nestjs-quality-seed.ts: createNestBoardDocument()
        serde_json::from_str(include_str!("quality_seed.json"))
            .map_err(|_| database_unavailable_503(Self::NAME))
    }
    pub fn view(&self, edit: bool) -> Result<Value, ApiError> {
        let history: Vec<_> = self
            .revisions
            .iter()
            .enumerate()
            .rev()
            .take(20)
            .map(|(i, r)| r.summary(i + 1))
            .collect();
        Ok(json!({
            "document": self.current()?,
            "revision": self.revisions.len(),
            "updatedAt": self.revisions.last().map(|r|&r.at),
            "history": history,
            "canEdit": edit
        }))
    }
    pub fn detail(&self, n: usize) -> Result<Value, ApiError> {
        let r = self
            .revisions
            .get(n - 1)
            .ok_or_else(|| ApiError::not_found("변경 이력을 찾을 수 없어요."))?;
        let mut result = r.summary(n);
        result["before"] = if n == 1 {
            json!(self.baseline)
        } else {
            self.revisions[n - 2].after.clone()
        };
        result["after"] = r.after.clone();
        Ok(result)
    }
    pub fn save(&mut self, actor: &str, input: Value) -> Result<(), ApiError> {
        let now = unix_timestamp_ms();
        let invalid = || ApiError::bad_request("검증 보드의 형식을 확인해주세요.");
        let mut body = mutation(input, now as i64).ok_or_else(invalid)?;
        let digest = digest(&body);
        let mutation = body["mutationId"].as_str().ok_or_else(invalid)?.to_owned();
        if let Some(r) = self
            .revisions
            .iter()
            .find(|r| r.actor == actor && r.mutation == mutation)
        {
            if digest == r.digest {
                return Ok(());
            }
            return Err(ApiError::new(
                409,
                json!({"code":"nestjs_board_mutation_conflict","message":"같은 요청 ID의 내용이 달라요."}),
            ));
        }
        if body["expectedRevision"] != self.revisions.len() {
            return Err(ApiError::new(
                409,
                json!({"code":"nestjs_board_conflict","currentRevision":self.revisions.len(),"message":"다른 관리자가 보드를 변경했어요. 초안을 내보낸 뒤 최신 기록과 비교해주세요."}),
            ));
        }
        let before = self.current()?;
        let mut after = body["document"].take();
        let at = format_iso8601_utc(now);
        let mut changed = vec![];
        for t in after["tasks"].as_array_mut().ok_or_else(invalid)? {
            let old = find(&before["tasks"], &t["id"]);
            if let Some(saved) = old {
                t["revision"] = saved["revision"].clone();
                if let Some(updated) = saved.get("updatedAt") {
                    t["updatedAt"] = updated.clone();
                } else {
                    t.as_object_mut().ok_or_else(invalid)?.remove("updatedAt");
                }
                if t == saved {
                    continue;
                }
            }
            changed.push(t["id"].clone());
            t["revision"] = json!(old.and_then(|s| s["revision"].as_u64()).unwrap_or(0) + 1);
            t["updatedAt"] = json!(at);
        }
        for t in rows(&before["tasks"]) {
            let new = find(&after["tasks"], &t["id"]);
            if t["approvalRequired"] == true && !new.is_some_and(|n| n["approvalRequired"] == true)
            {
                return Err(ApiError::bad_request(
                    "기존 승인 대기 항목을 삭제하거나 승인 요구를 해제할 수 없어요.",
                ));
            }
            if new.is_none() {
                changed.push(t["id"].clone());
            }
        }
        document(&mut after, now as i64).ok_or_else(invalid)?;
        let reason = body["reason"].as_str().ok_or_else(invalid)?.to_owned();
        let snapshot_changed = before["snapshot"] != after["snapshot"];
        if self.baseline.is_none() {
            self.baseline = Some(before);
        }
        self.revisions.push(Revision {
            actor: actor.into(),
            mutation,
            digest,
            reason,
            at,
            changed,
            snapshot_changed,
            after,
        });
        Ok(())
    }
}
