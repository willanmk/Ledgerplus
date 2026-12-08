# LedgreLens Workspace UI/UX - User Guide

## Workspace System Overview

The workspace system allows users to manage multiple separate financial entities:
- **Personal Workspace**: Auto-created on registration, used for personal finance tracking
- **Business Workspaces**: Unlimited business workspaces, each with separate accounts, transactions, and reports

---

## User Workflows

### 1. Getting Started (First Time User)

#### Registration & Personal Workspace Creation
```
1. User lands on login page
   ↓
2. User clicks "Sign Up" → Registration modal
   ↓
3. User enters:
   - Email address
   - Password (min 8 chars)
   - Timezone (optional, defaults to Africa/Johannesburg)
   ↓
4. System creates:
   - User account
   - "Personal" workspace (default)
   - Default transaction categories
   ↓
5. User redirected to Dashboard
   ↓
6. WorkspaceSwitcher shows "Personal" workspace (👤 Personal)
```

---

### 2. Creating a New Business Workspace

#### Via WorkspaceSwitcher (Sidebar)
```
1. Click on "🏢 Workspace Name" button in sidebar
   ↓
2. Dropdown menu appears showing:
   - List of personal + business workspaces
   - "✓ Active" indicator on current workspace
   - "+ New Business" button at bottom
   ↓
3. Click "+ New Business"
   ↓
4. Modal appears: "Create New Business Workspace"
   ├─ Business Name * (required)
   ├─ Business Structure (Sole Proprietor / Partnership / LLC / etc)
   ├─ Currency (ZAR / USD / EUR / GBP)
   ├─ Timezone (dropdown with common timezones)
   └─ Workspace Color (6 color picker options)
   ↓
5. Fill required fields
   ↓
6. Click "Create Business"
   ↓
7. System creates workspace with:
   - Workspace name
   - Business structure info
   - Default currency
   - Timezone
   - Color indicator (for visual differentiation)
   - Default business categories (Revenue, Cost of Sales, etc)
   ↓
8. Workspace auto-selected
   ↓
9. UI updates to show new workspace name + color in switcher
```

#### Via Workspaces Page (Full View)
```
1. Navigate to "🏢 Workspaces" page (from sidebar)
   ↓
2. See organized view:
   ├─ Personal Finance card (single)
   ├─ Business Workspaces grid (all business workspaces)
   └─ "+ New Business" button in header
   ↓
3. Click "+ New Business"
   ↓
4. Same modal as above opens
   ↓
5. After creation → workspace appears in grid
   ↓
6. User can click "Switch Workspace" button on any card
```

---

### 3. Switching Between Workspaces

#### Method 1: WorkspaceSwitcher Dropdown (Quickest)
```
1. Click the workspace button in sidebar
   (shows current workspace name + type with color)
   ↓
2. Dropdown shows all available workspaces
   ↓
3. Click any workspace to switch
   ↓
4. UI updates:
   - Switcher shows new workspace name
   - Dashboard shows new workspace data
   - All pages reflect new workspace context
   - SessionStorage updated for persistence
```

#### Method 2: Workspaces Page
```
1. Navigate to Workspaces page
   ↓
2. Find desired workspace card
   ↓
3. Click "Switch Workspace" button
   ↓
4. Browser reloads to dashboard
   ↓
5. New workspace is active
```

#### Workspace Persistence
```
When switching:
- SessionStorage: workspaceId updated immediately
- Backend session: request.session.workspaceId updated
- Frontend context: auth.workspaceId updated
- LocalStorage: workspace_${userId} set for recovery

Result: If user closes browser and reopens, same workspace
remains active (via localStorage recovery in AuthContext)
```

---

### 4. Managing Workspace Settings

#### Accessing Workspace Settings
```
1. Click ⚙️ Settings in sidebar
   ↓
2. Navigate to "🏢 Workspace" tab
   ↓
3. See current workspace settings card showing:
   - Workspace Name
   - Currency Code
   - Timezone
   - Color indicator
   - "Edit Workspace Settings" button
```

#### Editing Settings
```
1. Click "Edit Workspace Settings"
   ↓
2. Modal opens with editable fields:
   ├─ Workspace Name (text input)
   ├─ Currency (dropdown: ZAR/USD/EUR/GBP)
   ├─ Timezone (dropdown with common options)
   ├─ Color picker (6 colors to choose from)
   └─ Save Changes & Cancel buttons
   ↓
3. Make desired changes
   ↓
4. Click "Save Changes"
   ↓
5. Backend validates:
   - Ownership (must own workspace)
   - Input validation
   - Updates database
   ↓
6. Frontend updates:
   - Settings card refreshes
   - WorkspaceSwitcher color updates
   - All pages reflect currency/timezone changes
```

#### Workspace Actions
```
Below settings card, two permanent actions available:

📋 Archive This Workspace
  → Makes workspace read-only
  → Data preserved for reference
  → Cannot write new transactions
  → Useful for completed projects

🗑️ Delete This Workspace
  → Permanently removes workspace
  → ALL DATA DELETED (cannot undo!)
  → Only available for business workspaces
  → Personal workspace cannot be deleted
  → Requires confirmation dialog
```

---

### 5. User Preferences Tab (Settings)

#### Display Settings
```
Language: en / es / fr / de / pt
Theme: Light (☀️) / Dark (🌙)
Date Format: YYYY-MM-DD / DD/MM/YYYY / MM/DD/YYYY
Number Format: 1,234.56 / 1.234,56 / 12,34,567.89
↓
Save Preferences button
```

