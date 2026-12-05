# BULLY YOUR BESTIE — Security, Child Safety & Architecture Reference

This document describes the **currently implemented** architecture, security controls, child-safety boundaries, and operational procedures of **BULLY YOUR BESTIE** (with AI companion **Mira Reflecta**), and explicitly distinguishes implemented application controls from owner-managed external repository and infrastructure tasks.

---

## 1. System Architecture Overview

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 + Three.js interactive 3D worlds (`src/client/`, `src/App.tsx`).
- **Backend**: Express 4 TypeScript server (`server.ts`, `src/server/tenantAuthRoutes.ts`, `src/server/safetyRoutes.ts`, `src/server/auth.ts`, `src/server/mira.ts`, `src/server/locationCrypto.ts`).
- **Persistence**: Embedded SQLite via `better-sqlite3` (`src/server/db.ts`) with strict multi-tenant school isolation (`school_id`, `org_id`) and tamper-evident SHA-256 hash-chained audit logs (`tamper_evident_audit_log`).
- **AI Companion**: **Mira Reflecta** (`src/server/mira.ts`) backed by `@google/genai` (`gemini-4-hydrogen`) with strict child-safety input/output guardrails, Socratic tutoring rules, and honest `503` fail-closed behavior when unconfigured.

---

## 2. Authentication, Sessions & CSRF Protection

| Control | Implementation |
| --- | --- |
| **Password Hashing** | Per-user salted `scryptSync` (`src/server/auth.ts`) with `crypto.timingSafeEqual` verification. |
| **Session Tokens** | HMAC-SHA256 signed tokens with server-side session persistence (`auth_sessions`, `jti`, `expires_at`, `revoked_at`). Every authenticated request verifies both signature and active non-revoked DB session state. |
| **Browser Cookie Storage** | `byb_session` cookie set with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when served over HTTPS or in production. Restored across reloads via `GET /api/auth/me` with `credentials: 'include'`. |
| **Logout & Revocation** | `POST /api/auth/logout` revokes the server session in `auth_sessions` and clears `byb_session` (`Max-Age=0`). `POST /api/auth/logout-all` revokes all active sessions for the user. |
| **CSRF Protection** | Enforced in `server.ts` on all mutating `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`): rejects cross-origin `Origin`/`Referer` host mismatches (`403 CSRF_VALIDATION_FAILED`) and requires `X-Requested-With: byb-client` whenever a mutating request authenticates via the `byb_session` cookie without `Authorization: Bearer` or `X-API-Key`. |
| **Forced Password Recovery** | `must_reset_password` enforcement blocks normal portal APIs until recovery completes via `POST /api/auth/password-reset/complete` with single-use hashed recovery tokens (`password_reset_tokens`). |
| **Rate Limiting** | In-memory sliding window limiter with automatic expired-bucket pruning, actor-aware keying (`req.user?.sub || req.ip`), and `Retry-After` headers on `429` responses across auth, Mira chat (`30/min`), messaging (`40/min`), and safety reports (`20/min`). |

---

## 3. Role-Based Access Control (RBAC) & Multi-Tenant Isolation

Four canonical roles with server-side permission checks (`requirePermission`, `requireRole`, `requireTenantContext`, `requirePrivateStudentDataAccess`):

