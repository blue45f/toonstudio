#![forbid(unsafe_code)]
//! 회원 메시지 저장소 요청·필터 열거형, 입력 구조체 및 엄격 파서(`messaging.dto.ts` 패리티).

use super::{
    MessagingPgError, DEFAULT_THREAD_DETAIL_LIMIT, DEFAULT_THREAD_LIST_LIMIT, INVALID_REQUEST_MSG,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThreadListTab {
    Active,
    Requests,
    Archived,
    All,
}

impl ThreadListTab {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Requests => "requests",
            Self::Archived => "archived",
            Self::All => "all",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RequestCategory {
    Feedback,
    Collaboration,
    Business,
    General,
}

impl RequestCategory {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Feedback => "feedback",
            Self::Collaboration => "collaboration",
            Self::Business => "business",
            Self::General => "general",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextType {
    Profile,
    Work,
    Project,
    General,
}

impl ContextType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Profile => "profile",
            Self::Work => "work",
            Self::Project => "project",
            Self::General => "general",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MessageKind {
    Text,
    WorkCard,
    ProjectCard,
}

impl MessageKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::WorkCard => "work_card",
            Self::ProjectCard => "project_card",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReceiveFrom {
    Everyone,
    Followers,
    Mutuals,
    Nobody,
}

impl ReceiveFrom {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Everyone => "everyone",
            Self::Followers => "followers",
            Self::Mutuals => "mutuals",
            Self::Nobody => "nobody",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportReason {
    Harassment,
    Spam,
    Scam,
    Sexual,
    Threat,
    Copyright,
    Other,
}

impl ReportReason {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Harassment => "harassment",
            Self::Spam => "spam",
            Self::Scam => "scam",
            Self::Sexual => "sexual",
            Self::Threat => "threat",
            Self::Copyright => "copyright",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListThreadsQuery {
    pub tab: ThreadListTab,
    pub limit: usize,
    pub offset: usize,
}

impl Default for ListThreadsQuery {
    fn default() -> Self {
        Self {
            tab: ThreadListTab::Active,
            limit: DEFAULT_THREAD_LIST_LIMIT,
            offset: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetThreadQuery {
    pub before: Option<String>,
    pub limit: usize,
}

impl Default for GetThreadQuery {
    fn default() -> Self {
        Self {
            before: None,
            limit: DEFAULT_THREAD_DETAIL_LIMIT,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateRequestInput {
    pub recipient_id: String,
    pub category: RequestCategory,
    pub text: String,
    pub context_type: ContextType,
    pub context_id: Option<String>,
    pub context_label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SendMessageInput {
    pub text: String,
    pub msg_type: MessageKind,
    pub context_id: Option<String>,
    pub context_label: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UpdatePreferencesInput {
    pub receive_from: Option<ReceiveFrom>,
    pub email_notification: Option<bool>,
    pub read_receipt: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportMessageInput {
    pub reason: ReportReason,
    pub details: String,
}

pub fn parse_thread_tab(raw: &str) -> Result<ThreadListTab, MessagingPgError> {
    match raw {
        "active" => Ok(ThreadListTab::Active),
        "requests" => Ok(ThreadListTab::Requests),
        "archived" => Ok(ThreadListTab::Archived),
        "all" => Ok(ThreadListTab::All),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}

pub fn parse_request_category(raw: &str) -> Result<RequestCategory, MessagingPgError> {
    match raw {
        "feedback" => Ok(RequestCategory::Feedback),
        "collaboration" => Ok(RequestCategory::Collaboration),
        "business" => Ok(RequestCategory::Business),
        "general" => Ok(RequestCategory::General),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}

pub fn parse_context_type(raw: &str) -> Result<ContextType, MessagingPgError> {
    match raw {
        "profile" => Ok(ContextType::Profile),
        "work" => Ok(ContextType::Work),
        "project" => Ok(ContextType::Project),
        "general" => Ok(ContextType::General),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}

pub fn parse_message_kind(raw: &str) -> Result<MessageKind, MessagingPgError> {
    match raw {
        "text" => Ok(MessageKind::Text),
        "work_card" => Ok(MessageKind::WorkCard),
        "project_card" => Ok(MessageKind::ProjectCard),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}

pub fn parse_receive_from(raw: &str) -> Result<ReceiveFrom, MessagingPgError> {
    match raw {
        "everyone" => Ok(ReceiveFrom::Everyone),
        "followers" => Ok(ReceiveFrom::Followers),
        "mutuals" => Ok(ReceiveFrom::Mutuals),
        "nobody" => Ok(ReceiveFrom::Nobody),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}

pub fn parse_report_reason(raw: &str) -> Result<ReportReason, MessagingPgError> {
    match raw {
        "harassment" => Ok(ReportReason::Harassment),
        "spam" => Ok(ReportReason::Spam),
        "scam" => Ok(ReportReason::Scam),
        "sexual" => Ok(ReportReason::Sexual),
        "threat" => Ok(ReportReason::Threat),
        "copyright" => Ok(ReportReason::Copyright),
        "other" => Ok(ReportReason::Other),
        _ => Err(MessagingPgError::BadRequest(INVALID_REQUEST_MSG.into())),
    }
}
