import type { Hotel } from '../config/loadConfig.js';
import { formatPrice } from '../utils/parsePrice.js';
import { logger } from '../utils/logger.js';
import type { StoredResult } from './storage.js';

/** Everything the notifier needs to render one alert. */
export interface NotificationContext {
  hotel: Hotel;
  current: StoredResult;
  previous: StoredResult | undefined;
  reasons: string[];
}

interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

// Discord embed colors.
const COLOR_GREEN = 0x2ecc71; // price drop / good news
const COLOR_BLUE = 0x3498db; // availability / recovery

/**
 * Send an embed-style message to a Discord Incoming Webhook.
 * Returns true on success. Never throws — delivery failure is logged so a
 * single bad webhook call doesn't abort the whole check run.
 */
export async function sendDiscordNotification(
  webhookUrl: string,
  ctx: NotificationContext,
): Promise<boolean> {
  const { hotel, current, previous, reasons } = ctx;

  const priceStr = formatPrice(current.price, hotel.currency);
  const prevStr = previous ? formatPrice(previous.price ?? null, hotel.currency) : 'N/A';
  const targetStr = Number.isFinite(hotel.targetPrice)
    ? formatPrice(hotel.targetPrice, hotel.currency)
    : 'not set';

  const diff =
    current.price != null && previous?.price != null
      ? current.price - previous.price
      : null;
  const diffStr =
    diff == null
      ? 'N/A'
      : `${diff > 0 ? '+' : ''}${formatPrice(diff, hotel.currency)}`;

  const fields: DiscordEmbedField[] = [
    { name: 'Current price', value: priceStr, inline: true },
    { name: 'Previous price', value: prevStr, inline: true },
    { name: 'Target price', value: targetStr, inline: true },
    { name: 'Difference', value: diffStr, inline: true },
    {
      name: 'Availability',
      value: current.available ? '✅ Available' : '❌ Unavailable',
      inline: true,
    },
    { name: 'Checked at', value: current.checkedAt, inline: true },
  ];

  const embed = {
    title: hotel.name,
    url: hotel.url,
    description: reasons.map((r) => `• ${r}`).join('\n'),
    color: reasons.some((r) => r.toLowerCase().includes('available'))
      ? COLOR_BLUE
      : COLOR_GREEN,
    fields,
    footer: { text: hotel.memo ? `memo: ${hotel.memo}` : 'findmyhotel' },
  };

  const body = {
    username: 'findmyhotel',
    embeds: [embed],
  };

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      logger.error(`Discord webhook returned ${res.status} ${res.statusText}: ${text}`);
      return false;
    }
    logger.info(`Discord notification sent for "${hotel.name}".`);
    return true;
  } catch (err) {
    logger.error(`Discord delivery failed for "${hotel.name}": ${(err as Error).message}`);
    return false;
  }
}
