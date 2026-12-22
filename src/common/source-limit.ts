const WINDOW_MS = 3_600_000;
const SWEEP_AT = 10_000;

export class SourceLimit {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly now: () => number = Date.now,
  ) {}

  retryAfterSeconds(source: string): number | null {
    const t = this.now();
    if (this.windows.size >= SWEEP_AT) {
      for (const [key, w] of this.windows) if (t - w.start >= WINDOW_MS) this.windows.delete(key);
    }
    const w = this.windows.get(source);
    if (!w || t - w.start >= WINDOW_MS) {
      this.windows.set(source, { start: t, count: 1 });
      return null;
    }
    w.count++;
    return w.count <= this.limit ? null : Math.max(1, Math.ceil((w.start + WINDOW_MS - t) / 1000));
  }
}
