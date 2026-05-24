"""
All Supabase queries for the FleetPanda Meeting Summary Agent.
No raw SQL anywhere outside this file.
"""
from __future__ import annotations
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any
from db import get_db


# ---------------------------------------------------------------------------
# PMs
# ---------------------------------------------------------------------------

def get_pm_by_email(email: str) -> dict | None:
    res = get_db().table("pms").select("*").eq("email", email).limit(1).execute()
    return res.data[0] if res.data else None


def get_pm_by_id(pm_id: str) -> dict | None:
    res = get_db().table("pms").select("*").eq("id", pm_id).limit(1).execute()
    return res.data[0] if res.data else None


def upsert_pm(email: str, name: str, google_sub: str) -> dict:
    """Create PM if not exists; update name/google_sub if they sign in again."""
    res = (
        get_db()
        .table("pms")
        .upsert(
            {"email": email, "name": name, "google_sub": google_sub},
            on_conflict="email",
        )
        .execute()
    )
    return res.data[0]


def update_pm_slack_id(pm_id: str, slack_user_id: str) -> None:
    get_db().table("pms").update({"slack_user_id": slack_user_id}).eq("id", pm_id).execute()


def set_onboarding_complete(pm_id: str) -> None:
    get_db().table("pms").update({"onboarding_complete": True}).eq("id", pm_id).execute()


# ---------------------------------------------------------------------------
# Per-PM Anthropic key (BYOK)
# ---------------------------------------------------------------------------

def set_pm_anthropic_key(pm_id: str, encrypted_key: str, last4: str) -> None:
    """Store the Fernet-encrypted Anthropic key and a non-sensitive last-4 for UI display."""
    get_db().table("pms").update({
        "anthropic_api_key_encrypted": encrypted_key,
        "anthropic_api_key_last4": last4,
    }).eq("id", pm_id).execute()


def clear_pm_anthropic_key(pm_id: str) -> None:
    """Remove the PM's stored Anthropic key — subsequent calls fall back to the env-var key."""
    get_db().table("pms").update({
        "anthropic_api_key_encrypted": None,
        "anthropic_api_key_last4": None,
    }).eq("id", pm_id).execute()


