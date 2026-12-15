import { expect, test } from 'bun:test';
import { clock } from '../src/lib/labels';

test('a wait is told in minutes and whole seconds', () => {
    expect(clock(5_900)).toBe('0:05');
    expect(clock(59_999)).toBe('0:59');
    expect(clock(60_000)).toBe('1:00');
    expect(clock(125_000)).toBe('2:05');
});
