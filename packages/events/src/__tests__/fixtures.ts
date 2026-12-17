import type { Mock } from 'vitest';
import type { Catalog } from '../envelope.js';

export interface TestData {
  'market.added': { marketId: string };
  'product.updated': { itemId: string; changes: string[] };
}

export const CATALOG: Catalog<TestData> = {
  'market.added': { version: 1, description: 'A market became publicly listed' },
  'product.updated': { version: 2, description: 'A live product changed' },
};

export const TOPIC = 'arn:aws:sns:ca-central-1:123456789012:test-dev-platform-events';

export function silentLogger(): { warn: Mock; error: Mock } {
  return { warn: vi.fn(), error: vi.fn() };
}
