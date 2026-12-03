import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { initPurchases, logoutPurchases } from '../lib/purchases';

export type ProfileRow = {
  id: string;
  display_name: string | null;
  onboarded: boolean;
  kcal_goal: number;
  protein_goal: number;
  carbs_goal: number;
  fat_goal: number;
};

type Ctx = {
  session: Session | null;
  profile: ProfileRow | null;
  premium: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionCtx = createContext<Ctx>({
  session: null, profile: null, premium: false, loading: true,
  refresh: async () => {}, signOut: async () => {},
});
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [premium, setPremium] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setPremium(false);
      return;
    }
    const [p, e] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('entitlements').select('is_premium,expires_at').eq('user_id', s.user.id).maybeSingle(),
    ]);
    setProfile((p.data as ProfileRow) ?? null);
    const ent = e.data as { is_premium: boolean; expires_at: string | null } | null;
    setPremium(Boolean(ent?.is_premium && (!ent.expires_at || new Date(ent.expires_at) > new Date())));
  }, []);

  useEffect(() => {
    // onAuthStateChange بيبعت INITIAL_SESSION أول ما يشتغل، فمش محتاجين getSession كمان.
    let lastUser: string | null | undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((evt, s) => {
      setSession(s);
      const uid = s?.user.id ?? null;
      if (uid === lastUser && evt !== 'USER_UPDATED') return; // تجديد التوكن مش محتاج إعادة تحميل
      lastUser = uid;
      if (uid) initPurchases(uid);
      // loading لحد ما البروفايل يوصل، عشان البوابة ما تفتحش الرئيسية قبل الإعداد الأولي
      setLoading(true);
      // نداء supabase جوه الـ callback مباشرة ممكن يعلّق، فبنأجّله
      setTimeout(() => { load(s).finally(() => setLoading(false)); }, 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const value = useMemo<Ctx>(
    () => ({
      session, profile, premium, loading,
      refresh: () => load(session),
      signOut: async () => {
        await logoutPurchases();
        await supabase.auth.signOut();
      },
    }),
    [session, profile, premium, loading, load],
  );
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
