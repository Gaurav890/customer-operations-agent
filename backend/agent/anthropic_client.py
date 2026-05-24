"""
Per-PM Anthropic client factory (BYOK).

Every Claude call made on behalf of a PM goes through `get_anthropic_client(pm_id)`.
If the PM has stored their own API key, we decrypt it and use it.
If not, we fall back to the deployment's ANTHROPIC_API_KEY and log the fallback
so the operator can see who's still on the shared budget.

The Anthropic Python SDK is lightweight (no connection pool, no warm-up) so we
intentionally instantiate per call. The cost of dropping the old singleton is
negligible.
"""
from __future__ import annotations

import os

import anthropic

from auth.google_oauth import decrypt_token
from db.models import get_pm_anthropic_key_encrypted


_HAIKU_MODEL = "claude-haiku-4-5-20251001"


def get_anthropic_client(pm_id: str | None) -> anthropic.Anthropic:
    """
    Return an Anthropic client for the given PM.

    - If pm_id is provided AND the PM has an encrypted key on file → use it.
    - Else fall back to os.environ['ANTHROPIC_API_KEY'] (operator pays).

    Falling back is logged but never raised: BYOK is a soft rollout.
    """
    if pm_id:
        ciphertext = None
        try:
            ciphertext = get_pm_anthropic_key_encrypted(pm_id)
        except Exception as e:
            # DB hiccup shouldn't break draft generation; fall through to env-var.
            print(f"[anthropic_client] Failed to read key for pm_id={pm_id}: {e}")
            ciphertext = None

        if ciphertext:
            try:
                api_key = decrypt_token(ciphertext)
                return anthropic.Anthropic(api_key=api_key)
            except Exception as e:
                # Decryption failure usually means key rotation broke the row.
                # Log loudly and fall back so the PM isn't blocked.
                print(f"[anthropic_client] DECRYPT FAILED for pm_id={pm_id}: {e}. Falling back to env-var key.")

        # No key set — log once per call so it shows up in the poller log.
        print(f"[anthropic_client] pm_id={pm_id} has no BYOK key, using operator env-var key")

    return anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])


def validate_anthropic_key(api_key: str) -> tuple[bool, str]:
    """
    Make a 1-token Haiku call to confirm the key is valid.

    Returns (ok, error_message). On success, error_message is "".
    Used by /api/settings/anthropic-key on save.
    """
    if not api_key or not api_key.strip():
        return False, "empty key"
    try:
        client = anthropic.Anthropic(api_key=api_key.strip())
        client.messages.create(
            model=_HAIKU_MODEL,
            max_tokens=1,
            messages=[{"role": "user", "content": "ok"}],
        )
        return True, ""
    except anthropic.AuthenticationError:
        return False, "Anthropic rejected the key (authentication failed)."
    except anthropic.PermissionDeniedError as e:
        return False, f"Anthropic denied the key (permission): {e}"
    except anthropic.RateLimitError:
        return False, "Anthropic rate-limited the validation call — try again in a minute."
    except Exception as e:
        return False, f"Validation failed: {e}"
