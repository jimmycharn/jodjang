import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Supabase Service Role' });
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
  }

  const { packageId } = req.body || {};
  if (!packageId) {
    return res.status(400).json({ success: false, error: 'กรุณาระบุแพ็คเกจที่ต้องการเปลี่ยน' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  // 1. Verify caller JWT
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return res.status(401).json({ success: false, error: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
  const userId = authData.user.id;

  // 2. Check user profile & block status
  const { data: profile } = await supabaseAdmin
    .from('users')
    .select('id, created_at, is_blocked')
    .eq('id', userId)
    .maybeSingle();

  if (profile?.is_blocked) {
    return res.status(403).json({ success: false, error: 'บัญชีของคุณถูกระงับการใช้งาน' });
  }

  // 3. Fetch authoritative package from DB & ensure it is a visible, active FREE package
  const { data: pkg, error: pkgErr } = await supabaseAdmin
    .from('packages')
    .select('*')
    .eq('id', packageId)
    .maybeSingle();

  if (pkgErr || !pkg || !pkg.is_active) {
    return res.status(404).json({ success: false, error: 'ไม่พบแพ็คเกจที่เลือก' });
  }

  if (pkg.user_visible === false) {
    return res.status(403).json({ success: false, error: 'แพ็คเกจนี้ไม่เปิดให้สมาชิกเลือกเอง' });
  }

  if (Number(pkg.price) > 0) {
    return res.status(403).json({ success: false, error: 'แพ็คเกจแบบเสียเงินต้องยืนยันผ่านการชำระเงินเท่านั้น' });
  }

  // 4. Compute earliest valid start date for this free package (prevent resetting trial days)
  const { data: pastSubs } = await supabaseAdmin
    .from('user_subscriptions')
    .select('started_at, created_at')
    .eq('user_id', userId)
    .eq('package_id', pkg.id);

  const now = new Date();
  const pkgCreatedMs = pkg.created_at ? new Date(pkg.created_at).getTime() : NaN;
  const clampToPkgCreated = (ms) => (!isNaN(pkgCreatedMs) ? Math.max(ms, pkgCreatedMs) : ms);

  const candidates = [];
  for (const row of (pastSubs || [])) {
    if (row.started_at) candidates.push(row.started_at);
    else if (row.created_at) candidates.push(row.created_at);
  }
  if (pkg.is_default && profile?.created_at) {
    const userCreatedMs = new Date(profile.created_at).getTime();
    if (!isNaN(userCreatedMs) && (isNaN(pkgCreatedMs) || userCreatedMs >= pkgCreatedMs)) {
      candidates.push(profile.created_at);
    }
  }

  const validMs = candidates
    .map(ts => new Date(ts).getTime())
    .filter(ms => !isNaN(ms))
    .map(clampToPkgCreated);

  const effectiveStart = validMs.length > 0 ? new Date(Math.min(...validMs)) : now;
  const durationDays = Number(pkg.duration_days) || 0;
  const expiresAt = durationDays > 0
    ? new Date(effectiveStart.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  if (expiresAt && new Date(expiresAt) < now) {
    return res.status(400).json({ success: false, error: 'สิทธิ์ใช้งานแพ็คเกจฟรีนี้ครบกำหนดระยะเวลาแล้ว' });
  }

  // 5. Cancel existing active subscription(s) and activate this free package
  await supabaseAdmin
    .from('user_subscriptions')
    .update({ status: 'cancelled' })
    .eq('user_id', userId)
    .eq('status', 'active');

  const { data: newSub, error: insertErr } = await supabaseAdmin
    .from('user_subscriptions')
    .insert({
      user_id: userId,
      package_id: pkg.id,
      status: 'active',
      started_at: effectiveStart.toISOString(),
      expires_at: expiresAt,
      payment_amount: 0,
      payment_method: 'free'
    })
    .select('*, packages(*)')
    .single();

  if (insertErr) {
    return res.status(500).json({ success: false, error: insertErr.message });
  }

  return res.status(200).json({ success: true, subscription: newSub });
}
