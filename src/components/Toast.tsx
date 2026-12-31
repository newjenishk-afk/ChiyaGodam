import React from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="no-print fixed bottom-20 right-4 z-50 flex flex-col gap-2 sm:bottom-5 max-w-sm w-[calc(100vw-2rem)]" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg bg-white text-[#202824] ${
            t.tone === 'success'
              ? 'border-emerald-200'
              : t.tone === 'error'
              ? 'border-red-200'
              : 'border-stone-200'
          }`}
        >
          {t.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : t.tone === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
          ) : (
            <Info className="h-4 w-4 text-[#174A3A] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug">{t.title}</p>
            {t.description && <p className="mt-0.5 text-xs text-stone-600">{t.description}</p>}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="p-0.5 text-stone-400 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