def get_pm_anthropic_key_encrypted(pm_id: str) -> str | None:
    """Return the stored ciphertext (or None if no key set). Caller is responsible for decryption."""
    res = (
        get_db()
        .table("pms")
        .select("anthropic_api_key_encrypted")
        .eq("id", pm_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        return None
    return res.data[0].get("anthropic_api_key_encrypted")


# ---------------------------------------------------------------------------
# OAuth tokens
# ---------------------------------------------------------------------------

def get_oauth_token(pm_id: str) -> dict | None:
    res = (
        get_db()
        .table("oauth_tokens")
        .select("*")
        .eq("pm_id", pm_id)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


def upsert_oauth_token(
    pm_id: str,
    access_token: str,
    refresh_token_encrypted: str,
    token_expiry: str,
    scopes: list[str],
) -> None:
    get_db().table("oauth_tokens").upsert(
        {
            "pm_id": pm_id,
            "access_token": access_token,
            "refresh_token": refresh_token_encrypted,
            "token_expiry": token_expiry,
            "scopes": scopes,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
        on_conflict="pm_id",
    ).execute()


def update_oauth_token(pm_id: str, access_token: str, token_expiry: str) -> None:
    get_db().table("oauth_tokens").update(
        {
            "access_token": access_token,
            "token_expiry": token_expiry,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("pm_id", pm_id).execute()


# ---------------------------------------------------------------------------
# Style samples
# ---------------------------------------------------------------------------

def get_style_samples(pm_id: str, meeting_type: str | None, limit: int = 3) -> list[dict]:
    """
    Return up to `limit` samples for pm_id.
    If meeting_type given: prefer that type first, backfill with others to reach limit.
    """
    db = get_db()

    if meeting_type:
        typed = (
            db.table("style_samples")
            .select("*")
            .eq("pm_id", pm_id)
            .eq("meeting_type", meeting_type)
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
            .data
        )
        if len(typed) < limit:
            already_ids = [s["id"] for s in typed]
            q = (
                db.table("style_samples")
                .select("*")
                .eq("pm_id", pm_id)
                .order("created_at", desc=True)
                .limit(limit - len(typed))
            )
            # Only exclude already-fetched IDs when there are some
            if already_ids:
                q = q.not_.in_("id", already_ids)
            backfill = q.execute().data
            return typed + backfill
        return typed[:limit]

    return (
        db.table("style_samples")
        .select("*")
        .eq("pm_id", pm_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
        .data
    )


def add_style_sample(
    pm_id: str, meeting_type: str, email_body: str, client_name: str = ""
) -> dict:
    res = (
        get_db()
        .table("style_samples")
        .insert(
            {
                "pm_id": pm_id,
                "meeting_type": meeting_type,
                "email_body": email_body,
                "client_name": client_name,
            }
        )
        .execute()
    )
    return res.data[0]


def delete_style_sample(sample_id: str) -> None:
    get_db().table("style_samples").delete().eq("id", sample_id).execute()


def get_style_sample(sample_id: str) -> dict | None:
    res = (
        get_db()
        .table("style_samples")
        .select("*")
        .eq("id", sample_id)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


# ---------------------------------------------------------------------------
# Draft history
# ---------------------------------------------------------------------------

def save_draft(
    pm_id: str,
    avoma_meeting_id: str,
    client_name: str,
    meeting_type: str,
    meeting_date: str,
    transcript: str,
    agent_draft: str,
    gmail_draft_id: str,
    # Enhancement 1 — persisted context for client memory
    meeting_summary: str = "",
    client_action_items: list | None = None,
    fleetpanda_action_items: list | None = None,
    client_company: str = "",
    client_email: str = "",
    next_steps: str = "",
    # Enhancement 3 — needed by regenerate endpoint
    gmail_subject: str = "",
    gmail_to_email: str = "",
    gmail_to_name: str = "",
    # Enhancement 2 — internal team note
    internal_note: str = "",
    # Gmail thread context
    client_email_thread: str = "",
    # Avoma meeting title
    meeting_title: str = "",
) -> dict:
    res = (
        get_db()
        .table("draft_history")
        .insert(
            {
                "pm_id": pm_id,
                "avoma_meeting_id": avoma_meeting_id,
                "client_name": client_name,
                "meeting_type": meeting_type,
                "meeting_date": meeting_date,
                "transcript": transcript,
                "agent_draft": agent_draft,
                "gmail_draft_id": gmail_draft_id,
                "status": "pending",
                "meeting_summary": meeting_summary,
                "client_action_items": client_action_items or [],
                "fleetpanda_action_items": fleetpanda_action_items or [],
                "client_company": client_company,
                "client_email": client_email,
                "next_steps": next_steps,
                "gmail_subject": gmail_subject,
                "gmail_to_email": gmail_to_email,
                "gmail_to_name": gmail_to_name,
                "internal_note": internal_note,
                "client_email_thread": client_email_thread,
                "meeting_title": meeting_title,
            }
        )
        .execute()
    )
    # If a unique constraint on (avoma_meeting_id, pm_id) blocks the insert
    # (race condition between concurrent pollers), data will be empty.
    return res.data[0] if res.data else None


DRAFT_STATUSES = ("pending", "sent", "discarded")


def update_draft_status(
    draft_id: str, status: str, sent_draft: str | None = None
) -> None:
    if status not in DRAFT_STATUSES:
        raise ValueError(f"invalid draft status: {status}")
    update: dict[str, Any] = {"status": status}
    if sent_draft is not None:
        update["sent_draft"] = sent_draft
    get_db().table("draft_history").update(update).eq("id", draft_id).execute()


RISK_LEVELS = ("high", "medium", "low", "healthy")


def override_draft_risk(draft_id: str, risk_level: str) -> None:
    """Manual override of the AI-derived escalation_risk for a draft."""
    if risk_level not in RISK_LEVELS:
        raise ValueError(f"invalid risk_level: {risk_level}")
    get_db().table("draft_history").update(
        {"escalation_risk": risk_level}
    ).eq("id", draft_id).execute()


def update_draft_edit_info(
    draft_id: str, was_edited: bool, edit_diff: dict, sent_draft: str
) -> None:
    get_db().table("draft_history").update(
        {
            "was_edited": was_edited,
            "edit_diff": edit_diff,
            "sent_draft": sent_draft,
            "status": "sent",
        }
    ).eq("id", draft_id).execute()


def update_draft_slack_notified(draft_id: str) -> None:
    get_db().table("draft_history").update(
        {"slack_notified_at": datetime.now(timezone.utc).isoformat()}
    ).eq("id", draft_id).execute()


def get_draft_history(pm_id: str, limit: int = 50) -> list[dict]:
    return (
        get_db()
        .table("draft_history")
        .select("*")
        .eq("pm_id", pm_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
        .data
    )


def get_draft_by_id(draft_id: str) -> dict | None:
    res = (
        get_db()
        .table("draft_history")
        .select("*")
        .eq("id", draft_id)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


def get_draft_by_avoma_id(avoma_meeting_id: str, pm_id: str | None = None) -> dict | None:
    """Used by the poller to deduplicate — returns existing draft if this meeting was already processed.
    If pm_id is provided, scopes the check to that specific PM (allows multiple PMs per meeting)."""
    q = (
        get_db()
        .table("draft_history")
        .select("id")
        .eq("avoma_meeting_id", avoma_meeting_id)
    )
    if pm_id:
        q = q.eq("pm_id", pm_id)
    res = q.limit(1).execute()
    return res.data[0] if res.data else None


def get_pending_drafts_older_than(minutes: int) -> list[dict]:
    """Used by edit detection job."""
    res = (
        get_db()
        .table("draft_history")
        .select("*")
        .eq("status", "pending")
        .lt("created_at", (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat())
        .execute()
    )
    return res.data


# ---------------------------------------------------------------------------
# OAuth scope check
# ---------------------------------------------------------------------------

def pm_needs_reauth(pm_id: str) -> bool:
    """True if the PM's stored scopes are missing gmail.readonly."""
    token = get_oauth_token(pm_id)
    if not token:
        return True
    scopes = token.get("scopes") or []
    return not any("gmail.readonly" in s for s in scopes)


# ---------------------------------------------------------------------------
# Enhancement 1: client history lookup
# ---------------------------------------------------------------------------

def get_recent_drafts_for_client(
    pm_id: str, client_name: str, limit: int = 3, exclude_avoma_id: str | None = None
) -> list[dict]:
    """
    Return last `limit` meetings with this client (matched by name, case-insensitive).
    Used to inject prior meeting context + sent emails into the generator prompt.
    Falls back to agent_draft when sent_draft is not yet populated.
    """
    if not client_name:
        return []
    q = (
        get_db()
        .table("draft_history")
        .select(
            "id, meeting_type, meeting_date, meeting_summary, "
            "client_action_items, fleetpanda_action_items, "
            "sent_draft, agent_draft, status"
        )
        .eq("pm_id", pm_id)
        .ilike("client_name", f"%{client_name}%")
        .order("meeting_date", desc=True)
        .limit(limit)
    )
    if exclude_avoma_id:
        q = q.neq("avoma_meeting_id", exclude_avoma_id)
    return q.execute().data


# ---------------------------------------------------------------------------
# Autonomous edit learning
# ---------------------------------------------------------------------------

def update_draft_edit_lesson(draft_id: str, lesson: dict) -> None:
    """Store the Claude-extracted lesson from a PM's edit."""
    get_db().table("draft_history").update(
        {"edit_lesson": lesson}
    ).eq("id", draft_id).execute()


def get_edit_lessons_for_pm(pm_id: str, limit: int = 5) -> list[dict]:
    """
    Return the most recent edit lessons for this PM.
    Injected into future prompts so the agent improves automatically.
    """
    res = (
        get_db()
        .table("draft_history")
        .select("edit_lesson, meeting_type, created_at")
        .eq("pm_id", pm_id)
        .eq("was_edited", True)
        .not_.is_("edit_lesson", "null")
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )
    return [row["edit_lesson"] for row in res.data if row.get("edit_lesson")]


# ---------------------------------------------------------------------------
# Enhancement 3: in-dashboard regenerate
# ---------------------------------------------------------------------------

def update_draft_agent_content(
    draft_id: str, new_draft: str, pm_feedback: str | None = None
) -> None:
    """
    Overwrite agent_draft with regenerated content and store the PM's feedback.
    Increments regeneration_count so we can track how often drafts need fixing.
    """
    update: dict[str, Any] = {"agent_draft": new_draft}
    if pm_feedback is not None:
        update["pm_feedback"] = pm_feedback
    # Increment regeneration_count via a read-then-write (Supabase has no SQL increment via REST)
    res = (
        get_db()
        .table("draft_history")
        .select("regeneration_count")
        .eq("id", draft_id)
        .limit(1)
        .execute()
    )
    current = (res.data[0].get("regeneration_count") or 0) if res.data else 0
    update["regeneration_count"] = current + 1
    get_db().table("draft_history").update(update).eq("id", draft_id).execute()


# ---------------------------------------------------------------------------
# Draft usage tracking (copy-paste workflow)
# ---------------------------------------------------------------------------

def mark_draft_used(draft_id: str, was_edited: bool) -> None:
    """
    Record that the PM copied and used this draft.
    was_edited=False → used verbatim (~20 min saved)
    was_edited=True  → edited before sending (~10 min saved)
    """
    get_db().table("draft_history").update({
        "status": "sent",
        "was_edited": was_edited,
    }).eq("id", draft_id).execute()


# ---------------------------------------------------------------------------
# Tasks board
# ---------------------------------------------------------------------------

def add_task(pm_id: str, draft_id: str, client_name: str, description: str) -> dict:
    res = (
        get_db()
        .table("tasks")
        .insert({
            "pm_id": pm_id,
            "draft_id": draft_id,
            "client_name": client_name,
            "description": description,
            "status": "pending",
        })
        .execute()
    )
    return res.data[0]


def get_tasks(pm_id: str) -> list[dict]:
    res = (
        get_db()
        .table("tasks")
        .select("*")
        .eq("pm_id", pm_id)
        .order("created_at", desc=True)
        .execute()
    )
    return res.data


def get_task(task_id: str) -> dict | None:
    res = (
        get_db()
        .table("tasks")
        .select("*")
        .eq("id", task_id)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


TASK_STATUSES = ("pending", "in_progress", "blocked", "done", "archived")


def update_task_status(task_id: str, status: str) -> None:
    if status not in TASK_STATUSES:
        raise ValueError(f"invalid task status: {status}")
    update: dict[str, Any] = {"status": status}
    # completed_at tracks the "first time this was resolved" — set on done/archived,
    # cleared if the PM drags it back to an open lane.
    if status in ("done", "archived"):
        update["completed_at"] = datetime.now(timezone.utc).isoformat()
    else:
        update["completed_at"] = None
    get_db().table("tasks").update(update).eq("id", task_id).execute()


# ---------------------------------------------------------------------------
# Escalation detection
# ---------------------------------------------------------------------------

def update_draft_escalation(
    draft_id: str, risk_level: str, risk_signals: list, sentiment_summary: str
) -> None:
    get_db().table("draft_history").update({
        "escalation_risk": risk_level,
        "risk_signals": risk_signals,
        "sentiment_summary": sentiment_summary,
    }).eq("id", draft_id).execute()


def get_escalation_summary(pm_id: str) -> list[dict]:
    """
    Return the latest meeting per client with escalation fields.
    Used by the Escalation Radar page.
    """
    res = (
        get_db()
        .table("draft_history")
        .select(
            "id, client_name, client_company, meeting_type, meeting_date, "
            "escalation_risk, risk_signals, sentiment_summary, created_at"
        )
        .eq("pm_id", pm_id)
        .not_.in_("escalation_risk", ["unknown", ""])
        .order("meeting_date", desc=True)
        .execute()
    )

    # Keep only the latest meeting per client
    seen: set[str] = set()
    results = []
    for row in res.data:
        key = row.get("client_company") or row.get("client_name") or ""
        if key and key not in seen:
            seen.add(key)
            results.append(row)

    # Sort: high → medium → low → healthy
    order = {"high": 0, "medium": 1, "low": 2, "healthy": 3, "unknown": 4}
    results.sort(key=lambda r: order.get(r.get("escalation_risk", "unknown"), 4))
    return results


# ---------------------------------------------------------------------------
# Weekly report
# ---------------------------------------------------------------------------

def get_recent_meetings_for_report(
    pm_id: str, client_name: str, days: int = 7
) -> list[dict]:
    """Pull last N days of meetings for a client. Used by weekly report generator."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    res = (
        get_db()
        .table("draft_history")
        .select(
            "meeting_type, meeting_date, meeting_summary, "
            "client_action_items, fleetpanda_action_items, next_steps, "
            "escalation_risk, sentiment_summary, client_name, client_company, "
            "client_email, client_email_thread"
        )
        .eq("pm_id", pm_id)
        .or_(f"client_name.ilike.%{client_name}%,client_company.ilike.%{client_name}%")
        .gt("created_at", cutoff)
        .order("meeting_date", desc=True)
        .execute()
    )
    return res.data


# ---------------------------------------------------------------------------
# Data retention
# ---------------------------------------------------------------------------

def prune_old_transcripts(cutoff: datetime) -> int:
    """Null out transcript on records older than cutoff. Returns count of rows updated."""
    res = (
        get_db()
        .table("draft_history")
        .update({"transcript": None})
        .lt("created_at", cutoff.isoformat())
        .not_.is_("transcript", "null")
        .execute()
    )
    return len(res.data)


# ---------------------------------------------------------------------------
# Admin / team roll-ups
# ---------------------------------------------------------------------------

def list_pms() -> list[dict]:
    """All PMs (admin view). Ordered by created_at desc."""
    res = (
        get_db()
        .table("pms")
        .select("id, email, name, onboarding_complete, is_admin, slack_user_id, created_at")
        .order("created_at", desc=True)
        .execute()
    )
    return res.data


def get_team_summary(days: int = 7) -> list[dict]:
    """
    Per-PM roll-up for the admin dashboard:
      - drafts generated in the last `days`
      - drafts sent (status='sent') in that window
      - edit rate among sent drafts
      - latest meeting date
      - count of high-risk escalations in window
    One row per PM. Pure Python aggregation over the recent draft set.
    """
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()

    pms = list_pms()
    drafts_res = (
        get_db()
        .table("draft_history")
        .select(
            "pm_id, status, was_edited, escalation_risk, meeting_date, created_at"
        )
        .gt("created_at", cutoff)
        .execute()
    )
    drafts = drafts_res.data

    by_pm: dict[str, dict] = {p["id"]: {
        "pm_id": p["id"],
        "name": p["name"],
        "email": p["email"],
        "onboarding_complete": p["onboarding_complete"],
        "is_admin": p["is_admin"],
        "drafts_generated": 0,
        "drafts_sent": 0,
        "drafts_edited": 0,
        "escalations_high": 0,
        "last_meeting": None,
    } for p in pms}

    for d in drafts:
        bucket = by_pm.get(d["pm_id"])
        if not bucket:
            continue
        bucket["drafts_generated"] += 1
        if d.get("status") == "sent":
            bucket["drafts_sent"] += 1
            if d.get("was_edited"):
                bucket["drafts_edited"] += 1
        if d.get("escalation_risk") == "high":
            bucket["escalations_high"] += 1
        meeting_date = d.get("meeting_date")
        if meeting_date and (bucket["last_meeting"] is None or meeting_date > bucket["last_meeting"]):
            bucket["last_meeting"] = meeting_date

    rows = list(by_pm.values())
    for r in rows:
        sent = r["drafts_sent"]
        r["edit_rate"] = (r["drafts_edited"] / sent) if sent else None
    rows.sort(key=lambda r: (-r["drafts_generated"], r["name"]))
    return rows


def get_team_escalations() -> list[dict]:
    """
    Cross-PM escalation roll-up: latest meeting per (pm, client) with risk_level
    not in ('healthy','unknown',''). Used by /api/admin/escalations.
    """
    res = (
        get_db()
        .table("draft_history")
        .select(
            "id, pm_id, client_name, client_company, meeting_type, meeting_date, "
            "escalation_risk, risk_signals, sentiment_summary, created_at, "
            "pms(name, email)"
        )
        .not_.in_("escalation_risk", ["unknown", "", "healthy"])
        .order("meeting_date", desc=True)
        .limit(200)
        .execute()
    )

    # Dedup: latest entry per (pm_id, client_company || client_name)
    seen: set[tuple] = set()
    rows = []
    for row in res.data:
        key = (row["pm_id"], (row.get("client_company") or row.get("client_name") or "").lower())
        if key in seen:
            continue
        seen.add(key)
        # Flatten the joined pms data
        pm = row.pop("pms", None) or {}
        row["pm_name"] = pm.get("name", "")
        row["pm_email"] = pm.get("email", "")
        rows.append(row)

    order = {"high": 0, "medium": 1, "low": 2}
    rows.sort(key=lambda r: order.get(r.get("escalation_risk", "low"), 3))
    return rows


# ---------------------------------------------------------------------------
# Sessions
# ---------------------------------------------------------------------------

def create_session(pm_id: str) -> str:
    token = str(uuid.uuid4())
    get_db().table("sessions").insert({"pm_id": pm_id, "token": token}).execute()
    return token


def get_session(token: str) -> dict | None:
    res = (
        get_db()
        .table("sessions")
        .select("*, pms(*)")
        .eq("token", token)
        .gt("expires_at", datetime.now(timezone.utc).isoformat())
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


def delete_session(token: str) -> None:
    get_db().table("sessions").delete().eq("token", token).execute()


# ---------------------------------------------------------------------------
# Workspace-wide config (Avoma key, future shared secrets)
# ---------------------------------------------------------------------------

def get_app_config(key: str) -> dict | None:
    """Return the row (ciphertext + last4 + updated_by/at) or None."""
    res = (
        get_db()
        .table("app_config")
        .select("*")
        .eq("key", key)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


def set_app_config(key: str, value_encrypted: str, last4: str, updated_by: str | None) -> None:
    """Upsert an encrypted config value."""
    get_db().table("app_config").upsert({
        "key": key,
        "value_encrypted": value_encrypted,
        "last4": last4,
        "updated_by": updated_by,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }, on_conflict="key").execute()


def clear_app_config(key: str) -> None:
    get_db().table("app_config").delete().eq("key", key).execute()
