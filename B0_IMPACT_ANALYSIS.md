# B0: Workspace Model - Impact Analysis & Migration Plan

## Executive Summary
LedgerLens currently stores all data under a single **Organization** (which is personal) per user. The workspace model introduces:
- **Workspace** concept: User can have 1 Personal + N Business workspaces
- **Hard isolation**: Every table gains `workspace_id` (or uses org_id as workspace ID), enforced at query layer
- **Existing data**: All current personal transactions/accounts keep working unchanged
- **Migration path**: "Business-flagged" transactions can be moved to new business workspaces via guided wizard

---

## Current Architecture (Pre-B0)

### Database Layer
| Table | Current Key | Isolation |
|-------|-----------|-----------|
| users | id | Global (1 user per person) |
| organizations | id, user_id | Org-scoped (1 personal per user) |
| accounts | id, org_id | Org-scoped ✓ |
| categories | id, org_id | Org-scoped ✓ |
| transactions | id, org_id | Org-scoped ✓ |
| transaction_lines | id, tx_id | Org-scoped ✓ |
| transaction_tags | tx_id, tag_id | Org-scoped ✓ |
| tags | id, org_id | Org-scoped ✓ |
| rules | id, org_id | Org-scoped ✓ |
| budgets | id, org_id | Org-scoped ✓ |
| savings_goals | id, org_id | Org-scoped ✓ |
| recurring_items | id, org_id | Org-scoped ✓ |
| audit_log | id, org_id | Org-scoped ✓ |

### API Layer
- All endpoints: `/api/<resource>` (e.g., `/api/transactions`, `/api/accounts`)
- Auth: `req.session.orgId` determines scope
- All queries filtered by `org_id` (implicit via session)

### Frontend Layer
- `AuthContext` stores `orgId`
- Sidebar + pages implicitly read from current org
- No workspace switcher (not needed for 1 personal + 1 business flag)

---

## Proposed Workspace Model (Post-B0)

### Key Concepts
1. **Workspace = Organization** (rename `org_id` → `workspace_id` conceptually; keep DB column name for now)
2. **User Workspace List**: Each user has exactly **1 Personal** + **0–N Business** workspaces
3. **Active Workspace**: Session tracks `activeWorkspaceId` (not just `orgId`)
4. **Workspace Metadata** (new):
   - `workspace_type`: 'personal' | 'business'
   - `business_structure`: 'sole_proprietor' | 'partnership' | 'company' | 'freelancer' | null (personal only)
   - `color`: visual identifier in switcher
   - `is_archived`: true if closed/read-only

---

## Impact Matrix

### 1. Database Layer

#### Tables With No Change Needed
- `users` — no workspace scoping needed
- `migrations` — schema management

#### Tables Already Scoped by org_id
**No schema change; isolation enforced at query layer:**
- `accounts`, `categories`, `transactions`, `transaction_lines`, `transaction_tags`, `tags`, `rules`, `budgets`, `savings_goals`, `recurring_items`, `audit_log`

**Action:** Add workspace-aware query layers (see Services below).

#### New Tables (Phase B1+)
- `customers` (B3): `workspace_id`, ...
- `invoices` (B3): `workspace_id`, ...
- `suppliers` (B4): `workspace_id`, ...
- `chart_of_accounts` (B1): `workspace_id`, ...
- `journal_entries` (B1): `workspace_id`, ...
- And all business-accounting tables

#### Table Augmentations (B0)
```sql
-- Organizations table (renamed conceptually to Workspaces)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS workspace_type VARCHAR(20) DEFAULT 'personal';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS business_structure VARCHAR(50);
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS color VARCHAR(7) DEFAULT '#4f46e5';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT false;

-- Sessions table (new, for session management)
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token VARCHAR(255) UNIQUE NOT NULL,
  last_accessed TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, workspace_id)
);
```

---

### 2. API Layer

#### Affected Endpoints
**All existing endpoints become workspace-scoped:**

| Endpoint | Current Scope | Post-B0 Scope |
|----------|---------------|---------------|
| `GET /api/transactions` | user's org only | user's **active** workspace only |
| `POST /api/transactions` | write to user's org | write to user's **active** workspace |
| `GET /api/accounts` | user's org only | user's **active** workspace only |
| (all other resources) | same | same |

**New endpoints:**

