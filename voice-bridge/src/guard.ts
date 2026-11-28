export interface CallAbuseGuardOptions {
  maxCallsPerHourPerCaller: number;
  maxCallsPerDayPerCaller: number;
  maxConcurrentCalls: number;
  blockedCallerNumbers: string[];
}

export type RejectReason =
  | 'blocked'
  | 'concurrency_limit'
  | 'hourly_rate_limit'
  | 'daily_rate_limit';

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

function normalizeCallerKey(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return 'anonymous';
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+${digits}`;
}

export class CallAbuseGuard {
  private readonly opts: CallAbuseGuardOptions;
  private readonly blockedSet: Set<string>;
  private readonly callerHistory = new Map<string, number[]>();
  private activeCalls = 0;

  constructor(opts: CallAbuseGuardOptions) {
    this.opts = opts;
    this.blockedSet = new Set(
      opts.blockedCallerNumbers.map((n) => normalizeCallerKey(n)).filter((k) => k !== 'anonymous')
    );
  }

  getActiveCallCount(): number {
    return this.activeCalls;
  }

  acquireActiveCall(): boolean {
    if (this.activeCalls >= this.opts.maxConcurrentCalls) {
      return false;
    }
    this.activeCalls += 1;
    return true;
  }

  releaseActiveCall(): void {
    if (this.activeCalls > 0) {
      this.activeCalls -= 1;
    }
  }

  checkAndRecordInboundCall(
    callerNumber: string,
    nowMs: number = Date.now()
  ): { allowed: boolean; reason?: RejectReason } {
    const key = normalizeCallerKey(callerNumber);

    if (key !== 'anonymous' && this.blockedSet.has(key)) {
      return { allowed: false, reason: 'blocked' };
    }

    if (this.activeCalls >= this.opts.maxConcurrentCalls) {
      return { allowed: false, reason: 'concurrency_limit' };
    }

    const prev = this.callerHistory.get(key) || [];
    const recentDay = prev.filter((ts) => nowMs - ts < ONE_DAY_MS);
    const recentHourCount = recentDay.filter((ts) => nowMs - ts < ONE_HOUR_MS).length;

    if (recentHourCount >= this.opts.maxCallsPerHourPerCaller) {
      this.callerHistory.set(key, recentDay);
      return { allowed: false, reason: 'hourly_rate_limit' };
    }

    if (recentDay.length >= this.opts.maxCallsPerDayPerCaller) {
      this.callerHistory.set(key, recentDay);
      return { allowed: false, reason: 'daily_rate_limit' };
    }

    recentDay.push(nowMs);
    this.callerHistory.set(key, recentDay);

    // Prevent unbounded map growth in long-lived instances
    if (this.callerHistory.size > 1000) {
      for (const [k, list] of this.callerHistory.entries()) {
        const kept = list.filter((ts) => nowMs - ts < ONE_DAY_MS);
        if (kept.length === 0) {
          this.callerHistory.delete(k);
        } else {
          this.callerHistory.set(k, kept);
        }
      }
    }

    return { allowed: true };
  }
}

export async function terminateTwilioCall(opts: {
  accountSid: string;
  authToken: string;
  callSid: string;
}): Promise<boolean> {
  if (!opts.accountSid || !opts.authToken || !opts.callSid || opts.callSid === 'unknown') {
    return false;
  }
  try {
    const auth = Buffer.from(`${opts.accountSid}:${opts.authToken}`).toString('base64');
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      opts.accountSid
    )}/Calls/${encodeURIComponent(opts.callSid)}.json`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'Status=completed',
    });
    return res.ok;
  } catch (err) {
    console.warn('Twilio call termination failed:', err);
    return false;
  }
}
