import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ success: false, error: 'Missing Supabase server configuration' });
  }

  if (!openRouterKey) {
    return res.status(200).json({ success: false, configured: false, error: 'ยังไม่ได้ตั้งค่า OPENROUTER_API_KEY' });
  }

  // Verify caller is Admin
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const { data: callerAuth, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !callerAuth?.user) {
    return res.status(401).json({ success: false, error: 'Invalid session' });
  }

  const { data: callerProfile } = await supabaseAdmin
    .from('users')
    .select('role')
    .eq('id', callerAuth.user.id)
    .maybeSingle();

  if (callerProfile?.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Admin access required' });
  }

  try {
    const headers = { Authorization: `Bearer ${openRouterKey}` };
    const [keyResp, creditsResp] = await Promise.all([
      fetch('https://openrouter.ai/api/v1/key', { headers }),
      fetch('https://openrouter.ai/api/v1/credits', { headers })
    ]);

    const keyJson = await keyResp.json().catch(() => ({}));
    const creditsJson = await creditsResp.json().catch(() => ({}));

    if (!keyResp.ok && !creditsResp.ok) {
      return res.status(200).json({
        success: false,
        configured: true,
        error: keyJson.error?.message || creditsJson.error?.message || `OpenRouter API error (HTTP ${keyResp.status})`
      });
    }

    const keyData = keyJson.data || {};
    const creditsData = creditsJson.data || {};
    const totalCredits = Number(creditsData.total_credits) || 0;
    const totalAccountUsage = Number(creditsData.total_usage) || 0;

    return res.status(200).json({
      success: true,
      configured: true,
      key: {
        usage: Number(keyData.usage) || 0,
        usageDaily: Number(keyData.usage_daily) || 0,
        usageWeekly: Number(keyData.usage_weekly) || 0,
        usageMonthly: Number(keyData.usage_monthly) || 0,
        limit: keyData.limit ?? null,
        limitRemaining: keyData.limit_remaining ?? null,
        isFreeTier: Boolean(keyData.is_free_tier)
      },
      credits: {
        totalCredits,
        totalUsage: totalAccountUsage,
        remaining: Math.max(0, totalCredits - totalAccountUsage)
      }
    });
  } catch (error) {
    return res.status(502).json({ success: false, error: error.message });
  }
}
