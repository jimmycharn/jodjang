import { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { computePackageExpiryIso } from '../lib/utils';
import { useAuth } from './AuthContext';

const PackageContext = createContext();

export const PackageProvider = ({ children }) => {
  const { user } = useAuth();
  const [packages, setPackages] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [packageFirstStarted, setPackageFirstStarted] = useState({});
  const [loading, setLoading] = useState(true);

  const fetchPackages = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('packages')
        .select('*')
        .eq('is_active', true)
        .order('sort_order');
      if (data) {
        const sorted = [...data].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
        setPackages(sorted);
      }
    } catch (e) {
      console.error('Fetch packages error:', e);
    }
  }, []);

  useEffect(() => {
    fetchPackages();

    // Realtime subscription for instant updates when Admin hides/shows/reorders packages
    const channel = supabase
      .channel('packages-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'packages' }, () => {
        fetchPackages();
      })
      .subscribe();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchPackages();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [fetchPackages]);

  const userVisiblePackages = useMemo(() => {
    return packages.filter(p => p.user_visible !== false);
  }, [packages]);

  const fetchSubscription = useCallback(async ({ silent = false } = {}) => {
    if (!user?.id) return;
    if (!silent) setLoading(true);
    try {
      const [activeRes, historyRes] = await Promise.all([
        supabase
          .from('user_subscriptions')
          .select('*, packages(*)')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('user_subscriptions')
          .select('package_id, started_at, created_at')
          .eq('user_id', user.id)
          .order('started_at', { ascending: true })
      ]);

      // Track earliest start date per package across all past/current subscriptions
      const firstMap = {};
      for (const row of (historyRes.data || [])) {
        const ts = row.started_at || row.created_at;
        if (!row.package_id || !ts) continue;
        const ms = new Date(ts).getTime();
        if (isNaN(ms)) continue;
        if (!firstMap[row.package_id] || ms < new Date(firstMap[row.package_id]).getTime()) {
          firstMap[row.package_id] = ts;
        }
      }
      setPackageFirstStarted(firstMap);

      const data = activeRes.data;
      if (data) {
        // Check if expired -> mark expired & auto-switch to fallback_package_id if configured
        if (data.expires_at && new Date(data.expires_at) < new Date()) {
          await supabase
            .from('user_subscriptions')
            .update({ status: 'expired' })
            .eq('id', data.id);

          const fallbackId = data.packages?.features?.fallback_package_id;
          if (fallbackId && fallbackId !== data.package_id) {
            const { data: fbPkg } = await supabase
              .from('packages')
              .select('*')
              .eq('id', fallbackId)
              .eq('is_active', true)
              .maybeSingle();

            if (fbPkg) {
              const now = new Date();
              const fbExpiresAt = computePackageExpiryIso(now, fbPkg);
              const { data: newFbSub } = await supabase
                .from('user_subscriptions')
                .insert({
                  user_id: user.id,
                  package_id: fbPkg.id,
                  status: 'active',
                  started_at: now.toISOString(),
                  expires_at: fbExpiresAt,
                  payment_amount: 0,
                  payment_method: 'auto_fallback'
                })
                .select('*, packages(*)')
                .maybeSingle();
              setSubscription(newFbSub || { package_id: fbPkg.id, packages: fbPkg, status: 'active', started_at: now.toISOString(), expires_at: fbExpiresAt });
            } else {
              setSubscription(null);
            }
          } else {
            setSubscription(null);
          }
        } else {
          setSubscription(data);
        }
      } else {
        setSubscription(null);
      }
    } catch (e) {
      console.error('Fetch subscription error:', e);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.id]);

  // Keep current user's subscription synced in real time (Admin assign, slip approval, tab focus, etc.)
  useEffect(() => {
    if (!user?.id) {
      setSubscription(null);
      setPackageFirstStarted({});
      setLoading(false);
      return;
    }

    fetchSubscription();

    const subChannel = supabase
      .channel(`user-sub-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_subscriptions', filter: `user_id=eq.${user.id}` },
        () => {
          fetchSubscription({ silent: true });
        }
      )
      .subscribe();

    const handleSubRefresh = () => {
      if (document.visibilityState === 'visible') {
        fetchSubscription({ silent: true });
      }
    };
    window.addEventListener('focus', handleSubRefresh);
    document.addEventListener('visibilitychange', handleSubRefresh);

    // Lightweight fallback sync every 15s while tab is visible (in case Realtime publication is off or mobile socket sleeps)
    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchSubscription({ silent: true });
      }
    }, 15000);

    return () => {
      clearInterval(pollId);
      supabase.removeChannel(subChannel);
      window.removeEventListener('focus', handleSubRefresh);
      document.removeEventListener('visibilitychange', handleSubRefresh);
    };
  }, [user?.id, fetchSubscription]);

  const defaultPackage = useMemo(() => {
    return packages.find(p => p.is_default) || packages.find(p => p.slug === 'free') || null;
  }, [packages]);

  const currentPackage = useMemo(() => {
    if (subscription?.packages) return subscription.packages;
    return defaultPackage;
  }, [subscription, defaultPackage]);

  const features = useMemo(() => {
    const defaultFeatures = {
      voice: false,
      slip_reader: false,
      ai_chat: false,
      debt_manager: false,
      line_bot: false,
      max_wallets: 1,
      wallet_edit: false,
      csv_export: false,
      transfer: false
    };
    if (!currentPackage?.features) return defaultFeatures;

    const raw = currentPackage.features;
    const featureDays = raw.feature_days || {};
    const featureModes = raw.feature_expiry_mode || {};
    const isFreePkg = Number(currentPackage.price) <= 0;
    const nowMs = Date.now();

    let startMs = null;
    if (isFreePkg) {
      // For free packages, anchor to the earliest valid start date (never before the package itself was created)
      const pkgCreatedMs = currentPackage.created_at ? new Date(currentPackage.created_at).getTime() : NaN;
      const clampToPkgCreated = (ms) => (!isNaN(pkgCreatedMs) ? Math.max(ms, pkgCreatedMs) : ms);

      const candidates = [];
      if (subscription?.package_id === currentPackage.id && subscription?.started_at) {
        candidates.push(subscription.started_at);
      }
      if (packageFirstStarted[currentPackage.id]) {
        candidates.push(packageFirstStarted[currentPackage.id]);
      }
      // Only consider user.created_at if the user signed up on/after this package was created (or has no subscription history yet)
      if (user?.created_at && (currentPackage.is_default || !subscription)) {
        const userCreatedMs = new Date(user.created_at).getTime();
        if (!isNaN(userCreatedMs) && (isNaN(pkgCreatedMs) || userCreatedMs >= pkgCreatedMs || candidates.length === 0)) {
          candidates.push(user.created_at);
        }
      }
      const validMs = candidates
        .map(ts => new Date(ts).getTime())
        .filter(ms => !isNaN(ms))
        .map(clampToPkgCreated);
      startMs = validMs.length > 0 ? Math.min(...validMs) : null;
    } else {
      const startRef = subscription?.started_at || user?.created_at || null;
      const ms = startRef ? new Date(startRef).getTime() : NaN;
      startMs = !isNaN(ms) ? ms : null;
    }

    const isFeatureActive = (key, rawEnabled) => {
      if (!rawEnabled) return false;
      const limitDays = Number(featureDays[key]) || 0;
      const mode = featureModes[key] || (limitDays > 0 ? 'days' : 'package');
      if (mode === 'never' || mode === 'package') return true;
      if (mode === 'days' && limitDays > 0 && startMs && !isNaN(startMs)) {
        const expireMs = startMs + limitDays * 24 * 60 * 60 * 1000;
        if (nowMs > expireMs) return false;
      }
      return true;
    };

    const rawSlip = raw.slip_reader !== undefined ? Boolean(raw.slip_reader) : Boolean(raw.voice);
    const rawAiChat = raw.ai_chat !== undefined ? Boolean(raw.ai_chat) : Boolean(raw.voice);
    const rawDebtManager = raw.debt_manager !== undefined ? Boolean(raw.debt_manager) : Boolean(raw.wallet_edit);
    const rawLineBot = raw.line_bot !== undefined ? Boolean(raw.line_bot) : Boolean(rawSlip);
    const walletEditActive = isFeatureActive('wallet_edit', Boolean(raw.wallet_edit));

    return {
      ...defaultFeatures,
      ...raw,
      voice: isFeatureActive('voice', Boolean(raw.voice)),
      slip_reader: isFeatureActive('slip_reader', rawSlip),
      ai_chat: isFeatureActive('ai_chat', rawAiChat),
      debt_manager: isFeatureActive('debt_manager', rawDebtManager),
      line_bot: isFeatureActive('line_bot', rawLineBot),
      max_wallets: walletEditActive ? (Number(raw.max_wallets) || 999) : 1,
      wallet_edit: walletEditActive,
      csv_export: isFeatureActive('csv_export', Boolean(raw.csv_export)),
      transfer: isFeatureActive('transfer', Boolean(raw.transfer)),
    };
  }, [currentPackage, subscription, packageFirstStarted, user]);

  const isPremium = useMemo(() => {
    return currentPackage?.slug !== 'free' && currentPackage?.slug !== undefined;
  }, [currentPackage]);

  const subscribe = async (packageId) => {
    if (!user) return { success: false, message: 'กรุณาเข้าสู่ระบบ' };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/switch-package', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`
        },
        body: JSON.stringify({ packageId })
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        return { success: false, message: result.error || 'เปลี่ยนแพ็คเกจไม่สำเร็จ' };
      }

      const data = result.subscription;
      setSubscription(data);
      if (data?.started_at) {
        setPackageFirstStarted(prev => {
          const existing = prev[packageId];
          if (existing && new Date(existing).getTime() <= new Date(data.started_at).getTime()) return prev;
          return { ...prev, [packageId]: data.started_at };
        });
      }
      return { success: true, subscription: data };
    } catch (e) {
      return { success: false, message: e.message };
    }
  };

  const adminAssignPackage = async (targetUserId, packageId, durationDays) => {
    try {
      // Cancel existing active subscription for target user
      await supabase
        .from('user_subscriptions')
        .update({ status: 'cancelled' })
        .eq('user_id', targetUserId)
        .eq('status', 'active');

      const pkg = packages.find(p => p.id === packageId);
      if (!pkg) return { success: false, message: 'ไม่พบแพ็คเกจ' };

      const now = new Date();
      const overrideDays = durationDays !== undefined && durationDays !== ''
        ? (parseInt(durationDays, 10) || 0)
        : null;
      const expiresAt = computePackageExpiryIso(now, pkg, overrideDays);

      const { error } = await supabase
        .from('user_subscriptions')
        .insert({
          user_id: targetUserId,
          package_id: packageId,
          status: 'active',
          started_at: now.toISOString(),
          expires_at: expiresAt,
          payment_amount: 0,
          payment_method: 'admin_assigned'
        });

      if (error) return { success: false, message: error.message };
      if (targetUserId === user?.id) {
        await fetchSubscription({ silent: true });
      }
      return { success: true };
    } catch (e) {
      return { success: false, message: e.message };
    }
  };

  return (
    <PackageContext.Provider value={{
      packages,
      userVisiblePackages,
      subscription,
      currentPackage,
      features,
      isPremium,
      loading,
      subscribe,
      adminAssignPackage,
      fetchPackages,
      fetchSubscription
    }}>
      {children}
    </PackageContext.Provider>
  );
};

export const usePackage = () => useContext(PackageContext);

export default PackageContext;
