import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { Icons } from '../ui/Icons';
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

  const loadPromos = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('promo_codes')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && Array.isArray(data)) setPromos(data);
    setLoading(false);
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
    <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3 mt-4">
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
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="โค้ด เช่น LAUNCH50"
              required
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-black text-white uppercase outline-none"
            />
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value)}
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
            >
              <option value="fixed" className="bg-[#1a1a1a]">ลดเป็นบาท (฿)</option>
              <option value="percent" className="bg-[#1a1a1a]">ลดเป็นเปอร์เซ็นต์ (%)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min="1"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              placeholder={discountType === 'percent' ? 'ลดกี่ % (เช่น 20)' : 'ลดกี่บาท (เช่น 50)'}
              required
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
            />
            <input
              type="number"
              min="1"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder="จำกัดจำนวนสิทธิ์ (ว่าง=ไม่จำกัด)"
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="หมายเหตุ (ไม่บังคับ)"
              className="p-2.5 bg-black/30 border border-white/10 rounded-xl text-xs font-bold text-white outline-none"
            />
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
  );
};

export default PromoManager;
