"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    // If user refreshes an error page, redirect cleanly to /login
    if (typeof window !== "undefined") {
      const nav = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      if (nav?.type === "reload") {
        router.replace("/login");
      }
    }
    console.error("App error:", error);
  }, [error, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#faf7f7] px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <img
          src="/saitm-crest.png"
          alt="SAITM Crest"
          className="mx-auto mb-3 h-14 w-14 rounded-full border border-accent-200 bg-white object-contain p-1"
        />
        <h1 className="text-lg font-bold text-brand-700">Something went wrong</h1>
        <p className="mt-1 text-sm text-slate-500">
          An unexpected error occurred. You can go back or sign in again.
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => router.back()}
            className="btn-primary w-full"
          >
            ← Go Back
          </button>
          <button type="button" onClick={() => reset()} className="btn-secondary w-full">
            Try Again
          </button>
          <Link href="/login" className="btn-secondary w-full">
            Go to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
