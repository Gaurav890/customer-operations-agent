import os
from datetime import timedelta
from pathlib import Path
from flask import Flask, jsonify, request, g
from flask_cors import CORS
from dotenv import load_dotenv

# Load .env from the project root (one level up from backend/).
# override=True ensures .env values win over any stale shell exports.
_env_path = Path(__file__).parent.parent / ".env"
load_dotenv(_env_path, override=True)

app = Flask(__name__)
app.secret_key = os.environ["FLASK_SECRET_KEY"]

# Allow the Next.js frontend to call Flask directly from the browser.
# credentials=True requires a specific origin (not wildcard).
CORS(
    app,
    origins=[os.environ.get("FRONTEND_URL", "http://localhost:3000")],
    supports_credentials=True,
)

# Auth blueprint (Google OAuth exchange endpoint)
from auth.google_oauth import auth_bp
app.register_blueprint(auth_bp)

# Session-cookie auth middleware. Runs before every non-public request and
# attaches g.pm_id / g.is_admin. See backend/middleware/auth.py and
# docs/multi-tenant.md ("Decision 1").
from middleware.auth import require_session, require_admin, require_owns
app.before_request(require_session)

# DB queries
from db.models import (
    get_style_samples,
    add_style_sample,
    delete_style_sample,
    get_style_sample,
    get_pm_by_id,
    update_pm_slack_id,
    get_draft_history,
    get_draft_by_id,
    set_onboarding_complete,
    update_draft_agent_content,
    mark_draft_used,
    pm_needs_reauth,
    add_task,
    get_tasks,
    get_task,
    update_task_status,
    get_escalation_summary,
    get_recent_meetings_for_report,
    list_pms,
    get_team_summary,
    get_team_escalations,
    delete_session,
    set_pm_anthropic_key,
    clear_pm_anthropic_key,
    update_draft_status,
    override_draft_risk,
    get_app_config,
    set_app_config,
    clear_app_config,
)
from agent.generator import generate_email
from agent.anthropic_client import validate_anthropic_key
from auth.google_oauth import encrypt_token


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------

@app.route("/health")
def health():
    return jsonify({"status": "ok"})


# ---------------------------------------------------------------------------
# Identity ("who am I")
# ---------------------------------------------------------------------------

@app.route("/api/auth/me", methods=["GET"])
def me():
    """Return the signed-in PM. Frontend uses this to gate the dashboard."""
    last4 = g.pm.get("anthropic_api_key_last4")
    return jsonify({
        "pm_id": g.pm_id,
        "name": g.pm.get("name"),
        "email": g.pm.get("email"),
        "is_admin": g.is_admin,
        "onboarding_complete": g.pm.get("onboarding_complete", False),
        "slack_user_id": g.pm.get("slack_user_id"),
        "has_anthropic_key": bool(last4),
        "anthropic_key_last4": last4,
    })


# ---------------------------------------------------------------------------
# Per-PM Anthropic key (BYOK)
# ---------------------------------------------------------------------------

@app.route("/api/settings/anthropic-key", methods=["POST"])
def set_anthropic_key():
    """
    Store the PM's Anthropic API key.
    Body: { "api_key": "sk-ant-..." }
    Validates with a 1-token Haiku call before saving so bad keys don't break drafts silently.
    """
    data = request.get_json() or {}
    api_key = (data.get("api_key") or "").strip()
    if not api_key:
        return jsonify({"error": "missing api_key"}), 400

    ok, err = validate_anthropic_key(api_key)
    if not ok:
        return jsonify({"error": "validation_failed", "detail": err}), 400

    last4 = api_key[-4:]
    set_pm_anthropic_key(
        pm_id=g.pm_id,
        encrypted_key=encrypt_token(api_key),
        last4=last4,
    )
    return jsonify({"ok": True, "last4": last4})


@app.route("/api/settings/anthropic-key", methods=["DELETE"])
def delete_anthropic_key():
    """Remove the PM's stored key. Falls back to operator env-var key going forward."""
    clear_pm_anthropic_key(g.pm_id)
    return jsonify({"ok": True})


