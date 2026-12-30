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
use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt_packed};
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
    /// 직렬화된 JSON 바이트를 Value DOM 재파싱 없이 저장한다.
    fn save_raw_json(&self, name: &str, revision: i64, payload_json: &[u8]) -> Result<(), StoreError> {
        let payload: Value = serde_json::from_slice(payload_json).map_err(|_| StoreError)?;
        self.save(name, &Snapshot { revision, payload })
    }
}

pub(super) trait DomainState {
    const NAME: &'static str;
    fn snapshot(&self) -> Result<Value, StoreError>;
    fn restore(&self, value: Value) -> Result<(), StoreError>;
    fn snapshot_bytes(&self) -> Result<Vec<u8>, StoreError> {
        serde_json::to_vec(&self.snapshot()?).map_err(|_| StoreError)
    }
    fn restore_bytes(&self, bytes: &[u8]) -> Result<(), StoreError> {
        let value: Value = serde_json::from_slice(bytes).map_err(|_| StoreError)?;
        self.restore(value)
    }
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
    fn snapshot_bytes(&self) -> Result<Vec<u8>, StoreError> {
        serde_json::to_vec(&*self.lock().map_err(|_| StoreError)?).map_err(|_| StoreError)
    }
    fn restore_bytes(&self, bytes: &[u8]) -> Result<(), StoreError> {
        let restored: T = serde_json::from_slice(bytes).map_err(|_| StoreError)?;
        if !restored.valid() {
            return Err(StoreError);
        }
        *self.lock().map_err(|_| StoreError)? = restored;
        Ok(())
    }
}

