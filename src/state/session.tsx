import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, loadToken, setToken, setUnauthorizedHandler } from '../lib/api';
import { initPurchases, logoutPurchases } from '../lib/purchases';
import { googleSignOut } from '../lib/google';

export type User = { id: string; email: string };
export type ProfileRow = {
  display_name: string | null;
  onboarded: boolean;
  kcal_goal: number;
  protein_goal: number;
  carbs_goal: number;
  fat_goal: number;
};
type Me = { user: User; profile: ProfileRow | null; premium: boolean };

type Ctx = {
  user: User | null;
  profile: ProfileRow | null;
  premium: boolean;
  loading: boolean;
  // true when the app has a saved session but couldn't reach the server
  offline: boolean;
  refresh: () => Promise<void>;
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionCtx = createContext<Ctx>({
  user: null, profile: null, premium: false, loading: true, offline: false,
  refresh: async () => {}, signIn: async () => {}, signOut: async () => {},
});
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [premium, setPremium] = useState(false);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const purchasesUser = useRef<string | null>(null);

  const clear = useCallback(async () => {
    await setToken(null);
    await googleSignOut();
    setUser(null);
    setProfile(null);
    setPremium(false);
    setOffline(false);
    if (purchasesUser.current) {
      purchasesUser.current = null;
      await logoutPurchases();
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const me = await api<Me>('/me');
      setUser(me.user);
      setProfile(me.profile);
      setPremium(me.premium);
      setOffline(false);
      if (purchasesUser.current !== me.user.id) {
        purchasesUser.current = me.user.id;
        initPurchases(me.user.id); // app_user_id = our user id → the webhook knows whose subscription it is
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await clear();
      else setOffline(true); // keep the saved session; the gate shows a retry screen
    }
  }, [clear]);

  useEffect(() => {
    setUnauthorizedHandler(() => { clear(); });
    (async () => {
      if (await loadToken()) await load();
      setLoading(false);
    })();
    return () => setUnauthorizedHandler(null);
  }, [load, clear]);

  const value = useMemo<Ctx>(
    () => ({
      user, profile, premium, loading, offline,
      refresh: async () => {
        setLoading(true);
        await load();
        setLoading(false);
      },
      signIn: async (token: string) => {
        await setToken(token);
        setLoading(true);
        await load();
        setLoading(false);
      },
      signOut: async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => {});
        await clear();
      },
    }),
    [user, profile, premium, loading, offline, load, clear],
  );
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
