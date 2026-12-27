"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Clean Add-to-Home-Screen / Install App card supporting both Android and iOS.
 * - Android Chrome/Edge: triggers native install prompt via beforeinstallprompt.
 * - iOS Safari: shows clear Share -> Add to Home Screen instructions.
 */
export default function InstallAppCard() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<"android" | "ios" | "other">("other");
  const [tab, setTab] = useState<"android" | "ios">("android");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isAndroid = /android/.test(ua);

    if (isIos) {
      setPlatform("ios");
      setTab("ios");
    } else if (isAndroid) {
      setPlatform("android");
      setTab("android");
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setInstalled(true);
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstalled(true);
    }
    setDeferredPrompt(null);
  }

  return (
    <div className="card space-y-3 border-brand-200">
      <div className="flex items-center gap-3">
        <img
          src="/saitm-crest.png"
          alt="SAITM Bus App"
          className="h-11 w-11 rounded-xl border border-accent-200 bg-white object-contain p-0.5 shadow-sm"
        />
        <div>
          <h2 className="text-base font-bold text-brand-800">Download SAITM Bus App</h2>
          <p className="text-xs text-slate-500">
            Add directly to your home screen on Android or iPhone.
          </p>
        </div>
      </div>

      {installed ? (
        <div className="rounded-lg bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-700">
          SAITM Bus is already installed on this device.
        </div>
      ) : (
        <>
          {deferredPrompt && (
            <button type="button" onClick={handleInstallClick} className="btn-primary w-full">
              Install App (Add to Home Screen)
            </button>
          )}

          {/* Android / iOS switcher */}
          <div className="flex rounded-lg border border-stone-200 bg-stone-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab("android")}
              className={`flex-1 rounded-md py-1.5 transition ${
                tab === "android"
                  ? "bg-brand-500 text-white shadow-sm"
                  : "text-slate-600 hover:text-brand-700"
              }`}
            >
              Android
            </button>
            <button
              type="button"
              onClick={() => setTab("ios")}
              className={`flex-1 rounded-md py-1.5 transition ${
                tab === "ios"
                  ? "bg-brand-500 text-white shadow-sm"
                  : "text-slate-600 hover:text-brand-700"
              }`}
            >
              iPhone / iPad (iOS)
            </button>
          </div>

          {tab === "android" ? (
            <ol className="list-decimal space-y-1.5 pl-4 text-xs text-slate-600">
              <li>
                Open this portal in <strong>Google Chrome</strong>.
              </li>
              <li>
                Tap the <strong>⋮ Menu</strong> icon at the top-right corner
                {platform === "android" && deferredPrompt ? " (or tap the button above)." : "."}
              </li>
              <li>
                Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>, then confirm.
              </li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-1.5 pl-4 text-xs text-slate-600">
              <li>
                Open this portal in <strong>Safari</strong> on your iPhone or iPad.
              </li>
              <li>
                Tap the <strong>Share</strong> icon at the bottom of the screen.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </li>
            </ol>
          )}
        </>
      )}
    </div>
  );
}
