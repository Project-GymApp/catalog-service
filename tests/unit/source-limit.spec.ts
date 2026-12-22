import { SourceLimit } from '../../src/common/source-limit';

describe('reads of one source in an hour', () => {
  it('refuses the one past the limit, says how long to wait, and starts again after the hour', () => {
    let t = 0;
    const limit = new SourceLimit(2, () => t);
    expect([limit.retryAfterSeconds('a'), limit.retryAfterSeconds('a')]).toEqual([null, null]);
    t = 600_000;
    expect(limit.retryAfterSeconds('a')).toBe(3000);
    expect(limit.retryAfterSeconds('b')).toBeNull();
    t = 3_600_000;
    expect(limit.retryAfterSeconds('a')).toBeNull();
  });
});
