import { describe, expect, it } from 'vitest';
import { formatViewportHash, parseViewportHash } from './viewport-hash';

describe('viewport hash', () => {
  it('round-trips a viewport, rounding pan to pixels and zoom to 3 places', () => {
    const hash = formatViewportHash({ x: -120.6, y: 45.2, zoom: 1.23456 });
    expect(hash).toBe('#-121,45,1.235');
    expect(parseViewportHash(hash)).toEqual({ x: -121, y: 45, zoom: 1.235 });
  });

  it.each(['', '#', '#1,2', '#a,b,c', '#1,2,0', '#1,2,-1', '#1,2,3,4'])('rejects %j', (hash) => {
    expect(parseViewportHash(hash)).toBeUndefined();
  });
});
