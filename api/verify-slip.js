import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { computePackageExpiryIso } from './_authPackage.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const slipOkUrl = process.env.SLIPOK_URL;
  const slipOkApiKey = process.env.SLIPOK_API_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Supabase Service Role' });
  }

  // Authenticate caller via Supabase JWT
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
  }

  const { base64Image, fileName, packageId, billingCycle, bankAccountId, promoCode } = req.body || {};
  if (!base64Image || !packageId) {
    return res.status(400).json({ success: false, error: 'กรุณาแนบรูปสลิปและเลือกแพ็คเกจ' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return res.status(401).json({ success: false, error: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
  const userId = authData.user.id;

  // Fetch authoritative package details from DB
  const { data: pkg, error: pkgErr } = await supabaseAdmin
    .from('packages')
    .select('*')
    .eq('id', packageId)
    .single();

  if (pkgErr || !pkg || !pkg.is_active) {
    return res.status(404).json({ success: false, error: 'ไม่พบแพ็คเกจที่เลือก' });
  }

  if (pkg.user_visible === false) {
    return res.status(403).json({ success: false, error: 'แพ็คเกจนี้ถูกปิดการแสดงผลโดยผู้ดูแลระบบแล้ว' });
  }

  const hasDualBilling = Boolean(pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0);
  const useYearlyOption = hasDualBilling && billingCycle === 'yearly';
  const effectivePkg = hasDualBilling
    ? {
        ...pkg,
        duration_days: useYearlyOption ? 365 : 30,
        features: {
          ...(pkg.features || {}),
          billing_cycle: useYearlyOption ? 'yearly' : 'monthly'
        }
      }
    : pkg;

  const basePrice = useYearlyOption ? Number(pkg.features.yearly_price) : (Number(pkg.price) || 0);
  let discountAmount = 0;
  let validatedPromo = null;

  if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
    const cleanCode = promoCode.trim().toUpperCase();
    const { data: promo } = await supabaseAdmin
      .from('promo_codes')
      .select('*')
      .ilike('code', cleanCode)
      .eq('is_active', true)
      .maybeSingle();

    if (promo) {
      const notExpired = !promo.expires_at || new Date(promo.expires_at).getTime() > Date.now();
      const underLimit = !promo.max_uses || Number(promo.used_count || 0) < Number(promo.max_uses);
      if (notExpired && underLimit) {
        validatedPromo = promo;
        if (promo.discount_type === 'percent') {
          discountAmount = Math.round((basePrice * Math.min(100, Math.max(0, Number(promo.discount_value || 0)))) / 100);
        } else {
          discountAmount = Math.min(basePrice, Math.max(0, Number(promo.discount_value || 0)));
        }
      }
    }
  }

  const expectedAmount = Math.max(0, basePrice - discountAmount);
  const requestId = 'pay_' + crypto.randomBytes(6).toString('hex');

  const createPendingRequest = async (reason, slipData = null) => {
    await supabaseAdmin.from('payment_requests').insert({
      id: requestId,
      user_id: userId,
      package_id: pkg.id,
      bank_account_id: bankAccountId || null,
      amount: expectedAmount,
      promo_code: validatedPromo?.code || null,
      discount_amount: discountAmount,
      slip_data: slipData,
      status: 'pending',
      rejection_reason: reason || null
    });

    return res.status(200).json({
      success: true,
      approved: false,
      pending: true,
      requestId,
      message: 'ไม่สามารถตรวจสอบสลิปอัตโนมัติได้ ส่งคำขอให้ Admin ตรวจสอบแล้ว'
    });
  };

  // If SlipOK credentials are not configured yet, fall back cleanly to manual admin review
  if (!slipOkUrl || !slipOkApiKey) {
    console.warn('SLIPOK_URL or SLIPOK_API_KEY not configured; falling back to pending manual review');
    return createPendingRequest('SLIPOK_NOT_CONFIGURED');
  }

  try {
    // Convert base64 data URL to Blob for SlipOK multipart/form-data upload
    const base64Data = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;
    const mimeType = base64Image.includes('data:')
      ? (base64Image.split(';')[0].split(':')[1] || 'image/jpeg')
      : 'image/jpeg';
    const buffer = Buffer.from(base64Data, 'base64');
    const blob = new Blob([buffer], { type: mimeType });

    const formData = new FormData();
    formData.append('files', blob, fileName || 'slip.jpg');
    if (expectedAmount > 0) {
      formData.append('amount', String(expectedAmount));
    }
    formData.append('log', 'true');

    const slipResponse = await fetch(slipOkUrl, {
      method: 'POST',
      headers: {
        'x-authorization': slipOkApiKey
      },
      body: formData
    });

    const slipResult = await slipResponse.json().catch(() => ({}));

    // Handle SlipOK failure -> fallback to pending admin review (unless clear duplicate/invalid)
    if (!slipResponse.ok || !slipResult.success || !slipResult.data) {
      const code = slipResult?.code;
      const errMsg = slipResult?.message || `SlipOK HTTP ${slipResponse.status}`;
      // SlipOK code 1012 = duplicate slip in SlipOK log
      if (code === 1012 || String(errMsg).toLowerCase().includes('duplicate')) {
        return res.status(409).json({ success: false, error: 'สลิปนี้ถูกใช้งานไปแล้ว' });
      }
      console.warn('SlipOK verification unsuccessful, creating pending request:', errMsg);
      return createPendingRequest(errMsg, slipResult);
    }

    const slipData = slipResult.data;
    const verifiedAmount = parseFloat(slipData.amount);
    const transRef = slipData.transRef ? String(slipData.transRef) : null;

    // 1. Check duplicate trans_ref in our own used_slips table
    if (transRef) {
      const { data: existingSlip } = await supabaseAdmin
        .from('used_slips')
        .select('trans_ref')
        .eq('trans_ref', transRef)
        .maybeSingle();

      if (existingSlip) {
        return res.status(409).json({ success: false, error: 'สลิปนี้ถูกใช้งานไปแล้ว' });
      }
    }

    // 2. Verify transferred amount meets package price -> if mismatch, route to Admin manual review
    if (isNaN(verifiedAmount) || verifiedAmount < expectedAmount) {
      const reason = `ยอดโอนในสลิป (฿${isNaN(verifiedAmount) ? 0 : verifiedAmount.toLocaleString()}) น้อยกว่าราคาแพ็คเกจ (฿${expectedAmount.toLocaleString()})`;
      return createPendingRequest(reason, slipData);
    }

    // 2.2 Verify slip age is within 15 minutes of transfer -> if older, route to Admin manual review
    const SLIP_MAX_AGE_MS = 15 * 60 * 1000;
    let slipTimeMs = NaN;
    if (slipData.transTimestamp) {
      slipTimeMs = new Date(slipData.transTimestamp).getTime();
    } else if (slipData.transDate && slipData.transTime) {
      const d = String(slipData.transDate).replace(/\D/g, '');
      const t = String(slipData.transTime).trim();
      if (d.length === 8 && /^\d{2}:\d{2}/.test(t)) {
        const timeFull = t.length === 5 ? `${t}:00` : t.slice(0, 8);
        slipTimeMs = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${timeFull}+07:00`).getTime();
      }
    }
    if (!isNaN(slipTimeMs) && (Date.now() - slipTimeMs) > SLIP_MAX_AGE_MS) {
      const ageMin = Math.floor((Date.now() - slipTimeMs) / 60000);
      return createPendingRequest(`สลิปโอนเกิน 15 นาทีแล้ว (${ageMin} นาทีที่ผ่านมา) รอ Admin ตรวจสอบ`, slipData);
    }

    // 2.5 Verify receiver matches one of SuperAdmin's active bank/PromptPay accounts
    const { data: adminBanks } = await supabaseAdmin
      .from('admin_bank_accounts')
      .select('id, bank_name, account_name, account_no, account_type')
      .eq('is_active', true);

    if (adminBanks && adminBanks.length > 0) {
      const receiver = slipData.receiver || {};
      const slipCandidates = [
        receiver.account?.value,
        receiver.proxy?.value
      ].filter(Boolean).map(v => String(v).trim());

      const normalizeName = (s) =>
        String(s || '')
          .toLowerCase()
          .replace(/^(นาย|นางสาว|นาง|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '')
          .replace(/\s+/g, ' ')
          .trim();

      const slipNames = [receiver.displayName, receiver.name]
        .filter(Boolean)
        .map(normalizeName)
        .filter(Boolean);

      const matchesAdminBank = adminBanks.some(acc => {
        const adminDigits = String(acc.account_no || '').replace(/\D/g, '');
        // Check masked account/proxy digits (e.g., "xxx-x-x6789-0" or "xxx-xxx-5678")
        if (adminDigits.length >= 4 && slipCandidates.length > 0) {
          for (const raw of slipCandidates) {
            const cleaned = raw.replace(/[^0-9xX*]/g, '');
            const visibleDigits = cleaned.replace(/[^0-9]/g, '');
            if (visibleDigits.length >= 4 && adminDigits.includes(visibleDigits)) {
              return true;
            }
            if (cleaned.length === adminDigits.length && visibleDigits.length >= 3) {
              const pattern = new RegExp('^' + cleaned.replace(/[xX*]/g, '\\d') + '$');
              if (pattern.test(adminDigits)) return true;
            }
          }
        }
        // Fallback: check receiver name overlap if account digits were heavily masked
        const adminNameNorm = normalizeName(acc.account_name);
        if (adminNameNorm.length >= 3 && slipNames.length > 0) {
          const firstToken = adminNameNorm.split(' ')[0];
          if (firstToken.length >= 3 && slipNames.some(sn => sn.includes(firstToken))) {
            return true;
          }
        }
        return false;
      });

      if (!matchesAdminBank) {
        return createPendingRequest('บัญชีผู้รับเงินในสลิปไม่ตรงกับบัญชีรับเงินของระบบ รอ Admin ตรวจสอบ', slipData);
      }
    }

    const now = new Date();
    const cycle = effectivePkg?.features?.billing_cycle || 'days';
    const durationDays = Number(effectivePkg.duration_days) || 0;
    const hasExpiry = cycle === 'monthly' || cycle === 'yearly' || durationDays > 0;

    // Check if renewing the same active paid package early -> extend from existing expires_at
    const { data: currentActiveSub } = await supabaseAdmin
      .from('user_subscriptions')
      .select('id, package_id, expires_at')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let baseExpiryTime = now.getTime();
    if (
      hasExpiry &&
      currentActiveSub &&
      currentActiveSub.package_id === pkg.id &&
      currentActiveSub.expires_at
    ) {
      const existingExpMs = new Date(currentActiveSub.expires_at).getTime();
      if (!isNaN(existingExpMs) && existingExpMs > now.getTime()) {
        baseExpiryTime = existingExpMs;
      }
    }

    const expiresAtIso = hasExpiry ? computePackageExpiryIso(new Date(baseExpiryTime), effectivePkg) : null;

    // 3. Record approved payment request
    const { error: reqErr } = await supabaseAdmin.from('payment_requests').insert({
      id: requestId,
      user_id: userId,
      package_id: pkg.id,
      bank_account_id: bankAccountId || null,
      amount: verifiedAmount,
      promo_code: validatedPromo?.code || null,
      discount_amount: discountAmount,
      trans_ref: transRef,
      sender_name: slipData.sender?.displayName || slipData.sender?.name || null,
      receiver_name: slipData.receiver?.displayName || slipData.receiver?.name || null,
      slip_data: slipData,
      status: 'approved',
      verified_at: now.toISOString()
    });

    if (reqErr) {
      console.error('Insert payment_requests error:', reqErr.message);
      return res.status(500).json({ success: false, error: 'บันทึกคำขอชำระเงินไม่สำเร็จ: ' + reqErr.message });
    }

    // Increment promo code usage count if applied
    if (validatedPromo?.id) {
      await supabaseAdmin
        .from('promo_codes')
        .update({ used_count: Number(validatedPromo.used_count || 0) + 1 })
        .eq('id', validatedPromo.id);
    }

    // 4. Record used slip to prevent reuse
    if (transRef) {
      await supabaseAdmin.from('used_slips').insert({
        trans_ref: transRef,
        payment_request_id: requestId,
        user_id: userId,
        amount: verifiedAmount
      });
    }

    // 5. Cancel existing active subscription(s) and activate the new package
    await supabaseAdmin
      .from('user_subscriptions')
      .update({ status: 'cancelled' })
      .eq('user_id', userId)
      .eq('status', 'active');

    const { data: newSub, error: subErr } = await supabaseAdmin
      .from('user_subscriptions')
      .insert({
        user_id: userId,
        package_id: pkg.id,
        status: 'active',
        started_at: now.toISOString(),
        expires_at: expiresAtIso,
        payment_amount: verifiedAmount,
        payment_method: 'slipok'
      })
      .select('*, packages(*)')
      .single();

    if (subErr) {
      console.error('Activate subscription error:', subErr.message);
      return res.status(500).json({ success: false, error: 'เปิดใช้งานแพ็คเกจไม่สำเร็จ: ' + subErr.message });
    }

    return res.status(200).json({
      success: true,
      approved: true,
      requestId,
      subscription: newSub,
      slipData: {
        amount: verifiedAmount,
        transRef,
        senderName: slipData.sender?.displayName || slipData.sender?.name || '',
        receiverName: slipData.receiver?.displayName || slipData.receiver?.name || ''
      }
    });
  } catch (error) {
    console.error('Verify slip unexpected error:', error.message);
    return createPendingRequest(error.message);
  }
}