| Endpoint | Purpose | Auth |
|----------|---------|------|
| `GET /api/workspaces` | List all user's workspaces | user_id |
| `POST /api/workspaces` | Create new business workspace | user_id |
| `GET /api/workspaces/:id` | Get workspace details | user_id + workspace_id match |
| `PUT /api/workspaces/:id` | Update workspace settings | workspace owner |
| `POST /api/workspaces/:id/archive` | Archive workspace | workspace owner |
| `POST /api/workspaces/:id/switch` | Set active workspace | user_id + workspace_id match |
| `GET /api/workspaces/overview/consolidated` | Totals across all workspaces | user_id (aggregates only) |
| `GET /api/workspaces/:id/members` | List workspace members (B1) | workspace owner |
| `POST /api/workspaces/:id/members` | Invite member (B1) | workspace owner |

#### Session Management Changes

**Before (simple, single-org):**
```typescript
req.session = {
  userId: 123,
  orgId: 1,
  sessionId: "uuid"
}
```

**After (multi-workspace):**
```typescript
req.session = {
  userId: 123,
  workspaceId: 1,  // Active workspace (workspace_id = old org_id)
  availableWorkspaces: [1, 2, 3],  // All workspaces for user
  sessionId: "uuid"
}
```

**Action:** Update `fastify` type extensions + AuthService to populate `availableWorkspaces` on login.

#### Query Layer Hardening

**Before:**
```typescript
const result = await this.pool.query(
  'SELECT * FROM transactions WHERE org_id = $1',
  [req.session.orgId]
);
```

**After (same, but explicit in every service):**
```typescript
const result = await this.pool.query(
  'SELECT * FROM transactions WHERE workspace_id = $1 AND user_owns_workspace($2, $1)',
  [req.session.workspaceId, req.session.userId]
);
```

Add a PostgreSQL security function:
```sql
CREATE OR REPLACE FUNCTION user_owns_workspace(p_user_id INTEGER, p_workspace_id INTEGER) 
RETURNS BOOLEAN AS $$
  SELECT EXISTS(
    SELECT 1 FROM organizations 
    WHERE id = p_workspace_id AND user_id = p_user_id
  );
$$ LANGUAGE SQL STABLE;
```

---

### 3. Frontend Layer

#### Components Affected
| Component | Change | Impact |
|-----------|--------|--------|
| `AuthContext` | Add `availableWorkspaces`, `activeWorkspace`, `switchWorkspace()` | Medium |
| `Sidebar` | Add workspace switcher dropdown + color | Small |
| `Dashboard`, `Transactions`, `Accounts`, etc. | Use `activeWorkspace` from context | Small (mostly transparent) |
| (new) `WorkspaceSwitcher` | Dropdown showing all workspaces + create button | New component |
| (new) `ConsolidatedOverview` | High-level totals across workspaces | New page |

#### Local Storage / Session Persistence
```typescript
// Remember last selected workspace per device
localStorage.setItem(`workspace_${userId}`, activeWorkspaceId);
```

---

### 4. AI Tools (Backend)

#### Current Tools
- `get_transactions`, `get_accounts`, `get_rules`, etc. — implicitly read `req.session.orgId`

#### Post-B0 Change
- All tools explicitly state which workspace's data they're using
- New tool: `get_workspaces()` — lists all user's workspaces (no data)
- Error if AI is called without an active workspace (backend should validate)

---

## Existing Data: What Stays the Same?

✅ **All personal transactions, accounts, categories, rules, budgets keep working:**
- Existing `organizations` rows with `user_id` set → become "Personal" workspaces
- All `org_id` FK references remain valid
- No data migration needed for existing personal stuff

✅ **Transactions flagged `is_business=true` stay in personal workspace:**
- Not moved automatically
- User is offered a guided migration wizard (B8) to move them to a new business workspace if desired

---

## Migration Plan: Existing "Business-Flagged" Data (B8)

### Wizard Flow
1. **Detect:** Show "You have X transactions flagged as business. Move them to a business workspace?"
2. **Create or Select:** Let user create new "Main Business" workspace or pick existing
3. **Map Categories:** 
   - User's personal categories → Chart of Accounts (B1 feature)
   - Preview the mapping
4. **Preview Transfer:**
   - Show all transactions that will move
   - Show opening balances for each account after transfer
5. **Create Bridge Entries:** (B4 feature)
   - If money flowed between personal and business accounts, create matching entries in both
6. **Execute (Atomic):**
   - Update transactions: set `workspace_id` to new business workspace
   - Update accounts: set `workspace_id` to new business workspace
   - Create bridge entries (if applicable)
   - Rollback all if any step fails
7. **Undo:** Link to view undo for 7 days

### Data Integrity Tests
- ✓ All transactions moved have valid workspace_id
- ✓ No transaction orphaned (FK still valid)
- ✓ Account balances consistent before and after
- ✓ Bridge entries balance (dr=cr)

---

## Rollout Checklist (B0)

