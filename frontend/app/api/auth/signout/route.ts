import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

/**
 * GET /api/auth/signout
 * Invalidates the backend session row, clears local cookies, and redirects home.
 * GET (not POST) so we can use a plain <a href> in the nav.
 */
export async function GET(req: NextRequest) {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("session_token")?.value;

  if (sessionToken) {
    try {
      await fetch(`${API_BASE}/api/auth/signout`, {
        method: "POST",
        headers: { Cookie: `session_token=${sessionToken}` },
      });
    } catch (e) {
      console.error("Backend signout failed (continuing with local cookie clear):", e);
    }
  }

  cookieStore.delete("session_token");
  cookieStore.delete("pm_id");
  return NextResponse.redirect(new URL("/", req.url));
}
