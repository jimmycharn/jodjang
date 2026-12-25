import promptpayQr from 'promptpay-qr';

// Handle CJS/ESM interop
const generatePayload =
  typeof promptpayQr === 'function' ? promptpayQr : promptpayQr?.default;

/**
 * Check if an account number is a valid Thai PromptPay ID
 * (10-digit mobile starting with 0, 13-digit citizen/tax ID, or 15-digit e-Wallet ID)
 */
export function isPromptPayId(accountNo) {
  if (!accountNo) return false;
  const clean = String(accountNo).replace(/[^0-9]/g, '');
  return /^0\d{9}$/.test(clean) || /^\d{13}$/.test(clean) || /^\d{15}$/.test(clean);
}

/**
 * Generate a PromptPay-compatible EMVCo QR payload string.
 */
export function generatePromptPayPayload(id, amount) {
  const cleanId = String(id || '').replace(/[^0-9]/g, '');
  if (!isPromptPayId(cleanId) || !generatePayload) {
    return id || '';
  }

  try {
    const numAmount = Number(amount);
    return generatePayload(cleanId, {
      amount: numAmount > 0 ? numAmount : undefined,
    });
  } catch {
    return id || '';
  }
}