### Database
- [ ] Add workspace_type, business_structure, color, is_archived columns to organizations
- [ ] Create sessions table (for persistent multi-workspace state)
- [ ] Create user_owns_workspace() security function
- [ ] Migration: Set workspace_type='personal' for all existing orgs
- [ ] Add indexes: (user_id), (user_id, workspace_type)

### Backend
- [ ] Update authService.login() to populate availableWorkspaces
- [ ] Update authService.register() to create "Personal" workspace
- [ ] New WorkspaceService with methods:
  - `listWorkspaces(userId)`
  - `createWorkspace(userId, name, type)`
  - `switchWorkspace(userId, workspaceId)` → returns new session
  - `getActiveWorkspace(workspaceId, userId)`
  - `getConsolidatedOverview(userId)` — aggregates only
- [ ] Update all service query layers: add `user_owns_workspace()` check
- [ ] New API routes:
  - `GET /api/workspaces`
  - `POST /api/workspaces`
  - `POST /api/workspaces/:id/switch`
  - `GET /api/workspaces/:id/consolidated-overview`
- [ ] Update Fastify type extensions with availableWorkspaces
- [ ] Tests: isolation between workspaces across all services

### Frontend
- [ ] Update AuthContext to store availableWorkspaces, activeWorkspace
- [ ] New WorkspaceSwitcher component (Sidebar dropdown)
- [ ] New ConsolidatedOverview page
- [ ] Update pages to reference activeWorkspace from context
- [ ] Persist last workspace to localStorage
- [ ] Tests: workspace switching, state consistency

### Documentation
- [ ] README: "Workspace Overview"
- [ ] Dev guide: "Workspace Isolation" (query layer hardening)
- [ ] User guide: "Managing Multiple Workspaces"

---

## Testing Strategy (Acceptance Criteria)

### Unit Tests
1. **WorkspaceService:**
   - Create personal workspace on register
   - Create business workspace
   - Switch workspace (session updated)
   - getConsolidatedOverview returns correct aggregates

2. **Query Layer Isolation:**
   - User A's workspace data never visible to User B
   - Transactions filtered by workspace_id + user ownership
   - Reports filtered by workspace_id + user ownership

### Integration Tests
1. **API Isolation:**
   - GET /api/transactions returns only active workspace's data
   - POST /api/transactions writes to active workspace
   - Switch workspace, verify new context

2. **Consolidated Overview:**
   - Sums all workspaces correctly
   - No line-level leakage between workspaces

3. **Data Consistency:**
   - Transactions.workspace_id always matches account.workspace_id
   - Foreign keys hold after isolation

---

## Open Questions for User Review

1. **Workspace Naming:** Rename `organizations` table → `workspaces` or keep as-is for now?
   - **Recommendation:** Keep as-is for now (B0); rename in B1 if schema is stable.

2. **User Invitations:** Should B0 include role-based sharing (owner, bookkeeper, accountant)?
   - **Recommendation:** Defer to B1; B0 focuses on isolation + switcher.

3. **Consolidated Overview:** Detailed P&L across workspaces (requires chart of accounts)?
   - **Recommendation:** B0 shows simple net worth totals; full P&L in B7.

4. **Free vs Paid Tiers:** Limit business workspaces per user?
   - **Recommendation:** No limit in MVP; can add later if needed.

---

## Risk Assessment

| Risk | Mitigation |
|------|-----------|
| Data leakage between workspaces | Add query-layer security function + tests proving isolation |
| Session confusion (user has multiple workspaces) | Add activeWorkspaceId to session; persist to localStorage |
| Existing personal data breaks | Zero schema changes to existing tables; org_id stays same |
| Migration wizard fails mid-way | Atomic transactions + undo mechanism (B8) |
| Performance: more complex queries | Add indexes on (user_id, workspace_id); measure before/after |

---

## Success Criteria (B0 Complete)
- ✅ Workspace switcher visible in UI, remembers choice
- ✅ Create new business workspace works
- ✅ Existing personal data fully accessible (no regression)
- ✅ All API endpoints isolation-tested (no cross-workspace leakage)
- ✅ Consolidated overview shows correct totals
- ✅ Documentation explains isolation + switcher

---

## Estimated Effort
- **Backend:** 3–4 days (services, query layer, API routes)
- **Frontend:** 1–2 days (switcher, context, routes)
- **Database:** 1 day (migrations, indexes, security function)
- **Testing:** 2–3 days (isolation tests, integration tests)
- **Total:** ~1 week

---

## Next Steps (Awaiting User "Go")
1. Confirm open questions above
2. Approve B0 scope (no breaking changes to personal data)
3. Proceed with database setup and backend WorkspaceService
