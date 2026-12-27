const VOICE_MODE_KEY = 'jodjang_voice_mode';
const MAX_RECORD_MS = 15000;

const pickSupportedAudioMime = () => {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg'
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return '';
};

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const recordWithMediaRecorder = async ({ controllerRef, onListeningChange, showNotification }) => {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    showNotification?.('เบราว์เซอร์นี้ไม่รองรับการอัดเสียง กรุณาเปิดใน Chrome/Safari', 'error');
    return null;
  }

  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const msg = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
      ? 'กรุณาอนุญาตการใช้ไมโครโฟนในการตั้งค่าเบราว์เซอร์'
      : 'ไม่สามารถเปิดไมโครโฟนได้ กรุณาเช็คว่าไม่มีแอปอื่นใช้ไมค์อยู่';
    showNotification?.(msg, 'error');
    return null;
  }

  const mimeType = pickSupportedAudioMime();
  let recorder;
  try {
    recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks = [];
  let maxTimer = null;

  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      if (maxTimer) clearTimeout(maxTimer);
      try {
        stream.getTracks().forEach(t => t.stop());
      } catch {
        // ignore
      }
      controllerRef.current = null;
      onListeningChange?.(false);
    };

    const finish = (val) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(val);
    };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onerror = () => {
      showNotification?.('เกิดข้อผิดพลาดขณะอัดเสียง กรุณาลองใหม่', 'error');
      finish(null);
    };

    recorder.onstop = async () => {
      try {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 400) {
          showNotification?.('ไม่ได้ยินเสียง กรุณากดค้างหรือพูดให้ชัดเจนแล้วแตะหยุด', 'error');
          finish(null);
          return;
        }
        const audioBase64 = await blobToBase64(blob);
        finish({ mode: 'audio', audioBase64, audioMimeType: finalMime });
      } catch {
        showNotification?.('ไม่สามารถอ่านไฟล์เสียงได้ กรุณาลองใหม่', 'error');
        finish(null);
      }
    };

    controllerRef.current = {
      stop: () => {
        try {
          if (recorder.state === 'recording') recorder.stop();
        } catch {
          finish(null);
        }
      }
    };

    try {
      recorder.start();
      onListeningChange?.(true);
      showNotification?.('🔴 กำลังอัดเสียง... พูดจบแล้วแตะปุ่มแดงอีกครั้ง');
      maxTimer = setTimeout(() => {
        if (recorder.state === 'recording') {
          try { recorder.stop(); } catch { finish(null); }
        }
      }, MAX_RECORD_MS);
    } catch {
      showNotification?.('ไม่สามารถเริ่มอัดเสียงได้ กรุณาลองใหม่', 'error');
      finish(null);
    }
  });
};

/**
 * Smart hybrid voice capture:
 * - Tries native SpeechRecognition first (fast, auto-stops on silence)
 * - Automatically falls back to MediaRecorder + Gemini Audio if SpeechRecognition
 *   is missing, fails, or silently terminates in < 900ms (known Android OEM/PWA bug)
 * - Remembers fallback mode in localStorage so subsequent taps turn RED immediately
 */
export const captureVoiceSmart = async ({ controllerRef, onListeningChange, showNotification }) => {
  const isLine = /Line/i.test(navigator.userAgent);
  if (isLine) {
    showNotification?.('LINE ไม่รองรับเสียง กรุณาเปิดใน Chrome/Safari', 'error');
    return null;
  }

  // If already listening/recording, stop current session
  if (controllerRef.current?.stop) {
    controllerRef.current.stop();
    return null;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let preferRecorder = false;
  try {
    preferRecorder = localStorage.getItem(VOICE_MODE_KEY) === 'recorder';
  } catch {
    preferRecorder = false;
  }

  if (preferRecorder || !SpeechRecognition) {
    return recordWithMediaRecorder({ controllerRef, onListeningChange, showNotification });
  }

  // Try native SpeechRecognition first
  const speechAttempt = await new Promise((resolve) => {
    let resolved = false;
    let startedAt = 0;
    let userStopped = false;
    const recognition = new SpeechRecognition();
    recognition.lang = 'th-TH';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    controllerRef.current = {
      stop: () => {
        userStopped = true;
        try { recognition.stop(); } catch { /* ignore */ }
      }
    };

    recognition.onstart = () => {
      startedAt = Date.now();
      onListeningChange?.(true);
      showNotification?.('🎤 กำลังฟัง... พูดรายการได้เลย');
    };

    recognition.onresult = (event) => {
      if (!resolved) {
        resolved = true;
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        resolve({ ok: true, transcript });
      }
    };

    recognition.onerror = (event) => {
      if (!resolved) {
        resolved = true;
        const errCode = event.error;
        if (errCode === 'no-speech') {
          resolve({ ok: false, error: 'no-speech', fallback: false });
        } else if (errCode === 'not-allowed') {
          resolve({ ok: false, error: 'not-allowed', fallback: false });
        } else if (errCode === 'aborted') {
          resolve({ ok: false, error: 'aborted', fallback: !userStopped && startedAt > 0 && Date.now() - startedAt < 900 });
        } else {
          // service-not-allowed, audio-capture, network, language-not-supported -> fallback to MediaRecorder
          resolve({ ok: false, error: errCode, fallback: true });
        }
      }
    };

    recognition.onend = () => {
      controllerRef.current = null;
      onListeningChange?.(false);
      if (!resolved) {
        resolved = true;
        const elapsed = startedAt ? Date.now() - startedAt : 0;
        // Detect Android bug: onstart fires then onend immediately fires (< 900ms) with no result/error
        const silentAndroidDeath = !userStopped && elapsed < 900;
        resolve({ ok: false, error: 'ended-empty', fallback: silentAndroidDeath });
      }
    };

    try {
      recognition.start();
    } catch {
      controllerRef.current = null;
      onListeningChange?.(false);
      resolved = true;
      resolve({ ok: false, error: 'start-failed', fallback: true });
    }
  });

  controllerRef.current = null;
  onListeningChange?.(false);

  if (speechAttempt.ok && speechAttempt.transcript?.trim()) {
    return { mode: 'speech', transcript: speechAttempt.transcript.trim() };
  }

  if (speechAttempt.fallback) {
    try {
      localStorage.setItem(VOICE_MODE_KEY, 'recorder');
    } catch {
      // ignore
    }
    return recordWithMediaRecorder({ controllerRef, onListeningChange, showNotification });
  }

  if (speechAttempt.error === 'no-speech') {
    showNotification?.('ไม่ได้ยินเสียง ลองพูดใหม่อีกครั้ง', 'error');
  } else if (speechAttempt.error === 'not-allowed') {
    showNotification?.('กรุณาอนุญาตการใช้ไมโครโฟนในการตั้งค่าเบราว์เซอร์', 'error');
  }

  return null;
};