pub(super) fn run_ledger<T: Ledger, R>(
    state: &CoreState,
    ledger: &Mutex<T>,
    read: bool,
    op: impl FnOnce(&mut T) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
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
fn seal_bytes(domain: &str, plain: &[u8], key: &[u8; 32]) -> Result<Value, StoreError> {
    let iv: [u8; 12] = random_bytes(12)
        .map_err(|_| StoreError)?
        .try_into()
        .map_err(|_| StoreError)?;
    let packed = aes256_gcm_encrypt_packed(key, &iv, domain.as_bytes(), plain);
    Ok(Value::String(base64url_encode(&packed)))
}
fn unseal_bytes(domain: &str, value: &Value, key: &[u8; 32]) -> Result<Vec<u8>, StoreError> {
    let bytes = value
        .as_str()
        .and_then(base64url_decode)
        .ok_or(StoreError)?;
    let (iv, rest) = bytes.split_first_chunk::<12>().ok_or(StoreError)?;
    let (tag, cipher) = rest.split_first_chunk::<16>().ok_or(StoreError)?;
    aes256_gcm_decrypt(key, iv, domain.as_bytes(), cipher, tag).ok_or(StoreError)
}
fn byte_multiset_fingerprint(bytes: &[u8]) -> (u64, u64) {
    let (mut sum, mut xor) = (0_u64, 0_u64);
    for &b in bytes {
        let mixed = (u64::from(b) + 1).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        sum = sum.wrapping_add(mixed);
        xor ^= mixed.rotate_left(17);
    }
    (sum, xor)
}
/// Assumes both slices were produced by canonical `serde_json::to_vec` from
/// identical struct schemas, so equal JSON objects share length and byte multiset.
fn json_bytes_equal(prev: &[u8], after: &[u8]) -> Result<bool, StoreError> {
    if prev.len() != after.len()
        || byte_multiset_fingerprint(prev) != byte_multiset_fingerprint(after)
    {
        return Ok(false);
    }
    let prev_val: Value = serde_json::from_slice(prev).map_err(|_| StoreError)?;
    let after_val: Value = serde_json::from_slice(after).map_err(|_| StoreError)?;
    Ok(prev_val == after_val)
}

fn is_sealed_domain(name: &str) -> bool {
    matches!(
        name,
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
    )
}
struct DomainSlot {
    revision: i64,
    last_bytes: Option<Vec<u8>>,
}
impl DomainSlot {
    fn new() -> RwLock<Self> {
        RwLock::new(Self {
            revision: 0,
            last_bytes: None,
        })
    }
}

pub(super) struct Journal {
    pg: Option<PgWritePool>,
    key: [u8; 32],
    auth: RwLock<DomainSlot>,
    commerce: RwLock<DomainSlot>,
    promotions: RwLock<DomainSlot>,
    ecosystem: RwLock<DomainSlot>,
    governance: RwLock<DomainSlot>,
    support: RwLock<DomainSlot>,
    access: RwLock<DomainSlot>,
    decoration: RwLock<DomainSlot>,
    subscriptions: RwLock<DomainSlot>,
    settlements: RwLock<DomainSlot>,
    incidents: RwLock<DomainSlot>,
    payments: RwLock<DomainSlot>,
    plan: RwLock<DomainSlot>,
    quality: RwLock<DomainSlot>,
    submissions: RwLock<DomainSlot>,
    creator: RwLock<DomainSlot>,
    hiring_workspace: RwLock<DomainSlot>,
    production_changes: RwLock<DomainSlot>,
    admin_workspace: RwLock<DomainSlot>,
    personal_cloud: RwLock<DomainSlot>,
    fortune_snapshot: RwLock<DomainSlot>,
    membership_operations: RwLock<DomainSlot>,
    corporate_b2b: RwLock<DomainSlot>,
    customer_support: RwLock<DomainSlot>,
    messaging: RwLock<DomainSlot>,
    education: RwLock<DomainSlot>,
    membership_wallet: RwLock<DomainSlot>,
    integration_platform: RwLock<DomainSlot>,
    creator_intelligence: RwLock<DomainSlot>,
    studio_ecosystem: RwLock<DomainSlot>,
    community: RwLock<DomainSlot>,
    admin_console: RwLock<DomainSlot>,
    creator_marketplace: RwLock<DomainSlot>,
    production_collaboration: RwLock<DomainSlot>,
    studio_ai_ledger: RwLock<DomainSlot>,
    studio_project_graph: RwLock<DomainSlot>,
    studio_project_graph_captures: RwLock<DomainSlot>,
    studio_project_persistence: RwLock<DomainSlot>,
    creator_studio_ext: RwLock<DomainSlot>,
    studio_scenario_node: RwLock<DomainSlot>,
}
impl Journal {
    pub(crate) fn new_with_pg_runtime(
        config: &crate::config::ServerConfig,
        pg_runtime: Option<std::sync::Arc<tokio::runtime::Runtime>>,
    ) -> Result<Self, String> {
        if config.pg_write_settings.is_some() && config.legacy_api_upstream_url.is_some() {
            return Err("PG writes require standalone mode".into());
        }
        let pg = config
            .pg_write_settings
            .as_ref()
            .map(|settings| match pg_runtime {
                Some(rt) => PgWritePool::open_with_runtime(settings, rt),
                None => PgWritePool::open(settings),
            })
            .transpose()
            .map_err(|_| "cannot open standalone PG domain store")?;
        Ok(Self {
            pg,
            key: hmac_sha256(
                config.auth_session_secret.as_bytes(),
                b"toonstudio:domain:auth:v1",
            ),
            auth: DomainSlot::new(),
            commerce: DomainSlot::new(),
            promotions: DomainSlot::new(),
            ecosystem: DomainSlot::new(),
            governance: DomainSlot::new(),
            support: DomainSlot::new(),
            access: DomainSlot::new(),
            decoration: DomainSlot::new(),
            subscriptions: DomainSlot::new(),
            settlements: DomainSlot::new(),
            incidents: DomainSlot::new(),
            payments: DomainSlot::new(),
            plan: DomainSlot::new(),
            quality: DomainSlot::new(),
            submissions: DomainSlot::new(),
            creator: DomainSlot::new(),
            hiring_workspace: DomainSlot::new(),
            production_changes: DomainSlot::new(),
            admin_workspace: DomainSlot::new(),
            personal_cloud: DomainSlot::new(),
            fortune_snapshot: DomainSlot::new(),
            membership_operations: DomainSlot::new(),
            corporate_b2b: DomainSlot::new(),
            customer_support: DomainSlot::new(),
            messaging: DomainSlot::new(),
            education: DomainSlot::new(),
            membership_wallet: DomainSlot::new(),
            integration_platform: DomainSlot::new(),
            creator_intelligence: DomainSlot::new(),
            studio_ecosystem: DomainSlot::new(),
            community: DomainSlot::new(),
            admin_console: DomainSlot::new(),
            creator_marketplace: DomainSlot::new(),
            production_collaboration: DomainSlot::new(),
            studio_ai_ledger: DomainSlot::new(),
            studio_project_graph: DomainSlot::new(),
            studio_project_graph_captures: DomainSlot::new(),
            studio_project_persistence: DomainSlot::new(),
            creator_studio_ext: DomainSlot::new(),
            studio_scenario_node: DomainSlot::new(),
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
        slot: &mut DomainSlot,
    ) -> Result<(), StoreError> {
        let Some(s) = store.load(T::NAME)? else {
            return if slot.revision == 0 {
                Ok(())
            } else {
                Err(StoreError)
            };
        };
        if s.revision <= 0 || s.revision < slot.revision {
            return Err(StoreError);
        }
        if s.revision != slot.revision {
            let plain = if is_sealed_domain(T::NAME) {
                unseal_bytes(T::NAME, &s.payload, &self.key)?
            } else {
                serde_json::to_vec(&s.payload).map_err(|_| StoreError)?
            };
            domain.restore_bytes(&plain)?;
            slot.revision = s.revision;
            slot.last_bytes = Some(plain);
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
        let mut slot = lock.write().map_err(|_| unavailable(StoreError))?;
        if self.pg.is_some() {
            self.refresh(store, domain, &mut slot)
                .map_err(unavailable)?;
            if T::NAME == Mutex::<AdminConsoleLedger>::NAME {
                state.sync_admin_session_atomics_locked();
            }
        }
        if read_only {
            return op();
        }
        if slot.last_bytes.is_none() {
            slot.last_bytes = Some(domain.snapshot_bytes().map_err(unavailable)?);
        }
        let result = op();
        let outcome = if result.is_err() {
            if let Some(prev) = slot.last_bytes.as_deref() {
                domain.restore_bytes(prev).map_err(unavailable)?;
            }
            result
        } else {
            let commit_res = (|| -> Result<(), StoreError> {
                let after = domain.snapshot_bytes()?;
                if slot.last_bytes.as_deref() == Some(after.as_slice()) {
                    return Ok(());
                }
                if let Some(prev) = slot.last_bytes.as_deref() {
                    if json_bytes_equal(prev, &after)? {
                        slot.last_bytes = Some(after);
                        return Ok(());
                    }
                }
                let next = slot.revision.checked_add(1).ok_or(StoreError)?;
                if is_sealed_domain(T::NAME) {
                    let payload = seal_bytes(T::NAME, &after, &self.key)?;
                    store.save(
                        T::NAME,
                        &Snapshot {
                            revision: next,
                            payload,
                        },
                    )?;
                } else {
                    store.save_raw_json(T::NAME, next, &after)?;
                }
                slot.revision = next;
                slot.last_bytes = Some(after);
                Ok(())
            })();
            if let Err(e) = commit_res {
                if let Some(prev) = slot.last_bytes.as_deref() {
                    domain.restore_bytes(prev).map_err(unavailable)?;
                }
                Err(unavailable(e))
            } else {
                result
            }
        };
        if T::NAME == Mutex::<AdminConsoleLedger>::NAME {
            state.sync_admin_session_atomics_locked();
        }
        outcome
    }
}

#[cfg(test)]
#[path = "domain_store_tests.rs"]
mod tests;
