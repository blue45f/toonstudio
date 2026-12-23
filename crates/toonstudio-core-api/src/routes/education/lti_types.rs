#![forbid(unsafe_code)]
//! 교육 LTI 1.3 영속 레코드 모델, 불변식 검증 및 원장 조회 보조 메서드.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::security_middleware::ApiError;

use super::lti_state_and_policy::is_public_https_url;
use super::model::EducationLedger;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LtiPlatformRecord {
    pub id: String,
    pub institution_id: String,
    pub name: String,
    pub issuer: String,
    pub client_id: String,
    pub auth_login_url: String,
    pub auth_token_url: String,
    pub key_set_url: String,
    pub deployment_id: String,
    pub status: String,
    pub created_by: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LtiContextRecord {
    pub id: String,
    pub platform_id: String,
    pub context_id: String,
    pub class_id: String,
    pub title: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LtiResourceLinkRecord {
    pub id: String,
    pub platform_id: String,
    pub resource_link_id: String,
    pub assignment_id: String,
    pub title: String,
    pub lineitem_url: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LtiLaunchRecord {
    pub id: String,
    pub platform_id: String,
    pub deployment_id: String,
    pub message_type: String,
    pub user_id: String,
    pub lti_sub: String,
    pub context_id: Option<String>,
    pub resource_link_id: Option<String>,
    pub roles: Vec<String>,
    pub lineitem_url: Option<String>,
    pub target_link_uri: Option<String>,
    pub deep_link_return_url: Option<String>,
    pub deep_link_data: Option<String>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct LtiAccountLinkRecord {
    pub id: String,
    pub provider: String,
    pub provider_account_id: String,
    pub user_id: String,
    pub created_at_ms: u64,
}

pub(super) fn lti_account_provider(platform_id: &str) -> String {
    format!("lti:{platform_id}")
}

impl EducationLedger {
    pub(super) fn valid_lti(&self) -> bool {
        let mut platform_identities = HashSet::new();
        let platforms_ok = self.lti_platforms.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.institutions.contains_key(&r.institution_id)
                && !r.name.is_empty()
                && is_public_https_url(&r.issuer)
                && is_public_https_url(&r.auth_login_url)
                && is_public_https_url(&r.auth_token_url)
                && is_public_https_url(&r.key_set_url)
                && !r.client_id.is_empty()
                && !r.deployment_id.is_empty()
                && matches!(r.status.as_str(), "active" | "disabled")
                && !r.created_by.is_empty()
                && platform_identities.insert((
                    r.issuer.as_str(),
                    r.client_id.as_str(),
                    r.deployment_id.as_str(),
                ))
        });

        let mut context_keys = HashSet::new();
        let contexts_ok = self.lti_contexts.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.lti_platforms.contains_key(&r.platform_id)
                && self.classes.contains_key(&r.class_id)
                && !r.context_id.is_empty()
                && context_keys.insert((r.platform_id.as_str(), r.context_id.as_str()))
        });

        let mut link_keys = HashSet::new();
        let links_ok = self.lti_resource_links.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.lti_platforms.contains_key(&r.platform_id)
                && self.assignments.contains_key(&r.assignment_id)
                && !r.resource_link_id.is_empty()
                && r.lineitem_url
                    .as_deref()
                    .is_none_or(is_public_https_url)
                && link_keys.insert((r.platform_id.as_str(), r.resource_link_id.as_str()))
        });

        let launches_ok = self.lti_launches.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && self.lti_platforms.contains_key(&r.platform_id)
                && !r.deployment_id.is_empty()
                && matches!(r.message_type.as_str(), "resource-link" | "deep-linking")
                && !r.user_id.is_empty()
                && !r.lti_sub.is_empty()
                && r.lineitem_url
                    .as_deref()
                    .is_none_or(is_public_https_url)
                && r.deep_link_return_url
                    .as_deref()
                    .is_none_or(is_public_https_url)
        });

        let mut account_keys = HashSet::new();
        let accounts_ok = self.lti_account_links.iter().all(|(id, r)| {
            r.id == *id
                && !id.is_empty()
                && r.provider.starts_with("lti:")
                && !r.provider_account_id.is_empty()
                && !r.user_id.is_empty()
                && account_keys.insert((r.provider.as_str(), r.provider_account_id.as_str()))
        });

        let nonces_ok = self
            .lti_used_nonces
            .iter()
            .all(|(key, &expires_at_ms)| !key.is_empty() && expires_at_ms > 0);

        platforms_ok && contexts_ok && links_ok && launches_ok && accounts_ok && nonces_ok
    }

    pub(super) fn require_lti_platform(&self, id: &str) -> Result<&LtiPlatformRecord, ApiError> {
        self.lti_platforms
            .get(id)
            .ok_or_else(|| ApiError::not_found("LMS 플랫폼을 찾을 수 없어요."))
    }

    pub(super) fn require_lti_launch(&self, id: &str) -> Result<&LtiLaunchRecord, ApiError> {
        self.lti_launches
            .get(id)
            .ok_or_else(|| ApiError::not_found("LTI 런치를 찾을 수 없어요."))
    }

    pub(super) fn find_lti_platform_by_identity(
        &self,
        issuer: &str,
        client_id: &str,
        deployment_id: &str,
    ) -> Option<&LtiPlatformRecord> {
        self.lti_platforms.values().find(|row| {
            row.issuer == issuer
                && row.client_id == client_id
                && row.deployment_id == deployment_id
        })
    }

    pub(super) fn find_lti_context(
        &self,
        platform_id: &str,
        context_id: &str,
    ) -> Option<&LtiContextRecord> {
        self.lti_contexts
            .values()
            .find(|row| row.platform_id == platform_id && row.context_id == context_id)
    }

    pub(super) fn find_lti_resource_link(
        &self,
        platform_id: &str,
        resource_link_id: &str,
    ) -> Option<&LtiResourceLinkRecord> {
        self.lti_resource_links
            .values()
            .find(|row| row.platform_id == platform_id && row.resource_link_id == resource_link_id)
    }

    pub(super) fn find_lti_resource_link_by_assignment(
        &self,
        assignment_id: &str,
    ) -> Option<&LtiResourceLinkRecord> {
        self.lti_resource_links
            .values()
            .find(|row| row.assignment_id == assignment_id)
    }

    pub(super) fn find_lti_account_user_id(
        &self,
        provider: &str,
        provider_account_id: &str,
    ) -> Option<&str> {
        self.lti_account_links
            .values()
            .find(|row| row.provider == provider && row.provider_account_id == provider_account_id)
            .map(|row| row.user_id.as_str())
    }

    pub(super) fn find_lti_sub_by_user_platform(
        &self,
        user_id: &str,
        provider: &str,
    ) -> Option<&str> {
        self.lti_account_links
            .values()
            .find(|row| row.user_id == user_id && row.provider == provider)
            .map(|row| row.provider_account_id.as_str())
    }

    pub(super) fn delete_lti_platform_cascade(&mut self, platform_id: &str) -> bool {
        if self.lti_platforms.remove(platform_id).is_none() {
            return false;
        }
        self.lti_contexts
            .retain(|_, row| row.platform_id != platform_id);
        self.lti_resource_links
            .retain(|_, row| row.platform_id != platform_id);
        self.lti_launches
            .retain(|_, row| row.platform_id != platform_id);
        let provider = lti_account_provider(platform_id);
        self.lti_account_links
            .retain(|_, row| row.provider != provider);
        let nonce_prefix = format!("{platform_id}:");
        self.lti_used_nonces
            .retain(|key, _| !key.starts_with(&nonce_prefix));
        true
    }
}
