import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthSession, CartItem, Language, DataMode } from '../types/domain';
import { dataService, DATA_MODE } from '../services/dataService';
import { getSupabaseClient } from '../services/supabaseClient';
import { mergeCartItem } from '../lib/money';

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export type SyncStatus = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'demo';

interface GuestBinding {
  tableId: string;
  tableName: string;
  tableNameNe: string;
  tableToken: string;
  guestSessionId: string;
  visitGeneration: number;
  guestRef: string;
}

interface AppContextValue {
  mode: DataMode;
  language: Language;
  setLanguage: (lang: Language) => void;
  session: AuthSession | null;
  authLoading: boolean;
  login: (params: { role?: 'admin' | 'waiter'; username?: string; passcode?: string }) => Promise<AuthSession>;
  logout: () => Promise<void>;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  playAlertTone: () => void;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  markSynced: (iso?: string) => void;
  triggerSyncNow: () => void;
  guestBinding: GuestBinding | null;
  setGuestBinding: (binding: GuestBinding | null) => void;
  qrScannerOpen: boolean;
  openQrScanner: () => void;
  closeQrScanner: () => void;
  cart: CartItem[];
  cartTableId: string | null;
  addToCart: (item: Omit<CartItem, 'key'>, tableId: string | null) => { needsConfirmSwitch: boolean };
  replaceCartWithTable: (newTableId: string | null, clear: boolean) => void;
  updateCartQty: (key: string, qty: number) => void;
  removeCartItem: (key: string) => void;
  clearCart: () => void;
  toasts: ToastMessage[];
  toast: (t: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const LANG_KEY = 'cg_lang';
const CART_KEY = 'cg_unsent_cart_v1';
const SOUND_KEY = 'cg_sound_enabled';
const GUEST_BINDING_KEY = 'cg_guest_binding_v1';

function loadJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === 'ne' ? 'ne' : 'en';
  });
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [soundEnabled, setSoundEnabledState] = useState(() => localStorage.getItem(SOUND_KEY) === '1');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(DATA_MODE === 'demo' ? 'demo' : 'connecting');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [guestBinding, setGuestBindingState] = useState<GuestBinding | null>(() =>
    loadJson<GuestBinding | null>(sessionStorage, GUEST_BINDING_KEY, null)
  );

  const [cartState, setCartState] = useState<{ tableId: string | null; items: CartItem[] }>(() =>
    loadJson(localStorage, CART_KEY, { tableId: null, items: [] })
  );

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const openQrScanner = useCallback(() => setQrScannerOpen(true), []);
  const closeQrScanner = useCallback(() => setQrScannerOpen(false), []);

  const toast = useCallback((t: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem(LANG_KEY, lang);
  }, []);

  const setSoundEnabled = useCallback((v: boolean) => {
    setSoundEnabledState(v);
    localStorage.setItem(SOUND_KEY, v ? '1' : '0');
  }, []);

  const playAlertTone = useCallback(() => {
    if (!soundRef.current || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } catch {
      // Ignore blocked autoplay
    }
  }, []);

  const setGuestBinding = useCallback((binding: GuestBinding | null) => {
    setGuestBindingState(binding);
    if (binding) {
      sessionStorage.setItem(GUEST_BINDING_KEY, JSON.stringify(binding));
    } else {
      sessionStorage.removeItem(GUEST_BINDING_KEY);
    }
  }, []);

  const persistCart = useCallback((next: { tableId: string | null; items: CartItem[] }) => {
    setCartState(next);
    localStorage.setItem(CART_KEY, JSON.stringify(next));
  }, []);

  const addToCart = useCallback(
    (item: Omit<CartItem, 'key'>, tableId: string | null) => {
      if (cartState.items.length > 0 && cartState.tableId && tableId && cartState.tableId !== tableId) {
        return { needsConfirmSwitch: true };
      }
      const nextItems = mergeCartItem(cartState.items, item);
      persistCart({ tableId: tableId || cartState.tableId, items: nextItems });
      return { needsConfirmSwitch: false };
    },
    [cartState, persistCart]
  );

  const replaceCartWithTable = useCallback(
    (newTableId: string | null, clear: boolean) => {
      persistCart({ tableId: newTableId, items: clear ? [] : cartState.items });
    },
    [cartState.items, persistCart]
  );

  const updateCartQty = useCallback(
    (key: string, qty: number) => {
      if (qty <= 0) {
        persistCart({ ...cartState, items: cartState.items.filter((i) => i.key !== key) });
        return;
      }
      persistCart({
        ...cartState,
        items: cartState.items.map((i) => (i.key === key ? { ...i, quantity: Math.min(50, qty) } : i)),
      });
    },
    [cartState, persistCart]
  );

  const removeCartItem = useCallback(
    (key: string) => {
      persistCart({ ...cartState, items: cartState.items.filter((i) => i.key !== key) });
    },
    [cartState, persistCart]
  );

  const clearCart = useCallback(() => {
    persistCart({ tableId: guestBinding?.tableId || null, items: [] });
  }, [guestBinding?.tableId, persistCart]);

  const markSynced = useCallback((iso?: string) => {
    setLastSyncedAt(iso || new Date().toISOString());
  }, []);

  const triggerSyncNow = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
    queryClient.invalidateQueries({ queryKey: ['guest-snapshot'] });
    queryClient.invalidateQueries({ queryKey: ['public-menu'] });
    markSynced();
  }, [queryClient, markSynced]);

  // Initial session hydration
  useEffect(() => {
    let active = true;
    dataService
      .getSession()
      .then((s) => {
        if (active) setSession(s);
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time connection: WebSocket for shared-demo, Realtime channel for supabase
  useEffect(() => {
    if (DATA_MODE === 'supabase') {
      let active = true;
      let channel: ReturnType<ReturnType<typeof getSupabaseClient>['channel']> | null = null;
      try {
        const sb = getSupabaseClient();
        setSyncStatus('connecting');
        channel = sb
          .channel('chiya-godam-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
            if (!active) return;
            queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
            queryClient.invalidateQueries({ queryKey: ['guest-snapshot'] });
            setLastSyncedAt(new Date().toISOString());
            playAlertTone();
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'waiter_requests' }, () => {
            if (!active) return;
            queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
            queryClient.invalidateQueries({ queryKey: ['guest-snapshot'] });
            setLastSyncedAt(new Date().toISOString());
            playAlertTone();
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'table_sessions' }, () => {
            if (!active) return;
            queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
            queryClient.invalidateQueries({ queryKey: ['guest-snapshot'] });
            setLastSyncedAt(new Date().toISOString());
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
            if (!active) return;
            queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
          })
          .subscribe((status) => {
            if (!active) return;
            if (status === 'SUBSCRIBED') setSyncStatus('live');
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setSyncStatus('reconnecting');
          });
      } catch {
        setSyncStatus('offline');
      }
      return () => {
        active = false;
        if (channel) {
          try {
            getSupabaseClient().removeChannel(channel);
          } catch {
            // ignore cleanup error
          }
        }
      };
    }

    if (DATA_MODE !== 'shared-demo') return;
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (!navigator.onLine) {
        setSyncStatus('offline');
        return;
      }
      setSyncStatus((prev) => (prev === 'live' ? 'live' : 'connecting'));
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setSyncStatus('live');
        triggerSyncNow();
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'event') {
            queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
            queryClient.invalidateQueries({ queryKey: ['guest-snapshot'] });
            queryClient.invalidateQueries({ queryKey: ['public-menu'] });
            setLastSyncedAt(new Date().toISOString());
            if (msg.event?.type === 'order:created' || msg.event?.type === 'request:created') {
              playAlertTone();
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (closedByCleanup) return;
        setSyncStatus(navigator.onLine ? 'reconnecting' : 'offline');
        reconnectTimer = setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    const handleOnline = () => {
      setSyncStatus('reconnecting');
      triggerSyncNow();
      connect();
    };
    const handleOffline = () => setSyncStatus('offline');
    const handleFocus = () => triggerSyncNow();

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') triggerSyncNow();
    });

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocus);
      wsRef.current?.close();
    };
  }, [queryClient, playAlertTone, triggerSyncNow]);

  const login = useCallback(async (params: { role?: 'admin' | 'waiter'; username?: string; passcode?: string }) => {
    const next = await dataService.login(params);
    setSession(next);
    queryClient.invalidateQueries({ queryKey: ['staff-snapshot'] });
    return next;
  }, [queryClient]);

  const logout = useCallback(async () => {
    await dataService.logout();
    setSession(null);
    queryClient.removeQueries({ queryKey: ['staff-snapshot'] });
  }, [queryClient]);

  return (
    <AppContext.Provider
      value={{
        mode: DATA_MODE,
        language,
        setLanguage,
        session,
        authLoading,
        login,
        logout,
        soundEnabled,
        setSoundEnabled,
        playAlertTone,
        syncStatus,
        lastSyncedAt,
        markSynced,
        triggerSyncNow,
        guestBinding,
        setGuestBinding,
        qrScannerOpen,
        openQrScanner,
        closeQrScanner,
        cart: cartState.items,
        cartTableId: cartState.tableId,
        addToCart,
        replaceCartWithTable,
        updateCartQty,
        removeCartItem,
        clearCart,
        toasts,
        toast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
