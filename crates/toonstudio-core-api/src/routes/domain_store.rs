//! Standalone domain journal. The Rust DB uses the existing transactional WAL;
//! PostgreSQL is opt-in, with its own table and credentials (not NestJS tables).
use super::{
    admin_boards::{Plan, Quality, Submissions},
    admin_console::AdminConsoleLedger,
    admin_production_changes::ProductionChanges,
    admin_workspace::AdminWorkspaceLedger,
    auth_extended::AuthExtendedState,
    collab_hiring::HiringWorkspace,
    commerce::CommerceState,
    community::CommunityLedger,
    corporate_b2b::CorporateB2bLedger,
    creator_ecosystem::Ecosystem,
    creator_intelligence::CreatorIntelligenceLedger,
    creator_marketplace::CreatorMarketplaceLedger,
    creator_studio_ext::CreatorStudioExtLedger,
    creator_studio_store::CreatorStudioState,
    creator_support::Support,
    customer_support::CustomerSupportLedger,
    education::EducationLedger,
    fortune::FortuneSnapshotLedger,
    incidents::Monitor,
    integration_platform::IntegrationPlatformLedger,
    ip_governance::Governance,
    membership_operations::MembershipOperationsLedger,
    membership_wallet::MembershipWalletLedger,
    messaging::MessagingLedger,
    personal_cloud::PersonalCloudLedger,
    production_collaboration::ProductionCollaborationLedger,
    promotion::Feed,
    settlement::Settlements,
    space_access::Access,
    space_decoration::Decoration,
    studio_ai_extended::StudioAiLedger,
    studio_ecosystem::StudioEcosystemLedger,
    studio_project_graph::StudioProjectGraphLedger,
    studio_project_graph_captures::StudioProjectGraphCapturesLedger,
    studio_project_persistence::StudioProjectPersistenceLedger,
    studio_scenario_node::ScenarioNodeLedger,
    supporter_payment::Payments,
    team_billing::Subscriptions,
    CoreState,
};
use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::crypto::{base64url_decode, base64url_encode, hmac_sha256, random_bytes};
use crate::pg_write::PgWritePool;
use crate::security_middleware::{database_unavailable_503, ApiError};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::sync::{Mutex, RwLock};

#[derive(Debug)]
pub struct StoreError;
#[derive(Serialize, Deserialize)]
pub struct Snapshot {
    pub revision: i64,
    pub payload: Value,
}
pub trait DomainStore: Send + Sync {
    fn load(&self, name: &str) -> Result<Option<Snapshot>, StoreError>;
    /// Atomically reject stale writes: only the next revision may commit.
    fn save(&self, name: &str, next: &Snapshot) -> Result<(), StoreError>;
}

pub(super) trait DomainState {
    const NAME: &'static str;
    fn snapshot(&self) -> Result<Value, StoreError>;
    fn restore(&self, value: Value) -> Result<(), StoreError>;
}

pub(super) trait Ledger: Serialize + DeserializeOwned {
    const NAME: &'static str;
    fn valid(&self) -> bool;
}
impl<T: Ledger> DomainState for Mutex<T> {
    const NAME: &'static str = T::NAME;
    fn snapshot(&self) -> Result<Value, StoreError> {
        serde_json::to_value(&*self.lock().map_err(|_| StoreError)?).map_err(|_| StoreError)
    }
    fn restore(&self, value: Value) -> Result<(), StoreError> {
        let restored: T = serde_json::from_value(value).map_err(|_| StoreError)?;
        if !restored.valid() {
            return Err(StoreError);
        }
        *self.lock().map_err(|_| StoreError)? = restored;
        Ok(())
    }
}

pub(super) fn run_ledger<T: Ledger>(
    state: &CoreState,
    ledger: &Mutex<T>,
    read: bool,
    op: impl FnOnce(&mut T) -> Result<Value, ApiError>,
) -> Result<Value, ApiError> {
    state.journal.run(state, ledger, read, || {
        let mut data = ledger
            .lock()
            .map_err(|_| database_unavailable_503(T::NAME))?;
        op(&mut data)
    })
}

// JSON object keys cannot represent (provider, subject) or (actor, title).
pub(super) mod pairs {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    use std::collections::HashMap;
    type Entries<T> = HashMap<(String, String), T>;
    pub fn serialize<T: Serialize, S: Serializer>(v: &Entries<T>, s: S) -> Result<S::Ok, S::Error> {
        let mut entries: Vec<_> = v.iter().collect();
        entries.sort_unstable_by_key(|(key, _)| *key);
        entries.serialize(s)
    }
    pub fn deserialize<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
        d: D,
    ) -> Result<Entries<T>, D::Error> {
        Ok(Vec::<((String, String), T)>::deserialize(d)?
            .into_iter()
            .collect())
    }
}

