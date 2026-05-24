import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function LandingPage() {
  // If a session cookie exists, the user is signed in — skip the landing
  // page and drop them straight into the app. The cookie is httpOnly so
  // we can't read it client-side; this has to happen on the server.
  // If the cookie is stale/invalid, the dashboard pages will surface the
  // error and bounce back to /.
  const cookieStore = await cookies();
  if (cookieStore.get("session_token")?.value) {
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-blue-50/40 via-white to-violet-50/40 px-4">
      <div className="bg-white/80 backdrop-blur rounded-2xl shadow-sm border border-gray-200 p-10 max-w-md w-full text-center">
        <div className="inline-flex items-center gap-2 mb-6">
          <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-violet-500" />
          <span className="text-lg font-semibold tracking-tight text-gray-900">
            Followloop
          </span>
        </div>
        <h1 className="text-2xl font-semibold text-gray-900 mb-2">
          Meeting follow-ups, drafted for you
        </h1>
        <p className="text-gray-500 mb-8 text-sm">
          Followloop turns each Avoma meeting into a Gmail draft in your inbox — in your voice. Review and send.
        </p>
        <a
          href="/api/auth/google"
          className="inline-flex items-center gap-3 bg-white border border-gray-300 rounded-lg px-6 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 shadow-sm transition"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          Sign in with Google
        </a>
        <p className="text-xs text-gray-400 mt-6">
          Restricted to @fleetpanda.com accounts.
        </p>
      </div>
    </main>
  );
}
