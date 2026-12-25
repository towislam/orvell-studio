import type { adminEmailData } from '@/lib/order-emails';
import { freeTrial } from '@/lib/pricing-catalog';

// The words of the owner's Telegram messages, free of network code so they can be tested. They are sent as plain
// text (no formatting mode), so nothing a customer types can change how a message looks or add a hidden link.

export type TelegramMessage = { text: string; button?: { label: string; url: string } };

const line = (value: string, max = 200) => value.replace(/\s+/g, ' ').trim().slice(0, max);
const rows = (pairs: [string, string | undefined][]) => pairs.filter(([, value]) => value && line(value)).map(([name, value]) => `${name}: ${line(value!, 600)}`);

/** A new order, with the customer's details (owner's choice, 25 December 2026). The only message that carries them. */
export function newOrderMessage(order: ReturnType<typeof adminEmailData>): TelegramMessage {
  const trial = order.packageName.startsWith(freeTrial.name);
  return {
    text: [
      trial ? '🎁 New free trial' : '💷 New paid order',
      ...rows([
        ['Order', order.orderReference],
        ['Package', order.packageName],
        ['Edited photographs', order.photographs],
        ['Paid', order.amountPaid],
      ]),
      '',
      ...rows([
        ['Name', order.customerName],
        ['Business', order.businessName === order.customerName ? '' : order.businessName],
        ['Email', order.customerEmail],
        ['Phone', order.customerPhone],
        ['Style', order.stylePreferences],
      ]),
    ].join('\n'),
    button: { label: 'Open the order', url: order.orderUrl },
  };
}

/** Everything else: a heading and one short line, order references only. */
export function plainMessage(heading: string, detail: string, url: string, label: string): TelegramMessage {
  return { text: `${line(heading)}\n${line(detail, 1000)}`, button: { label, url } };
}