@app.route("/api/auth/signout", methods=["POST"])
def signout():
    token = request.cookies.get("session_token")
    if token:
        delete_session(token)
    resp = jsonify({"ok": True})
    resp.delete_cookie("session_token", path="/")
    resp.delete_cookie("pm_id", path="/")
    return resp


# ---------------------------------------------------------------------------
# PM profile
# ---------------------------------------------------------------------------

@app.route("/api/pm/me", methods=["GET"])
def get_pm_me():
    pm = get_pm_by_id(g.pm_id)
    if not pm:
        return jsonify({"error": "not found"}), 404
    return jsonify(pm)


@app.route("/api/pm/me/needs-reauth", methods=["GET"])
def needs_reauth_me():
    return jsonify({"needs_reauth": pm_needs_reauth(g.pm_id)})


# Legacy URLs kept for now so existing frontend keeps working.
# They IGNORE the url-supplied pm_id and use g.pm_id.
@app.route("/api/pm/<pm_id>", methods=["GET"])
def get_pm(pm_id):
    if pm_id != g.pm_id and not g.is_admin:
        return jsonify({"error": "forbidden"}), 403
    pm = get_pm_by_id(pm_id if g.is_admin else g.pm_id)
    if not pm:
        return jsonify({"error": "not found"}), 404
    return jsonify(pm)


@app.route("/api/pm/<pm_id>/needs-reauth", methods=["GET"])
def needs_reauth(pm_id):
    if pm_id != g.pm_id and not g.is_admin:
        return jsonify({"error": "forbidden"}), 403
    return jsonify({"needs_reauth": pm_needs_reauth(pm_id if g.is_admin else g.pm_id)})


# ---------------------------------------------------------------------------
# Style samples
# ---------------------------------------------------------------------------

@app.route("/api/samples", methods=["GET"])
def list_samples():
    samples = get_style_samples(g.pm_id, meeting_type=None, limit=50)
    return jsonify(samples)


@app.route("/api/samples", methods=["POST"])
def create_sample():
    data = request.get_json() or {}
    sample = add_style_sample(
        pm_id=g.pm_id,
        meeting_type=data["meeting_type"],
        email_body=data["email_body"],
        client_name=data.get("client_name", ""),
    )
    # Mark onboarding complete once PM has ≥3 style samples (Slack is optional)
    samples = get_style_samples(g.pm_id, meeting_type=None, limit=50)
    if len(samples) >= 3:
        set_onboarding_complete(g.pm_id)
    return jsonify(sample), 201


@app.route("/api/samples/<sample_id>", methods=["DELETE"])
def remove_sample(sample_id):
    sample = get_style_sample(sample_id)
    err = require_owns(sample)
    if err:
        return err
    delete_style_sample(sample_id)
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Style preview
# ---------------------------------------------------------------------------

@app.route("/api/style-preview", methods=["POST"])
def style_preview():
    draft = generate_email(pm_id=g.pm_id, transcript=None, context=None, preview_mode=True)
    return jsonify({"draft": draft})


@app.route("/api/test-gmail-draft", methods=["POST"])
def test_gmail_draft():
    """Dev-only: build a sample Gmail draft for the signed-in PM."""
    from integrations.gmail import create_gmail_draft
    draft_body = generate_email(pm_id=g.pm_id, transcript=None, context=None, preview_mode=True)
    gmail_draft_id = create_gmail_draft(
        pm_id=g.pm_id,
        to_email="raj@acmecorp.com",
        to_name="Raj",
        subject="Follow-up: FleetPanda onboarding — Acme Corp",
        body=draft_body,
    )
    return jsonify({"ok": True, "gmail_draft_id": gmail_draft_id})


# ---------------------------------------------------------------------------
# Onboarding
# ---------------------------------------------------------------------------

@app.route("/api/onboarding/slack", methods=["POST"])
def onboarding_slack():
    data = request.get_json() or {}
    update_pm_slack_id(g.pm_id, data["slack_user_id"])

    # Set onboarding complete once PM has ≥3 style samples
    samples = get_style_samples(g.pm_id, meeting_type=None, limit=50)
    if len(samples) >= 3:
        set_onboarding_complete(g.pm_id)

    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Draft history
# ---------------------------------------------------------------------------

@app.route("/api/history", methods=["GET"])
def history():
    drafts = get_draft_history(g.pm_id, limit=50)
    return jsonify(drafts)


