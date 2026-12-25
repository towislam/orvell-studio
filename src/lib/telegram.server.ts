import type { TelegramMessage } from '@/lib/telegram';

// Sends the owner's own notifications to one private Telegram chat. Server only: reads TELEGRAM_BOT_TOKEN and
// TELEGRAM_CHAT_ID. Never throws, and never logs the address (it contains the token) or the message.

/** Keys sent by this running copy of the website. Best effort: Telegram has no idempotency keys of its own. */
const sentKeys = new Set<string>();

/** True only when Telegram accepted the message, so the caller can send the email instead when it did not. */
export async function sendTelegram(key: string, message: TelegramMessage): Promise<boolean> {
  const token = process.env['TELEGRAM_BOT_TOKEN'];
  const chat = process.env['TELEGRAM_CHAT_ID'];
  if (!token || !chat) return false;
  if (sentKeys.has(key)) return true;
  let outcome = 'failed';
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text: message.text.slice(0, 4000),
        link_preview_options: { is_disabled: true },
        ...(message.button ? { reply_markup: { inline_keyboard: [[{ text: message.button.label, url: message.button.url }]] } } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    outcome = response.ok ? 'sent' : `refused_${response.status}`;
  } catch { /* the error text can contain the address, so it is not kept */ }
  if (outcome === 'sent') {
    if (sentKeys.size > 500) sentKeys.clear();
    sentKeys.add(key);
  }
  (outcome === 'sent' ? console.info : console.error)('[telegram]', JSON.stringify({ key, outcome }));
  return outcome === 'sent';
}
