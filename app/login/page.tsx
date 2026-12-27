"use client";

import { useState } from "react";
import { getSession, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

const ROLE_HOME: Record<string, string> = {
  student: "/student",
  driver: "/driver",
  incharge: "/incharge/dashboard",
};

export default function LoginPage() {
  const router = useRouter();
  const [authId, setAuthId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function doLogin(id: string, pw: string) {
    setError(null);
    setLoading(true);

    const res = await signIn("credentials", { authId: id, password: pw, redirect: false });

    if (res?.error) {
      setError("Invalid email/ID or password.");
      setLoading(false);
      return;
    }

    const session = await getSession();
    if (session?.user?.forcePasswordChange) {
      router.push("/profile?force=1");
      return;
    }
    const role = session?.user?.role;
    router.push(role ? ROLE_HOME[role] || "/" : "/");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await doLogin(authId, password);
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#faf7f7] px-4 py-8">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="border-b-4 border-accent-500 bg-brand-500 px-6 py-5 text-center text-white">
          <div className="mx-auto mb-2.5 flex justify-center rounded-xl bg-white px-3 py-2 shadow-sm">
            <img
              src="/saitm-logo.png"
              alt="St. Andrews Group of Institutions"
              className="h-11 w-auto object-contain"
            />
          </div>
          <h1 className="text-base font-bold tracking-wide">
            SAITM Bus Booking & Attendance
          </h1>
          <p className="mt-0.5 text-xs text-accent-100">Official Transport Portal</p>
        </div>

        <div className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Email / ID
              </label>
              <input
                type="text"
                required
                value={authId}
                onChange={(e) => setAuthId(e.target.value)}
                className="input-field"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field pr-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition hover:text-brand-600"
                >
                  {showPassword ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
                      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {error && <p className="text-sm font-medium text-red-600">{error}</p>}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
      </div>

      <p className="mt-4 text-center text-[11px] text-slate-500">
        St. Andrews Institute of Technology & Management · Gurugram
      </p>
    </div>
  );
}