@app.route("/api/history/<draft_id>/transcript", methods=["GET"])
def transcript(draft_id):
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err
    return jsonify({"transcript": draft["transcript"]})


# ---------------------------------------------------------------------------
# Enhancement 3: in-dashboard draft regeneration
# ---------------------------------------------------------------------------

@app.route("/api/drafts/<draft_id>/regenerate", methods=["POST"])
def regenerate_draft(draft_id):
    data = request.get_json() or {}
    feedback = data.get("feedback", "").strip()
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err

    context = {
        "client_name": draft.get("client_name", ""),
        "client_company": draft.get("client_company", ""),
        "client_email": draft.get("client_email", ""),
        "meeting_type": draft.get("meeting_type", "other"),
        "meeting_date": draft.get("meeting_date", ""),
        "meeting_summary": draft.get("meeting_summary", ""),
        "client_action_items": draft.get("client_action_items") or [],
        "fleetpanda_action_items": draft.get("fleetpanda_action_items") or [],
        "next_steps": draft.get("next_steps", ""),
    }

    new_email = generate_email(
        pm_id=draft["pm_id"],
        transcript=draft.get("transcript", ""),
        context=context,
        pm_feedback=feedback or None,
        previous_draft=draft.get("agent_draft", ""),
    )

    update_draft_agent_content(draft_id, new_email, pm_feedback=feedback or None)
    return jsonify({"new_draft": new_email})


@app.route("/api/drafts/<draft_id>/mark-used", methods=["POST"])
def mark_used(draft_id):
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err
    data = request.get_json() or {}
    was_edited = bool(data.get("was_edited", False))
    mark_draft_used(draft_id, was_edited)
    return jsonify({"ok": True})


@app.route("/api/drafts/<draft_id>/status", methods=["PATCH"])
def patch_draft_status(draft_id):
    """Set a draft's status directly. Used by the board drag-and-drop."""
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err
    data = request.get_json() or {}
    status = data.get("status", "")
    try:
        update_draft_status(draft_id, status)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    return jsonify({"ok": True})


@app.route("/api/drafts/<draft_id>/risk", methods=["PATCH"])
def patch_draft_risk(draft_id):
    """Manual override of the AI-derived escalation_risk for a draft."""
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err
    data = request.get_json() or {}
    risk = data.get("risk_level", "")
    try:
        override_draft_risk(draft_id, risk)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    return jsonify({"ok": True})


@app.route("/api/drafts/<draft_id>/push-to-gmail", methods=["POST"])
def push_to_gmail(draft_id):
    from integrations.gmail import update_gmail_draft
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err
    data = request.get_json() or {}
    new_body = data.get("body", "")
    update_gmail_draft(
        pm_id=draft["pm_id"],
        gmail_draft_id=draft["gmail_draft_id"],
        to_email=draft.get("gmail_to_email", ""),
        to_name=draft.get("gmail_to_name", ""),
        subject=draft.get("gmail_subject", ""),
        body=new_body,
    )
    update_draft_agent_content(draft_id, new_body)
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Tasks board
# ---------------------------------------------------------------------------

@app.route("/api/tasks", methods=["GET"])
def list_tasks():
    return jsonify(get_tasks(g.pm_id))


@app.route("/api/tasks", methods=["POST"])
def create_tasks():
    """Create one or more tasks. Body: { draft_id, client_name, descriptions: [str] }"""
    data = request.get_json() or {}
    draft_id = data["draft_id"]

    # Verify the draft is the caller's (or they're admin)
    draft = get_draft_by_id(draft_id)
    err = require_owns(draft)
    if err:
        return err

    client_name = data.get("client_name", "")
    descriptions = data.get("descriptions", [])
    created = [
        add_task(pm_id=g.pm_id, draft_id=draft_id, client_name=client_name, description=desc)
        for desc in descriptions
        if desc.strip()
    ]
    return jsonify(created), 201


@app.route("/api/tasks/<task_id>", methods=["PATCH"])
def patch_task(task_id):
    task = get_task(task_id)
    err = require_owns(task)
    if err:
        return err
    data = request.get_json() or {}
    update_task_status(task_id, data["status"])
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Escalation Radar
# ---------------------------------------------------------------------------

