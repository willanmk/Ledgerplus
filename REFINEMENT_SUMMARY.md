# REFINEMENT AUDIT SUMMARY

## At-a-Glance Status

```
LEGEND: ✓ Done | ◐ Partial | ✗ Missing

A. RULES ENGINE
  ✓ Basic rules exist                    ◐ Triggers incomplete                 ✗ Retroactive run
  ◐ Category/tag actions only           ✗ Stop processing                     ✗ Rule hit counts

B. RECURRING & BILLS
  ◐ Recurring templates                 ✗ Bills matching                      ✗ Subscriptions
  ✗ Renewal reminders                   ✗ Cost normalization                  ✗ Cancel candidates

C. ENVELOPE BUDGETING
  ◐ Basic allocation                    ✗ Rollover unspent                    ✗ Budget templates
  ✗ Envelope transfers                  ✗ Mobile month table                  ✗ Transfer history

D. TRANSACTION ENTRY
  ✗ Inline editing                      ✗ Keyboard shortcuts                  ✗ Undo/redo
  ✗ Transaction templates               ◐ Payee autocomplete                  ◐ Quick-add mobile
  ✗ Receipt capture                     ✗ Saved filters                       ✗ Geolocation

E. RECONCILIATION
  ✗ Reconciliation workflow             ✗ Balance assertions                  ✗ Audit log
  ✗ Integrity checker                   ✗ Beancount export/import            ✗ Lock reconciled

F. IMPORT & SYNC
  ◐ CSV import basic                    ◐ Fuzzy deduplication                ✗ Pluggable adapters
  ✗ Auto-import scheduler               ✗ Undo import batch                   ✗ Batch preview

G. NET WORTH & INVESTMENTS
  ◐ Dashboard static                    ✗ Assets/liabilities split            ✗ Investment lots
  ✗ Cost basis methods                  ✗ Loan assistant                      ✗ Price database

H. ORGANIZATION
  ✓ Tags/categories/budgets             ✗ Object groups                       ◐ Piggy banks (goals)
  ✗ Transaction links                   ✗ Attachments                         ✗ Custom attributes

I. REPORTS
  ◐ Basic dashboard                     ✗ Custom report builder               ✗ Export PDF/CSV
  ✗ Built-in reports                    ✗ YoY comparison                      ✗ Printable styles

J. API & AUTOMATION
  ◐ Basic endpoints                     ✗ Access tokens & scopes              ✗ Webhooks
  ✗ HMAC signatures                     ✗ MCP server                          ✗ CLI examples

K. PRIVACY & SECURITY
  ✓ 2FA (TOTP)                          ◐ PWA exists                          ✗ Offline sync
  ✗ E2E encrypted backup                ✗ Session management                  ✗ Recovery codes
  ✗ Encrypted attachments               ✗ Household mode                      ✗ Visibility roles

L. UX POLISH
  ◐ Dashboard partial                   ✗ Onboarding checklist                ✗ Dark mode
  ✗ Density control                     ◐ Locale formatting                   ✗ Privacy mode
  ✗ i18n framework                      

M. AI ENHANCEMENTS
  ✗ Rule proposals                      ✗ Budget suggestions                  ✗ Subscription flags
  ✗ Monthly review draft                ✗ Diff & approval UI                  ✗ Audit trail logging
```

---

## Priority Levels (How to Read the Table)

| Priority | Meaning | Examples |
|----------|---------|----------|
| **P0** | Already done | 2FA, basic tags/categories |
| **P1** | Critical for core app | Rules enhancements, bills, reconciliation, API tokens |
| **P2** | High-value UX & security | Envelope rollover, inline editing, offline sync |
| **P3** | Power-user features | AI suggestions, webhooks, household mode |
| **P4** | Nice-to-have | Custom attributes, i18n beyond en-ZA |

---

## Phasing Summary

| Phase | Weeks | Focus | Key Deliverables |
|-------|-------|-------|-----------------|
| **3A** | 8-10 | Core Finance | Rules++, Bills, Subscriptions, Reconciliation, Import UX, API Tokens |
| **3B** | 6-8 | Usability | Inline Editing, Undo/Redo, Budgets UX, Offline Sync, Reports |
| **4A** | 8-10 | Advanced | Webhooks, Investments, Loans, Household Mode, AI Suggestions |

---

## Critical Path (What Must Happen First)

1. **Rules enhancements** → needed for bill matching & AI suggestions
2. **Reconciliation** → needed for audit log & integrity checks
3. **API tokens** → foundation for offline sync & webhooks
4. **Migration framework** → all schema changes depend on this

Estimated start: **Week 1 of Phase 3A** with parallel work on DB migrations.

---

## Technical Debt & Blockers

- [ ] Docker build SSL issue (npm registry cert) — **FIX FIRST**
- [ ] Migrations need reversibility strategy — document before 3A starts
- [ ] No auth scopes yet — required for token system in 3A
- [ ] No audit log — needed for E & K features

---

## Questions for Review

1. **Scope Confirmation**: Does P1 (3A) represent the minimum viable "complete app"?
2. **Priorities**: Any features you want moved up or down?
3. **Timeline**: 155 days (5-6 months) realistic for your roadmap?
4. **Subscriptions**: Core P1 feature, or okay in Phase 4A?
5. **Household Mode**: Essential or nice-to-have?

**Ready for detailed implementation plan after confirmation.**
