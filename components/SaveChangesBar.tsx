"use client";

import { useEffect } from "react";

/**
 * Reusable sticky Save Changes bar shown whenever a page has unsaved draft
 * edits. Also registers a browser beforeunload guard so users don't
 * accidentally lose changes without clicking Save.
 */
export default function SaveChangesBar({
  dirtyCount,
  saving,
  onSave,
  onDiscard,
  label,
}: {
  dirtyCount: number;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  label?: string;
}) {
  useEffect(() => {
    if (dirtyCount === 0) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyCount]);

  if (dirtyCount === 0) return null;

  return (
    <div className="sticky bottom-3 z-40 mt-4 flex flex-col gap-2 rounded-xl border-2 border-brand-500 bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 text-sm font-semibold text-brand-800">
        <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-amber-100 px-2 text-xs font-bold text-amber-900">
          {dirtyCount}
        </span>
        <span>
          {label || `Unsaved change${dirtyCount === 1 ? "" : "s"} — click Save Changes to apply`}
        </span>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onDiscard}
          className="btn-secondary flex-1 text-xs sm:flex-none"
        >
          Discard
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="btn-primary flex-1 text-xs sm:flex-none"
        >
          {saving ? "Saving…" : "Save Changes"}
        </button>
      </div>
    </div>
  );
}