#### Notifications
```
Checkboxes for:
📧 Email Notifications - Receive updates via email
🔔 Push Notifications - Browser push alerts
💬 SMS Notifications - Text message alerts
↓
Save Notifications button
```

---

### 6. Security Settings Tab

#### Account Information
```
- Email Address (read-only)
- Account Status (✓ Active badge)
```

#### Password & Security
```
🔐 Change Password
  → Modal with current, new, confirm password fields
  → Validation: 8+ chars, passwords match
  → Disabled during save
  
✓ Enable Two-Factor Authentication
  → Optional feature button
```

#### Active Sessions
```
Shows current browser session with:
- 💻 This Browser indicator
- "Active now • Last activity: just now"
- "🚪 Sign Out All Other Sessions" button
```

#### Data & Privacy
```
📥 Download My Data
  → Export user data as JSON/CSV
  
❌ Delete My Account & Data
  → Permanently delete account
  → All workspaces and data removed
```

---

## Workspace Data Isolation

Each workspace maintains separate data:
```
Workspace A                    Workspace B
├─ Accounts                   ├─ Accounts
├─ Transactions               ├─ Transactions
├─ Categories                 ├─ Categories
├─ Budgets                    ├─ Budgets
├─ Bills & Invoices          ├─ Bills & Invoices
├─ Reports                   └─ Reports
└─ Settings (Currency, etc)

Personal Workspace            Business Workspace
├─ Personal finance tracking  ├─ Accounting records
├─ Cash accounts              ├─ GL accounts
├─ Category: Salary, etc      ├─ Category: Revenue, etc
├─ Goals & budgets            └─ Tax reports
└─ Forecast

✓ No data sharing between workspaces
✓ Each workspace has own chart of accounts
✓ Reports are workspace-specific
✓ Users see only their own workspaces
```

---

## Keyboard Shortcuts (Future)

```
[ ] Ctrl+W - Switch workspace (choose from menu)
[ ] Ctrl+N - New workspace
[ ] Alt+1  - Switch to Personal workspace
[ ] Alt+2  - Switch to first Business workspace
[ ] Alt+3  - Switch to second Business workspace
```

---

## Common Use Cases

### Case 1: Freelancer with Multiple Clients
```
Personal Workspace
  → Personal expenses, salary, savings

Client A Workspace
  → Client A invoicing, expenses, profit tracking

Client B Workspace
  → Client B invoicing, expenses, profit tracking

Action: Switch between workspaces to view/manage each client
```

### Case 2: Small Business Owner
```
Personal Workspace
  → Personal finance

Main Business Workspace
  → Day-to-day operations
  → Accounts receivable/payable
  → General ledger

Subsidiary/Branch Workspace (optional)
  → Separate location tracking
  → Consolidated reporting

Action: Switch as needed; use reports to consolidate
```

### Case 3: Family Finance
```
Personal Workspace (Head of Household)
  → Main family accounts

Partner Workspace
  → Partner's income/accounts

Children Workspace
  → Educational tracking/allowance

Action: Each person manages their own, family views consolidated
```

---

## Troubleshooting

### Workspace Not Appearing in Switcher
```
Solution 1: Refresh page (Ctrl+R)
  → Reloads workspace list from API

Solution 2: Check localStorage
  → Open DevTools → Application → Local Storage
  → Verify session_id exists

Solution 3: Check if workspace owner
  → Login with correct account
  → May be shared workspace (future feature)
```

### Settings Not Saving
```
Solution 1: Check form validation
  → Business name required (not empty)
  → Currency must be valid code

Solution 2: Check network
  → Open DevTools → Network tab
  → PUT /api/workspaces/{id} should show 200 status

Solution 3: Refresh and reload
  → Close Settings modal
  → Re-open to verify data saved
```

### Workspace Switch Takes Long Time
```
Solution 1: Check network connection
  → Verify POST /api/workspaces/{id}/switch completes

Solution 2: Check data size
  → If workspace has lots of data, loading may take time
  → Dashboard queries data for the new workspace

Solution 3: Check browser cache
  → DevTools → Application → Cache
  → Clear cache for page and retry
```

### Can't Delete Workspace
```
Possible reasons:
1. Workspace is Personal (cannot delete)
   → Solution: Archive instead, or delete Personal from account settings

2. Already deleted
   → Solution: Refresh page; may appear deleted already

3. Not owner of workspace
   → Solution: Verify login with correct account
```

---

## Best Practices

✅ **DO:**
- Regularly save important workspace settings
- Archive old projects instead of deleting
- Use meaningful workspace names for quick identification
- Set correct currency before entering transactions (hard to change retroactively)
- Test new features in non-active workspace first

❌ **DON'T:**
- Delete workspace with active transactions (archive instead)
- Share workspace ID via unsecured channels
- Change timezone frequently (affects reporting)
- Create unlimited workspaces (use archive for old ones)
- Delete Personal workspace (use account settings instead)

---

## Tips & Tricks

### Quick Workspace Selection
- WorkspaceSwitcher sorts by type (Personal first, then Business)
- Color coding helps visual identification
- Last used workspace persists on browser refresh

### Settings Efficiency
- Edit multiple settings before clicking "Save"
- Use browser's color picker for custom workspace colors
- Timezone affects all reports and scheduled tasks

### Performance
- Archive old workspaces to keep list manageable
- Use Personal workspace for testing
- Switching workspaces clears all local caches

---

## Support & Help

For issues with workspaces:
1. Check this guide for common scenarios
2. Review error messages in Settings page
3. Check browser console (F12) for detailed errors
4. Verify data connectivity (online status)
5. Try account logout and login to reset session
