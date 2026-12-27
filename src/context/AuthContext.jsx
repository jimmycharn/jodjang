import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext();

const sanitizeProfile = (row) => {
  if (!row) return null;
  const { password_hash, ...safe } = row;
  return safe;
};

const seedDefaultUserData = async (userId) => {
  // Check existing wallets & categories so we only seed what is missing (idempotent)
  const [walCheck, catCheck] = await Promise.all([
    supabase.from('wallets').select('id').eq('user_id', userId).limit(1),
    supabase.from('categories').select('id').eq('user_id', userId).limit(1)
  ]);

  const tasks = [];

  if (!catCheck.error && (!catCheck.data || catCheck.data.length === 0)) {
    const defaultCategories = [
      { id: `c1_${userId}`, name: 'อาหาร', type: 'expense', budget: 6000, color: '#FF6B6B', user_id: userId },
      { id: `c2_${userId}`, name: 'เดินทาง', type: 'expense', budget: 3000, color: '#4ECDC4', user_id: userId },
      { id: `c3_${userId}`, name: 'ช้อปปิ้ง', type: 'expense', budget: 2000, color: '#FFE66D', user_id: userId },
      { id: `c4_${userId}`, name: 'อื่นๆ', type: 'expense', budget: 1000, color: '#A0AEC0', user_id: userId },
      { id: `c5_${userId}`, name: 'เงินเดือน', type: 'income', budget: 0, color: '#95D5B2', user_id: userId }
    ];
    tasks.push(supabase.from('categories').upsert(defaultCategories, { onConflict: 'id', ignoreDuplicates: true }));
  }

  if (!walCheck.error && (!walCheck.data || walCheck.data.length === 0)) {
    const defaultWallets = [
      { id: `w1_${userId}`, name: 'เงินสด', type: 'cash', initial_balance: 0, color: '#4A5568', user_id: userId }
    ];
    tasks.push(supabase.from('wallets').upsert(defaultWallets, { onConflict: 'id', ignoreDuplicates: true }));
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('recovery') === '1' || window.location.hash.includes('type=recovery');
  });
  const loadedUserIdRef = useRef(null);
  const inFlightProfileRef = useRef(null);
  const explicitLogoutRef = useRef(false);

  const loadOrCreateProfile = useCallback(async (authUser) => {
    if (!authUser) {
      loadedUserIdRef.current = null;
      setUser(null);
      return null;
    }

    // Deduplicate concurrent calls (e.g. getSession + onAuthStateChange firing together)
    if (inFlightProfileRef.current?.id === authUser.id) {
      return inFlightProfileRef.current.promise;
    }

    const promise = (async () => {
      let profile = null;
      let error = null;

      // Retry once if transient network/token error occurs when resuming app
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await supabase
          .from('users')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();
        profile = res.data;
        error = res.error;
        if (!error) break;
        await new Promise(r => setTimeout(r, 400));
      }

      if (profile && !error) {
        const safeProfile = sanitizeProfile(profile);
        // Ensure existing/newly-confirmed users always have at least the default wallet & categories
        if (!safeProfile.is_blocked) {
          await seedDefaultUserData(authUser.id);
        }
        loadedUserIdRef.current = safeProfile.id;
        setUser(safeProfile);
        return safeProfile;
      }

      const email = (authUser.email || '').trim().toLowerCase();
      const name = authUser.user_metadata?.name || email.split('@')[0] || 'ผู้ใช้';

      // Only create a new profile row when DB explicitly returned 0 rows with NO error
      if (!error && !profile) {
        const { data: created, error: insertError } = await supabase
          .from('users')
          .insert({
            id: authUser.id,
            username: email,
            email,
            name,
            password_hash: '[supabase-auth]',
            role: 'user'
          })
          .select('*')
          .single();

        if (created && !insertError) {
          const safeCreated = sanitizeProfile(created);
          await seedDefaultUserData(authUser.id);
          loadedUserIdRef.current = safeCreated.id;
          setUser(safeCreated);
          return safeCreated;
        }

        if (insertError) {
          console.error('Create user profile error:', insertError.message);
        }
      } else if (error) {
        console.error('Fetch user profile error:', error.message);
      }

      // Temporary fallback (do NOT lock loadedUserIdRef so next auth event retries loading the real profile & role)
      const fallback = { id: authUser.id, username: email, email, name, role: 'user' };
      setUser(prev => (prev?.id === authUser.id ? prev : fallback));
      return fallback;
    })();

    inFlightProfileRef.current = { id: authUser.id, promise };
    try {
      return await promise;
    } finally {
      if (inFlightProfileRef.current?.promise === promise) {
        inFlightProfileRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    // Remove legacy insecure localStorage auth cache if present
    localStorage.removeItem('money_tracker_user');

    const initSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (mounted) {
          if (session?.user) {
            await loadOrCreateProfile(session.user);
          } else {
            setUser(null);
          }
        }
      } catch (error) {
        console.error('Init auth session error:', error);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    initSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        if (session?.user && loadedUserIdRef.current !== session.user.id) {
          loadOrCreateProfile(session.user);
        }
        return;
      }
      if (event === 'SIGNED_OUT') {
        if (explicitLogoutRef.current) {
          explicitLogoutRef.current = false;
          loadedUserIdRef.current = null;
          setUser(null);
          setIsPasswordRecovery(false);
          return;
        }
        // If offline on mobile wake-up, don't force logout immediately; wait for network to reconnect
        if (typeof navigator !== 'undefined' && navigator.onLine === false && loadedUserIdRef.current) {
          return;
        }
        // Double-check session after a brief settle delay to avoid transient wake-up / multi-tab race false logouts
        setTimeout(async () => {
          if (!mounted || explicitLogoutRef.current) return;
          try {
            const { data: { session: latestSession } } = await supabase.auth.getSession();
            if (!mounted) return;
            if (latestSession?.user) {
              if (loadedUserIdRef.current !== latestSession.user.id) {
                loadOrCreateProfile(latestSession.user);
              }
              return;
            }
          } catch {
            // If network check itself failed transiently while user was loaded, keep session until online check
            if (typeof navigator !== 'undefined' && navigator.onLine === false && loadedUserIdRef.current) {
              return;
            }
          }
          loadedUserIdRef.current = null;
          setUser(null);
          setIsPasswordRecovery(false);
        }, 600);
        return;
      }
      if (!session?.user) {
        // Don't wipe an already-loaded user on transient null INITIAL_SESSION
        if (!loadedUserIdRef.current) {
          setUser(null);
        }
        return;
      }
      // Ignore TOKEN_REFRESHED or redundant SIGNED_IN on tab focus when same user is already loaded
      if (loadedUserIdRef.current === session.user.id) {
        return;
      }
      loadOrCreateProfile(session.user);
    });

    // Proactively refresh & verify session when returning to app from sleep or regaining internet
    let resumeTimer = null;
    const handleResumeSession = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(async () => {
        if (!mounted || explicitLogoutRef.current) return;
        try {
          supabase.auth.startAutoRefresh?.();
          const { data: { session } } = await supabase.auth.getSession();
          if (mounted && session?.user && loadedUserIdRef.current !== session.user.id) {
            await loadOrCreateProfile(session.user);
          }
        } catch {
          // ignore transient wake-up network errors
        }
      }, 350);
    };

    document.addEventListener('visibilitychange', handleResumeSession);
    window.addEventListener('online', handleResumeSession);

    return () => {
      mounted = false;
      if (resumeTimer) clearTimeout(resumeTimer);
      document.removeEventListener('visibilitychange', handleResumeSession);
      window.removeEventListener('online', handleResumeSession);
      subscription.unsubscribe();
    };
  }, [loadOrCreateProfile]);

  const login = async (email, password) => {
    try {
      const normalizedEmail = email.trim().toLowerCase();

      // 1. Try Supabase Auth directly
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password
      });

      if (!error && data?.user) {
        const profile = await loadOrCreateProfile(data.user);
        return { success: true, user: profile };
      }

      // 2. If user hasn't been migrated from legacy public.users yet, attempt seamless auto-migration
      if (error && (error.message?.toLowerCase().includes('invalid login credentials') || error.status === 400)) {
        try {
          const migrateResp = await fetch('/api/auth-migrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: normalizedEmail, password })
          });
          const migrateData = await migrateResp.json().catch(() => ({}));

          if (migrateResp.ok && migrateData.success) {
            const retry = await supabase.auth.signInWithPassword({
              email: normalizedEmail,
              password
            });
            if (!retry.error && retry.data?.user) {
              const profile = await loadOrCreateProfile(retry.data.user);
              return { success: true, user: profile };
            }
          }
        } catch (migrateErr) {
          console.warn('Auto-migration attempt failed:', migrateErr.message);
        }
      }

      if (error?.message?.toLowerCase().includes('email not confirmed')) {
        return { success: false, message: 'กรุณายืนยันอีเมลในกล่องจดหมายก่อนเข้าสู่ระบบ' };
      }

      return { success: false, message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const signup = async (email, password, name) => {
    try {
      const normalizedEmail = email.trim().toLowerCase();
      if (password.length < 6) {
        return { success: false, message: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' };
      }

      // Guard against legacy users accidentally signing up again with an existing email
      try {
        const checkResp = await fetch('/api/auth-migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check-email', email: normalizedEmail })
        });
        const checkData = await checkResp.json().catch(() => ({}));
        if (checkResp.ok && checkData.exists) {
          return {
            success: false,
            message: 'อีเมลนี้มีบัญชีอยู่แล้ว กรุณากด "เข้าสู่ระบบ" ด้วยรหัสผ่านเดิม'
          };
        }
      } catch (checkErr) {
        console.warn('Pre-signup email check failed:', checkErr.message);
      }

      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { name: name.trim() }
        }
      });

      if (error) {
        if (error.message?.toLowerCase().includes('already registered')) {
          return { success: false, message: 'อีเมลนี้ถูกใช้ไปแล้ว' };
        }
        return { success: false, message: error.message };
      }

      // If email confirmation is disabled, session is immediately active
      if (data?.session && data?.user) {
        const profile = await loadOrCreateProfile(data.user);
        return { success: true, user: profile };
      }

      // If email confirmation is enabled in Supabase Auth settings
      return {
        success: true,
        needsEmailConfirmation: true,
        message: 'สมัครสมาชิกสำเร็จ กรุณาตรวจสอบอีเมลเพื่อยืนยันบัญชีก่อนเข้าสู่ระบบ'
      };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const updateProfileName = async (newName) => {
    if (!user) return { success: false, message: 'กรุณาเข้าสู่ระบบ' };
    const cleanName = String(newName || '').trim();
    if (!cleanName) return { success: false, message: 'กรุณากรอกชื่อที่ต้องการเปลี่ยน' };
    try {
      const { error: dbErr } = await supabase
        .from('users')
        .update({ name: cleanName })
        .eq('id', user.id);
      if (dbErr) return { success: false, message: dbErr.message };

      await supabase.auth.updateUser({ data: { name: cleanName } }).catch(() => {});
      setUser(prev => (prev ? { ...prev, name: cleanName } : prev));
      return { success: true };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const changePassword = async (currentPassword, newPassword, { skipCurrentCheck = false } = {}) => {
    if (!newPassword || newPassword.length < 6) {
      return { success: false, message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' };
    }
    try {
      if (!skipCurrentCheck) {
        const userEmail = (user?.email || '').trim().toLowerCase();
        if (!currentPassword) {
          return { success: false, message: 'กรุณากรอกรหัสผ่านปัจจุบัน' };
        }
        const { error: verifyErr } = await supabase.auth.signInWithPassword({
          email: userEmail,
          password: currentPassword
        });
        if (verifyErr) {
          return { success: false, message: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' };
        }
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        return { success: false, message: error.message };
      }
      return { success: true };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const sendPasswordResetEmail = async (targetEmail) => {
    const normalizedEmail = String(targetEmail || user?.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      return { success: false, message: 'กรุณากรอกอีเมล' };
    }
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/?recovery=1`
      });
      if (error) {
        return { success: false, message: error.message };
      }
      return {
        success: true,
        message: `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${normalizedEmail} แล้ว กรุณาตรวจสอบกล่องจดหมาย (หรือโฟลเดอร์สแปม)`
      };
    } catch (error) {
      return { success: false, message: error.message };
    }
  };

  const clearPasswordRecovery = () => {
    setIsPasswordRecovery(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('recovery');
      url.searchParams.delete('code');
      const cleanUrl = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '');
      window.history.replaceState(null, '', cleanUrl);
    }
  };

  const logout = async () => {
    explicitLogoutRef.current = true;
    localStorage.removeItem('money_tracker_user');
    loadedUserIdRef.current = null;
    setIsPasswordRecovery(false);
    await supabase.auth.signOut();
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      login,
      signup,
      logout,
      isAdmin,
      isPasswordRecovery,
      clearPasswordRecovery,
      updateProfileName,
      changePassword,
      sendPasswordResetEmail
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

export default AuthContext;
