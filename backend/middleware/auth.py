"""
Session-cookie auth middleware.

Reads the httpOnly `session_token` cookie set at OAuth callback, validates it
against the `sessions` table, and attaches `g.pm_id` / `g.is_admin` / `g.pm`.

Endpoints must derive identity from `g.pm_id`, never from request params.
That contract is the whole reason this file exists — see docs/multi-tenant.md.
"""
from __future__ import annotations

from flask import g, request, jsonify

from db.models import get_session


PUBLIC_EXACT_PATHS = {
    "/health",
    "/auth/google/exchange",
}

PUBLIC_PREFIXES = (
    "/auth/",     # OAuth dance routes
)


def _is_public(path: str) -> bool:
    if path in PUBLIC_EXACT_PATHS:
        return True
    return any(path.startswith(p) for p in PUBLIC_PREFIXES)


def require_session():
    """
    Flask before_request handler. Returns None to continue, or a response tuple
    to short-circuit the request.
    """
    if request.method == "OPTIONS":
        # CORS preflight — let Flask-CORS handle it without touching cookies
        return None
    if _is_public(request.path):
        return None

    token = request.cookies.get("session_token")
    if not token:
        return jsonify({"error": "unauthenticated"}), 401

    session = get_session(token)
    if not session:
        return jsonify({"error": "session_invalid"}), 401

    pm = session.get("pms") or {}
    if not pm.get("id"):
        return jsonify({"error": "session_invalid"}), 401

    g.pm_id = pm["id"]
    g.is_admin = bool(pm.get("is_admin"))
    g.pm = pm
    return None


def require_admin():
    """
    Call from inside an admin-only handler. Returns a 403 response if the
    current session is not an admin, else None.
    """
    if not getattr(g, "is_admin", False):
        return jsonify({"error": "forbidden"}), 403
    return None


def require_owns(record: dict | None) -> tuple | None:
    """
    Verify the given DB record's `pm_id` matches the session's PM (or the
    session is an admin). Returns a response tuple to short-circuit, or None
    to continue. Treats missing records as 404.
    """
    if record is None:
        return jsonify({"error": "not found"}), 404
    if getattr(g, "is_admin", False):
        return None
    if record.get("pm_id") != g.pm_id:
        return jsonify({"error": "forbidden"}), 403
    return None
