"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getMe, Me } from "@/lib/api";

type NavItem = {
  href: string;
  label: string;
  icon: string;
  badge?: (me: Me) => string | number | null;
};

const PRIMARY: NavItem[] = [
  { href: "/dashboard",            label: "Inbox",      icon: "📥" },
  { href: "/dashboard/history",    label: "Drafts",     icon: "📝" },
  { href: "/dashboard/tasks",      label: "Tasks",      icon: "✅" },
  { href: "/dashboard/escalation", label: "Escalation", icon: "🚨" },
];

const SECONDARY: NavItem[] = [
  { href: "/dashboard/training",   label: "Style training", icon: "🎯" },
  { href: "/dashboard/settings",   label: "Settings",       icon: "⚙️",
    badge: (m) => (!m.has_anthropic_key ? "!" : null) },
];

function initialsOf(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? "?";
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Sidebar() {
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    getMe()
      .then(setMe)
      .catch((e) => {
        // If the session cookie is stale/expired, bounce to the landing page.
        // request() throws an Error whose message contains the status code.
        if (typeof e?.message === "string" && e.message.includes("401")) {
          window.location.href = "/";
        } else {
          setMe(null);
        }
      });
  }, []);

  const isActive = (href: string) =>
    href === "/dashboard"
      ? pathname === "/dashboard"
      : pathname === href || pathname.startsWith(href + "/");

  return (
    <aside
      className="hidden md:flex shrink-0 w-[224px] flex-col bg-[var(--bg-sidebar)] border-r border-gray-200"
      style={{ height: "100vh", position: "sticky", top: 0 }}
    >
      {/* Workspace logo */}
      <div className="px-3 h-12 flex items-center gap-2 border-b border-gray-200">
        <span className="w-6 h-6 rounded-md bg-gradient-to-br from-indigo-500 to-violet-500" />
        <span className="text-sm font-semibold tracking-tight text-gray-900">Followloop</span>
      </div>

      {/* Primary nav */}
      <nav className="px-2 py-3 space-y-0.5">
        {PRIMARY.map((item) => (
          <NavRow key={item.href} item={item} active={isActive(item.href)} me={me} />
        ))}
      </nav>

      {/* Admin section */}
      {me?.is_admin && (
        <>
          <div className="px-4 pt-3 pb-1 text-[10px] uppercase tracking-wide font-semibold text-gray-400">
            Admin
          </div>
          <nav className="px-2 space-y-0.5">
            <NavRow
              item={{ href: "/dashboard/admin", label: "Team overview", icon: "👥" }}
              active={isActive("/dashboard/admin")}
              me={me}
              accent="violet"
            />
          </nav>
        </>
      )}

      <div className="flex-1" />

      {/* Secondary nav */}
      <nav className="px-2 pb-2 space-y-0.5">
        {SECONDARY.map((item) => (
          <NavRow key={item.href} item={item} active={isActive(item.href)} me={me} />
        ))}
      </nav>

      {/* User footer */}
      {me && (
        <a
          href="/api/auth/signout"
          className="px-3 py-2.5 border-t border-gray-200 flex items-center gap-2.5 hover:bg-gray-100 group"
          title="Sign out"
        >
          <span className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-violet-500 text-white text-[10.5px] font-semibold flex items-center justify-center shrink-0">
            {initialsOf(me.name)}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-900 truncate">{me.name}</p>
            <p className="text-[10.5px] text-gray-500 truncate">{me.email}</p>
          </div>
          <span className="text-[10.5px] text-gray-400 opacity-0 group-hover:opacity-100">Sign out</span>
        </a>
      )}
    </aside>
  );
}

function NavRow({
  item,
  active,
  me,
  accent,
}: {
  item: NavItem;
  active: boolean;
  me: Me | null;
  accent?: "violet";
}) {
  const badge = me && item.badge ? item.badge(me) : null;
  const accentColors = accent === "violet"
    ? { active: "bg-violet-100 text-violet-800", inactive: "text-violet-700 hover:bg-violet-50" }
    : { active: "bg-white shadow-sm text-gray-900", inactive: "text-gray-600 hover:bg-gray-100 hover:text-gray-900" };

  return (
    <a
      href={item.href}
      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium transition-colors ${
        active ? accentColors.active : accentColors.inactive
      }`}
    >
      <span className="text-[13px] w-4 text-center">{item.icon}</span>
      <span className="flex-1">{item.label}</span>
      {badge !== null && badge !== undefined && (
        <span className="text-[10px] font-semibold bg-amber-500 text-white px-1 py-0.5 rounded min-w-[14px] text-center">
          {badge}
        </span>
      )}
    </a>
  );
}
