"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function NotFoundPage() {
  const router = useRouter();

  useEffect(() => {
    // If user refreshes a wrong/404 URL, redirect straight to /login
    if (typeof window !== "undefined") {
      const nav = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      if (nav?.type === "reload") {
        router.replace("/login");
      }
    }
  }, [router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#faf7f7] px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <img
          src="/saitm-crest.png"
          alt="SAITM Crest"
          className="mx-auto mb-3 h-14 w-14 rounded-full border border-accent-200 bg-white object-contain p-1"
        />
        <div className="text-5xl font-extrabold tracking-tight text-brand-500">404</div>
        <h1 className="mt-2 text-lg font-bold text-slate-900">Page not found</h1>
        <p className="mt-1 text-sm text-slate-500">
          This page doesn&apos;t exist or may have moved.
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => router.back()}
            className="btn-primary w-full"
          >
            ← Go Back
          </button>
          <Link href="/login" className="btn-secondary w-full">
            Go to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
