import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ShieldCheck, UserCheck, ArrowLeft } from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';
import { useApp } from '../../context/AppContext';
import { t } from '../../lib/i18n';

export const LoginPage: React.FC<{ defaultRole?: 'admin' | 'waiter' }> = ({ defaultRole }) => {
  const navigate = useNavigate();
  const { mode, language, setLanguage, login, toast } = useApp();
  const [username, setUsername] = useState<string>(mode === 'supabase' ? '' : defaultRole || 'admin');
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRoleSignIn = async (role: 'admin' | 'waiter') => {
    setBusy(true);
    try {
      const next = await login({ role, passcode: passcode || undefined });
      toast({
        tone: 'success',
        title: `Signed in as ${next.user.displayName}`,
      });
      navigate(next.user.role === 'admin' ? '/admin/dashboard' : '/waiter/dashboard');
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Sign-in failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const next = await login({ username: username.trim(), passcode: passcode || undefined });
      toast({ tone: 'success', title: `Signed in as ${next.user.displayName}` });
      navigate(next.user.role === 'admin' ? '/admin/dashboard' : '/waiter/dashboard');
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Sign-in failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F5EE] flex flex-col justify-between p-4">
      <div className="max-w-md w-full mx-auto pt-4 flex items-center justify-between">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#174A3A] hover:underline">
          <ArrowLeft className="h-4 w-4" />
          {t(language, 'Customer menu', 'ग्राहक मेनु')}
        </Link>
        <button
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'ne' : 'en')}
          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#174A3A]"
        >
          {language === 'en' ? 'नेपाली' : 'EN'}
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-8 rounded-3xl border border-stone-200 bg-white p-7 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#174A3A]">
            <BrandMark light size={34} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#202824]">
            {defaultRole === 'admin'
              ? t(language, 'Admin Sign In', 'प्रशासक लगइन')
              : defaultRole === 'waiter'
              ? t(language, 'Waiter Sign In', 'वेटर लगइन')
              : t(language, 'Staff Sign In', 'कर्मचारी लगइन')}
          </h1>
          <p className="text-sm text-stone-600">
            {mode === 'shared-demo'
              ? t(language, 'Explore the shared public sandbox as Admin or Waiter.', 'सार्वजनिक डेमोमा प्रशासक वा वेटरको रूपमा प्रवेश गर्नुहोस्।')
              : mode === 'demo'
              ? t(language, 'Local browser demo mode.', 'लोकल ब्राउजर डेमो मोड।')
              : t(language, 'Sign in with your staff account.', 'आफ्नो कर्मचारी खाताबाट लगइन गर्नुहोस्।')}
          </p>
        </div>

        {mode !== 'supabase' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRoleSignIn('admin')}
              className="min-h-[54px] rounded-2xl border border-[#174A3A] bg-[#174A3A] px-4 py-3 text-left text-white hover:bg-[#10382C] transition-colors"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                <ShieldCheck className="h-4 w-4 text-[#D6A65D]" />
                {t(language, 'Sample Admin', 'नमूना प्रशासक')}
              </div>
              <p className="text-[11px] text-white/75 mt-0.5">Bikash Shrestha</p>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRoleSignIn('waiter')}
              className="min-h-[54px] rounded-2xl border border-stone-300 bg-[#F8F5EE] px-4 py-3 text-left text-[#202824] hover:border-[#174A3A] transition-colors"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                <UserCheck className="h-4 w-4 text-[#174A3A]" />
                {t(language, 'Sample Waiter', 'नमूना वेटर')}
              </div>
              <p className="text-[11px] text-stone-600 mt-0.5">Sita Gurung</p>
            </button>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-4 pt-2 border-t border-stone-100">
          <div>
            <label htmlFor="login-username" className="block text-xs font-semibold text-stone-700 mb-1.5">
              {mode === 'supabase'
                ? t(language, 'Staff Email', 'कर्मचारी इमेल')
                : t(language, 'Username', 'प्रयोगकर्ता नाम')}
            </label>
            <input
              id="login-username"
              type={mode === 'supabase' ? 'email' : 'text'}
              required
              autoComplete={mode === 'supabase' ? 'email' : 'username'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === 'supabase' ? 'owner@chiyagodam.com' : 'admin or waiter'}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:border-[#174A3A] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="login-passcode" className="block text-xs font-semibold text-stone-700 mb-1.5">
              {mode === 'supabase'
                ? t(language, 'Password', 'पासवर्ड')
                : t(language, 'Passcode (if enabled)', 'पासकोड (लागू भएमा)')}
            </label>
            <input
              id="login-passcode"
              type="password"
              required={mode === 'supabase'}
              autoComplete="current-password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 text-sm focus:border-[#174A3A] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[46px] rounded-xl border border-[#174A3A] bg-white text-[#174A3A] font-semibold text-sm hover:bg-[#174A3A] hover:text-white transition-colors"
          >
            {busy ? t(language, 'Signing in...', 'लगइन हुँदैछ...') : t(language, 'Sign in', 'लगइन गर्नुहोस्')}
          </button>
        </form>
      </div>

      <p className="text-center text-xs text-stone-500 pb-4">
        Chiya Godam · {mode === 'shared-demo' ? 'Shared Public Sandbox' : mode === 'demo' ? 'Local Demo' : 'Production'}
      </p>
    </div>
  );
};
