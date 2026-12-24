import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ transition: false }));

// Only a direct import from our source goes through this mock: the one inside the d3 package does not.
vi.mock('d3-transition', () => {
  loaded.transition = true;
  return {};
});

it('imports d3-transition directly, because bundlers drop the import made by d3 7.9.2', async () => {
  await import('../src/index');
  expect(loaded.transition).toBe(true);
});
