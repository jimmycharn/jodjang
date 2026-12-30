import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase, fetchAllRows } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { Icons } from '../ui/Icons';
import ConfirmModal from '../ui/ConfirmModal';
import { formatCurrency, toLocalDateString, formatThaiDate, generateId, computePackageExpiryIso } from '../../lib/utils';
import { isPromptPayId } from '../../lib/promptpay';
import { useBackHandler } from '../../hooks/useBackHandler';
import { useHorizontalArrowNav } from '../../hooks/useHorizontalArrowNav';
import { processWithGemini } from '../../services/geminiService';
import PromoManager from './PromoManager';
import FeedbackManager from './FeedbackManager';

const THAI_BANKS = [
  'PromptPay',
  'กสิกรไทย (KBANK)',
  'ไทยพาณิชย์ (SCB)',
  'กรุงเทพ (BBL)',
  'กรุงไทย (KTB)',
  'กรุงศรี (BAY)',
  'ทีทีบี (TTB)',
  'ออมสิน (GSB)',
  'ธ.ก.ส. (BAAC)',
  'อื่นๆ'
];

const SUPERADMIN_EMAIL = 'yuttasakk@gmail.com';

const OPENROUTER_MODEL_OPTIONS = {
  vision: [
    { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (แนะนำ — เร็ว ประหยัด อ่านไทยแม่น)' },
    { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (แม่นสูงขึ้น เหมาะกับบิลยาว)' },
    { value: 'google/gemini-2.0-flash-001', label: 'Gemini 2.0 Flash (เสถียร รวดเร็ว)' },
    { value: 'openai/gpt-4o-mini', label: 'GPT-4o mini (OpenAI ประหยัด)' },
    { value: 'openai/gpt-4.1-mini', label: 'GPT-4.1 mini (OpenAI แม่นสูง)' }
  ],
  audio: [
    { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (แนะนำ — รองรับเสียงไทย ถูกมาก)' },
    { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (ฟังชัดขึ้นในที่เสียงดัง)' },
    { value: 'google/gemini-2.0-flash-001', label: 'Gemini 2.0 Flash (รองรับเสียง เสถียร)' }
  ],
  chat: [
    { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (แนะนำ — เร็ว คุ้มสุด)' },
    { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (วิเคราะห์ลึกขึ้น)' },
    { value: 'openai/gpt-4o-mini', label: 'GPT-4o mini (ตอบสุภาพ กระชับ)' },
    { value: 'openai/gpt-4.1-mini', label: 'GPT-4.1 mini (คำนวณและสรุปแม่น)' },
    { value: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3 (ราคาถูกมาก วิเคราะห์ดี)' },
    { value: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku (สำนวนภาษาไทยสวย)' }
  ],
  text: [
    { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (แนะนำ — เร็ว ประหยัด)' },
    { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (แม่นสูง)' },
    { value: 'openai/gpt-4o-mini', label: 'GPT-4o mini (JSON แม่น)' },
    { value: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3 (ราคาประหยัด)' },
    { value: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B (โอเพนซอร์สเร็ว)' }
  ]
};

const formatThaiDateTime = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const datePart = d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} • ${timePart} น.`;
};

const ScreenAdmin = ({ onBack, showNotification }) => {
  const { user } = useAuth();
  const isSuperAdmin = (user?.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL;
  const [users, setUsers] = useState([]);
  const [allTransactions, setAllTransactions] = useState([]);
  const [allCategories, setAllCategories] = useState([]);
  const [allWallets, setAllWallets] = useState([]);
  const [allPackages, setAllPackages] = useState([]);
  const [allSubscriptions, setAllSubscriptions] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [paymentRequests, setPaymentRequests] = useState([]);
  const [aiProvider, setAiProvider] = useState('gemini_groq');
  const [jevConfidence, setJevConfidence] = useState(75);
  const [orRoutingMode, setOrRoutingMode] = useState('fallback');
  const [orModels, setOrModels] = useState({
    vision: 'google/gemini-2.5-flash-lite',
    audio: 'google/gemini-2.5-flash-lite',
    chat: 'google/gemini-2.5-flash-lite',
    text: 'google/gemini-2.5-flash-lite'
  });
  const [aiLogs, setAiLogs] = useState([]);
  const [aiSaving, setAiSaving] = useState(false);
  const [benchText, setBenchText] = useState('ซื้อไก่ทอด 50 บาทเมื่อวาน');
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchResult, setBenchResult] = useState(null);
  const [openRouterUsage, setOpenRouterUsage] = useState(null);
  const [openRouterLoading, setOpenRouterLoading] = useState(false);
  const [aiCostMonth, setAiCostMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [loading, setLoading] = useState(true);
  const [refreshingUsers, setRefreshingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userFilterPkg, setUserFilterPkg] = useState('all');
  const [userFilterRole, setUserFilterRole] = useState('all');
  const [userSort, setUserSort] = useState('newest');
  const [showUserFilters, setShowUserFilters] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [activeView, setActiveView] = useState('overview');
  const [editingPkg, setEditingPkg] = useState(null);
  const [pkgPriceTab, setPkgPriceTab] = useState('monthly'); // 'monthly' | 'yearly'
  const [pkgForm, setPkgForm] = useState({
    name: '',
    slug: '',
    price: '',
    duration_days: '',
    description: '',
    user_visible: true,
    is_default: false,
    features: {
      voice: true,
      slip_reader: true,
      ai_chat: true,
      debt_manager: true,
      line_bot: true,
      max_wallets: 999,
      wallet_edit: true,
      csv_export: true,
      transfer: true,
      billing_cycle: 'days',
      enable_yearly_option: false,
      yearly_price: '',
      yearly_description: '',
      fallback_package_id: '',
      feature_expiry_mode: {},
      feature_days: {}
    }
  });
  const [editingBank, setEditingBank] = useState(null);
  const [bankForm, setBankForm] = useState({ bank_name: 'PromptPay', account_name: '', account_no: '', account_type: 'promptpay', is_active: true });
  const [bankSaving, setBankSaving] = useState(false);
  const [userActionLoading, setUserActionLoading] = useState(false);
  const [confirmState, setConfirmState] = useState({
    isOpen: false,
    title: '',
    message: '',
    type: 'danger',
    confirmText: 'ยืนยัน',
    onConfirm: null
  });
  const [assigningUser, setAssigningUser] = useState(null);
  const [draggedPkgId, setDraggedPkgId] = useState(null);
  const latestPkgsRef = useRef([]);
  const pkgOrderDirtyRef = useRef(false);

  const openConfirm = ({ title, message, type = 'danger', confirmText = 'ยืนยัน', onConfirm }) => {
    setConfirmState({ isOpen: true, title, message, type, confirmText, onConfirm });
  };

  const closeConfirm = () => {
    setConfirmState(prev => ({ ...prev, isOpen: false, onConfirm: null }));
  };

  // Android/Browser Back button support for Admin sub-views & modals
  useBackHandler(Boolean(selectedUser), () => setSelectedUser(null));
  useBackHandler(Boolean(editingPkg), () => setEditingPkg(null));
  useBackHandler(Boolean(editingBank), () => setEditingBank(null));
  useBackHandler(Boolean(assigningUser), () => setAssigningUser(null));
  useBackHandler(confirmState.isOpen, closeConfirm);
  const [assignPkgId, setAssignPkgId] = useState('');
  const [assignDays, setAssignDays] = useState('');
  const [assignCycle, setAssignCycle] = useState('monthly'); // 'monthly' | 'yearly'

  useEffect(() => {
    fetchAdminData();
    fetchOpenRouterUsage();
  }, []);

  const fetchOpenRouterUsage = async () => {
    setOpenRouterLoading(true);
    try {
      let { data: { session } } = await supabase.auth.getSession();
      const callUsageApi = (accessToken) =>
        fetch('/api/openrouter-usage', {
          headers: { Authorization: `Bearer ${accessToken || ''}` }
        });

      const cutoffIso = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();
      const [initialOrResp, aiLogsRes, aiSetRes] = await Promise.all([
        callUsageApi(session?.access_token),
        supabase
          .from('ai_logs')
          .select('id, user_id, provider, input_tokens, cost_usd, created_at')
          .gte('created_at', cutoffIso)
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase.from('app_settings').select('key, value').in('key', [
          'ai_provider',
          'jev_confidence_threshold',
          'or_routing_mode',
          'or_model_vision',
          'or_model_audio',
          'or_model_chat',
          'or_model_text'
        ])
      ]);

      let orResp = initialOrResp;
      if (orResp.status === 401) {
        const refreshed = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
        const newToken = refreshed?.data?.session?.access_token;
        if (newToken) {
          orResp = await callUsageApi(newToken);
        }
      }

      const json = await orResp.json().catch(() => ({}));
      if (orResp.ok) {
        setOpenRouterUsage(json);
      } else {
        setOpenRouterUsage({
          success: false,
          error: json.error || `โหลดข้อมูลไม่สำเร็จ (HTTP ${orResp.status})`
        });
      }
      if (aiLogsRes.data && !aiLogsRes.error) setAiLogs(aiLogsRes.data);
      if (aiSetRes.data && !aiSetRes.error) {
        const rows = Array.isArray(aiSetRes.data) ? aiSetRes.data : [aiSetRes.data];
        const byKey = Object.fromEntries(rows.map(r => [r.key, r.value]));
        if (byKey.ai_provider) setAiProvider(byKey.ai_provider);
        if (byKey.jev_confidence_threshold !== undefined) {
          const parsed = parseInt(byKey.jev_confidence_threshold, 10);
          if (!isNaN(parsed) && parsed >= 30 && parsed <= 100) setJevConfidence(parsed);
        }
        if (byKey.or_routing_mode) setOrRoutingMode(byKey.or_routing_mode);
        setOrModels(prev => ({
          vision: byKey.or_model_vision || prev.vision,
          audio: byKey.or_model_audio || prev.audio,
          chat: byKey.or_model_chat || prev.chat,
          text: byKey.or_model_text || prev.text
        }));
      }
    } catch (err) {
      setOpenRouterUsage({
        success: false,
        error: `เชื่อมต่อไม่สำเร็จ: ${err?.message || 'กรุณากดรีเฟรชอีกครั้ง'}`
      });
    } finally {
      setOpenRouterLoading(false);
    }
  };

  const fetchAdminData = async ({ silent = false } = {}) => {
    if (silent) {
      setRefreshingUsers(true);
    } else {
      setLoading(true);
    }
    try {
      const [usersRes, txRes, catRes, walRes, pkgRes, subRes, bankRes, payRes] = await Promise.all([
        fetchAllRows(() =>
          supabase
            .from('users')
            .select('*')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
        ),
        fetchAllRows(() =>
          supabase
            .from('transactions')
            .select('*')
            .order('date', { ascending: false })
            .order('id', { ascending: false })
        ),
        fetchAllRows(() => supabase.from('categories').select('*').order('id', { ascending: true })),
        fetchAllRows(() => supabase.from('wallets').select('*').order('id', { ascending: true })),
        supabase.from('packages').select('*').order('sort_order'),
        fetchAllRows(() =>
          supabase
            .from('user_subscriptions')
            .select('*, packages(id, name, slug)')
            .eq('status', 'active')
            .order('id', { ascending: true })
        ),
        supabase.from('admin_bank_accounts').select('*').order('sort_order').order('created_at', { ascending: false }),
        supabase.from('payment_requests').select('*, packages(name, duration_days, features)').order('created_at', { ascending: false }).limit(100)
      ]);

      if (usersRes.data) setUsers(usersRes.data.map(({ password_hash, ...u }) => u));
      if (txRes.data) setAllTransactions(txRes.data);
      if (catRes.data) setAllCategories(catRes.data);
      if (walRes.data) setAllWallets(walRes.data);
      if (pkgRes.data) {
        const sortedPkgs = [...pkgRes.data].sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999));
        latestPkgsRef.current = sortedPkgs;
        setAllPackages(sortedPkgs);
      }
      if (subRes.data) setAllSubscriptions(subRes.data);
      if (bankRes.data && !bankRes.error) setBankAccounts(bankRes.data);
      if (payRes.data && !payRes.error) setPaymentRequests(payRes.data);
      if (silent && usersRes.data) {
        showNotification?.(`อัปเดตข้อมูลผู้ใช้แล้ว (${usersRes.data.length} คน)`, 'success');
      }
    } catch (error) {
      console.error('Admin fetch error:', error);
      if (silent) {
        showNotification?.('รีเฟรชข้อมูลไม่สำเร็จ', 'error');
      }
    } finally {
      if (silent) {
        setRefreshingUsers(false);
      } else {
        setLoading(false);
      }
    }
  };

  const executeAdminUserAction = async (action, targetUser, extra = {}) => {
    setUserActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/admin-users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`
        },
        body: JSON.stringify({ action, targetUserId: targetUser.id, ...extra })
      });
      const result = await resp.json().catch(() => ({}));
      if (!resp.ok || !result.success) {
        showNotification?.(result.error || 'ดำเนินการไม่สำเร็จ', 'error');
      } else {
        if (action === 'delete') {
          setSelectedUser(null);
          showNotification?.('ลบผู้ใช้เรียบร้อยแล้ว', 'success');
        } else if (action === 'toggle-block') {
          showNotification?.(extra.blocked ? 'บล็อกผู้ใช้เรียบร้อยแล้ว' : 'ปลดบล็อกผู้ใช้เรียบร้อยแล้ว', 'success');
        } else if (action === 'set-role') {
          showNotification?.(extra.role === 'admin' ? 'แต่งตั้งเป็น Admin เรียบร้อยแล้ว' : 'ปลดสิทธิ์ Admin เรียบร้อยแล้ว', 'success');
        }
        await fetchAdminData();
      }
    } catch (err) {
      showNotification?.('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setUserActionLoading(false);
    }
  };

  const handleAdminUserAction = (action, targetUser, extra = {}) => {
    const label = targetUser.name || targetUser.email || targetUser.username;
    if (action === 'delete') {
      openConfirm({
        title: 'ลบผู้ใช้ถาวร?',
        message: `ยืนยันลบผู้ใช้ "${label}"?\nข้อมูลรายการ กระเป๋า หมวดหมู่ และบัญชีทั้งหมดจะถูกลบและไม่สามารถกู้คืนได้`,
        type: 'danger',
        confirmText: 'ลบถาวร',
        onConfirm: () => executeAdminUserAction(action, targetUser, extra)
      });
      return;
    }
    if (action === 'toggle-block') {
      openConfirm({
        title: extra.blocked ? 'บล็อกผู้ใช้นี้?' : 'ปลดบล็อกผู้ใช้นี้?',
        message: extra.blocked
          ? `ระงับการใช้งานของ "${label}" ชั่วคราว (ข้อมูลเดิมยังคงอยู่และสามารถปลดบล็อกได้ภายหลัง)`
          : `เปิดให้ "${label}" กลับมาใช้งานแอปได้ตามปกติ`,
        type: extra.blocked ? 'warning' : 'gold',
        confirmText: extra.blocked ? 'บล็อกผู้ใช้' : 'ปลดบล็อก',
        onConfirm: () => executeAdminUserAction(action, targetUser, extra)
      });
      return;
    }
    if (action === 'set-role') {
      const promote = extra.role === 'admin';
      openConfirm({
        title: promote ? 'แต่งตั้งเป็น Admin?' : 'ปลดจาก Admin?',
        message: promote
          ? `แต่งตั้ง "${label}" เป็นผู้ดูแลระบบ (Admin)?\nสามารถเข้า Admin Dashboard ได้ แต่ไม่สามารถแก้ไขหรือลบบัญชี SuperAdmin หลักได้`
          : `ลดสิทธิ์ "${label}" กลับเป็นผู้ใช้ทั่วไป (User)?`,
        type: promote ? 'gold' : 'warning',
        confirmText: promote ? 'แต่งตั้งเป็น Admin' : 'ปลดสิทธิ์ Admin',
        onConfirm: () => executeAdminUserAction(action, targetUser, extra)
      });
      return;
    }
    executeAdminUserAction(action, targetUser, extra);
  };

  const defaultPackage = useMemo(() => {
    const activePkgs = allPackages.filter(p => p.is_active !== false);
    return activePkgs.find(p => p.is_default) || activePkgs.find(p => p.slug === 'free') || null;
  }, [allPackages]);

  const getEffectiveUserSub = (userId) => {
    const nowMs = Date.now();
    const sub = allSubscriptions.find(
      s => s.user_id === userId && s.status === 'active' && (!s.expires_at || new Date(s.expires_at).getTime() > nowMs)
    );
    if (sub?.packages) {
      return { sub, pkg: { id: sub.package_id, ...sub.packages }, isDefaultFallback: false };
    }
    return { sub: null, pkg: defaultPackage, isDefaultFallback: true };
  };

  const today = new Date();
  const thisMonth = toLocalDateString(new Date(today.getFullYear(), today.getMonth(), 1));
  const thisMonthEnd = toLocalDateString(new Date(today.getFullYear(), today.getMonth() + 1, 0));

  const stats = useMemo(() => {
    const totalUsers = users.length;
    const monthTx = allTransactions.filter(t => t.date >= thisMonth && t.date <= thisMonthEnd);
    const totalExpense = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
    const totalIncome = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const totalTxCount = allTransactions.length;
    const monthTxCount = monthTx.length;

    const activeUsers = new Set(monthTx.map(t => t.user_id)).size;

    return { totalUsers, totalExpense, totalIncome, totalTxCount, monthTxCount, activeUsers };
  }, [users, allTransactions, thisMonth, thisMonthEnd]);

  const userStats = useMemo(() => {
    return users.map(u => {
      const userTx = allTransactions.filter(t => t.user_id === u.id);
      const monthTx = userTx.filter(t => t.date >= thisMonth && t.date <= thisMonthEnd);
      const expense = monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
      const income = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
      const walletCount = allWallets.filter(w => w.user_id === u.id).length;
      const catCount = allCategories.filter(c => c.user_id === u.id).length;

      return {
        ...u,
        totalTx: userTx.length,
        monthTx: monthTx.length,
        expense,
        income,
        walletCount,
        catCount
      };
    });
  }, [users, allTransactions, allWallets, allCategories, thisMonth, thisMonthEnd]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = userStats.filter(u => {
      if (q) {
        const name = (u.name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const username = (u.username || '').toLowerCase();
        if (!name.includes(q) && !email.includes(q) && !username.includes(q)) return false;
      }
      if (userFilterPkg !== 'all') {
        const effPkgId = getEffectiveUserSub(u.id).pkg?.id;
        if (effPkgId !== userFilterPkg) return false;
      }
      if (userFilterRole === 'admin' && u.role !== 'admin') return false;
      if (userFilterRole === 'user' && (u.role === 'admin' || u.is_blocked)) return false;
      if (userFilterRole === 'blocked' && !u.is_blocked) return false;
      return true;
    });

    const sorted = [...list];
    const isUnfiltered = !q && userFilterPkg === 'all' && userFilterRole === 'all';
    if (userSort === 'active') {
      sorted.sort((a, b) => b.monthTx - a.monthTx || b.totalTx - a.totalTx);
    } else if (userSort === 'name') {
      sorted.sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || '', 'th'));
    } else if (isUnfiltered) {
      // Default unfiltered view: Admins on top (SuperAdmin first), then other members newest first
      sorted.sort((a, b) => {
        const aIsAdmin = a.role === 'admin' ? 1 : 0;
        const bIsAdmin = b.role === 'admin' ? 1 : 0;
        if (aIsAdmin !== bIsAdmin) return bIsAdmin - aIsAdmin;
        if (aIsAdmin && bIsAdmin) {
          const aSuper = (a.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL ? 1 : 0;
          const bSuper = (b.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL ? 1 : 0;
          if (aSuper !== bSuper) return bSuper - aSuper;
        }
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
      });
    } else {
      sorted.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    }
    return sorted;
  }, [userStats, userSearch, userFilterPkg, userFilterRole, userSort, allSubscriptions, defaultPackage]);

  const activeUserFilterCount =
    (userFilterPkg !== 'all' ? 1 : 0) +
    (userFilterRole !== 'all' ? 1 : 0) +
    (userSort !== 'newest' ? 1 : 0);

  const selectedUserData = useMemo(() => {
    if (!selectedUser) return null;
    const u = userStats.find(us => us.id === selectedUser);
    if (!u) return null;

    const userTx = allTransactions.filter(t => t.user_id === selectedUser);
    const userCats = allCategories.filter(c => c.user_id === selectedUser);
    const userWallets = allWallets.filter(w => w.user_id === selectedUser);

    const monthTx = userTx.filter(t => t.date >= thisMonth && t.date <= thisMonthEnd);

    const catAgg = monthTx.filter(t => t.type === 'expense').reduce((acc, t) => {
      acc[t.categoryId] = (acc[t.categoryId] || 0) + Number(t.amount);
      return acc;
    }, {});

    const topCategories = Object.entries(catAgg)
      .map(([id, amount]) => {
        const cat = userCats.find(c => c.id === id);
        return { name: cat?.name || 'อื่นๆ', color: cat?.color || '#ccc', amount };
      })
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    const recentTx = userTx.slice(0, 10).map(t => {
      const cat = userCats.find(c => c.id === t.categoryId);
      const wallet = userWallets.find(w => w.id === t.walletId);
      return { ...t, categoryName: cat?.name || '-', walletName: wallet?.name || '-' };
    });

    return { ...u, topCategories, recentTx, userWallets };
  }, [selectedUser, userStats, allTransactions, allCategories, allWallets, thisMonth, thisMonthEnd]);

  const adminTabIds = useMemo(() => ['overview', 'users', 'packages', 'banks', 'payments', 'ai'], []);
  const { handleKeyDown: handleAdminTabKeyDown, setItemRef: setAdminTabRef, selectAt: selectAdminTabAt } =
    useHorizontalArrowNav(adminTabIds, activeView, (tabId) => {
      setActiveView(tabId);
      setSelectedUser(null);
    });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <div className="w-12 h-12 border-4 border-gold-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="pb-32 pt-5 px-2.5 sm:px-4 min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-2 text-gray-400 hover:text-white transition-colors">
          <Icons.ArrowLeft size={24} />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <Icons.Shield size={20} className="text-gold-primary" />
            <h1 className="text-2xl font-black text-white tracking-tight">Admin Dashboard</h1>
          </div>
          <p className="text-xs text-gray-500 font-bold mt-1">จัดการระบบและดูข้อมูลผู้ใช้</p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="แท็บจัดการระบบ"
        onKeyDown={handleAdminTabKeyDown}
        className="flex gap-2 mb-6 overflow-x-auto hide-scroll pb-2"
      >
        {[
          { id: 'overview', label: 'ภาพรวม', icon: <Icons.BarChart3 size={16} /> },
          { id: 'users', label: 'ผู้ใช้', icon: <Icons.Users size={16} /> },
          { id: 'packages', label: 'แพ็คเกจ', icon: <Icons.Package size={16} /> },
          { id: 'banks', label: 'บัญชีรับเงิน', icon: <Icons.CreditCard size={16} /> },
          {
            id: 'payments',
            label: 'ตรวจสลิป',
            icon: <Icons.Check size={16} />,
            badge: paymentRequests.filter(p => p.status === 'pending').length
          },
          { id: 'ai', label: 'AI', icon: <Icons.Sparkles size={16} /> },
        ].map((tab, idx) => (
          <button
            key={tab.id}
            ref={setAdminTabRef(idx)}
            type="button"
            onClick={() => selectAdminTabAt(idx)}
            className={`relative flex items-center gap-2 px-5 py-3 rounded-2xl font-black text-xs whitespace-nowrap transition-all border outline-none ${activeView === tab.id ? 'gold-bg text-black border-gold-primary shadow-lg shadow-gold-900/20' : 'bg-white/5 text-gray-500 border-white/5'}`}
          >
            {tab.icon}
            {tab.label}
            {tab.badge > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[0.6875rem] font-black leading-none">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Overview */}
      {activeView === 'overview' && (
        <div className="space-y-4">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/20 flex items-center justify-center">
                  <Icons.Users size={16} className="text-blue-400" />
                </div>
              </div>
              <div className="text-2xl font-black text-white">{stats.totalUsers}</div>
              <div className="text-xs text-gray-500 font-bold">ผู้ใช้ทั้งหมด</div>
            </div>

            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-8 h-8 rounded-xl bg-green-500/20 flex items-center justify-center">
                  <Icons.Activity size={16} className="text-green-400" />
                </div>
              </div>
              <div className="text-2xl font-black text-white">{stats.activeUsers}</div>
              <div className="text-xs text-gray-500 font-bold">ใช้งานเดือนนี้</div>
            </div>

            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 dark:bg-white/5 bg-red-500/10 dark:border-white/10 border-red-500/30">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-8 h-8 rounded-xl bg-red-500/20 flex items-center justify-center">
                  <Icons.TrendingUp size={16} className="text-red-400 dark:text-red-400 text-red-600" />
                </div>
              </div>
              <div className="text-lg font-black text-white dark:text-white text-red-600">{formatCurrency(stats.totalExpense)}</div>
              <div className="text-xs text-gray-500 dark:text-gray-500 text-red-600 font-bold">รายจ่ายเดือนนี้</div>
            </div>

            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 dark:bg-white/5 bg-green-500/10 dark:border-white/10 border-green-500/30">
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-8 h-8 rounded-xl bg-gold-primary/20 flex items-center justify-center">
                  <Icons.DollarSign size={16} className="text-gold-primary dark:text-gold-primary text-green-600" />
                </div>
              </div>
              <div className="text-lg font-black text-white dark:text-white text-green-600">{formatCurrency(stats.totalIncome)}</div>
              <div className="text-xs text-gray-500 dark:text-gray-500 text-green-600 font-bold">รายรับเดือนนี้</div>
            </div>
          </div>

          {/* Transaction Stats */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
            <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-3">สถิติรายการ</h3>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-400 font-bold">รายการทั้งหมด</span>
                <span className="text-sm text-white font-black">{stats.totalTxCount.toLocaleString()} รายการ</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-400 font-bold">รายการเดือนนี้</span>
                <span className="text-sm text-white font-black">{stats.monthTxCount.toLocaleString()} รายการ</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-400 font-bold">เงินสุทธิเดือนนี้</span>
                <span className={`text-sm font-black ${stats.totalIncome - stats.totalExpense >= 0 ? 'text-green-400 dark:text-green-400 text-green-600' : 'text-red-400 dark:text-red-400 text-red-600'}`}>
                  {formatCurrency(stats.totalIncome - stats.totalExpense)}
                </span>
              </div>
            </div>
          </div>

          {/* Top Users */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
            <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-3">ผู้ใช้ที่ใช้งานมากสุด</h3>
            <div className="space-y-3">
              {userStats
                .sort((a, b) => b.monthTx - a.monthTx)
                .slice(0, 5)
                .map((u, i) => (
                  <div key={u.id} className="flex items-center gap-3">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black ${i === 0 ? 'gold-bg text-black' : 'bg-white/10 text-gray-400'}`}>
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-black text-white truncate">{u.name || u.username}</div>
                      <div className="text-xs text-gray-500">{u.monthTx} รายการเดือนนี้</div>
                    </div>
                    <div className="text-xs font-bold text-gray-400 dark:text-gray-400 text-red-600">{formatCurrency(u.expense)}</div>
                  </div>
                ))}
            </div>
          </div>

          {/* User Feedback / Support Inbox */}
          <FeedbackManager users={users} showNotification={showNotification} />
        </div>
      )}

      {/* Users List */}
      {activeView === 'users' && !selectedUser && (
        <div className="space-y-3">
          {/* Toolbar: Count + Filter Toggle + Refresh */}
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-black text-gray-400">
              {userSearch.trim() || activeUserFilterCount > 0 ? (
                <>พบ <span className="text-white">{filteredUsers.length}</span> / {userStats.length} คน</>
              ) : (
                <>ผู้ใช้ทั้งหมด <span className="text-white">{userStats.length}</span> คน</>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowUserFilters(v => !v)}
                className={`relative flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black border transition-all active:scale-95 ${
                  showUserFilters || activeUserFilterCount > 0
                    ? 'gold-bg text-black border-gold-primary shadow-sm'
                    : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                }`}
              >
                <Icons.SlidersHorizontal size={14} />
                <span>กรอง</span>
                {activeUserFilterCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-red-500 text-white text-[0.6875rem] font-black flex items-center justify-center leading-none">
                    {activeUserFilterCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={refreshingUsers}
                onClick={() => fetchAdminData({ silent: true })}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-white/5 text-gray-300 border border-white/10 hover:border-gold-primary/30 hover:text-white transition-all active:scale-95 disabled:opacity-60"
              >
                <Icons.RefreshCw size={14} className={refreshingUsers ? 'animate-spin text-gold-primary' : ''} />
                <span>รีเฟรช</span>
              </button>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Icons.Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            <input
              type="text"
              value={userSearch}
              onChange={e => setUserSearch(e.target.value)}
              placeholder="ค้นหาชื่อ หรือ อีเมลผู้ใช้..."
              className="w-full pl-9 pr-9 py-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white placeholder-gray-500 outline-none focus:border-gold-primary/40 transition-all"
            />
            {userSearch && (
              <button
                type="button"
                onClick={() => setUserSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-white"
              >
                <Icons.X size={14} />
              </button>
            )}
          </div>

          {/* Expandable Filter Panel */}
          {showUserFilters && (
            <div className="glass-dark p-4 rounded-2xl border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-gray-400">ตัวกรองผู้ใช้</span>
                {(activeUserFilterCount > 0 || userSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserSearch('');
                      setUserFilterPkg('all');
                      setUserFilterRole('all');
                      setUserSort('newest');
                    }}
                    className="text-xs font-black text-blue-500 hover:underline"
                  >
                    รีเซ็ตทั้งหมด
                  </button>
                )}
              </div>

              {/* Filter by Package */}
              <div>
                <div className="text-[0.6875rem] font-bold text-gray-500 mb-1.5">แพ็คเกจ</div>
                <div className="flex gap-1.5 overflow-x-auto hide-scroll pb-0.5">
                  <button
                    type="button"
                    onClick={() => setUserFilterPkg('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap border transition-all ${
                      userFilterPkg === 'all' ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/10'
                    }`}
                  >
                    ทุกแพ็คเกจ
                  </button>
                  {allPackages.map(pkg => (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setUserFilterPkg(pkg.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap border transition-all ${
                        userFilterPkg === pkg.id ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/10'
                      }`}
                    >
                      {pkg.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter by Role / Status */}
              <div>
                <div className="text-[0.6875rem] font-bold text-gray-500 mb-1.5">สถานะ / สิทธิ์</div>
                <div className="flex gap-1.5 flex-wrap">
                  {[
                    { id: 'all', label: 'ทั้งหมด' },
                    { id: 'user', label: 'ผู้ใช้ทั่วไป' },
                    { id: 'admin', label: 'Admin' },
                    { id: 'blocked', label: 'ถูกบล็อก' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setUserFilterRole(opt.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all ${
                        userFilterRole === opt.id ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sort */}
              <div>
                <div className="text-[0.6875rem] font-bold text-gray-500 mb-1.5">เรียงลำดับ</div>
                <div className="flex gap-1.5 flex-wrap">
                  {[
                    { id: 'newest', label: 'สมัครล่าสุด' },
                    { id: 'active', label: 'ใช้งานมากสุด' },
                    { id: 'name', label: 'ชื่อ A-Z' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setUserSort(opt.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all ${
                        userSort === opt.id ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {filteredUsers.length === 0 ? (
            <div className="glass-dark p-8 rounded-2xl border border-white/10 text-center space-y-2">
              <div className="text-sm font-black text-gray-400">ไม่พบผู้ใช้ที่ตรงกับเงื่อนไข</div>
              <button
                type="button"
                onClick={() => {
                  setUserSearch('');
                  setUserFilterPkg('all');
                  setUserFilterRole('all');
                  setUserSort('newest');
                }}
                className="text-xs font-black text-gold-primary hover:underline"
              >
                ล้างตัวกรอง
              </button>
            </div>
          ) : filteredUsers.map(u => {
            const { pkg } = getEffectiveUserSub(u.id);
            const pkgName = pkg?.name || 'ฟรี';
            return (
              <button
                key={u.id}
                onClick={() => setSelectedUser(u.id)}
                className="w-full glass-dark p-4 rounded-2xl border border-white/10 text-left hover:border-gold-primary/30 transition-all active:scale-[0.99]"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-white/5 flex items-center justify-center">
                    {u.role === 'admin' ? (
                      <Icons.Shield size={18} className="text-gold-primary" />
                    ) : (
                      <Icons.User size={18} className="text-gray-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-black text-white truncate max-w-[160px]">{u.name || u.username}</span>
                      {u.role === 'admin' && (
                        <span className="px-1.5 py-0.5 rounded-md gold-bg text-black text-[0.625rem] font-black shrink-0">ADMIN</span>
                      )}
                      {u.is_blocked && (
                        <span className="px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-500 text-[0.625rem] font-black shrink-0">ถูกบล็อก</span>
                      )}
                      <span className="px-1.5 py-0.5 rounded-md bg-white/5 text-gray-400 text-[0.625rem] font-bold shrink-0">
                        {pkgName}
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 font-bold truncate mt-0.5">{u.email || u.username}</div>
                    {u.created_at && (
                      <div className="flex items-center gap-1 text-[0.6875rem] text-gray-500 font-medium mt-0.5">
                        <Icons.Clock size={10} className="shrink-0 opacity-75" />
                        <span>สมัคร {formatThaiDateTime(u.created_at)}</span>
                      </div>
                    )}
                  </div>
                  <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
                </div>

                <div className="grid grid-cols-3 gap-2 mt-3.5 pt-3 border-t border-white/5">
                  <div className="min-w-0">
                    <div className="text-[0.6875rem] text-gray-500 font-bold">รายจ่าย</div>
                    <div className="text-xs font-black text-red-500 truncate mt-0.5">{formatCurrency(u.expense)}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[0.6875rem] text-gray-500 font-bold">รายรับ</div>
                    <div className="text-xs font-black text-green-500 truncate mt-0.5">{formatCurrency(u.income)}</div>
                  </div>
                  <div className="text-right min-w-0">
                    <div className="text-[0.6875rem] text-gray-500 font-bold">เดือนนี้</div>
                    <div className="text-xs font-black text-white truncate mt-0.5">{u.monthTx} รายการ</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* User Detail */}
      {activeView === 'users' && selectedUser && selectedUserData && (
        <div className="space-y-4">
          {/* Back & User Info */}
          <div className="flex items-center gap-3 mb-2">
            <button onClick={() => setSelectedUser(null)} className="p-2 text-gray-400 hover:text-white transition-colors shrink-0">
              <Icons.ArrowLeft size={20} />
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-lg font-black text-white truncate">{selectedUserData.name || selectedUserData.username}</span>
                {(selectedUserData.email || '').trim().toLowerCase() === SUPERADMIN_EMAIL ? (
                  <span className="px-2 py-0.5 rounded-lg gold-bg text-black text-[0.6875rem] font-black shrink-0">SUPERADMIN</span>
                ) : selectedUserData.role === 'admin' && (
                  <span className="px-2 py-0.5 rounded-lg gold-bg text-black text-[0.6875rem] font-black shrink-0">ADMIN</span>
                )}
                {selectedUserData.is_blocked && (
                  <span className="px-2 py-0.5 rounded-lg bg-red-500/20 text-red-500 text-[0.6875rem] font-black shrink-0">ถูกบล็อก</span>
                )}
              </div>
              <div className="text-xs text-gray-500 font-bold truncate">{selectedUserData.email || selectedUserData.username}</div>
              {selectedUserData.created_at && (
                <div className="flex items-center gap-1.5 text-xs text-gray-400 font-medium mt-1">
                  <Icons.Calendar size={12} className="shrink-0 opacity-75" />
                  <span>สมัครเมื่อ {formatThaiDateTime(selectedUserData.created_at)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Current Package & Assign */}
          {(() => {
            const { sub: userSub, pkg: userPkg, isDefaultFallback } = getEffectiveUserSub(selectedUser);
            const userPkgName = userPkg?.name || 'ฟรี';
            const expiresAt = userSub?.expires_at ? new Date(userSub.expires_at) : null;
            return (
              <div className="glass-dark p-5 rounded-xl border border-white/10">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="text-[0.6875rem] text-gray-500 font-black uppercase tracking-widest">แพ็คเกจปัจจุบัน</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-lg font-black text-white">{userPkgName}</span>
                      {isDefaultFallback && userPkg && (
                        <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-gray-400 text-[0.6875rem] font-bold">เริ่มต้น</span>
                      )}
                    </div>
                    {expiresAt && (
                      <div className="text-xs text-gray-500 font-bold">หมดอายุ: {expiresAt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      setAssigningUser(selectedUser);
                      setAssignPkgId(allPackages[0]?.id || '');
                      setAssignDays('');
                    }}
                    className="px-4 py-2 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all"
                  >
                    กำหนดแพ็คเกจ
                  </button>
                </div>
              </div>
            );
          })()}

          {/* User Summary Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 dark:bg-white/5 bg-red-500/10 dark:border-white/10 border-red-500/30">
              <div className="text-xs text-gray-500 dark:text-gray-500 text-red-600 font-bold mb-1">รายจ่ายเดือนนี้</div>
              <div className="text-xl font-black text-red-400 dark:text-red-400 text-red-600">{formatCurrency(selectedUserData.expense)}</div>
            </div>
            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 dark:bg-white/5 bg-green-500/10 dark:border-white/10 border-green-500/30">
              <div className="text-xs text-gray-500 dark:text-gray-500 text-green-600 font-bold mb-1">รายรับเดือนนี้</div>
              <div className="text-xl font-black text-green-400 dark:text-green-400 text-green-600">{formatCurrency(selectedUserData.income)}</div>
            </div>
          </div>

          {/* Top Categories */}
          {selectedUserData.topCategories.length > 0 && (
            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-3">หมวดหมู่ที่ใช้จ่ายมากสุด</h3>
              <div className="space-y-3">
                {selectedUserData.topCategories.map((cat, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: cat.color }}></div>
                    <span className="text-sm text-gray-300 font-bold flex-1">{cat.name}</span>
                    <span className="text-sm text-white font-black">{formatCurrency(cat.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Wallets */}
          {selectedUserData.userWallets.length > 0 && (
            <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-3">กระเป๋าเงิน</h3>
              <div className="space-y-3">
                {selectedUserData.userWallets.map(w => (
                  <div key={w.id} className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ backgroundColor: w.color + '30' }}>
                      <Icons.Wallet size={14} style={{ color: w.color }} />
                    </div>
                    <span className="text-sm text-gray-300 font-bold flex-1">{w.name}</span>
                    <span className="text-xs text-gray-500 font-bold">{w.type}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Transactions */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
            <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-3">รายการล่าสุด</h3>
            <div className="space-y-3">
              {selectedUserData.recentTx.length === 0 ? (
                <div className="text-center text-gray-500 text-sm py-4">ไม่มีรายการ</div>
              ) : (
                selectedUserData.recentTx.map(tx => (
                  <div key={tx.id} className="flex items-center gap-3">
                    <div className={`w-2 h-2 rounded-full ${tx.type === 'expense' ? 'bg-red-400' : 'bg-green-400'}`}></div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white font-bold truncate">{tx.note || tx.categoryName}</div>
                      <div className="text-[0.6875rem] text-gray-500">{formatThaiDate(tx.date)} • {tx.walletName}</div>
                    </div>
                    <div className={`text-sm font-black ${tx.type === 'expense' ? 'text-red-400' : 'text-green-400'}`}>
                      {tx.type === 'expense' ? '-' : '+'}{formatCurrency(tx.amount)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Role Management (SuperAdmin only) & Block/Delete Account Controls */}
          {selectedUserData.id !== user?.id && (selectedUserData.email || '').trim().toLowerCase() !== SUPERADMIN_EMAIL && (
            <div className="glass-dark p-4 rounded-2xl border border-white/10 space-y-2.5">
              <div className="text-[0.6875rem] text-gray-500 font-black uppercase tracking-widest mb-1">จัดการสิทธิ์และบัญชีผู้ใช้</div>
              {isSuperAdmin && (
                <button
                  disabled={userActionLoading}
                  onClick={() =>
                    handleAdminUserAction('set-role', selectedUserData, {
                      role: selectedUserData.role === 'admin' ? 'user' : 'admin'
                    })
                  }
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 ${
                    selectedUserData.role === 'admin'
                      ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                      : 'gold-bg text-black shadow-md'
                  }`}
                >
                  <Icons.Shield size={14} />
                  <span>{selectedUserData.role === 'admin' ? 'ปลดสิทธิ์ Admin กลับเป็น User' : 'แต่งตั้งเป็น Admin'}</span>
                </button>
              )}

              {selectedUserData.role !== 'admin' && (
                <div className="flex gap-2.5">
                  <button
                    disabled={userActionLoading}
                    onClick={() => handleAdminUserAction('toggle-block', selectedUserData, { blocked: !selectedUserData.is_blocked })}
                    className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 ${
                      selectedUserData.is_blocked
                        ? 'bg-green-500/15 text-green-500 border border-green-500/30'
                        : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                    }`}
                  >
                    <Icons.Ban size={14} />
                    <span>{selectedUserData.is_blocked ? 'ปลดบล็อกผู้ใช้' : 'บล็อกผู้ใช้'}</span>
                  </button>
                  <button
                    disabled={userActionLoading}
                    onClick={() => handleAdminUserAction('delete', selectedUserData)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-red-500/15 text-red-500 border border-red-500/30 text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
                  >
                    <Icons.Trash2 size={14} />
                    <span>ลบผู้ใช้ถาวร</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {/* Packages Management */}
      {activeView === 'packages' && (
        <div className="space-y-4">
          {/* Add Package Button */}
          <button
            onClick={() => {
              setEditingPkg('new');
              setPkgForm({
                name: '',
                slug: '',
                price: '',
                duration_days: '',
                description: '',
                user_visible: true,
                is_default: false,
                features: {
                  voice: true,
                  slip_reader: true,
                  ai_chat: true,
                  debt_manager: true,
                  line_bot: true,
                  max_wallets: 999,
                  wallet_edit: true,
                  csv_export: true,
                  transfer: true,
                  billing_cycle: 'days',
                  enable_yearly_option: false,
                  yearly_price: '',
                  yearly_description: '',
                  fallback_package_id: '',
                  feature_expiry_mode: {},
                  feature_days: {}
                }
              });
            }}
            className="w-full py-4 rounded-xl font-black text-black gold-bg shadow-xl shadow-gold-900/30 active:scale-[0.98] transition-all"
          >
            + เพิ่มแพ็คเกจใหม่
          </button>

          {/* Package List (drag to reorder) */}
          {allPackages.map(pkg => {
            const subCount = users.filter(u => getEffectiveUserSub(u.id).pkg?.id === pkg.id).length;
            const reorderPackages = (dragId, targetId) => {
              if (!dragId || !targetId || dragId === targetId) return;
              setAllPackages(prev => {
                const fromIdx = prev.findIndex(p => p.id === dragId);
                const toIdx = prev.findIndex(p => p.id === targetId);
                if (fromIdx === -1 || toIdx === -1) return prev;
                const next = [...prev];
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
                const withOrder = next.map((p, idx) => ({ ...p, sort_order: idx + 1 }));
                latestPkgsRef.current = withOrder;
                pkgOrderDirtyRef.current = true;
                return withOrder;
              });
            };
            const finishPackageDrag = async () => {
              setDraggedPkgId(null);
              if (!pkgOrderDirtyRef.current) return;
              pkgOrderDirtyRef.current = false;
              const ordered = latestPkgsRef.current;
              await Promise.all(
                ordered.map((p, idx) =>
                  supabase.from('packages').update({ sort_order: idx + 1 }).eq('id', p.id)
                )
              );
              showNotification?.('บันทึกลำดับแพ็คเกจแล้ว', 'success');
            };
            return (
              <div
                key={pkg.id}
                data-pkg-id={pkg.id}
                draggable
                onDragStart={(e) => {
                  setDraggedPkgId(pkg.id);
                  pkgOrderDirtyRef.current = false;
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (draggedPkgId && draggedPkgId !== pkg.id) {
                    reorderPackages(draggedPkgId, pkg.id);
                  }
                }}
                onDragEnd={finishPackageDrag}
                className={`glass-dark p-5 rounded-xl border transition-all select-none ${
                  draggedPkgId === pkg.id
                    ? 'opacity-50 scale-95 border-gold-primary border-dashed'
                    : 'border-white/10'
                }`}
              >
                <div className="flex items-center gap-3 mb-3">
                  <div
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setDraggedPkgId(pkg.id);
                      pkgOrderDirtyRef.current = false;
                    }}
                    onTouchMove={(e) => {
                      if (!draggedPkgId) return;
                      const touch = e.touches?.[0];
                      if (!touch) return;
                      const el = document.elementFromPoint(touch.clientX, touch.clientY);
                      const card = el?.closest?.('[data-pkg-id]');
                      const targetId = card?.getAttribute?.('data-pkg-id');
                      if (targetId && targetId !== draggedPkgId) {
                        reorderPackages(draggedPkgId, targetId);
                      }
                    }}
                    onTouchEnd={finishPackageDrag}
                    className="p-1.5 -ml-1 text-gray-500 hover:text-gold-primary cursor-grab active:cursor-grabbing touch-none shrink-0 flex flex-col gap-1"
                    title="ลากเพื่อสลับตำแหน่ง"
                  >
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                  </div>
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${pkg.slug === 'free' ? 'bg-gray-500/20 text-gray-400' : pkg.slug === 'yearly' ? 'bg-gold-primary/20 text-gold-primary' : 'bg-blue-500/20 text-blue-400'}`}>
                    {pkg.slug === 'yearly' ? <Icons.Crown size={24} /> : pkg.slug === 'monthly' ? <Icons.Zap size={24} /> : <Icons.Package size={24} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-black text-white">{pkg.name}</span>
                      {pkg.is_default && <span className="px-2 py-0.5 rounded-lg gold-bg text-black text-[0.6875rem] font-black">เริ่มต้น</span>}
                      {!pkg.is_active && <span className="px-2 py-0.5 rounded-lg bg-red-500/20 text-red-400 text-[0.6875rem] font-black">ปิดใช้งาน</span>}
                      {pkg.user_visible === false && <span className="px-2 py-0.5 rounded-lg bg-yellow-500/20 text-yellow-400 text-[0.6875rem] font-black">ซ่อนจาก User</span>}
                    </div>
                    <div className="text-xs text-gray-500 font-bold truncate">
                      {pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0
                        ? 'รายเดือน / รายปี'
                        : pkg.description}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-black text-white">
                      {pkg.price === 0
                        ? 'ฟรี'
                        : pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0
                          ? `฿${Number(pkg.price).toLocaleString()} / ฿${Number(pkg.features.yearly_price).toLocaleString()}`
                          : formatCurrency(pkg.price)}
                    </div>
                    <div className="text-[0.6875rem] text-gray-500 font-bold">{subCount} สมาชิก</div>
                  </div>
                </div>

                <div className="flex gap-2 mt-3 pt-3 border-t border-white/5">
                  <button
                    onClick={() => {
                      const rawFeatures = pkg.features || {};
                      setEditingPkg(pkg.id);
                      setPkgForm({
                        name: pkg.name,
                        slug: pkg.slug,
                        price: String(pkg.price),
                        duration_days: String(pkg.duration_days),
                        description: pkg.description || '',
                        user_visible: pkg.user_visible !== false,
                        is_default: Boolean(pkg.is_default),
                        features: {
                          ...rawFeatures,
                          slip_reader: rawFeatures.slip_reader !== undefined ? Boolean(rawFeatures.slip_reader) : Boolean(rawFeatures.voice),
                          ai_chat: rawFeatures.ai_chat !== undefined ? Boolean(rawFeatures.ai_chat) : Boolean(rawFeatures.voice),
                          debt_manager: rawFeatures.debt_manager !== undefined ? Boolean(rawFeatures.debt_manager) : Boolean(rawFeatures.wallet_edit),
                          line_bot: rawFeatures.line_bot !== undefined ? Boolean(rawFeatures.line_bot) : Boolean(rawFeatures.slip_reader !== undefined ? rawFeatures.slip_reader : rawFeatures.voice),
                          billing_cycle: rawFeatures.billing_cycle || 'days',
                          enable_yearly_option: Boolean(rawFeatures.enable_yearly_option),
                          yearly_price: rawFeatures.yearly_price ? String(rawFeatures.yearly_price) : '',
                          yearly_description: rawFeatures.yearly_description || '',
                          fallback_package_id: rawFeatures.fallback_package_id || '',
                          feature_expiry_mode: rawFeatures.feature_expiry_mode || {},
                          feature_days: rawFeatures.feature_days || {}
                        }
                      });
                    }}
                    className="flex-1 py-2 bg-white/5 rounded-xl text-xs font-black text-gray-300 hover:bg-white/10 transition-all"
                  >
                    แก้ไข
                  </button>
                  <button
                    onClick={async () => {
                      await supabase.from('packages').update({ user_visible: !(pkg.user_visible !== false) }).eq('id', pkg.id);
                      fetchAdminData();
                    }}
                    className={`flex-1 py-2 rounded-xl text-xs font-black transition-all ${pkg.user_visible !== false ? 'bg-yellow-500/10 text-yellow-400 hover:bg-yellow-500/20' : 'bg-blue-500/10 text-blue-400 hover:bg-blue-500/20'}`}
                  >
                    {pkg.user_visible !== false ? 'ซ่อนจาก User' : 'แสดงให้ User'}
                  </button>
                  {pkg.slug !== 'free' && (
                    <button
                      onClick={async () => {
                        await supabase.from('packages').update({ is_active: !pkg.is_active }).eq('id', pkg.id);
                        fetchAdminData();
                      }}
                      className={`flex-1 py-2 rounded-xl text-xs font-black transition-all ${pkg.is_active ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20' : 'bg-green-500/10 text-green-400 hover:bg-green-500/20'}`}
                    >
                      {pkg.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                    </button>
                  )}
                  {pkg.slug !== 'free' && !pkg.is_default && (
                    <button
                      type="button"
                      title="ลบแพ็คเกจถาวร"
                      onClick={async () => {
                        // 1. Check if referenced as fallback_package_id by another package
                        const refPkg = allPackages.find(p => p.id !== pkg.id && p.features?.fallback_package_id === pkg.id);
                        if (refPkg) {
                          showNotification?.(`ลบไม่ได้: แพ็คเกจ "${refPkg.name}" ตั้งค่าแพ็คเกจนี้เป็นแพ็คเกจสำรองอยู่`, 'warning');
                          return;
                        }
                        // 2. Check active & historical subscriptions and payment requests
                        const [activeSubRes, allSubRes, payRes] = await Promise.all([
                          supabase.from('user_subscriptions').select('id', { count: 'exact', head: true }).eq('package_id', pkg.id).eq('status', 'active'),
                          supabase.from('user_subscriptions').select('id', { count: 'exact', head: true }).eq('package_id', pkg.id),
                          supabase.from('payment_requests').select('id', { count: 'exact', head: true }).eq('package_id', pkg.id)
                        ]);
                        const activeCount = activeSubRes.count || 0;
                        if (activeCount > 0) {
                          showNotification?.(`ลบไม่ได้: ยังมีสมาชิกใช้งานแพ็คเกจนี้อยู่ ${activeCount} คน กรุณาย้ายสมาชิกออกก่อน`, 'warning');
                          return;
                        }
                        const historyCount = (allSubRes.count || 0) + (payRes.count || 0);
                        if (historyCount > 0) {
                          showNotification?.('ลบถาวรไม่ได้: แพ็คเกจนี้มีประวัติการสมัคร/ชำระเงินในระบบแล้ว แนะนำใช้ "ปิดใช้งาน + ซ่อนจาก User" แทนครับ', 'warning');
                          return;
                        }
                        setConfirmState({
                          isOpen: true,
                          title: `ลบแพ็คเกจ "${pkg.name}"?`,
                          message: 'ยืนยันลบแพ็คเกจนี้ออกจากระบบถาวร? (ไม่พบสมาชิกหรือประวัติการชำระเงินที่ผูกอยู่)',
                          type: 'danger',
                          onConfirm: async () => {
                            setConfirmState(prev => ({ ...prev, isOpen: false }));
                            const { error } = await supabase.from('packages').delete().eq('id', pkg.id);
                            if (error) {
                              showNotification?.('ลบไม่สำเร็จ: ' + error.message, 'error');
                              return;
                            }
                            showNotification?.(`ลบแพ็คเกจ "${pkg.name}" เรียบร้อยแล้ว`, 'success');
                            fetchAdminData();
                          }
                        });
                      }}
                      className="px-2.5 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 transition-all shrink-0 flex items-center justify-center"
                    >
                      <Icons.Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Edit/Create Modal */}
          {editingPkg && (
            <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-end justify-center">
              <div className="bg-[#1a1a1a] w-full max-w-md rounded-t-[3rem] p-8 pb-36 animate-slide-up border-t border-white/10 shadow-2xl max-h-[90vh] overflow-y-auto">
                <h3 className="text-2xl font-black text-white mb-6 tracking-tight">
                  {editingPkg === 'new' ? 'เพิ่มแพ็คเกจใหม่' : 'แก้ไขแพ็คเกจ'}
                </h3>
                <div className="space-y-4">
                  <div>
                    <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">ชื่อแพ็คเกจ</label>
                    <input value={pkgForm.name} onChange={e => setPkgForm({ ...pkgForm, name: e.target.value })} className="w-full p-4 bg-white/5 border border-white/10 rounded-2xl outline-none font-black text-white focus:border-gold-primary/30 transition-all" placeholder="เช่น รายเดือน" />
                  </div>
                  <div>
                    <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">Slug (ภาษาอังกฤษ ห้ามซ้ำกับแพ็คเกจอื่น)</label>
                    <input value={pkgForm.slug} onChange={e => setPkgForm({ ...pkgForm, slug: e.target.value })} className="w-full p-4 bg-white/5 border border-white/10 rounded-2xl outline-none font-black text-white focus:border-gold-primary/30 transition-all" placeholder="เช่น free-ai-30d" />
                  </div>
                  {/* Dual Billing Option: Monthly + Yearly tabs inside the same package */}
                  <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-sm text-white font-black block">เปิดให้เลือก รายเดือน / รายปี ในแพ็คเกจนี้</span>
                        <span className="text-[0.6875rem] text-gray-500 font-bold">แพ็คเกจเดียว ฟีเจอร์เหมือนกัน สมาชิกสลับรายเดือนหรือรายปีได้</span>
                      </div>
                      <div
                        onClick={() => {
                          const next = !pkgForm.features?.enable_yearly_option;
                          setPkgPriceTab('monthly');
                          setPkgForm({
                            ...pkgForm,
                            duration_days: next ? '30' : pkgForm.duration_days,
                            features: {
                              ...pkgForm.features,
                              enable_yearly_option: next,
                              billing_cycle: next ? 'monthly' : (pkgForm.features?.billing_cycle || 'days')
                            }
                          });
                        }}
                        className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors shrink-0 ${pkgForm.features?.enable_yearly_option ? 'bg-green-500' : 'bg-gray-700'}`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${pkgForm.features?.enable_yearly_option ? 'translate-x-5' : 'translate-x-0'}`}></div>
                      </div>
                    </div>

                    {pkgForm.features?.enable_yearly_option && (
                      <div className="space-y-3 pt-2 border-t border-white/10">
                        <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
                          <button
                            type="button"
                            onClick={() => setPkgPriceTab('monthly')}
                            className={`py-2 rounded-lg text-xs font-black transition-all ${pkgPriceTab === 'monthly' ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'}`}
                          >
                            แท็บรายเดือน {Number(pkgForm.price) > 0 ? `(฿${Number(pkgForm.price).toLocaleString()})` : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPkgPriceTab('yearly')}
                            className={`py-2 rounded-lg text-xs font-black transition-all ${pkgPriceTab === 'yearly' ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'}`}
                          >
                            แท็บรายปี {Number(pkgForm.features?.yearly_price) > 0 ? `(฿${Number(pkgForm.features.yearly_price).toLocaleString()})` : ''}
                          </button>
                        </div>

                        {pkgPriceTab === 'monthly' ? (
                          <div className="space-y-1.5">
                            <label className="text-[0.6875rem] font-black text-gray-400 uppercase tracking-widest block">
                              ราคารายเดือน (บาท / เดือน)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={pkgForm.price}
                              onChange={e => setPkgForm({ ...pkgForm, price: e.target.value })}
                              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white focus:border-gold-primary/30 transition-all"
                              placeholder="เช่น 60"
                            />
                            <p className="text-[0.6875rem] text-gray-400 font-bold">
                              * สมาชิกที่เลือกรายเดือน จะหมดอายุในวันที่เดียวกันของเดือนถัดไปอัตโนมัติ
                            </p>
                            <label className="text-[0.6875rem] font-black text-gray-400 uppercase tracking-widest block pt-1">
                              คำอธิบาย (รายเดือน)
                            </label>
                            <input
                              value={pkgForm.description}
                              onChange={e => setPkgForm({ ...pkgForm, description: e.target.value })}
                              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-sm text-white focus:border-gold-primary/30 transition-all"
                              placeholder="เช่น ใช้งานเต็มรูปแบบ 1 เดือน"
                            />
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <label className="text-[0.6875rem] font-black text-gray-400 uppercase tracking-widest block">
                              ราคารายปี (บาท / ปี)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={pkgForm.features?.yearly_price ?? ''}
                              onChange={e => setPkgForm({
                                ...pkgForm,
                                features: {
                                  ...pkgForm.features,
                                  yearly_price: e.target.value ? Number(e.target.value) : ''
                                }
                              })}
                              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white focus:border-gold-primary/30 transition-all"
                              placeholder="เช่น 365"
                            />
                            <p className="text-[0.6875rem] text-gray-400 font-bold">
                              * สมาชิกที่เลือกรายปี จะหมดอายุในวันที่เดียวกันของปีถัดไปอัตโนมัติ
                            </p>
                            <label className="text-[0.6875rem] font-black text-gray-400 uppercase tracking-widest block pt-1">
                              คำอธิบาย (รายปี)
                            </label>
                            <input
                              value={pkgForm.features?.yearly_description ?? ''}
                              onChange={e => setPkgForm({
                                ...pkgForm,
                                features: {
                                  ...pkgForm.features,
                                  yearly_description: e.target.value
                                }
                              })}
                              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-sm text-white focus:border-gold-primary/30 transition-all"
                              placeholder="เช่น ใช้งานเต็มรูปแบบ 1 ปี ประหยัดคุ้มสุด"
                            />
                          </div>
                        )}

                        {Number(pkgForm.price) > 0 && Number(pkgForm.features?.yearly_price) > 0 && (() => {
                          const m12 = Number(pkgForm.price) * 12;
                          const y = Number(pkgForm.features.yearly_price);
                          const savePct = m12 > y ? Math.round(((m12 - y) / m12) * 100) : 0;
                          return (
                            <div className="px-3 py-2 rounded-xl bg-green-500/10 border border-green-500/20 text-[0.6875rem] font-bold text-green-400">
                              สรุปราคา: รายเดือน ฿{Number(pkgForm.price).toLocaleString()}/ด. • รายปี ฿{y.toLocaleString()}/ปี
                              {savePct > 0 ? ` (ประหยัด ${savePct}% จาก ฿${m12.toLocaleString()})` : ''}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  {!pkgForm.features?.enable_yearly_option && (
                    <>
                      <div>
                        <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">ราคา (บาท)</label>
                        <input type="number" value={pkgForm.price} onChange={e => setPkgForm({ ...pkgForm, price: e.target.value })} className="w-full p-4 bg-white/5 border border-white/10 rounded-2xl outline-none font-black text-white focus:border-gold-primary/30 transition-all" placeholder="0" />
                      </div>
                      <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
                        <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest block">ระยะเวลาแพ็คเกจ</label>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex gap-1.5 flex-wrap">
                            {[
                              { id: 'forever', label: 'ไม่หมดอายุ' },
                              { id: 'monthly', label: 'รายเดือน' },
                              { id: 'yearly', label: 'รายปี' },
                              { id: 'days', label: 'กำหนดวัน' }
                            ].map(opt => {
                              const curCycle = pkgForm.features?.billing_cycle || 'days';
                              const isForever = curCycle === 'days' && (parseInt(pkgForm.duration_days, 10) || 0) <= 0;
                              const isSelected =
                                opt.id === 'forever' ? isForever :
                                opt.id === 'days' ? (curCycle === 'days' && !isForever) :
                                curCycle === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    if (opt.id === 'forever') {
                                      setPkgForm({ ...pkgForm, duration_days: '0', features: { ...pkgForm.features, billing_cycle: 'days' } });
                                    } else if (opt.id === 'monthly') {
                                      setPkgForm({ ...pkgForm, duration_days: '30', features: { ...pkgForm.features, billing_cycle: 'monthly' } });
                                    } else if (opt.id === 'yearly') {
                                      setPkgForm({ ...pkgForm, duration_days: '365', features: { ...pkgForm.features, billing_cycle: 'yearly' } });
                                    } else {
                                      const cur = parseInt(pkgForm.duration_days, 10) || 0;
                                      setPkgForm({ ...pkgForm, duration_days: cur > 0 ? String(cur) : '30', features: { ...pkgForm.features, billing_cycle: 'days' } });
                                    }
                                  }}
                                  className={`px-2.5 py-1.5 rounded-xl text-xs font-black transition-all ${isSelected ? 'gold-bg text-black' : 'bg-white/5 text-gray-400'}`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          {(pkgForm.features?.billing_cycle || 'days') === 'days' && (parseInt(pkgForm.duration_days, 10) || 0) > 0 && (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                value={pkgForm.duration_days}
                                onChange={e => setPkgForm({ ...pkgForm, duration_days: e.target.value })}
                                className="w-20 px-2.5 py-1.5 bg-white/5 border border-white/10 rounded-xl text-center text-sm font-black text-white outline-none"
                                placeholder="30"
                              />
                              <span className="text-xs font-bold text-gray-400">วัน</span>
                            </div>
                          )}
                          {pkgForm.features?.billing_cycle === 'monthly' && (
                            <p className="text-[0.6875rem] text-gray-400 font-bold w-full">
                              * หมดอายุในวันที่เดียวกันของเดือนถัดไปอัตโนมัติ
                            </p>
                          )}
                          {pkgForm.features?.billing_cycle === 'yearly' && (
                            <p className="text-[0.6875rem] text-gray-400 font-bold w-full">
                              * หมดอายุในวันที่เดียวกันของปีถัดไปอัตโนมัติ
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                  {!pkgForm.features?.enable_yearly_option && (
                    <div>
                      <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">คำอธิบาย</label>
                      <input value={pkgForm.description} onChange={e => setPkgForm({ ...pkgForm, description: e.target.value })} className="w-full p-4 bg-white/5 border border-white/10 rounded-2xl outline-none font-black text-white focus:border-gold-primary/30 transition-all" placeholder="คำอธิบายแพ็คเกจ" />
                    </div>
                  )}
                  <div className="space-y-3">
                    <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest block">การแสดงผล & ค่าเริ่มต้น</label>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-white font-black">แสดงให้ User เห็น</span>
                      <div
                        onClick={() => setPkgForm({ ...pkgForm, user_visible: !pkgForm.user_visible })}
                        className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors ${pkgForm.user_visible ? 'bg-green-500' : 'bg-gray-700'}`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${pkgForm.user_visible ? 'translate-x-5' : 'translate-x-0'}`}></div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-sm text-white font-black block">แพ็คเกจเริ่มต้น (สมัครใหม่)</span>
                        <span className="text-[0.6875rem] text-gray-500 font-bold">กำหนดให้ผู้ใช้ที่สมัครใหม่ได้รับแพ็คเกจนี้ทันที</span>
                      </div>
                      <div
                        onClick={() => setPkgForm({ ...pkgForm, is_default: !pkgForm.is_default })}
                        className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors shrink-0 ${pkgForm.is_default ? 'bg-green-500' : 'bg-gray-700'}`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${pkgForm.is_default ? 'translate-x-5' : 'translate-x-0'}`}></div>
                      </div>
                    </div>

                    {/* Fallback package when this package expires */}
                    <div className="pt-1">
                      <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">
                        แพ็คเกจสำรองเมื่อหมดอายุ
                      </label>
                      <select
                        value={pkgForm.features?.fallback_package_id || ''}
                        onChange={e => setPkgForm({
                          ...pkgForm,
                          features: { ...pkgForm.features, fallback_package_id: e.target.value }
                        })}
                        className="w-full p-3.5 bg-white/5 border border-white/10 rounded-2xl outline-none font-bold text-xs text-white focus:border-gold-primary/30 transition-all"
                      >
                        <option value="" className="bg-[#1a1a1a]">ใช้แพ็คเกจเริ่มต้นของระบบ (อัตโนมัติ)</option>
                        {allPackages
                          .filter(p => p.id !== editingPkg)
                          .map(p => (
                            <option key={p.id} value={p.id} className="bg-[#1a1a1a]">
                              {p.name} {Number(p.price) === 0 ? '(ฟรี)' : `(฿${p.price})`}
                            </option>
                          ))}
                      </select>
                      <p className="text-[0.6875rem] text-gray-500 font-bold mt-1">
                        เมื่อแพ็คเกจนี้หมดอายุ ระบบจะสลับผู้ใช้ไปยังแพ็คเกจสำรองที่เลือกไว้โดยอัตโนมัติ
                      </p>
                    </div>
                  </div>
                  <div>
                    <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-3 block">ฟีเจอร์ & การหมดอายุรายฟีเจอร์</label>
                    <div className="space-y-3">
                      {[
                        { key: 'voice', label: 'สั่งงานด้วยเสียง' },
                        { key: 'slip_reader', label: 'อ่านสลิป AI' },
                        { key: 'ai_chat', label: 'แชทถาม AI วิเคราะห์การเงิน' },
                        { key: 'debt_manager', label: 'กู้-ยืม / บริหารหนี้' },
                        { key: 'line_bot', label: 'LINE OA Bot อ่านสลิป/ใบเสร็จ' },
                        { key: 'wallet_edit', label: 'จัดการกระเป๋าเงิน' },
                        { key: 'transfer', label: 'โอนเงินระหว่างกระเป๋า' },
                        { key: 'csv_export', label: 'ส่งออก CSV / PDF' },
                      ].map(f => {
                        const isOn = Boolean(pkgForm.features[f.key]);
                        const featureDays = pkgForm.features.feature_days || {};
                        const featureModes = pkgForm.features.feature_expiry_mode || {};
                        const daysVal = Number(featureDays[f.key]) || 0;
                        const currentMode = featureModes[f.key] || (daysVal > 0 ? 'days' : 'package');

                        const setModeAndDays = (mode, days) => {
                          setPkgForm({
                            ...pkgForm,
                            features: {
                              ...pkgForm.features,
                              feature_expiry_mode: {
                                ...featureModes,
                                [f.key]: mode
                              },
                              feature_days: {
                                ...featureDays,
                                [f.key]: days
                              }
                            }
                          });
                        };

                        return (
                          <div key={f.key} className="p-3 rounded-2xl bg-white/[0.03] border border-white/5 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-sm text-white font-black">{f.label}</span>
                              <div
                                onClick={() => setPkgForm({ ...pkgForm, features: { ...pkgForm.features, [f.key]: !isOn } })}
                                className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors ${isOn ? 'bg-green-500' : 'bg-gray-700'}`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${isOn ? 'translate-x-5' : 'translate-x-0'}`}></div>
                              </div>
                            </div>

                            {isOn && (
                              <div className="space-y-2 pt-2 border-t border-white/5">
                                <div className="flex flex-wrap gap-1.5">
                                  {[
                                    { id: 'never', label: 'ไม่หมดอายุ' },
                                    { id: 'package', label: 'หมดพร้อมแพ็คเกจ' },
                                    { id: 'days', label: 'กำหนดวัน' }
                                  ].map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        if (opt.id === 'days') {
                                          setModeAndDays('days', daysVal > 0 ? daysVal : 7);
                                        } else {
                                          setModeAndDays(opt.id, 0);
                                        }
                                      }}
                                      className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-black transition-all ${currentMode === opt.id ? 'gold-bg text-black' : 'bg-white/5 text-gray-400'}`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>

                                {currentMode === 'days' && (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={1}
                                      value={daysVal || 7}
                                      onChange={e => setModeAndDays('days', Math.max(1, parseInt(e.target.value, 10) || 1))}
                                      className="w-20 px-2 py-1 bg-white/5 border border-white/10 rounded-lg text-center text-xs font-black text-white outline-none"
                                    />
                                    <span className="text-xs font-bold text-gray-400">วัน</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="pt-4 space-y-3">
                    <button
                      onClick={async () => {
                        const cleanName = (pkgForm.name || '').trim();
                        const cleanSlug = (pkgForm.slug || '').trim().toLowerCase().replace(/\s+/g, '-');
                        if (!cleanName) {
                          showNotification?.('กรุณากรอกชื่อแพ็คเกจ', 'error');
                          return;
                        }
                        if (!cleanSlug) {
                          showNotification?.('กรุณากรอก Slug (ภาษาอังกฤษ เช่น free-ai-30d)', 'error');
                          return;
                        }
                        const isDuplicateSlug = allPackages.some(
                          p => (p.slug || '').toLowerCase() === cleanSlug && p.id !== editingPkg
                        );
                        if (isDuplicateSlug) {
                          showNotification?.(`Slug "${cleanSlug}" ถูกใช้งานแล้ว กรุณาตั้งชื่อใหม่ที่ไม่ซ้ำ (เช่น free-ai-30d)`, 'error');
                          return;
                        }

                        const normalizedFeatures = {
                          ...pkgForm.features,
                          max_wallets: pkgForm.features.wallet_edit ? 999 : 1
                        };
                        const existingPkg = editingPkg !== 'new' ? allPackages.find(p => p.id === editingPkg) : null;
                        const pkgData = {
                          name: cleanName,
                          slug: cleanSlug,
                          price: parseFloat(pkgForm.price) || 0,
                          duration_days: parseInt(pkgForm.duration_days) || 0,
                          description: pkgForm.description,
                          user_visible: pkgForm.user_visible,
                          is_default: Boolean(pkgForm.is_default),
                          features: normalizedFeatures,
                          sort_order: existingPkg ? (existingPkg.sort_order ?? allPackages.length + 1) : allPackages.length + 1
                        };

                        // Ensure only one default package exists
                        if (pkgData.is_default) {
                          await supabase.from('packages').update({ is_default: false }).neq('id', editingPkg === 'new' ? '' : editingPkg);
                        }

                        const res = editingPkg === 'new'
                          ? await supabase.from('packages').insert(pkgData)
                          : await supabase.from('packages').update(pkgData).eq('id', editingPkg);

                        if (res.error) {
                          const msg = res.error.message || '';
                          if (res.error.code === '23505' || msg.includes('packages_slug_key')) {
                            showNotification?.(`Slug "${cleanSlug}" ถูกใช้งานแล้ว กรุณาตั้งชื่อใหม่ที่ไม่ซ้ำ`, 'error');
                          } else if (msg.includes('is_default')) {
                            showNotification?.('กรุณารันไฟล์ supabase_package_features.sql ใน Supabase ก่อนบันทึก', 'error');
                          } else {
                            showNotification?.('บันทึกไม่สำเร็จ: ' + msg, 'error');
                          }
                          return;
                        }
                        showNotification?.('บันทึกแพ็คเกจเรียบร้อยแล้ว', 'success');
                        setEditingPkg(null);
                        fetchAdminData();
                      }}
                      className="w-full py-4 gold-bg text-black rounded-2xl font-black text-lg shadow-xl shadow-gold-900/20"
                    >
                      บันทึก
                    </button>
                    <button onClick={() => setEditingPkg(null)} className="w-full py-3 text-gray-500 font-black text-sm hover:text-white transition-colors">
                      ยกเลิก
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Promo Codes Management */}
          <PromoManager showNotification={showNotification} />
        </div>
      )}

      {/* Admin Bank / PromptPay Accounts View */}
      {activeView === 'banks' && (
        <div className="space-y-4">
          <button
            onClick={() => {
              setEditingBank('new');
              setBankForm({ bank_name: 'PromptPay', account_name: '', account_no: '', account_type: 'promptpay', is_active: true });
            }}
            className="w-full py-4 rounded-xl font-black text-black gold-bg shadow-xl shadow-gold-900/20 active:scale-[0.98] transition-all"
          >
            + เพิ่มบัญชีรับเงิน / PromptPay
          </button>

          {bankAccounts.length === 0 ? (
            <div className="glass-dark p-8 rounded-2xl border border-white/10 text-center text-xs text-gray-500 font-bold">
              ยังไม่มีบัญชีรับเงิน กด "+ เพิ่มบัญชีรับเงิน / PromptPay" เพื่อเปิดให้สมาชิกชำระเงิน
            </div>
          ) : (
            bankAccounts.map(acc => (
              <div key={acc.id} className={`glass-dark p-5 rounded-2xl border transition-all ${acc.is_active ? 'border-white/10' : 'border-white/5 opacity-60'}`}>
                {/* Top Row: Channel Badge & Status */}
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`px-2.5 py-0.5 rounded-lg text-[0.6875rem] font-black shrink-0 ${acc.account_type === 'promptpay' ? 'gold-bg text-black' : 'bg-blue-500/20 text-blue-500'}`}>
                      {acc.account_type === 'promptpay' ? 'PromptPay QR' : 'โอนธนาคาร'}
                    </span>
                    <span className="text-xs font-black text-white truncate">{acc.bank_name}</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black shrink-0 ${acc.is_active ? 'bg-green-500/15 text-green-500' : 'bg-white/5 text-gray-500'}`}>
                    {acc.is_active ? 'เปิดใช้งาน' : 'ปิดไว้'}
                  </span>
                </div>

                {/* Middle: Account Number & Account Name (full width, no overlap) */}
                <div className="space-y-1">
                  <div className="text-lg font-black gold-text tracking-wider break-all leading-snug">
                    {acc.account_no}
                  </div>
                  <div className="text-xs text-gray-400 font-bold truncate">
                    {acc.account_name}
                  </div>
                </div>

                {/* Bottom Action Bar */}
                <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-white/5">
                  <button
                    onClick={async () => {
                      await supabase.from('admin_bank_accounts').update({ is_active: !acc.is_active }).eq('id', acc.id);
                      fetchAdminData();
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all active:scale-95 ${acc.is_active ? 'bg-white/5 text-gray-400 hover:text-white' : 'bg-green-500/15 text-green-500'}`}
                  >
                    {acc.is_active ? 'ปิดการใช้งาน' : 'เปิดใช้งาน'}
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        setEditingBank(acc.id);
                        setBankForm({
                          bank_name: acc.bank_name,
                          account_name: acc.account_name,
                          account_no: acc.account_no,
                          account_type: acc.account_type,
                          is_active: acc.is_active !== false
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white/5 text-xs font-bold text-gray-400 hover:text-white flex items-center gap-1 transition-all active:scale-95"
                    >
                      <Icons.Edit size={13} />
                      <span>แก้ไข</span>
                    </button>
                    <button
                      onClick={() => {
                        openConfirm({
                          title: 'ลบบัญชีรับเงิน?',
                          message: `ยืนยันลบบัญชี ${acc.bank_name}\n${acc.account_no} (${acc.account_name})?`,
                          type: 'danger',
                          confirmText: 'ลบบัญชี',
                          onConfirm: async () => {
                            await supabase.from('admin_bank_accounts').delete().eq('id', acc.id);
                            showNotification?.('ลบบัญชีรับเงินเรียบร้อยแล้ว', 'success');
                            fetchAdminData();
                          }
                        });
                      }}
                      className="p-2 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-all active:scale-95"
                      title="ลบบัญชี"
                    >
                      <Icons.Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Payment Requests & Slip Approval View */}
      {activeView === 'payments' && (
        <div className="space-y-4">
          {paymentRequests.length === 0 ? (
            <div className="glass-dark p-8 rounded-2xl border border-white/10 text-center text-xs text-gray-500 font-bold">
              ยังไม่มีประวัติการส่งสลิปชำระเงิน
            </div>
          ) : (
            paymentRequests.map(req => {
              const reqUser = users.find(u => u.id === req.user_id);
              return (
                <div key={req.id} className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-black text-white text-sm">{reqUser?.name || reqUser?.email || req.user_id.slice(0, 8)}</div>
                      <div className="text-xs text-gray-400 font-bold">
                        แพ็คเกจ: {req.packages?.name || req.package_id} • {formatCurrency(req.amount)}
                      </div>
                      {req.trans_ref && (
                        <div className="text-[0.6875rem] text-gray-500 font-bold mt-0.5 break-all">Ref: {req.trans_ref}</div>
                      )}
                      {req.sender_name && (
                        <div className="text-[0.6875rem] text-gray-400 font-bold">ผู้โอน: {req.sender_name}</div>
                      )}
                      {req.rejection_reason && req.status !== 'approved' && (
                        <div className="text-[0.6875rem] text-amber-400 font-bold mt-1">หมายเหตุ: {req.rejection_reason}</div>
                      )}
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-black shrink-0 ${
                      req.status === 'approved' ? 'bg-green-500/20 text-green-400'
                        : req.status === 'rejected' ? 'bg-red-500/20 text-red-400'
                        : 'bg-amber-500/20 text-amber-400'
                    }`}>
                      {req.status === 'approved' ? 'อนุมัติแล้ว' : req.status === 'rejected' ? 'ปฏิเสธ' : 'รอตรวจ'}
                    </span>
                  </div>

                  {req.status === 'pending' && (
                    <div className="flex gap-2 pt-2 border-t border-white/5">
                      <button
                        onClick={async () => {
                          const now = new Date();
                          const reqPkg = req.packages || allPackages.find(p => p.id === req.package_id);
                          const cycle = reqPkg?.features?.billing_cycle || 'days';
                          const days = Number(reqPkg?.duration_days) || 0;
                          const hasExpiry = cycle === 'monthly' || cycle === 'yearly' || days > 0;

                          // Carry over remaining days if renewing the same active package early
                          const { data: currentSub } = await supabase
                            .from('user_subscriptions')
                            .select('package_id, expires_at')
                            .eq('user_id', req.user_id)
                            .eq('status', 'active')
                            .order('created_at', { ascending: false })
                            .limit(1)
                            .maybeSingle();

                          let baseMs = now.getTime();
                          if (hasExpiry && currentSub?.package_id === req.package_id && currentSub?.expires_at) {
                            const existingExpMs = new Date(currentSub.expires_at).getTime();
                            if (!isNaN(existingExpMs) && existingExpMs > baseMs) {
                              baseMs = existingExpMs;
                            }
                          }
                          const expiresAt = hasExpiry ? computePackageExpiryIso(new Date(baseMs), reqPkg) : null;

                          await supabase.from('user_subscriptions')
                            .update({ status: 'cancelled' })
                            .eq('user_id', req.user_id)
                            .eq('status', 'active');

                          await supabase.from('user_subscriptions').insert({
                            user_id: req.user_id,
                            package_id: req.package_id,
                            status: 'active',
                            started_at: now.toISOString(),
                            expires_at: expiresAt,
                            payment_amount: req.amount,
                            payment_method: 'manual_approved'
                          });

                          await supabase.from('payment_requests')
                            .update({ status: 'approved', verified_at: now.toISOString() })
                            .eq('id', req.id);

                          fetchAdminData();
                        }}
                        className="flex-1 py-2.5 gold-bg text-black rounded-xl font-black text-xs active:scale-95 transition-all"
                      >
                        อนุมัติ & เปิดแพ็คเกจ
                      </button>
                      <button
                        onClick={async () => {
                          await supabase.from('payment_requests')
                            .update({ status: 'rejected', rejection_reason: 'Admin ปฏิเสธรายการ' })
                            .eq('id', req.id);
                          fetchAdminData();
                        }}
                        className="px-4 py-2.5 bg-red-500/15 text-red-400 border border-red-500/30 rounded-xl font-black text-xs active:scale-95 transition-all"
                      >
                        ปฏิเสธ
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* AI Engine Settings & Benchmark View */}
      {activeView === 'ai' && (
        <div className="space-y-5">
          {/* OpenRouter Credits & App Key Usage */}
          <div className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white">เครดิตและค่าใช้จ่าย OpenRouter (Jev)</h3>
                <p className="text-xs text-gray-500 font-bold">ดึงข้อมูลสดจาก OpenRouter API (~35 ฿/USD)</p>
              </div>
              <button
                type="button"
                disabled={openRouterLoading}
                onClick={fetchOpenRouterUsage}
                className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-gray-300 hover:text-white active:scale-95 transition-all disabled:opacity-50"
              >
                {openRouterLoading ? '...' : 'รีเฟรช'}
              </button>
            </div>

            {!openRouterUsage ? (
              <div className="text-xs text-gray-500 font-bold py-2">กำลังโหลดยอด OpenRouter...</div>
            ) : !openRouterUsage.success ? (
              <div className="text-xs text-amber-400 font-bold py-2">
                {openRouterUsage.error || 'ไม่สามารถดึงข้อมูล OpenRouter ได้'}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[0.6875rem] text-gray-500 font-bold">ใช้ไปทั้งหมด (Key แอปนี้)</div>
                  <div className="text-sm font-black gold-text mt-0.5">
                    ${openRouterUsage.key.usage.toFixed(5)}
                  </div>
                  <div className="text-[0.6875rem] text-gray-400 font-bold">
                    ~฿{(openRouterUsage.key.usage * 35).toFixed(4)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[0.6875rem] text-gray-500 font-bold">ใช้ไปวันนี้ / เดือนนี้</div>
                  <div className="text-sm font-black text-white mt-0.5">
                    ${openRouterUsage.key.usageDaily.toFixed(5)}
                  </div>
                  <div className="text-[0.6875rem] text-gray-400 font-bold">
                    เดือนนี้ ${openRouterUsage.key.usageMonthly.toFixed(5)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[0.6875rem] text-gray-500 font-bold">เครดิตคงเหลือ (บัญชี)</div>
                  <div className="text-sm font-black text-green-500 mt-0.5">
                    ${openRouterUsage.credits.remaining.toFixed(2)}
                  </div>
                  <div className="text-[0.6875rem] text-gray-400 font-bold">
                    ~฿{(openRouterUsage.credits.remaining * 35).toFixed(0)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[0.6875rem] text-gray-500 font-bold">ยอดใช้รวมทั้งบัญชี</div>
                  <div className="text-sm font-black text-white mt-0.5">
                    ${openRouterUsage.credits.totalUsage.toFixed(2)}
                  </div>
                  <div className="text-[0.6875rem] text-gray-400 font-bold">
                    จากเครดิต ${openRouterUsage.credits.totalCredits.toFixed(2)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Per-User Monthly Jev AI Cost Breakdown */}
          {(() => {
            const monthOpts = [{ value: 'all', label: 'ทุกเดือน (สะสม)' }];
            const now = new Date();
            for (let i = 0; i < 12; i++) {
              const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
              const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              const label = d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
              monthOpts.push({ value: ym, label });
            }

            const monthFilteredLogs = aiLogs.filter(row => {
              if (aiCostMonth === 'all') return true;
              if (!row.created_at) return false;
              const d = new Date(row.created_at);
              const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              return ym === aiCostMonth;
            });

            const monthTotalCost = monthFilteredLogs.reduce((s, r) => s + (Number(r.cost_usd) || 0), 0);
            const isJevProvider = (p) => p === 'jev_only' || p === 'hybrid_jev' || p === 'slip_jev';
            const monthJevCalls = monthFilteredLogs.filter(r => isJevProvider(r.provider)).length;

            const byUser = monthFilteredLogs.reduce((acc, row) => {
              const uid = row.user_id || 'anonymous';
              if (!acc[uid]) acc[uid] = { uid, calls: 0, jevCalls: 0, tokens: 0, costUsd: 0 };
              acc[uid].calls++;
              if (isJevProvider(row.provider)) acc[uid].jevCalls++;
              acc[uid].tokens += Number(row.input_tokens) || 0;
              acc[uid].costUsd += Number(row.cost_usd) || 0;
              return acc;
            }, {});
            const userList = Object.values(byUser).sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

            return (
              <div className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-white">ค่าใช้จ่าย Jev AI แยกรายบุคคล</h3>
                    <p className="text-xs text-gray-500 font-bold">
                      รวม {monthJevCalls} ครั้ง • ${monthTotalCost.toFixed(6)} (~฿{(monthTotalCost * 35).toFixed(4)})
                    </p>
                  </div>
                  <select
                    value={aiCostMonth}
                    onChange={e => setAiCostMonth(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-xs font-bold text-white outline-none shrink-0"
                  >
                    {monthOpts.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {userList.length === 0 ? (
                  <div className="text-center py-5 text-xs text-gray-500 font-bold">
                    ยังไม่มีการใช้งาน AI ในเดือนที่เลือก
                  </div>
                ) : (
                  <div className="space-y-2">
                    {userList.map(item => {
                      const u = users.find(x => x.id === item.uid);
                      const displayName = u ? (u.name || u.email || u.username) : (item.uid === 'anonymous' ? 'ไม่ระบุผู้ใช้ (ก่อนอัปเดต)' : item.uid.slice(0, 8));
                      return (
                        <div key={item.uid} className="p-3.5 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-black text-white truncate">{displayName}</div>
                            <div className="text-[0.6875rem] text-gray-400 font-bold mt-0.5">
                              Jev {item.jevCalls} ครั้ง (รวม {item.calls}) {item.tokens > 0 ? `• ${item.tokens.toLocaleString()} tokens` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-black gold-text">${item.costUsd.toFixed(6)}</div>
                            <div className="text-[0.6875rem] text-gray-400 font-bold">~฿{(item.costUsd * 35).toFixed(4)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Provider Selector */}
          <div className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white">เครื่องยนต์ AI หลักของระบบ</h3>
                <p className="text-xs text-gray-500 font-bold">สลับใช้งานได้ทันทีโดยไม่ต้อง deploy ใหม่</p>
              </div>
              {aiSaving && <span className="text-[0.6875rem] font-black gold-text">กำลังบันทึก...</span>}
            </div>

            <div className="space-y-2.5">
              {[
                {
                  id: 'gemini_groq',
                  title: 'Gemini 2.5 + Groq (เดิม)',
                  desc: 'ครบจบในครั้งเดียว เก่งภาษาพูดไทย วันที่ และสรุปบันทึก'
                },
                {
                  id: 'hybrid_jev',
                  title: 'Hybrid (Gemini + TypeSafe Jev 1.13)',
                  desc: 'Gemini ดึงตัวเลข/วันที่/บันทึก + Jev ตัดสินใจจัดหมวดหมู่พร้อม % ความมั่นใจ'
                },
                {
                  id: 'jev_only',
                  title: 'TypeSafe Jev 1.13 ล้วน',
                  desc: 'โค้ดดึงตัวเลข/วันที่ + Jev จัดหมวดหมู่ (เร็วและประหยัด $0.042/1M input)'
                }
              ].map(opt => {
                const isSelected = aiProvider === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={aiSaving}
                    onClick={async () => {
                      setAiSaving(true);
                      const { error } = await supabase
                        .from('app_settings')
                        .upsert({ key: 'ai_provider', value: opt.id, updated_at: new Date().toISOString() }, { onConflict: 'key' });
                      setAiSaving(false);
                      if (error) {
                        showNotification?.('บันทึกไม่สำเร็จ (ตรวจสอบว่ารัน supabase_ai_settings.sql แล้ว): ' + error.message, 'error');
                        return;
                      }
                      setAiProvider(opt.id);
                      showNotification?.(`เปลี่ยน AI หลักเป็น ${opt.title} แล้ว`, 'success');
                    }}
                    className={`w-full p-4 rounded-xl border text-left transition-all flex items-start gap-3 ${
                      isSelected ? 'bg-white/5 border-gold-primary/50' : 'bg-white/[0.02] border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${isSelected ? 'border-gold-primary' : 'border-gray-600'}`}>
                      {isSelected && <div className="w-2 h-2 rounded-full gold-bg"></div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-white">{opt.title}</div>
                      <div className="text-xs text-gray-500 font-bold mt-0.5 leading-relaxed">{opt.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Jev AI Confidence Threshold Setting */}
          {(aiProvider === 'jev_only' || aiProvider === 'hybrid_jev') && (
            <div className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-white">เกณฑ์ความมั่นใจ Jev AI</h3>
                  <p className="text-xs text-gray-500 font-bold leading-snug mt-0.5">
                    ถ้า Jev มั่นใจต่ำกว่าเกณฑ์นี้ จะไม่เดาหมวดหมู่เอง (ใช้ "อื่นๆ" หรือให้ผู้ใช้เลือกเอง)
                  </p>
                </div>
                <span className="px-3 py-1 rounded-xl gold-bg text-black text-sm font-black shrink-0">
                  {jevConfidence}%
                </span>
              </div>

              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={jevConfidence}
                onChange={e => setJevConfidence(parseInt(e.target.value, 10))}
                className="w-full accent-[#DFBE6F] cursor-pointer"
              />

              <div className="grid grid-cols-5 gap-1.5">
                {[60, 70, 75, 80, 90].map(pct => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setJevConfidence(pct)}
                    className={`py-2 rounded-xl text-xs font-black transition-all ${
                      jevConfidence === pct ? 'gold-bg text-black' : 'bg-white/5 text-gray-400 hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={aiSaving}
                onClick={async () => {
                  setAiSaving(true);
                  const { error } = await supabase
                    .from('app_settings')
                    .upsert(
                      { key: 'jev_confidence_threshold', value: String(jevConfidence), updated_at: new Date().toISOString() },
                      { onConflict: 'key' }
                    );
                  setAiSaving(false);
                  if (error) {
                    showNotification?.('บันทึกเกณฑ์ความมั่นใจไม่สำเร็จ: ' + error.message, 'error');
                    return;
                  }
                  showNotification?.(`บันทึกเกณฑ์ความมั่นใจ Jev AI เป็น ${jevConfidence}% แล้ว`, 'success');
                }}
                className="w-full py-3 gold-bg text-black rounded-xl text-xs font-black shadow-lg active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {aiSaving ? 'กำลังบันทึก...' : `บันทึกเกณฑ์ความมั่นใจ (${jevConfidence}%)`}
              </button>
            </div>
          )}

          {/* OpenRouter Per-Task Model Selection */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3.5">
            <div>
              <h3 className="text-sm font-black text-white">ตั้งค่าโมเดล OpenRouter แยกตามงาน</h3>
              <p className="text-xs text-gray-500 font-bold mt-0.5">
                เลือกโมเดลสำหรับแต่ละฟีเจอร์ได้อิสระ (ค่าเริ่มต้นเป็นรุ่นที่คุ้มและแม่นภาษาไทยที่สุด)
              </p>
            </div>

            {/* Routing Mode Toggle */}
            <div className="space-y-1.5">
              <label className="text-xs font-black text-gray-500">โหมดการใช้งาน OpenRouter</label>
              <div className="grid grid-cols-2 gap-2 bg-white/5 p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setOrRoutingMode('fallback')}
                  className={`py-2 px-2 rounded-lg text-xs font-black transition-all ${
                    orRoutingMode === 'fallback' ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  ใช้ฟรี Gemini ก่อน + สำรอง OR
                </button>
                <button
                  type="button"
                  onClick={() => setOrRoutingMode('openrouter_first')}
                  className={`py-2 px-2 rounded-lg text-xs font-black transition-all ${
                    orRoutingMode === 'openrouter_first' ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  ใช้ OpenRouter เป็นหลัก
                </button>
              </div>
            </div>

            {/* Per-task Model Dropdowns */}
            {[
              { key: 'vision', label: 'วิเคราะห์ภาพ (สลิป / ใบเสร็จ / บิล)', options: OPENROUTER_MODEL_OPTIONS.vision },
              { key: 'audio', label: 'วิเคราะห์เสียง (อัดเสียงพูดภาษาไทย)', options: OPENROUTER_MODEL_OPTIONS.audio },
              { key: 'chat', label: 'ตอบคำถามการเงิน (ถาม Jodjang AI)', options: OPENROUTER_MODEL_OPTIONS.chat },
              { key: 'text', label: 'วิเคราะห์ข้อความ & อื่นๆ', options: OPENROUTER_MODEL_OPTIONS.text }
            ].map(item => (
              <div key={item.key} className="space-y-1">
                <label className="text-xs font-black text-gray-400">{item.label}</label>
                <select
                  value={orModels[item.key]}
                  onChange={e => setOrModels(prev => ({ ...prev, [item.key]: e.target.value }))}
                  className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs outline-none focus:border-gold-primary/40"
                >
                  {item.options.map(opt => (
                    <option key={opt.value} value={opt.value} className="bg-[#1a1a1a]">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            <button
              type="button"
              disabled={aiSaving}
              onClick={async () => {
                setAiSaving(true);
                const nowIso = new Date().toISOString();
                const rows = [
                  { key: 'or_routing_mode', value: orRoutingMode, updated_at: nowIso },
                  { key: 'or_model_vision', value: orModels.vision, updated_at: nowIso },
                  { key: 'or_model_audio', value: orModels.audio, updated_at: nowIso },
                  { key: 'or_model_chat', value: orModels.chat, updated_at: nowIso },
                  { key: 'or_model_text', value: orModels.text, updated_at: nowIso }
                ];
                const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
                setAiSaving(false);
                if (error) {
                  showNotification?.('บันทึกโมเดล OpenRouter ไม่สำเร็จ: ' + error.message, 'error');
                  return;
                }
                showNotification?.('บันทึกการตั้งค่าโมเดล OpenRouter เรียบร้อยแล้ว', 'success');
              }}
              className="w-full py-3 gold-bg text-black rounded-xl text-xs font-black shadow-lg active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {aiSaving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าโมเดล OpenRouter'}
            </button>
          </div>

          {/* Live Side-by-Side Benchmark */}
          <div className="glass-dark p-5 rounded-2xl border border-white/10 space-y-3">
            <div>
              <h3 className="text-sm font-black text-white">ทดสอบเปรียบเทียบสด (Gemini vs Jev)</h3>
              <p className="text-xs text-gray-500 font-bold">พิมพ์ประโยคเพื่อเทียบความเร็วและผลลัพธ์พร้อมกัน</p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={benchText}
                onChange={e => setBenchText(e.target.value)}
                placeholder="เช่น ซื้อไก่ทอด 50 บาทเมื่อวาน"
                className="flex-1 min-w-0 p-3 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-gold-primary/40"
              />
              <button
                type="button"
                disabled={benchLoading || !benchText.trim()}
                onClick={async () => {
                  setBenchLoading(true);
                  setBenchResult(null);
                  const adminCats = allCategories.filter(c => c.user_id === user?.id);
                  const sampleCats = adminCats.length > 0 ? adminCats : [
                    { name: 'อาหาร', type: 'expense' },
                    { name: 'เดินทาง', type: 'expense' },
                    { name: 'ช้อปปิ้ง', type: 'expense' },
                    { name: 'การศึกษา', type: 'expense' },
                    { name: 'อื่นๆ', type: 'expense' },
                    { name: 'เงินเดือน', type: 'income' }
                  ];
                  const [gemRes, jevRes] = await Promise.all([
                    processWithGemini(benchText, sampleCats, { overrideProvider: 'gemini_groq', skipLog: true }),
                    processWithGemini(benchText, sampleCats, { overrideProvider: 'jev_only', skipLog: true })
                  ]);
                  setBenchResult({ gemini: gemRes, jev: jevRes });
                  setBenchLoading(false);
                }}
                className="px-4 py-3 gold-bg text-black rounded-xl font-black text-xs shrink-0 active:scale-95 transition-all disabled:opacity-50"
              >
                {benchLoading ? '...' : 'ทดสอบ'}
              </button>
            </div>

            {benchResult && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                {[
                  { label: 'Gemini / Groq', res: benchResult.gemini },
                  { label: 'TypeSafe Jev', res: benchResult.jev }
                ].map(item => (
                  <div key={item.label} className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black gold-text truncate">{item.label}</span>
                      {item.res?.meta?.latencyMs !== undefined && (
                        <span className="text-[0.6875rem] font-bold text-gray-400 shrink-0">{item.res.meta.latencyMs}ms</span>
                      )}
                    </div>
                    {item.res?.success && item.res.data ? (
                      <div className="text-xs space-y-1 font-bold">
                        <div className="text-white">
                          {item.res.data.type === 'income' ? 'รายรับ' : 'รายจ่าย'} • {formatCurrency(item.res.data.amount || 0)}
                        </div>
                        <div className="text-gray-400 truncate">หมวด: <span className="text-white">{item.res.data.categoryName}</span></div>
                        <div className="text-gray-500">วันที่: {formatThaiDate(item.res.data.date)}</div>
                        {item.res.meta?.confidence != null && (
                          <div className="text-green-500">มั่นใจ: {Math.round(item.res.meta.confidence * 100)}%</div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-red-400 font-bold break-words">
                        {item.res?.error || 'ไม่สำเร็จ'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bank Account Add/Edit Modal */}
      {editingBank && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setEditingBank(null)}>
          <div className="glass-dark w-full max-w-md rounded-2xl p-4 sm:p-5 border border-white/10 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-black text-white">
              {editingBank === 'new' ? 'เพิ่มบัญชีรับเงิน' : 'แก้ไขบัญชีรับเงิน'}
            </h3>

            <div className="flex gap-2 bg-white/5 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setBankForm({ ...bankForm, account_type: 'promptpay', bank_name: 'PromptPay' })}
                className={`flex-1 py-2.5 rounded-lg font-black text-xs transition-all ${bankForm.account_type === 'promptpay' ? 'gold-bg text-black' : 'text-gray-400'}`}
              >
                PromptPay QR
              </button>
              <button
                type="button"
                onClick={() => setBankForm({ ...bankForm, account_type: 'bank', bank_name: bankForm.bank_name === 'PromptPay' ? 'กสิกรไทย (KBANK)' : bankForm.bank_name })}
                className={`flex-1 py-2.5 rounded-lg font-black text-xs transition-all ${bankForm.account_type === 'bank' ? 'gold-bg text-black' : 'text-gray-400'}`}
              >
                บัญชีธนาคาร
              </button>
            </div>

            <div>
              <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest">ธนาคาร / ช่องทาง</label>
              <select
                value={bankForm.bank_name}
                onChange={e => setBankForm({ ...bankForm, bank_name: e.target.value })}
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
              >
                {THAI_BANKS.map(b => (
                  <option key={b} value={b} className="bg-[#1a1a1a]">{b}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest">ชื่อบัญชี</label>
              <input
                type="text"
                value={bankForm.account_name}
                onChange={e => setBankForm({ ...bankForm, account_name: e.target.value })}
                placeholder="เช่น นายสมชาย ใจดี"
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
              />
            </div>

            <div>
              <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest">
                {bankForm.account_type === 'promptpay' ? 'เบอร์โทร 10 หลัก / เลขบัตร 13 หลัก / e-Wallet 15 หลัก' : 'เลขที่บัญชี'}
              </label>
              <input
                type="text"
                value={bankForm.account_no}
                onChange={e => setBankForm({ ...bankForm, account_no: e.target.value })}
                placeholder={bankForm.account_type === 'promptpay' ? '0812345678' : '123-4-56789-0'}
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none"
              />
              {bankForm.account_type === 'promptpay' && bankForm.account_no && !isPromptPayId(bankForm.account_no) && (
                <p className="text-[0.6875rem] text-amber-400 font-bold mt-1">
                  รูปแบบ PromptPay ต้องเป็นเบอร์โทร 10 หลัก (ขึ้นต้นด้วย 0), เลขบัตร 13 หลัก หรือ e-Wallet 15 หลัก
                </p>
              )}
            </div>

            <div className="pt-2 space-y-2">
              <button
                disabled={bankSaving || !bankForm.account_name.trim() || !bankForm.account_no.trim()}
                onClick={async () => {
                  setBankSaving(true);
                  const payload = {
                    bank_name: bankForm.bank_name,
                    account_name: bankForm.account_name.trim(),
                    account_no: bankForm.account_no.trim(),
                    account_type: bankForm.account_type,
                    is_active: bankForm.is_active
                  };
                  if (editingBank === 'new') {
                    await supabase.from('admin_bank_accounts').insert({ id: 'bank_' + generateId(), ...payload });
                  } else {
                    await supabase.from('admin_bank_accounts').update(payload).eq('id', editingBank);
                  }
                  setBankSaving(false);
                  setEditingBank(null);
                  fetchAdminData();
                }}
                className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm disabled:opacity-50"
              >
                {bankSaving ? 'กำลังบันทึก...' : 'บันทึกบัญชี'}
              </button>
              <button onClick={() => setEditingBank(null)} className="w-full py-2.5 text-gray-500 font-black text-xs hover:text-white">
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Package Modal */}
      {assigningUser && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-end justify-center"
          onClick={() => setAssigningUser(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-[#1a1a1a] w-full max-w-md rounded-t-3xl max-h-[88vh] flex flex-col animate-slide-up border-t border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-lg font-black text-white tracking-tight">กำหนดแพ็คเกจ</h3>
                <p className="text-xs text-gray-500 font-bold">กำหนดแพ็คเกจให้ผู้ใช้โดยไม่ต้องชำระเงิน</p>
              </div>
              <button
                type="button"
                onClick={() => setAssigningUser(null)}
                className="p-2 text-gray-500 hover:text-white transition-colors"
              >
                <Icons.X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              <div>
                <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-2 block">เลือกแพ็คเกจ</label>
                <div className="space-y-2">
                  {allPackages.map(pkg => {
                    const hasDual = Boolean(pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0 && Number(pkg.price) > 0);
                    const isSelected = assignPkgId === pkg.id;
                    return (
                      <div
                        key={pkg.id}
                        onClick={() => {
                          setAssignPkgId(pkg.id);
                          if (hasDual) {
                            setAssignCycle('monthly');
                            setAssignDays('');
                          } else {
                            const cycle = pkg.features?.billing_cycle || 'days';
                            if (cycle === 'days' && pkg.duration_days > 0) setAssignDays(String(pkg.duration_days));
                            else setAssignDays('');
                          }
                        }}
                        className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center gap-2.5 ${isSelected ? 'border-gold-primary bg-gold-primary/10' : 'border-white/10 bg-white/5 hover:border-white/20'}`}
                      >
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${pkg.slug === 'free' ? 'bg-gray-500/20 text-gray-400' : pkg.slug === 'yearly' ? 'bg-gold-primary/20 text-gold-primary' : 'bg-blue-500/20 text-blue-400'}`}>
                          {pkg.slug === 'yearly' ? <Icons.Crown size={18} /> : pkg.slug === 'monthly' ? <Icons.Zap size={18} /> : <Icons.Package size={18} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-black text-white truncate">{pkg.name}</div>
                          <div className="text-xs text-gray-500 font-bold truncate">
                            {hasDual
                              ? (isSelected && assignCycle === 'yearly' && pkg.features?.yearly_description
                                  ? pkg.features.yearly_description
                                  : (pkg.description || `฿${Number(pkg.price).toLocaleString()} / ฿${Number(pkg.features.yearly_price).toLocaleString()}`))
                              : (pkg.description || (pkg.price === 0 ? 'ฟรี' : formatCurrency(pkg.price)))}
                          </div>
                        </div>
                        {hasDual && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 bg-white/5 border border-white/10 p-0.5 rounded-lg shrink-0"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setAssignPkgId(pkg.id);
                                setAssignCycle('monthly');
                                setAssignDays('');
                              }}
                              className={`px-2.5 py-1 rounded-md text-xs font-black transition-all ${
                                isSelected && assignCycle === 'monthly'
                                  ? 'gold-bg text-black'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              เดือน
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAssignPkgId(pkg.id);
                                setAssignCycle('yearly');
                                setAssignDays('');
                              }}
                              className={`px-2.5 py-1 rounded-md text-xs font-black transition-all ${
                                isSelected && assignCycle === 'yearly'
                                  ? 'gold-bg text-black'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              ปี
                            </button>
                          </div>
                        )}
                        {isSelected && (
                          <div className="w-5 h-5 rounded-full gold-bg flex items-center justify-center shrink-0">
                            <Icons.Check size={12} className="text-black" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              {assignPkgId && allPackages.find(p => p.id === assignPkgId)?.slug !== 'free' && (() => {
                const selPkg = allPackages.find(p => p.id === assignPkgId);
                const selHasDual = Boolean(selPkg?.features?.enable_yearly_option && Number(selPkg?.features?.yearly_price) > 0 && Number(selPkg?.price) > 0);
                return (
                  <div>
                    <label className="text-[0.6875rem] font-black text-gray-500 uppercase tracking-widest mb-1 block">ระยะเวลา (วัน) - เว้นว่างใช้ค่าเริ่มต้นของแพ็คเกจ (0 = ไม่หมดอายุ)</label>
                    <input
                      type="number"
                      value={assignDays}
                      onChange={e => setAssignDays(e.target.value)}
                      className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white focus:border-gold-primary/30 transition-all"
                      placeholder={
                        selHasDual
                          ? (assignCycle === 'yearly' ? 'รายปี (หมดวันที่เดิมปีหน้า)' : 'รายเดือน (หมดวันที่เดิมเดือนหน้า)')
                          : String(selPkg?.duration_days || 0)
                      }
                    />
                  </div>
                );
              })()}
            </div>

            <div className="px-4 py-3.5 border-t border-white/10 space-y-2 shrink-0">
              <button
                onClick={async () => {
                  const pkg = allPackages.find(p => p.id === assignPkgId);
                  if (!pkg) return;

                  // Cancel existing active subscription
                  await supabase
                    .from('user_subscriptions')
                    .update({ status: 'cancelled' })
                    .eq('user_id', assigningUser)
                    .eq('status', 'active');

                  const now = new Date();
                  const hasDual = Boolean(pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0 && Number(pkg.price) > 0);
                  const effectivePkg = hasDual
                    ? {
                        ...pkg,
                        duration_days: assignCycle === 'yearly' ? 365 : 30,
                        features: {
                          ...(pkg.features || {}),
                          billing_cycle: assignCycle === 'yearly' ? 'yearly' : 'monthly'
                        }
                      }
                    : pkg;
                  const overrideDays = assignDays !== '' ? (parseInt(assignDays, 10) || 0) : null;
                  const expiresAt = computePackageExpiryIso(now, effectivePkg, overrideDays);

                  await supabase.from('user_subscriptions').insert({
                    user_id: assigningUser,
                    package_id: assignPkgId,
                    status: 'active',
                    started_at: now.toISOString(),
                    expires_at: expiresAt,
                    payment_amount: 0,
                    payment_method: 'admin_assigned'
                  });

                  showNotification?.(
                    `กำหนดแพ็คเกจ "${pkg.name}"${hasDual && overrideDays === null ? ` (${assignCycle === 'yearly' ? 'รายปี' : 'รายเดือน'})` : ''} เรียบร้อยแล้ว`,
                    'success'
                  );
                  setAssigningUser(null);
                  fetchAdminData();
                }}
                className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-base shadow-xl shadow-gold-900/20 active:scale-[0.98] transition-all"
              >
                ยืนยันกำหนดแพ็คเกจ
              </button>
              <button onClick={() => setAssigningUser(null)} className="w-full py-2 text-gray-500 font-black text-xs hover:text-white transition-colors">
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        type={confirmState.type}
        confirmText={confirmState.confirmText}
        onConfirm={async () => {
          const fn = confirmState.onConfirm;
          closeConfirm();
          if (fn) await fn();
        }}
        onCancel={closeConfirm}
      />
    </div>
  );
};

export default ScreenAdmin;
