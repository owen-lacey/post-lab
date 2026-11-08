import { describe, expect, it } from 'vitest';
import { choosePort, DEFAULT_PORT } from './port';

describe('choosePort', () => {
  it('uses --port first, then POST_LAB_PORT, then the default', () => {
    expect(choosePort('5000', { POST_LAB_PORT: '4999' })).toBe(5000);
    expect(choosePort(undefined, { POST_LAB_PORT: '4999' })).toBe(4999);
    expect(choosePort(undefined, {})).toBe(DEFAULT_PORT);
  });

  it.each(['', 'abc', '0', '65536', '4870.5', ' 4870'])(
    'rejects %j, naming its source',
    (value) => {
      expect(() => choosePort(value, {})).toThrow(`--port must be a whole number`);
      expect(() => choosePort(undefined, { POST_LAB_PORT: value })).toThrow(
        `POST_LAB_PORT must be a whole number from 1 to 65535, got "${value}".`,
      );
    },
  );
});