| Role | Scope & Key Capabilities | Explicit Denials |
| --- | --- | --- |
| **Student** (`student`) | Own dashboard, schedule/timetable, 3D Academy & Campus Pathfinding, Digital Bedroom & Virtual Worlds, Mira Reflecta AI chat & private reflections, SMART goals, affirmations, badges, peer messaging (approved friends only), safety reporting, own GPS reporting (when guardian consent enabled). | Cannot access other students' private data, teacher grading/BLE control, parent dashboards, admin control center, or cross-school tenants. |
| **Parent / Guardian** (`parent`) | Linked children's progress summaries, attendance, schedule exceptions, guardian consent settings, and encrypted GPS visibility (only for linked students with consent enabled). | Denied access to private student journals/Mira chat (`403`), unlinked students, teacher/admin tools, and other schools. |
| **Teacher** (`teacher`) | Assigned classrooms, assignments, grading, schedule exceptions, BLE device registration/revocation/re-enrollment, proximity attendance sessions & audited attendance corrections. | Denied access to private student journals/Mira chat (`403`), unlinked classrooms/schools, and admin RBAC/tenant controls. |
| **Administrator** (`admin`) | School-scoped Admin Control Center, RBAC & tenant policy management, school API keys, safeguarding designations, emergency incident activation & GPS oversight, tamper-evident audit verification, DB backup & recovery tools. | Strict school/tenant isolation (`school_id`) enforced on tenant-scoped queries; private student journals remain isolated unless explicitly authorized. |

---

## 4. Child Safety, Privacy & Mira Reflecta Guardrails

- **Mira Reflecta Identity & Boundaries (`src/server/mira.ts`)**:
  - Always preserves the **Mira Reflecta** AI learning-guide identity (never claims human consciousness/feelings, never encourages secrecy from parents/teachers, never diagnoses disabilities, never labels a child as a flaw).
  - Uses the exact personal-development framework categories: **FLAWS OR ERRORS** and **FIXES OR CORRECTIONS**.
  - Enforces Socratic teaching-first scaffolding instead of handing out direct homework answers.
  - **Post-Generation Output Validator (`validateAndSanitizeMiraOutput`)**: Scans model replies for secrecy prompts, consciousness claims, child diagnosis/labeling, harmful instructions, or system-prompt leaks; replaces unsafe output with a calm safe fallback and records `OUTPUT_SAFETY_FILTERED` in telemetry.
  - **Distress Escalation (`buildSafetyEscalationResources`)**: Detects bullying, cyberbullying, abuse, grooming, threats, or self-harm phrasing and attaches structured trusted-adult guidance (plus `988`/`911` urgent guidance for self-harm/immediate danger) on **both** `200` and `503` provider-unavailable responses.
- **Peer Messaging Moderation (`POST /api/messages`)**:
  - Enforces approved-friend and same-school checks.
  - Blocks grooming/secrecy/off-platform meetup attempts, severe threats/self-harm, and student-to-student personal PII sharing (phone numbers, email addresses, street addresses) with `422` + age-appropriate `safetyGuidance`.
  - Blocked messages are never delivered to recipients (`GET /api/messages` filters `moderation_status != 'blocked'`) and high-risk attempts automatically create a `safety_reports` record and tamper-evident audit entry.
- **Encrypted Child GPS & Zero Fake Coordinates (`src/server/locationCrypto.ts`, `src/server/safetyRoutes.ts`)**:
  - Requires `LOCATION_ENCRYPTION_KEY` (AES-256-GCM with versioned key rotation via `LOCATION_ENCRYPTION_KEY_PREVIOUS`); fails closed if missing or malformed.
  - Never synthesizes fake GPS coordinates when unavailable; reports honest freshness states (`CURRENT`, `LAST_KNOWN`, `STALE`, `UNAVAILABLE`).

---

## 5. Virtual Campus Navigation & Teacher BLE Proximity Attendance

- **Graph-Based Campus Pathfinding (`src/shared/campusPathfinding.ts`, `/api/academy/map`, `/api/academy/route`)**:
  - Uses A* shortest-path search over connected campus walkways, courtyard junctions, academic colonnade corridors, and outer campus zones — **zero real-world GPS tracking**.
  - Automatically detours around maintenance closures and cancelled classes, honestly reporting `reachable: false` when cut off.
  - **Step-Free Accessibility Mode (`accessibleOnly=true`)**: Avoids outdoor stepped trails (`Botanical Terrace Path`, `South Garden Perimeter Path`) in favor of covered step-free ramps and walkways, exposed via the `Step-Free Route` toggle in `InteractiveCampusMap.tsx`.
  - Strictly validates `from` and `to` campus node IDs (`400` on malformed or injection-like parameters).
