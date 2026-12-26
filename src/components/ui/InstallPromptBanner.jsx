import { useState, useEffect } from 'react';
import { Icons } from './Icons';

const DISMISS_KEY = 'jodjang_install_dismissed_at';
const DISMISS_TTL_MS = 3 * 24 * 60 * 60 * 1000; // Hide for 3 days after dismiss

const isAlreadyInstalled = () => {
  if (typeof window === 'undefined') return true;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  );
};

const wasDismissedRecently = () => {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_TTL_MS;
  } catch {
    return false;
  }
};

const InstallPromptBanner = ({ showNotification }) => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [visible, setVisible] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isAlreadyInstalled() || wasDismissedRecently()) return;

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setVisible(true);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setVisible(false);
      showNotification?.('ติดตั้งแอป Jodjang เรียบร้อยแล้ว!', 'success');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [showNotification]);

  if (!visible || !deferredPrompt) return null;

  const handleInstallClick = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setVisible(false);
        setDeferredPrompt(null);
      }
    } catch (err) {
      console.error('PWA install prompt error:', err);
    } finally {
      setInstalling(false);
    }
  };

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed top-3 inset-x-0 z-[180] flex justify-center px-3 pointer-events-none">
      <div className="w-full max-w-md glass-dark rounded-2xl p-3.5 border border-gold-primary/40 shadow-2xl flex items-center gap-3 pointer-events-auto animate-slide-down">
        <img
          src="/icon-192.png"
          alt="Jodjang"
          className="w-11 h-11 rounded-xl shrink-0 shadow-md"
        />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-black text-white leading-tight">ติดตั้งแอป Jodjang</div>
          <div className="text-[11px] text-gray-400 font-bold leading-snug mt-0.5">
            เปิดใช้งานไว เต็มหน้าจอเหมือนแอปจริง
          </div>
        </div>
        <button
          type="button"
          onClick={handleInstallClick}
          disabled={installing}
          className="px-3.5 py-2 gold-bg text-black rounded-xl text-xs font-black shrink-0 active:scale-95 transition-all disabled:opacity-50"
        >
          {installing ? '...' : 'ติดตั้ง'}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="ปิด"
          className="p-1.5 text-gray-500 hover:text-white transition-colors shrink-0"
        >
          <Icons.X size={16} />
        </button>
      </div>
    </div>
  );
};

export default InstallPromptBanner;
