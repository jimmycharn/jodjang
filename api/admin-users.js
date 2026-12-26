import { createClient } from '@supabase/supabase-js';

const SUPERADMIN_EMAIL = 'yuttasakk@gmail.com';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY' });
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  const { action, targetUserId, blocked, role } = req.body || {};
  if (!action || !targetUserId) {
    return res.status(400).json({ success: false, error: 'ข้อมูลไม่ครบถ้วน' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  // 1. Verify caller JWT and confirm caller is an Admin
  const { data: callerAuth, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !callerAuth?.user) {
    return res.status(401).json({ success: false, error: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }

  const { data: callerProfile } = await supabaseAdmin
    .from('users')
    .select('id, role, email')
    .eq('id', callerAuth.user.id)
    .maybeSingle();

  if (!callerProfile || callerProfile.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'เฉพาะ Admin เท่านั้นที่ทำรายการนี้ได้' });
  }

  const isCallerSuperAdmin = (callerProfile.email || callerAuth.user.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL;

  if (targetUserId === callerProfile.id) {
    return res.status(400).json({ success: false, error: 'ไม่สามารถแก้ไขสิทธิ์ บล็อก หรือลบบัญชีตัวเองได้' });
  }

  // 2. Fetch target user & enforce strict protection for SuperAdmin
  const { data: targetUser } = await supabaseAdmin
    .from('users')
    .select('id, role, email')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!targetUser) {
    return res.status(404).json({ success: false, error: 'ไม่พบผู้ใช้ที่ระบุ' });
  }

  const isTargetSuperAdmin = (targetUser.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL;
  if (isTargetSuperAdmin) {
    return res.status(403).json({ success: false, error: 'ไม่สามารถเปลี่ยนสิทธิ์ บล็อก หรือลบ SuperAdmin หลักได้' });
  }

  if (action !== 'set-role' && targetUser.role === 'admin') {
    return res.status(400).json({ success: false, error: 'ไม่สามารถบล็อกหรือลบบัญชี Admin ได้ (ต้องปลดสิทธิ์ Admin ก่อน)' });
  }

  try {
    if (action === 'set-role') {
      if (!isCallerSuperAdmin) {
        return res.status(403).json({ success: false, error: 'เฉพาะ SuperAdmin หลักเท่านั้นที่สามารถแต่งตั้งหรือปลด Admin ได้' });
      }
      const nextRole = role === 'admin' ? 'admin' : 'user';
      const { error: roleErr } = await supabaseAdmin
        .from('users')
        .update({ role: nextRole })
        .eq('id', targetUserId);

      if (roleErr) {
        return res.status(500).json({ success: false, error: roleErr.message });
      }
      return res.status(200).json({ success: true, role: nextRole });
    }
    if (action === 'toggle-block') {
      const nextBlocked = Boolean(blocked);
      const { error: updateErr } = await supabaseAdmin
        .from('users')
        .update({ is_blocked: nextBlocked })
        .eq('id', targetUserId);

      if (updateErr) {
        return res.status(500).json({ success: false, error: updateErr.message });
      }

      // Also ban/unban in Supabase Auth so existing tokens cannot keep hitting Supabase APIs
      const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        ban_duration: nextBlocked ? '876000h' : 'none'
      });
      if (banErr && !String(banErr.message || '').toLowerCase().includes('not found')) {
        console.warn('auth.admin.updateUserById ban warning:', banErr.message);
      }

      return res.status(200).json({ success: true, is_blocked: nextBlocked });
    }

    if (action === 'delete') {
      // Delete tables that reference public.users without ON DELETE CASCADE first
      await supabaseAdmin.from('user_subscriptions').delete().eq('user_id', targetUserId);

      // Delete from public.users (cascades transactions, categories, wallets, savings_goals, settings, recurring, payments)
      const { error: pubDelErr } = await supabaseAdmin
        .from('users')
        .delete()
        .eq('id', targetUserId);

      if (pubDelErr) {
        return res.status(500).json({ success: false, error: 'ลบข้อมูลผู้ใช้ไม่สำเร็จ: ' + pubDelErr.message });
      }

      // Also delete from Supabase auth.users (ignore if legacy user never migrated to auth.users)
      const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(targetUserId);
      if (authDelErr && !String(authDelErr.message || '').toLowerCase().includes('not found')) {
        console.warn('auth.admin.deleteUser warning:', authDelErr.message);
      }

      return res.status(200).json({ success: true, deleted: true });
    }

    return res.status(400).json({ success: false, error: 'Unknown action' });
  } catch (error) {
    console.error('Admin users API error:', error.message);
    return res.status(500).json({ success: false, error: error.message });
  }
}