@app.route("/api/escalation", methods=["GET"])
def escalation():
    return jsonify(get_escalation_summary(g.pm_id))


# ---------------------------------------------------------------------------
# Admin / team-lead endpoints
# ---------------------------------------------------------------------------

@app.route("/api/admin/team", methods=["GET"])
def admin_team():
    err = require_admin()
    if err:
        return err
    days = int(request.args.get("days", 7))
    return jsonify(get_team_summary(days=days))


@app.route("/api/admin/pms", methods=["GET"])
def admin_pms():
    err = require_admin()
    if err:
        return err
    return jsonify(list_pms())


@app.route("/api/admin/escalations", methods=["GET"])
def admin_escalations():
    err = require_admin()
    if err:
        return err
    return jsonify(get_team_escalations())


# ---------------------------------------------------------------------------
# Workspace Avoma API key (admin-managed)
# ---------------------------------------------------------------------------

AVOMA_KEY_NAME = "avoma_api_key"


@app.route("/api/admin/avoma-key", methods=["GET"])
def admin_get_avoma_key():
    err = require_admin()
    if err:
        return err
    row = get_app_config(AVOMA_KEY_NAME)
    source = "db" if row else ("env" if os.environ.get("AVOMA_API_KEY") else "none")
    return jsonify({
        "is_set": bool(row),
        "last4": (row or {}).get("last4"),
        "updated_at": (row or {}).get("updated_at"),
        "updated_by": (row or {}).get("updated_by"),
        "source": source,   # "db", "env", or "none" — tells UI which key is active
    })


@app.route("/api/admin/avoma-key", methods=["POST"])
def admin_set_avoma_key():
    err = require_admin()
    if err:
        return err
    from jobs.avoma_poller import validate_avoma_key, invalidate_avoma_key_cache
    data = request.get_json() or {}
    api_key = (data.get("api_key") or "").strip()
    if not api_key:
        return jsonify({"error": "missing api_key"}), 400

    ok, msg = validate_avoma_key(api_key)
    if not ok:
        return jsonify({"error": "validation_failed", "detail": msg}), 400

    last4 = api_key[-4:]
    set_app_config(
        key=AVOMA_KEY_NAME,
        value_encrypted=encrypt_token(api_key),
        last4=last4,
        updated_by=g.pm_id,
    )
    invalidate_avoma_key_cache()
    return jsonify({"ok": True, "last4": last4})


@app.route("/api/admin/avoma-key", methods=["DELETE"])
def admin_delete_avoma_key():
    err = require_admin()
    if err:
        return err
    from jobs.avoma_poller import invalidate_avoma_key_cache
    clear_app_config(AVOMA_KEY_NAME)
    invalidate_avoma_key_cache()
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Debug / dev tools (admin-only — these expose cross-PM state)
# ---------------------------------------------------------------------------

@app.route("/api/debug/gmail-scope", methods=["GET"])
def debug_gmail_scope():
    """Check what Gmail scopes the stored token actually has, and test a read call."""
    err = require_admin()
    if err:
        return err
    pm_id = request.args.get("pm_id") or g.pm_id
    try:
        from auth.google_oauth import get_credentials_for_pm
        from googleapiclient.discovery import build
        creds = get_credentials_for_pm(pm_id)
        service = build("gmail", "v1", credentials=creds)
        profile = service.users().getProfile(userId="me").execute()
        service.users().messages().list(userId="me", maxResults=1).execute()
        return jsonify({
            "ok": True,
            "gmail_read": True,
            "email": profile.get("emailAddress"),
        })
    except Exception as e:
        return jsonify({"ok": False, "error": str(e), "scopes": sorted(creds.scopes or []) if 'creds' in dir() else []})


@app.route("/api/debug/poll-now", methods=["POST"])
def debug_poll_now():
    """Manually trigger one Avoma poll cycle."""
    err = require_admin()
    if err:
        return err
    import io, contextlib
    from jobs.avoma_poller import poll_once, _write_last_poll, LOOKBACK_BUFFER_SECONDS
    from datetime import datetime, timezone, timedelta

    data = request.get_json(silent=True) or {}
    hours_back = int(data.get("hours_back", 0))

    if hours_back:
        fake_last = datetime.now(timezone.utc) - timedelta(hours=hours_back) + timedelta(seconds=LOOKBACK_BUFFER_SECONDS)
        _write_last_poll(fake_last)

    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        try:
            poll_once()
        except Exception as e:
            return jsonify({"error": str(e), "log": buf.getvalue()}), 500

    return jsonify({"ok": True, "log": buf.getvalue()})


