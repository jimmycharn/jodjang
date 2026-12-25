import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const sha256 = (value) =>
  crypto.createHash('sha256').update(value, 'utf8').digest('hex');

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Auth migrate environment is not configured. Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY' });
  }

  const { action, email, password } = req.body || {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ success: false, error: 'กรุณากรอกอีเมล' });
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    let { data: legacyUser, error: lookupError } = await supabaseAdmin
      .from('users')
      .select('id, username, email, name, password_hash')
      .ilike('username', normalizedEmail)
      .limit(1)
      .maybeSingle();

    if (!legacyUser && !lookupError) {
      const byEmail = await supabaseAdmin
        .from('users')
        .select('id, username, email, name, password_hash')
        .ilike('email', normalizedEmail)
        .limit(1)
        .maybeSingle();
      legacyUser = byEmail.data;
      lookupError = byEmail.error;
    }

    // Signup guard: check if email already exists in legacy public.users
    if (action === 'check-email') {
      if (lookupError) {
        return res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบอีเมลได้' });
      }
      return res.status(200).json({ success: true, exists: Boolean(legacyUser) });
    }

    if (!password || typeof password !== 'string') {
      return res.status(400).json({ success: false, error: 'กรุณากรอกอีเมลและรหัสผ่าน' });
    }

    if (lookupError || !legacyUser || !legacyUser.password_hash || legacyUser.password_hash === '[migrated]') {
      return res.status(401).json({ success: false, error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
    }

    const inputHash = sha256(password);
    const isPasswordValid =
      legacyUser.password_hash === inputHash || legacyUser.password_hash === password;

    if (!isPasswordValid) {
      return res.status(401).json({ success: false, error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
    }

    // Create matching user in Supabase Auth with the EXACT SAME UUID so all foreign keys remain intact
    const authEmail = (legacyUser.email || legacyUser.username || normalizedEmail).trim().toLowerCase();
    const { error: createError } = await supabaseAdmin.auth.admin.createUser({
      id: legacyUser.id,
      email: authEmail,
      password,
      email_confirm: true,
      user_metadata: { name: legacyUser.name || '' }
    });

    if (createError) {
      const msg = (createError.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        // Already exists in auth.users — password was wrong for auth.users
        return res.status(401).json({ success: false, error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
      }
      console.error('Auth migration createUser failed:', createError.message);
      return res.status(502).json({ success: false, error: 'ไม่สามารถย้ายบัญชีได้: ' + createError.message });
    }

    // Clear legacy password hash after successful migration
    await supabaseAdmin
      .from('users')
      .update({ password_hash: '[migrated]' })
      .eq('id', legacyUser.id);

    return res.status(200).json({ success: true, migrated: true });
  } catch (error) {
    console.error('Auth migrate unexpected error:', error.message);
    return res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการย้ายบัญชี' });
  }
}