// Provider secrets and password hashes must not appear in plaintext snapshots.
fn seal(domain: &str, value: &Value, key: &[u8; 32]) -> Result<Value, StoreError> {
    let iv: [u8; 12] = random_bytes(12)
        .map_err(|_| StoreError)?
        .try_into()
        .map_err(|_| StoreError)?;
    let plain = serde_json::to_vec(value).map_err(|_| StoreError)?;
    let (cipher, tag) = aes256_gcm_encrypt(key, &iv, domain.as_bytes(), &plain);
    Ok(Value::String(base64url_encode(
        &[&iv[..], &tag[..], &cipher].concat(),
    )))
}
fn unseal(domain: &str, value: &Value, key: &[u8; 32]) -> Result<Value, StoreError> {
    let bytes = value
        .as_str()
        .and_then(base64url_decode)
        .ok_or(StoreError)?;
    let (iv, rest) = bytes.split_first_chunk::<12>().ok_or(StoreError)?;
    let (tag, cipher) = rest.split_first_chunk::<16>().ok_or(StoreError)?;
    let plain = aes256_gcm_decrypt(key, iv, domain.as_bytes(), cipher, tag).ok_or(StoreError)?;
    serde_json::from_slice(&plain).map_err(|_| StoreError)
}

pub(super) struct Journal {
    pg: Option<PgWritePool>,
    key: [u8; 32],
    auth: RwLock<i64>,
    commerce: RwLock<i64>,
    promotions: RwLock<i64>,
    ecosystem: RwLock<i64>,
    governance: RwLock<i64>,
    support: RwLock<i64>,
    access: RwLock<i64>,
    decoration: RwLock<i64>,
    subscriptions: RwLock<i64>,
    settlements: RwLock<i64>,
    incidents: RwLock<i64>,
    payments: RwLock<i64>,
    plan: RwLock<i64>,
    quality: RwLock<i64>,
    submissions: RwLock<i64>,
    creator: RwLock<i64>,
    hiring_workspace: RwLock<i64>,
    production_changes: RwLock<i64>,
    admin_workspace: RwLock<i64>,
    personal_cloud: RwLock<i64>,
    fortune_snapshot: RwLock<i64>,
    membership_operations: RwLock<i64>,
    corporate_b2b: RwLock<i64>,
    customer_support: RwLock<i64>,
    messaging: RwLock<i64>,
    education: RwLock<i64>,
    membership_wallet: RwLock<i64>,
    integration_platform: RwLock<i64>,
    creator_intelligence: RwLock<i64>,
    studio_ecosystem: RwLock<i64>,
    community: RwLock<i64>,
    admin_console: RwLock<i64>,
    creator_marketplace: RwLock<i64>,
    production_collaboration: RwLock<i64>,
    studio_ai_ledger: RwLock<i64>,
    studio_project_graph: RwLock<i64>,
    studio_project_graph_captures: RwLock<i64>,
    studio_project_persistence: RwLock<i64>,
    creator_studio_ext: RwLock<i64>,
    studio_scenario_node: RwLock<i64>,
}
impl Journal {
    pub fn new(config: &crate::config::ServerConfig) -> Result<Self, String> {
        if config.pg_write_settings.is_some() && config.legacy_api_upstream_url.is_some() {
            return Err("PG writes require standalone mode".into());
        }
        let pg = config
            .pg_write_settings
            .as_ref()
            .map(PgWritePool::open)
            .transpose()
            .map_err(|_| "cannot open standalone PG domain store")?;
        Ok(Self {
            pg,
            key: hmac_sha256(
                config.auth_session_secret.as_bytes(),
                b"toonstudio:domain:auth:v1",
            ),
            auth: RwLock::new(0),
            commerce: RwLock::new(0),
            promotions: RwLock::new(0),
            ecosystem: RwLock::new(0),
            governance: RwLock::new(0),
            support: RwLock::new(0),
            access: RwLock::new(0),
            decoration: RwLock::new(0),
            subscriptions: RwLock::new(0),
            settlements: RwLock::new(0),
            incidents: RwLock::new(0),
            payments: RwLock::new(0),
            plan: RwLock::new(0),
            quality: RwLock::new(0),
            submissions: RwLock::new(0),
            creator: RwLock::new(0),
            hiring_workspace: RwLock::new(0),
            production_changes: RwLock::new(0),
            admin_workspace: RwLock::new(0),
            personal_cloud: RwLock::new(0),
            fortune_snapshot: RwLock::new(0),
            membership_operations: RwLock::new(0),
            corporate_b2b: RwLock::new(0),
            customer_support: RwLock::new(0),
            messaging: RwLock::new(0),
            education: RwLock::new(0),
            membership_wallet: RwLock::new(0),
            integration_platform: RwLock::new(0),
            creator_intelligence: RwLock::new(0),
            studio_ecosystem: RwLock::new(0),
            community: RwLock::new(0),
            admin_console: RwLock::new(0),
            creator_marketplace: RwLock::new(0),
            production_collaboration: RwLock::new(0),
            studio_ai_ledger: RwLock::new(0),
            studio_project_graph: RwLock::new(0),
            studio_project_graph_captures: RwLock::new(0),
            studio_project_persistence: RwLock::new(0),
            creator_studio_ext: RwLock::new(0),
            studio_scenario_node: RwLock::new(0),
        })
    }
    fn store<'a>(&'a self, state: &'a CoreState) -> Option<&'a dyn DomainStore> {
        if let Some(pg) = &self.pg {
            Some(pg)
        } else {
            state.storage.domain_store()
        }
    }
    pub(super) fn has_pg(&self) -> bool {
        self.pg.is_some()
    }
    pub(super) fn has_store(&self, state: &CoreState) -> bool {
        self.store(state).is_some()
    }
    // 외부 원장의 읽기 전용 사본을 다시 읽는다. 권한 판정 결과는 캐시하지 않는다.
    pub(super) fn projection<T: DeserializeOwned + Default>(
        &self,
        state: &CoreState,
        name: &str,
    ) -> Result<T, ApiError> {
        let unavailable = || database_unavailable_503(name);
        let Some(store) = self.store(state) else {
            return Ok(T::default());
        };
        match store.load(name).map_err(|_| unavailable())? {
            None => Ok(T::default()),
            Some(snapshot) if snapshot.revision > 0 => {
                serde_json::from_value(snapshot.payload).map_err(|_| unavailable())
            }
            _ => Err(unavailable()),
        }
    }
    pub fn hydrate(&self, state: &CoreState) -> Result<(), StoreError> {
        if !state.rust_db_authoritative() {
            return Ok(());
        }
        let Some(store) = self.store(state) else {
            return Ok(());
        };
        self.refresh(
            store,
            state.auth_extended.as_ref(),
            &mut *self.auth.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            state.commerce.as_ref(),
            &mut *self.commerce.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.promotions,
            &mut *self.promotions.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.ecosystem,
            &mut *self.ecosystem.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.governance,
            &mut *self.governance.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.access,
            &mut *self.access.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.decoration,
            &mut *self.decoration.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.subscriptions,
            &mut *self.subscriptions.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.settlements,
            &mut *self.settlements.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.incidents,
            &mut *self.incidents.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.payments,
            &mut *self.payments.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.support,
            &mut *self.support.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.boards.plan,
            &mut *self.plan.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.boards.quality,
            &mut *self.quality.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.boards.submissions,
            &mut *self.submissions.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            state.creator_studio.as_ref(),
            &mut *self.creator.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.hiring_workspace,
            &mut *self.hiring_workspace.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.production_changes,
            &mut *self.production_changes.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.admin_workspace,
            &mut *self.admin_workspace.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.personal_cloud,
            &mut *self.personal_cloud.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.fortune_snapshot,
            &mut *self.fortune_snapshot.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.membership_operations,
            &mut *self.membership_operations.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.corporate_b2b,
            &mut *self.corporate_b2b.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.customer_support,
            &mut *self.customer_support.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.messaging,
            &mut *self.messaging.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.education,
            &mut *self.education.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.membership_wallet,
            &mut *self.membership_wallet.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.integration_platform,
            &mut *self.integration_platform.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.creator_intelligence,
            &mut *self.creator_intelligence.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_ecosystem,
            &mut *self.studio_ecosystem.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.community,
            &mut *self.community.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.admin_console,
            &mut *self.admin_console.write().map_err(|_| StoreError)?,
        )?;
        state.sync_admin_session_atomics_locked();
        self.refresh(
            store,
            &state.creator_marketplace,
            &mut *self.creator_marketplace.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.production_collaboration,
            &mut *self
                .production_collaboration
                .write()
                .map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_ai_ledger,
            &mut *self.studio_ai_ledger.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_project_graph,
            &mut *self.studio_project_graph.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_project_graph_captures,
            &mut *self
                .studio_project_graph_captures
                .write()
                .map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_project_persistence,
            &mut *self
                .studio_project_persistence
                .write()
                .map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.creator_studio_ext,
            &mut *self.creator_studio_ext.write().map_err(|_| StoreError)?,
        )?;
        self.refresh(
            store,
            &state.studio_scenario_node,
            &mut *self.studio_scenario_node.write().map_err(|_| StoreError)?,
        )
    }
    fn refresh<T: DomainState>(
        &self,
        store: &dyn DomainStore,
        domain: &T,
        revision: &mut i64,
    ) -> Result<(), StoreError> {
        let Some(s) = store.load(T::NAME)? else {
            return if *revision == 0 {
                Ok(())
            } else {
                Err(StoreError)
            };
        };
        if s.revision <= 0 || s.revision < *revision {
            return Err(StoreError);
        }
        if s.revision != *revision {
            let payload = if matches!(
                T::NAME,
                AuthExtendedState::NAME
                    | Mutex::<Payments>::NAME
                    | Mutex::<PersonalCloudLedger>::NAME
                    | Mutex::<CorporateB2bLedger>::NAME
                    | Mutex::<EducationLedger>::NAME
                    | Mutex::<CreatorIntelligenceLedger>::NAME
                    | Mutex::<StudioEcosystemLedger>::NAME
                    | Mutex::<CommunityLedger>::NAME
                    | Mutex::<AdminConsoleLedger>::NAME
                    | Mutex::<CreatorMarketplaceLedger>::NAME
                    | Mutex::<ProductionCollaborationLedger>::NAME
                    | Mutex::<StudioAiLedger>::NAME
                    | Mutex::<StudioProjectGraphLedger>::NAME
                    | Mutex::<StudioProjectGraphCapturesLedger>::NAME
                    | Mutex::<StudioProjectPersistenceLedger>::NAME
                    | Mutex::<CreatorStudioExtLedger>::NAME
                    | Mutex::<ScenarioNodeLedger>::NAME
            ) {
                unseal(T::NAME, &s.payload, &self.key)?
            } else {
                s.payload
            };
            domain.restore(payload)?;
            *revision = s.revision;
        }
        Ok(())
    }
    // Serialize mutation + commit per domain, including GET OAuth callbacks. No
    // other handler can observe tentative state before the storage acknowledgement.
    pub fn run<T: DomainState, R>(
        &self,
        state: &CoreState,
        domain: &T,
        read_only: bool,
        op: impl FnOnce() -> Result<R, ApiError>,
    ) -> Result<R, ApiError> {
        let Some(store) = self.store(state) else {
            let result = op();
            if !read_only && T::NAME == Mutex::<AdminConsoleLedger>::NAME {
                state.sync_admin_session_atomics_locked();
            }
            return result;
        };
        let unavailable = |_: StoreError| database_unavailable_503(T::NAME);
        let lock = match T::NAME {
            AuthExtendedState::NAME => &self.auth,
            CommerceState::NAME => &self.commerce,
            Mutex::<Feed>::NAME => &self.promotions,
            Mutex::<Ecosystem>::NAME => &self.ecosystem,
            Mutex::<Governance>::NAME => &self.governance,
            Mutex::<Access>::NAME => &self.access,
            Mutex::<Decoration>::NAME => &self.decoration,
            Mutex::<Subscriptions>::NAME => &self.subscriptions,
            Mutex::<Settlements>::NAME => &self.settlements,
            Mutex::<Monitor>::NAME => &self.incidents,
            Mutex::<Payments>::NAME => &self.payments,
            Mutex::<Support>::NAME => &self.support,
            Mutex::<Plan>::NAME => &self.plan,
            Mutex::<Quality>::NAME => &self.quality,
            Mutex::<Submissions>::NAME => &self.submissions,
            CreatorStudioState::NAME => &self.creator,
            Mutex::<HiringWorkspace>::NAME => &self.hiring_workspace,
            Mutex::<ProductionChanges>::NAME => &self.production_changes,
            Mutex::<AdminWorkspaceLedger>::NAME => &self.admin_workspace,
            Mutex::<PersonalCloudLedger>::NAME => &self.personal_cloud,
            Mutex::<FortuneSnapshotLedger>::NAME => &self.fortune_snapshot,
            Mutex::<MembershipOperationsLedger>::NAME => &self.membership_operations,
            Mutex::<CorporateB2bLedger>::NAME => &self.corporate_b2b,
            Mutex::<CustomerSupportLedger>::NAME => &self.customer_support,
            Mutex::<MessagingLedger>::NAME => &self.messaging,
            Mutex::<EducationLedger>::NAME => &self.education,
            Mutex::<MembershipWalletLedger>::NAME => &self.membership_wallet,
            Mutex::<IntegrationPlatformLedger>::NAME => &self.integration_platform,
            Mutex::<CreatorIntelligenceLedger>::NAME => &self.creator_intelligence,
            Mutex::<StudioEcosystemLedger>::NAME => &self.studio_ecosystem,
            Mutex::<CommunityLedger>::NAME => &self.community,
            Mutex::<AdminConsoleLedger>::NAME => &self.admin_console,
            Mutex::<CreatorMarketplaceLedger>::NAME => &self.creator_marketplace,
            Mutex::<ProductionCollaborationLedger>::NAME => &self.production_collaboration,
            Mutex::<StudioAiLedger>::NAME => &self.studio_ai_ledger,
            Mutex::<StudioProjectGraphLedger>::NAME => &self.studio_project_graph,
            Mutex::<StudioProjectGraphCapturesLedger>::NAME => &self.studio_project_graph_captures,
            Mutex::<StudioProjectPersistenceLedger>::NAME => &self.studio_project_persistence,
            Mutex::<CreatorStudioExtLedger>::NAME => &self.creator_studio_ext,
            Mutex::<ScenarioNodeLedger>::NAME => &self.studio_scenario_node,
            _ => return Err(unavailable(StoreError)),
        };
        // Shared read lock allows concurrent readers while blocking tentative/rolled-back writes.
        if read_only && self.pg.is_none() {
            let _read_guard = lock.read().map_err(|_| unavailable(StoreError))?;
            return op();
        }
        let mut revision = lock.write().map_err(|_| unavailable(StoreError))?;
        if self.pg.is_some() {
            self.refresh(store, domain, &mut revision)
                .map_err(unavailable)?;
            if T::NAME == Mutex::<AdminConsoleLedger>::NAME {
                state.sync_admin_session_atomics_locked();
            }
        }
        if read_only {
            return op();
        }
        let before = domain.snapshot().map_err(unavailable)?;
        let result = op();
        let mut commit = || -> Result<(), StoreError> {
            let after = domain.snapshot()?;
            if after == before {
                return Ok(());
            }
            let next = revision.checked_add(1).ok_or(StoreError)?;
            let payload = if matches!(
                T::NAME,
                AuthExtendedState::NAME
                    | Mutex::<Payments>::NAME
                    | Mutex::<PersonalCloudLedger>::NAME
                    | Mutex::<CorporateB2bLedger>::NAME
                    | Mutex::<EducationLedger>::NAME
                    | Mutex::<CreatorIntelligenceLedger>::NAME
                    | Mutex::<StudioEcosystemLedger>::NAME
                    | Mutex::<CommunityLedger>::NAME
                    | Mutex::<AdminConsoleLedger>::NAME
                    | Mutex::<CreatorMarketplaceLedger>::NAME
                    | Mutex::<ProductionCollaborationLedger>::NAME
                    | Mutex::<StudioAiLedger>::NAME
                    | Mutex::<StudioProjectGraphLedger>::NAME
                    | Mutex::<StudioProjectGraphCapturesLedger>::NAME
                    | Mutex::<StudioProjectPersistenceLedger>::NAME
                    | Mutex::<CreatorStudioExtLedger>::NAME
                    | Mutex::<ScenarioNodeLedger>::NAME
            ) {
                seal(T::NAME, &after, &self.key)?
            } else {
                after
            };
            store.save(
                T::NAME,
                &Snapshot {
                    revision: next,
                    payload,
                },
            )?;
            *revision = next;
            Ok(())
        };
        let outcome = if result.is_err() {
            domain.restore(before).map_err(unavailable)?;
            result
        } else if let Err(e) = commit() {
            domain.restore(before).map_err(unavailable)?;
            Err(unavailable(e))
        } else {
            result
        };
        if T::NAME == Mutex::<AdminConsoleLedger>::NAME {
            state.sync_admin_session_atomics_locked();
        }
        outcome
    }
}
