"use client";

import { useEffect, useState } from "react";
import { SubNav } from "@/components/shell/SubNav";
import {
  getMe,
  setAnthropicKey,
  clearAnthropicKey,
  Me,
} from "@/lib/api";

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [apiKey, setApiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    getMe().then(setMe).catch(() => setMe(null));
  }, []);

  const refresh = async () => {
    const m = await getMe();
    setMe(m);
  };

  const onSave = async () => {
    setError(null);
    setSaving(true);
    try {
      await setAnthropicKey(apiKey.trim());
      setApiKeyInput("");
      setSavedAt(Date.now());
      await refresh();
    } catch (e: unknown) {
      // request() throws with the body in the message; surface the readable part
      const raw = (e instanceof Error ? e.message : String(e)) || "Save failed";
      const jsonStart = raw.indexOf("{");
      const jsonEnd = raw.lastIndexOf("}");
      if (jsonStart !== -1 && jsonEnd > jsonStart) {
        try {
          const body = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
          setError(body.detail || body.error || raw);
        } catch {
          setError(raw);
        }
      } else {
        setError(raw);
      }
    } finally {
      setSaving(false);
    }
  };

  const onClear = async () => {
    if (!confirm("Remove your Anthropic key? Future drafts will use the shared operator budget until you add a new key.")) return;
    await clearAnthropicKey();
    setSavedAt(null);
    await refresh();
  };

  return (
    <>
      <SubNav title="Settings" subtitle="Manage your Anthropic key and account preferences" />
      <main className="px-5 py-5">
        <div className="max-w-[640px]">

          {/* Anthropic key card */}
          <section className="bg-white border border-gray-200 rounded-xl overflow-hidden mb-4">
            <header className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">Claude API key (BYOK)</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Followloop uses your Anthropic key for every Claude call made on your behalf —
                  draft generation, regeneration, weekly reports, edit lessons.
                </p>
              </div>
              {me?.has_anthropic_key ? (
                <span className="text-xs font-medium bg-green-50 text-green-700 px-2 py-1 rounded-full whitespace-nowrap">
                  Active
                </span>
              ) : (
                <span className="text-xs font-medium bg-amber-50 text-amber-700 px-2 py-1 rounded-full whitespace-nowrap">
                  Not set
                </span>
              )}
            </header>

            <div className="px-5 py-4">
              {me?.has_anthropic_key && (
                <div className="mb-4 p-3 bg-gray-50 border border-gray-200 rounded-lg flex items-center justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-gray-500 mb-0.5">
                      Current key
                    </p>
                    <p className="text-sm font-mono text-gray-800">
                      sk-ant-•••••••••••••••••••••{me.anthropic_key_last4}
                    </p>
                  </div>
                  <button
                    onClick={onClear}
                    className="text-xs text-red-600 hover:text-red-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              )}

              {!me?.has_anthropic_key && (
                <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <p className="text-xs text-amber-900">
                    No key on file — your drafts are currently using the shared operator budget.
                    Add your key to take over your own Claude billing.
                  </p>
                </div>
              )}

              <label className="block text-xs font-medium text-gray-700 mb-1">
                {me?.has_anthropic_key ? "Replace with a new key" : "Add your key"}
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="sk-ant-api03-…"
                className="w-full text-sm font-mono border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-gray-400 mt-1">
                We&apos;ll validate it with a 1-token test call before saving. Stored encrypted at rest.
              </p>

              {error && (
                <div className="mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {error}
                </div>
              )}
              {savedAt && !error && (
                <div className="mt-3 p-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-800">
                  Key validated and saved.
                </div>
              )}

              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={onSave}
                  disabled={saving || !apiKey.trim()}
                  className="text-sm font-medium bg-gray-900 text-white px-4 py-2 rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {saving ? "Validating…" : "Save key"}
                </button>
                <a
                  href="https://console.anthropic.com/settings/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-gray-500 hover:text-gray-800"
                >
                  Get a key →
                </a>
              </div>
            </div>
          </section>

          {/* Account info */}
          <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <header className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-sm font-semibold text-gray-900">Account</h2>
            </header>
            <div className="px-5 py-4 space-y-2 text-sm">
              <Row label="Name" value={me?.name || "—"} />
              <Row label="Email" value={me?.email || "—"} />
              <Row
                label="Role"
                value={me?.is_admin ? "Admin" : "PM"}
                accent={me?.is_admin ? "violet" : undefined}
              />
              <Row
                label="Onboarding"
                value={me?.onboarding_complete ? "Complete" : "In progress"}
                accent={me?.onboarding_complete ? "green" : "amber"}
              />
            </div>
          </section>
        </div>
      </main>
    </>
  );
}

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "violet" | "green" | "amber";
}) {
  const accentClass =
    accent === "violet"
      ? "text-violet-700"
      : accent === "green"
      ? "text-green-700"
      : accent === "amber"
      ? "text-amber-700"
      : "text-gray-800";
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs uppercase tracking-wide text-gray-500">{label}</span>
      <span className={`font-medium ${accentClass}`}>{value}</span>
    </div>
  );
}
