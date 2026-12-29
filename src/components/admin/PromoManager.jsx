import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { Icons } from '../ui/Icons';
import ThaiDateInput from '../ui/ThaiDateInput';
import { formatThaiDate, generateId } from '../../lib/utils';

const PromoManager = ({ showNotification }) => {
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [refBonusDays, setRefBonusDays] = useState('7');
  const [refWindowMode, setRefWindowMode] = useState('days'); // 'days' | 'unlimited'
  const [refWindowDays, setRefWindowDays] = useState('7');
  const [savingRefDays, setSavingRefDays] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const handleCopyCode = async (p) => {
    try {
      await navigator.clipboard.writeText(p.code);
      setCopiedId(p.id);
      showNotification?.(`คัดลอกโค้ด ${p.code} แล้ว`, 'success');
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      showNotification?.('ไม่สามารถคัดลอกโค้ดได้', 'error');
    }
  };

  const loadPromos = async () => {
    setLoading(true);
    const [promoRes, refSetRes] = await Promise.all([
      supabase.from('promo_codes').select('*').order('created_at', { ascending: false }),
      supabase.from('app_settings').select('key, value').in('key', ['referral_bonus_days', 'referral_redeem_window_days'])
    ]);
    if (!promoRes.error && Array.isArray(promoRes.data)) setPromos(promoRes.data);
    if (!refSetRes.error && Array.isArray(refSetRes.data)) {
      const map = Object.fromEntries(refSetRes.data.map(r => [r.key, r.value]));
      if (map.referral_bonus_days !== undefined) {
        const parsed = parseInt(map.referral_bonus_days, 10);
        if (!isNaN(parsed) && parsed >= 1) setRefBonusDays(String(parsed));
      }
      if (map.referral_redeem_window_days !== undefined) {
        const parsedWin = parseInt(map.referral_redeem_window_days, 10);
        if (!isNaN(parsedWin)) {
          if (parsedWin <= 0) {
            setRefWindowMode('unlimited');
          } else {
            setRefWindowMode('days');
            setRefWindowDays(String(Math.min(365, parsedWin)));
          }
        }
      }
    }
    setLoading(false);
  };

  const handleSaveRefDays = async () => {
    const val = Math.max(1, Math.min(365, parseInt(refBonusDays, 10) || 7));
    const winVal = refWindowMode === 'unlimited'
      ? 0
      : Math.max(1, Math.min(365, parseInt(refWindowDays, 10) || 7));
    setSavingRefDays(true);
    const { error } = await supabase
      .from('app_settings')
      .upsert([
        { key: 'referral_bonus_days', value: String(val) },
        { key: 'referral_redeem_window_days', value: String(winVal) }
      ], { onConflict: 'key' });
    setSavingRefDays(false);
    if (error) {
      showNotification?.('บันทึกไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    setRefBonusDays(String(val));
    if (winVal > 0) setRefWindowDays(String(winVal));
    showNotification?.(
      winVal === 0
        ? `บันทึกแล้ว: โบนัส +${val} วัน • รับรหัสหลังสมัครได้ตลอด`
        : `บันทึกแล้ว: โบนัส +${val} วัน • รับรหัสภายใน ${winVal} วันหลังสมัคร`,
      'success'
    );
  };

  useEffect(() => {
    loadPromos();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const val = Number(discountValue);
    if (!cleanCode || !val || val <= 0) {
      showNotification?.('กรุณากรอกรหัสโค้ดและมูลค่าส่วนลดให้ถูกต้อง', 'error');
      return;
    }
    setSaving(true);
    const { error } = await supabase.from('promo_codes').insert({
      id: 'promo_' + generateId(),
      code: cleanCode,
      discount_type: discountType,
      discount_value: val,
      max_uses: maxUses ? Number(maxUses) : null,
      expires_at: expiresAt ? new Date(`${expiresAt}T23:59:59+07:00`).toISOString() : null,
      is_active: true,
      note: note.trim()
    });
    setSaving(false);
    if (error) {
      showNotification?.('สร้างโค้ดไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    showNotification?.(`สร้างโค้ด ${cleanCode} เรียบร้อย`, 'success');
    setCode('');
    setDiscountValue('');
    setMaxUses('');
    setExpiresAt('');
    setNote('');
    setShowForm(false);
    loadPromos();
  };

  const toggleActive = async (p) => {
    const { error } = await supabase
      .from('promo_codes')
      .update({ is_active: !p.is_active })
      .eq('id', p.id);
    if (!error) {
      setPromos(prev => prev.map(x => x.id === p.id ? { ...x, is_active: !p.is_active } : x));
      showNotification?.(`${p.code}: ${!p.is_active ? 'เปิดใช้งานแล้ว' : 'ปิดใช้งานแล้ว'}`, 'success');
    }
  };

  const handleDelete = async (p) => {
    const { error } = await supabase.from('promo_codes').delete().eq('id', p.id);
    if (!error) {
      setPromos(prev => prev.filter(x => x.id !== p.id));
      showNotification?.(`ลบโค้ด ${p.code} แล้ว`, 'success');
    }
  };

  return (
    <div className="space-y-4 mt-4">
      {/* Referral Bonus & Redeem Window Setting */}
      <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3">
        <div>
          <h3 className="text-sm font-black text-white">โบนัสชวนเพื่อน (Referral)</h3>
          <p className="text-xs text-gray-500 font-bold">กำหนดวันใช้งาน AI ฟรี และระยะเวลารับสิทธิ์หลังสมัครสมาชิกใหม่</p>
        </div>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-gray-400">วันโบนัสที่ได้รับ</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="365"
                value={refBonusDays}
                onChange={(e) => setRefBonusDays(e.target.value)}
                className="w-20 p-2 bg-white/5 border border-white/10 rounded-xl text-center text-sm font-black text-white outline-none focus:border-gold-primary/50"
              />
              <span className="text-xs font-bold text-gray-400">วัน / คน</span>
            </div>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <label className="text-xs font-bold text-gray-400 block">ระยะเวลารับรหัสหลังสมัครใหม่</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRefWindowMode('days')}
                className={`py-2 px-3 rounded-xl text-xs font-black border transition-all ${
                  refWindowMode === 'days'
                    ? 'gold-bg text-black border-transparent'
                    : 'bg-white/5 text-gray-400 border-white/10'
                }`}
              >
                จำกัดจำนวนวัน
              </button>
              <button
                type="button"
                onClick={() => setRefWindowMode('unlimited')}
                className={`py-2 px-3 rounded-xl text-xs font-black border transition-all ${
                  refWindowMode === 'unlimited'
                    ? 'gold-bg text-black border-transparent'
                    : 'bg-white/5 text-gray-400 border-white/10'
                }`}
              >
                รับได้ตลอด
              </button>
            </div>

            {refWindowMode === 'days' && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs font-bold text-gray-400">ต้องกรอกรหัสภายใน</span>
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={refWindowDays}
                  onChange={(e) => setRefWindowDays(e.target.value)}
                  className="w-20 p-2 bg-white/5 border border-white/10 rounded-xl text-center text-sm font-black text-white outline-none focus:border-gold-primary/50"
                />
                <span className="text-xs font-bold text-gray-400">วันหลังสมัคร</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={savingRefDays}
            onClick={handleSaveRefDays}
            className="w-full py-2.5 rounded-xl gold-bg text-black text-xs font-black active:scale-95 transition-all disabled:opacity-50"
          >
            {savingRefDays ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าชวนเพื่อน'}
          </button>
        </div>
      </div>

      {/* Promo Codes Card */}
      <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-white">โค้ดส่วนลด (Promo Codes)</h3>
          <p className="text-xs text-gray-500 font-bold">สร้างโค้ดลดราคาสำหรับโปรโมชันเปิดตัว</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(v => !v)}
          className="px-3 py-2 rounded-xl gold-bg text-black text-xs font-black shrink-0 active:scale-95 transition-all"
        >
          {showForm ? 'ปิด' : '+ สร้างโค้ด'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">รหัสโค้ด</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="เช่น LAUNCH50"
                required
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-black text-white uppercase outline-none"
              />
            </div>
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">ประเภทส่วนลด</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
              >
                <option value="fixed" className="bg-[#1a1a1a]">ลดเป็นบาท (฿)</option>
                <option value="percent" className="bg-[#1a1a1a]">ลดเป็นเปอร์เซ็นต์ (%)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">
                {discountType === 'percent' ? 'ลดกี่ %' : 'ลดกี่บาท (฿)'}
              </label>
              <input
                type="number"
                min="1"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === 'percent' ? 'เช่น 20' : 'เช่น 50'}
                required
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
              />
            </div>
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">จำกัดสิทธิ์ (ว่าง=ไม่จำกัด)</label>
              <input
                type="number"
                min="1"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="เช่น 100"
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">วันหมดอายุ (ว่าง=ไม่หมด)</label>
              <ThaiDateInput
                value={expiresAt}
                onChange={setExpiresAt}
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[0.6875rem] font-bold text-gray-500 ml-1">หมายเหตุ (ไม่บังคับ)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น โปรเปิดตัว"
                className="w-full mt-1 p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึกโค้ดส่วนลด'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="text-center py-4 text-xs text-gray-500 font-bold">กำลังโหลด...</div>
      ) : promos.length === 0 ? (
        <div className="text-center py-4 text-xs text-gray-500 font-bold">ยังไม่มีโค้ดส่วนลด</div>
      ) : (
        <div className="space-y-2">
          {promos.map(p => (
            <div
              key={p.id}
              className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black gold-text tracking-wider">{p.code}</span>
                  <span className="text-xs font-black text-white">
                    {p.discount_type === 'percent' ? `ลด ${p.discount_value}%` : `ลด ฿${Number(p.discount_value).toLocaleString()}`}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-black ${p.is_active ? 'bg-green-500/15 text-green-400' : 'bg-gray-500/20 text-gray-400'}`}>
                    {p.is_active ? 'เปิด' : 'ปิด'}
                  </span>
                </div>
                <div className="text-[0.6875rem] text-gray-400 font-bold mt-0.5">
                  ใช้แล้ว {p.used_count || 0}{p.max_uses ? ` / ${p.max_uses}` : ''} ครั้ง
                  {p.expires_at ? ` • หมดอายุ ${formatThaiDate(p.expires_at)}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyCode(p)}
                  title="คัดลอกโค้ด"
                  aria-label="คัดลอกโค้ด"
                  className={`p-1.5 rounded-lg border transition-all ${
                    copiedId === p.id
                      ? 'bg-green-500/20 text-green-500 border-green-500/30'
                      : 'bg-white/5 text-gold-primary border-white/10 hover:bg-gold-primary/10'
                  }`}
                >
                  {copiedId === p.id ? <Icons.Check size={14} /> : <Icons.Copy size={14} />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleActive(p)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[0.6875rem] font-black text-gray-300"
                >
                  {p.is_active ? 'ปิด' : 'เปิด'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(p)}
                  className="p-1.5 rounded-lg bg-red-500/10 text-red-400 border border-red-500/20"
                  aria-label="ลบโค้ด"
                >
                  <Icons.Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      </div>
    </div>
  );
};

export default PromoManager;
