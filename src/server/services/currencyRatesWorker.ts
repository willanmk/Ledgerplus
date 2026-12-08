import { Pool } from 'pg';
import { EventEmitter } from 'events';

export interface LiveRate {
  code: string;
  name: string;
  symbol: string;
  rate: number; // relative to the base currency (KES)
  lastUpdated: string;
}

export interface RatesSnapshot {
  base: string;
  rates: Record<string, LiveRate>;
  updatedAt: string;
}

const SEED_RATES: Array<{ code: string; name: string; symbol: string; rate: number }> = [
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', rate: 1 },
  { code: 'USD', name: 'US Dollar', symbol: '$', rate: 1 / 129.0 },
  { code: 'EUR', name: 'Euro', symbol: '€', rate: 1 / 140.3 },
  { code: 'GBP', name: 'British Pound', symbol: '£', rate: 1 / 163.5 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', rate: 1 / 6.97 },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh', rate: 1 / 0.302 },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', rate: 1 / 0.209 },
];

const BASE_CURRENCY = 'KES';
const TICK_INTERVAL_MS = 5000; // how often rates fluctuate
const MAX_FLUCTUATION = 0.004; // +/- 0.4% per tick, so it drifts realistically over time

/**
 * CurrencyRatesWorker
 *
 * Background worker that keeps a live, continuously-fluctuating set of
 * exchange rates (base currency: KES) in memory and persisted to the
 * `currencies` table. Every tick it nudges each non-base rate by a small
 * random amount (simulating real FX market movement) and notifies every
 * subscriber (used to push Server-Sent Events to connected clients), so the
 * whole app can react in real time without polling or reloading.
 */
export class CurrencyRatesWorker extends EventEmitter {
  private rates: Map<string, LiveRate> = new Map();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private pool: Pool) {
    super();
  }

  async start(): Promise<void> {
    await this.loadFromDb();
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((err) => console.error('[currency-worker] tick failed:', err));
    }, TICK_INTERVAL_MS);
    console.log(`✓ Currency rates worker started (base ${BASE_CURRENCY}, tick ${TICK_INTERVAL_MS}ms)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getSnapshot(): RatesSnapshot {
    const rates: Record<string, LiveRate> = {};
    for (const [code, rate] of this.rates) {
      rates[code] = rate;
    }
    return { base: BASE_CURRENCY, rates, updatedAt: new Date().toISOString() };
  }

  /** Convert an amount from one currency to another using the live rates. */
  convert(amount: number, from: string, to: string): number {
    if (from === to) return amount;
    const fromRate = this.rates.get(from)?.rate ?? 1;
    const toRate = this.rates.get(to)?.rate ?? 1;
    // rates are "1 unit of base = rate units of code", so base amount = amount / fromRate
    return (amount / fromRate) * toRate;
  }

  private async loadFromDb(): Promise<void> {
    try {
      const result = await this.pool.query(
        `SELECT code, name, symbol, exchange_rate, last_updated FROM currencies ORDER BY code`
      );

      if (result.rows.length === 0) {
        await this.seedDb();
        return this.loadFromDb();
      }

      for (const row of result.rows) {
        this.rates.set(row.code, {
          code: row.code,
          name: row.name,
          symbol: row.symbol,
          rate: parseFloat(row.exchange_rate),
          lastUpdated: new Date(row.last_updated).toISOString(),
        });
      }
    } catch (err) {
      // DB not ready / table missing - fall back to in-memory seed so the
      // app still has rates to show immediately.
      console.warn('[currency-worker] could not load rates from DB, using built-in seed:', (err as Error).message);
      for (const seed of SEED_RATES) {
        this.rates.set(seed.code, { ...seed, lastUpdated: new Date().toISOString() });
      }
    }
  }

  private async seedDb(): Promise<void> {
    for (const seed of SEED_RATES) {
      await this.pool.query(
        `INSERT INTO currencies (code, name, symbol, exchange_rate, last_updated)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (code) DO NOTHING`,
        [seed.code, seed.name, seed.symbol, seed.rate]
      );
      this.rates.set(seed.code, { ...seed, lastUpdated: new Date().toISOString() });
    }
  }

  private async tick(): Promise<void> {
    const now = new Date().toISOString();

    for (const [code, rate] of this.rates) {
      if (code === BASE_CURRENCY) continue;

      // Random walk: small +/- percentage drift each tick
      const drift = (Math.random() * 2 - 1) * MAX_FLUCTUATION;
      const newRate = Math.max(rate.rate * (1 + drift), 0.00000001);

      this.rates.set(code, { ...rate, rate: newRate, lastUpdated: now });

      // Fire-and-forget persistence; don't let a slow/failed write block the tick
      this.pool
        .query(`UPDATE currencies SET exchange_rate = $1, last_updated = $2 WHERE code = $3`, [newRate, now, code])
        .catch((err) => console.error(`[currency-worker] failed to persist rate for ${code}:`, err.message));
    }

    this.emit('update', this.getSnapshot());
  }
}