@app.route("/api/debug/avoma-transcriptions", methods=["GET"])
def debug_avoma_transcriptions():
    """Show raw Avoma /transcriptions/ results for the last N hours (default 6)."""
    err = require_admin()
    if err:
        return err
    from jobs.avoma_poller import _get
    from datetime import datetime, timezone, timedelta

    hours = int(request.args.get("hours", 6))
    now = datetime.now(timezone.utc)
    from_dt = now - timedelta(hours=hours)

    try:
        data = _get("/transcriptions/", params={
            "from_date": from_dt.isoformat(),
            "to_date": now.isoformat(),
            "page_size": 50,
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

    transcriptions = data.get("results", data) if isinstance(data, dict) else data
    summary = []
    for t in transcriptions:
        uuid = t.get("meeting_uuid") or t.get("uuid", "")
        speakers = [s.get("email", "") for s in t.get("speakers", []) if s.get("email")]
        summary.append({
            "uuid": uuid,
            "speakers": speakers,
            "has_transcript": bool(t.get("transcript")),
            "segment_count": len(t.get("transcript", [])),
        })

    return jsonify({"count": len(summary), "from": from_dt.isoformat(), "meetings": summary})


# ---------------------------------------------------------------------------
# Weekly status report
# ---------------------------------------------------------------------------

@app.route("/api/reports/weekly", methods=["POST"])
def weekly_report():
    from agent.report_generator import generate_weekly_report
    data = request.get_json() or {}
    client_name = data["client_name"]
    week_ending = data.get("week_ending", "")

    pm = get_pm_by_id(g.pm_id)
    if not pm:
        return jsonify({"error": "PM not found"}), 404

    recent_meetings = get_recent_meetings_for_report(g.pm_id, client_name, days=14)
    manual_email_thread = data.get("email_thread", "")

    client_company = ""
    contact_name = client_name
    client_email = ""
    if recent_meetings:
        client_company = recent_meetings[0].get("client_company") or ""
        contact_name = recent_meetings[0].get("client_name") or client_name
        client_email = recent_meetings[0].get("client_email") or ""

    from datetime import date
    today = date.today()
    week_start = (today - timedelta(days=today.weekday())).isoformat()
    week_end = today.isoformat()

    auto_gmail_thread = ""
    if client_email:
        try:
            from integrations.gmail import get_emails_with_client
            emails = get_emails_with_client(
                pm_id=g.pm_id,
                client_email=client_email,
                after_date=week_start,
                before_date=week_end,
            )
            if emails:
                auto_gmail_thread = "\n\n---\n\n".join(
                    f"{e['date_str']} | {e['from_header']}\nSubject: {e['subject']}\n{e['body_text']}"
                    for e in emails
                )
                print(f"[weekly_report] Pulled {len(emails)} emails with {client_email} for report")
        except Exception as e:
            print(f"[weekly_report] Gmail email fetch failed (non-fatal): {e}")

    combined_email_thread = "\n\n---\n\n".join(filter(None, [auto_gmail_thread, manual_email_thread]))

    report_text = generate_weekly_report(
        pm_name=pm.get("name", ""),
        pm_email=pm.get("email", ""),
        client_name=contact_name,
        client_company=client_company or client_name,
        contact_name=contact_name,
        week_ending=week_ending,
        recent_meetings=recent_meetings,
        email_thread=combined_email_thread,
        pm_id=g.pm_id,
    )
    return jsonify({"report_text": report_text})


# ---------------------------------------------------------------------------
# Background jobs (start once at app boot)
# ---------------------------------------------------------------------------

from jobs.avoma_poller import start_avoma_poller
from jobs.edit_detection import start_background_scheduler
from jobs.retention import start_retention_scheduler

start_avoma_poller()
start_background_scheduler()
start_retention_scheduler()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    app.run(debug=True, host="127.0.0.1", port=port)
