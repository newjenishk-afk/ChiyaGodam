import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOS, setShowIOS] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#174A3A]/20 bg-white text-[#174A3A] hover:bg-[#174A3A] hover:text-white transition-colors whitespace-nowrap shrink-0 font-medium ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOS(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#174A3A]/20 bg-white px-2.5 py-1.5 text-xs font-medium text-[#174A3A] hover:bg-stone-50 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Install
        </button>
        {showIOS && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
              <h3 className="text-base font-semibold text-[#202824]">Install Chiya Godam</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Choose <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOS(false)}
                className="mt-5 w-full rounded-xl bg-[#174A3A] py-2.5 text-sm font-medium text-white hover:bg-[#10382C]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