- **Teacher BLE Attendance & Re-Enrollment (`src/server/safetyRoutes.ts`, `ProximityAttendancePanel.tsx`)**:
  - Classroom beacon tokens are never exposed to student endpoints.
  - Revoked or rotated teacher BLE devices require explicit re-enrollment with audited revocation/replacement chains.

---

## 6. Storage Hygiene, Backups & Recovery Procedures

- **Direct HTTP Storage Guard (`server.ts`)**: Blocks HTTP access to `data/`, `.sqlite`/WAL/SHM, `.db`, `.env*`, `.bak`/`.backup`, `recovery-envelope*`, `.pem`, `.key`, `.p12`, `.pfx`, and `..` path traversal with `403`.
- **Automated CI Hygiene Check (`scripts/check-repo-hygiene.ts`, `bun run check:hygiene`)**: Verifies zero tracked SQLite databases, backups, real `.env` files, recovery envelopes, private keys, or hardcoded API keys/secrets in CI (`.github/workflows/security-verification.yml`).
- **Backups**: Admin-triggered SQLite backups (`POST /api/admin/db/backup`) write outside source control (`BYB_BACKUP_DIR`, gitignored) and never leak filesystem internals on failure.
- **Credential Rotation Utility (`scripts/rotate-exposed-credentials.ts`)**: Supports `--dry-run`, forced password reset with single-use hashed recovery tokens (`password_reset_tokens`), encrypted/isolated recovery envelope output (gitignored via `*recovery-envelope*.json`), and teacher BLE device revocation/re-enrollment flagging.

---

## 7. Implementation Status: Implemented vs. Proposed / Pending External Owner Action

| Item | Status | Notes |
| --- | --- | --- |
| `HttpOnly; SameSite=Lax` cookie auth, `/api/auth/me` restore, server session revocation | **Implemented & Verified** | Covered by `test:hardening` and headless Chromium browser E2E. |
| Origin/Referer + `X-Requested-With` CSRF protection on mutating `/api/*` routes | **Implemented & Verified** | Covered by `test:hardening` without breaking Bearer/API-key callers. |
| Actor-aware sliding-window rate limiting with `Retry-After` & bucket pruning | **Implemented & Verified** | Applied to auth, Mira chat, peer messaging, and safety reports. |
| Child-safety peer messaging moderation (grooming + PII blocking + safeguarding report) | **Implemented & Verified** | Covered by `test:hardening`. |
| Mira Reflecta post-generation output safety validator & 503 distress escalation resources | **Implemented & Verified** | Live Gemini model `gemini-4-hydrogen` + `validateAndSanitizeMiraOutput` + `buildSafetyEscalationResources`. |
| Step-free accessible campus pathfinding (`accessibleOnly`) & strict route ID validation | **Implemented & Verified** | Covered by `test:pathfinding` and `test:hardening`. |
| CI Repository Hygiene & Secret Guard (`check:hygiene`) + hardened `.gitignore` | **Implemented & Verified** | Wired into `.github/workflows/security-verification.yml`. |
| Rewrite remote GitHub `main` history (`git-filter-repo`) & coordinated force-push | **Pending Owner Action (External)** | Requires repository owner's authenticated local Git clone and GitHub push credentials; intentionally not attempted inside AI Studio sandbox. |
| Enable GitHub `main` branch protection rules & required status checks | **Pending Owner Action (External)** | Requires GitHub repository admin privileges on `iamfather420-ctrl/BULLY-YOUR-BESTIE`. |
| Rotate production `GEMINI_API_KEY`, `SESSION_SECRET`, `LOCATION_ENCRYPTION_KEY`, and production DB credentials | **Pending Owner Action (External)** | Requires production secret-manager / deployment-environment access using `scripts/rotate-exposed-credentials.ts`. |
| Migrate local SQLite to managed PostgreSQL/Cloud SQL with external Redis rate-limit store | **Proposed Future Enhancement** | Recommended prior to multi-instance horizontal production scaling. |
