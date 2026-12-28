const DAILY_LIMIT_FREE = 30;
const DAILY_LIMIT_PAID = 200;

/**
 * Verifies Supabase JWT, block status, active package feature entitlement (including per-feature expiry),
 * and daily AI usage quota on the server side.
 *
 * @param {object} req
 * @param {import('@supabase/supabase-js').SupabaseClient | null} supabaseAdmin
 * @param {'voice' | 'slip_reader'} requiredFeature
 */
export async function verifyAiAccess(req, supabaseAdmin, requiredFeature) {
  if (!supabaseAdmin) {
    return { ok: false, status: 500, error: 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Supabase Service Role' };
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน AI' };
  }

  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { ok: false, status: 401, error: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่' };
  }

  const userId = authData.user.id;
  const { data: profile } = await supabaseAdmin
    .from('users')
    .select('id, role, created_at, is_blocked')
    .eq('id', userId)
    .maybeSingle();

  if (profile?.is_blocked) {
    return { ok: false, status: 403, error: 'บัญชีของคุณถูกระงับการใช้งาน' };
  }

  const isAdmin = profile?.role === 'admin';
  if (isAdmin) {
    return { ok: true, userId, isAdmin: true, packagePrice: 999 };
  }

  // Resolve effective package (active non-expired subscription or default package)
  const [subRes, pkgsRes] = await Promise.all([
    supabaseAdmin
      .from('user_subscriptions')
      .select('*, packages(*)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('packages')
      .select('*')
      .eq('is_active', true)
  ]);

  const nowMs = Date.now();
  const allPkgs = pkgsRes.data || [];
  let activeSub = subRes.data || null;
  let fallbackPkgFromExpired = null;

  if (activeSub?.expires_at && new Date(activeSub.expires_at).getTime() < nowMs) {
    await supabaseAdmin
      .from('user_subscriptions')
      .update({ status: 'expired' })
      .eq('id', activeSub.id);

    const fbId = activeSub.packages?.features?.fallback_package_id;
    if (fbId && fbId !== activeSub.package_id) {
      const fbPkg = allPkgs.find(p => p.id === fbId);
      if (fbPkg) {
        fallbackPkgFromExpired = fbPkg;
        const nowDate = new Date(nowMs);
        await supabaseAdmin.from('user_subscriptions').insert({
          user_id: userId,
          package_id: fbPkg.id,
          status: 'active',
          started_at: nowDate.toISOString(),
          expires_at: computePackageExpiryIso(nowDate, fbPkg),
          payment_amount: 0,
          payment_method: 'auto_fallback'
        });
      }
    }
    activeSub = null;
  }

  const defaultPkg = allPkgs.find(p => p.is_default) || allPkgs.find(p => p.slug === 'free') || null;
  const currentPkg = activeSub?.packages || fallbackPkgFromExpired || defaultPkg;

  if (!currentPkg || !currentPkg.features) {
    return { ok: false, status: 403, error: 'แพ็คเกจปัจจุบันของคุณไม่รองรับฟีเจอร์ AI นี้' };
  }

  const raw = currentPkg.features;
  const featureDays = raw.feature_days || {};
  const featureModes = raw.feature_expiry_mode || {};
  const isFreePkg = Number(currentPkg.price) <= 0;

  // Determine raw feature enabled flag
  const rawEnabled = requiredFeature === 'slip_reader'
    ? (raw.slip_reader !== undefined ? Boolean(raw.slip_reader) : Boolean(raw.voice))
    : requiredFeature === 'ai_chat'
    ? (raw.ai_chat !== undefined ? Boolean(raw.ai_chat) : Boolean(raw.voice))
    : Boolean(raw[requiredFeature]);

  if (!rawEnabled) {
    return { ok: false, status: 403, error: 'แพ็คเกจปัจจุบันของคุณไม่รองรับฟีเจอร์ AI นี้ กรุณาอัปเกรดแพ็คเกจ' };
  }

  // Check per-feature expiry if mode is 'days'
  const limitDays = Number(featureDays[requiredFeature]) || 0;
  const featMode = featureModes[requiredFeature] || (limitDays > 0 ? 'days' : 'package');
  if (featMode === 'days' && limitDays > 0) {
    let startMs = null;
    if (isFreePkg) {
      const pkgCreatedMs = currentPkg.created_at ? new Date(currentPkg.created_at).getTime() : NaN;
      const clampToPkgCreated = (ms) => (!isNaN(pkgCreatedMs) ? Math.max(ms, pkgCreatedMs) : ms);

      const { data: pastSubs } = await supabaseAdmin
        .from('user_subscriptions')
        .select('started_at, created_at')
        .eq('user_id', userId)
        .eq('package_id', currentPkg.id);

      const candidates = [];
      for (const row of (pastSubs || [])) {
        if (row.started_at) candidates.push(row.started_at);
        else if (row.created_at) candidates.push(row.created_at);
      }
      if (profile?.created_at && (currentPkg.is_default || !activeSub)) {
        const userCreatedMs = new Date(profile.created_at).getTime();
        if (!isNaN(userCreatedMs) && (isNaN(pkgCreatedMs) || userCreatedMs >= pkgCreatedMs || candidates.length === 0)) {
          candidates.push(profile.created_at);
        }
      }
      const validMs = candidates
        .map(ts => new Date(ts).getTime())
        .filter(ms => !isNaN(ms))
        .map(clampToPkgCreated);
      startMs = validMs.length > 0 ? Math.min(...validMs) : null;
    } else {
      const ref = activeSub?.started_at || profile?.created_at || null;
      const ms = ref ? new Date(ref).getTime() : NaN;
      startMs = !isNaN(ms) ? ms : null;
    }

    if (startMs && nowMs > startMs + limitDays * 24 * 60 * 60 * 1000) {
      return { ok: false, status: 403, error: 'สิทธิ์ใช้งานฟีเจอร์ AI ของแพ็คเกจนี้หมดอายุแล้ว กรุณาอัปเกรดแพ็คเกจ' };
    }
  }

  // Enforce daily AI usage quota (using ai_logs)
  const dailyLimit = isFreePkg ? DAILY_LIMIT_FREE : DAILY_LIMIT_PAID;
  try {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const { count } = await supabaseAdmin
      .from('ai_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', startOfDay.toISOString());

    if (typeof count === 'number' && count >= dailyLimit) {
      return {
        ok: false,
        status: 429,
        error: `คุณใช้งาน AI ครบโควต้าประจำวันแล้ว (${dailyLimit} ครั้ง/วัน) กรุณาลองใหม่พรุ่งนี้`
      };
    }
  } catch {
    // Ignore if ai_logs table does not exist yet
  }

  return { ok: true, userId, isAdmin: false, packagePrice: Number(currentPkg.price) || 0 };
}

export function computePackageExpiryIso(baseDate, pkg) {
  const base = baseDate instanceof Date ? baseDate : new Date(baseDate || Date.now());
  const cycle = pkg?.features?.billing_cycle || 'days';
  if (cycle === 'monthly') {
    const targetMonth = base.getUTCMonth() + 1;
    const maxDay = new Date(Date.UTC(base.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
    return new Date(Date.UTC(
      base.getUTCFullYear(),
      targetMonth,
      Math.min(base.getUTCDate(), maxDay),
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds()
    )).toISOString();
  }
  if (cycle === 'yearly') {
    const targetYear = base.getUTCFullYear() + 1;
    const maxDay = new Date(Date.UTC(targetYear, base.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(
      targetYear,
      base.getUTCMonth(),
      Math.min(base.getUTCDate(), maxDay),
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds()
    )).toISOString();
  }
  const days = Number(pkg?.duration_days) || 0;
  return days > 0 ? new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString() : null;
}
