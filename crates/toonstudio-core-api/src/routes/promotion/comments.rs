use super::{author, conflict, validation::text, Post, Viewer};
use crate::{
    crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms},
    security_middleware::ApiError,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;

#[derive(Serialize, Deserialize)]
pub(super) struct Comment {
    id: String,
    pub(super) owner: String,
    parent: Option<String>,
    text: String,
    created: u64,
    updated: u64,
    deleted: bool,
    likes: BTreeSet<String>,
}
fn message(input: &Value) -> Result<String, ApiError> {
    let text = text(&input["text"]);
    if !(1..=1000).contains(&text.encode_utf16().count()) {
        return Err(ApiError::bad_request("댓글은 1~1000자로 입력해 주세요."));
    }
    Ok(text)
}
impl Comment {
    pub(super) fn view(&self, post: &str, viewer: Viewer, db: &super::Profiles) -> Value {
        json!({
            "id": self.id,
            "postId": post,
            "parentId": self.parent,
            "text": self.text,
            "author": author(db,&self.owner,"독자"),
            "deleted": self.deleted,
            "likes": self.likes.len(),
            "viewerLiked": self.likes.contains(viewer.id),
            "createdAt": format_iso8601_utc(self.created),
            "updatedAt": format_iso8601_utc(self.updated)
        })
    }
}
impl Post {
    pub fn thread(&self) -> Vec<&Comment> {
        let mut comments: Vec<_> = self.comments.iter().collect();
        comments.sort_unstable_by_key(|c| (c.created, &c.id));
        comments.truncate(500);
        comments
    }
    pub fn comment(
        &mut self,
        viewer: Viewer,
        db: &super::Profiles,
        input: &Value,
    ) -> Result<Value, ApiError> {
        if !self.visible() {
            return Err(conflict("비공개 게시물에는 댓글을 작성할 수 없어요."));
        }
        let text = message(input)?;
        let parent = match &input["parentId"] {
            Value::Null => None,
            Value::String(s) if s.trim().is_empty() => None,
            Value::String(s)
                if s.trim().len() <= 80
                    && s.trim()
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)) =>
            {
                Some(s.trim().to_owned())
            }
            _ => return Err(ApiError::bad_request("상위 댓글을 확인해 주세요.")),
        };
        let mut cursor = parent.as_deref();
        let mut depth = 0;
        while let Some(id) = cursor {
            depth += 1;
            if depth > 4 {
                return Err(ApiError::bad_request(
                    "대댓글은 4단계까지 작성할 수 있어요.",
                ));
            }
            let c = self
                .comments
                .iter()
                .find(|c| !c.deleted && c.id == id)
                .ok_or_else(|| ApiError::bad_request("답글을 남길 댓글을 찾을 수 없어요."))?;
            cursor = c.parent.as_deref();
        }
        let now = unix_timestamp_ms();
        let comment = Comment {
            id: random_uuid_v4(),
            owner: viewer.id.to_owned(),
            parent,
            text,
            created: now,
            updated: now,
            deleted: false,
            likes: Default::default(),
        };
        let value = comment.view(&self.id, viewer, db);
        self.comments.push(comment);
        Ok(value)
    }
    pub fn edit_comment(
        &mut self,
        viewer: Viewer,
        db: &super::Profiles,
        id: &str,
        input: &Value,
    ) -> Result<Value, ApiError> {
        if !self.visible() {
            return Err(conflict("비공개 게시물의 댓글은 수정할 수 없어요."));
        }
        let text = message(input)?;
        let c = self
            .comments
            .iter_mut()
            .find(|c| c.id == id && c.owner == viewer.id && !c.deleted)
            .ok_or_else(|| ApiError::bad_request("수정할 수 있는 댓글을 찾지 못했어요."))?;
        c.text = text;
        c.updated = unix_timestamp_ms();
        Ok(c.view(&self.id, viewer, db))
    }
    pub fn like(&mut self, viewer: Viewer, id: &str) -> Result<Value, ApiError> {
        if !self.visible() {
            return Err(conflict("비공개 게시물의 댓글에는 반응할 수 없어요."));
        }
        let c = self
            .comments
            .iter_mut()
            .find(|c| c.id == id && !c.deleted)
            .ok_or_else(|| ApiError::bad_request("반응할 수 있는 댓글을 찾지 못했어요."))?;
        let liked = !c.likes.remove(viewer.id);
        if liked {
            c.likes.insert(viewer.id.to_owned());
        }
        Ok(json!({"liked":liked,"likes":c.likes.len()}))
    }
    fn has_child(&self, id: &str) -> bool {
        self.comments
            .iter()
            .any(|c| c.parent.as_deref() == Some(id))
    }
    pub fn delete(&mut self, viewer: Viewer, id: &str) -> Result<Value, ApiError> {
        let i = self
            .comments
            .iter()
            .position(|c| c.id == id)
            .ok_or_else(|| ApiError::forbidden("댓글을 찾을 수 없어요."))?;
        if self.comments[i].owner != viewer.id && !viewer.staff {
            return Err(ApiError::forbidden("본인 댓글만 삭제할 수 있어요."));
        }
        if self.has_child(id) || self.comments[i].deleted {
            let c = &mut self.comments[i];
            if !c.deleted {
                c.deleted = true;
                c.text.clear();
                c.likes.clear();
                c.updated = unix_timestamp_ms();
            }
            return Ok(json!({"deleted":true,"soft":true,"removedIds":[]}));
        }
        let mut removed = vec![id.to_owned()];
        let mut cursor = self.comments.remove(i).parent;
        while let Some(parent) = cursor {
            let Some(index) = self
                .comments
                .iter()
                .position(|c| c.id == parent && c.deleted)
            else {
                break;
            };
            if self.has_child(&parent) {
                break;
            }
            removed.push(parent);
            cursor = self.comments.remove(index).parent;
        }
        Ok(json!({"deleted":true,"soft":false,"removedIds":removed}))
    }
}
