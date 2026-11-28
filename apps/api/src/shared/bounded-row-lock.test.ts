import { beforeEach, describe, expect, mock, test } from 'bun:test';

let statements: string[] = [];
let executeError: Error | null = null;
let inTransaction = false;

/** Flatten a Drizzle SQL tree into the text Postgres would receive. */
function render(query: unknown): string {
  if (query === null || query === undefined) return '';
  if (typeof query !== 'object') return String(query);
  const node = query as { queryChunks?: unknown[]; value?: unknown; name?: unknown };
  if (Array.isArray(node.queryChunks)) return node.queryChunks.map(render).join(' ');
  if (Array.isArray(node.value)) return node.value.join('');
  if (node.value !== undefined) return String(node.value);
  if (node.name !== undefined) return String(node.name);
  return '';
}

mock.module('./db', () => ({
  db: {
    execute: async (query: unknown) => {
      statements.push(render(query));
      if (executeError) throw executeError;
      return [];
    },
  },
  withDbTransaction: async <T,>(action: () => Promise<T>): Promise<T> => action(),
  isInDbTransaction: () => inTransaction,
}));

const { BEST_EFFORT_LOCK_TIMEOUT_MS, isLockTimeoutError, withBoundedRowLock } = await import('./bounded-row-lock');

beforeEach(() => {
  statements = [];
  executeError = null;
  inTransaction = false;
});

describe('withBoundedRowLock', () => {
  test('sets a transaction-local lock_timeout before the write', async () => {
    expect(await withBoundedRowLock(async () => 'written')).toBe('written');
    expect(statements[0].replace(/\s+/g, ' ').trim()).toBe(
      `SET LOCAL lock_timeout = '${BEST_EFFORT_LOCK_TIMEOUT_MS}ms'`,
    );
  });

  test('returns null when the row lock cannot be acquired in time', async () => {
    // postgres.js puts the SQLSTATE on `cause`, not on the rejected Error.
    executeError = new Error('Failed query') as Error & { cause: { code: string } };
    (executeError as Error & { cause: { code: string } }).cause = { code: '55P03' };
    const work = mock(async () => 'written');

    expect(await withBoundedRowLock(work)).toBeNull();
    expect(work).not.toHaveBeenCalled();
  });

  test('rethrows every error that is not a lock timeout', async () => {
    const failure = new Error('connection lost') as Error & { cause: { code: string } };
    (failure as Error & { cause: { code: string } }).cause = { code: '08000' };
    executeError = failure;

    expect(withBoundedRowLock(async () => 'written')).rejects.toBe(failure);
  });

  test('leaves the caller\'s own transaction timeout alone', async () => {
    inTransaction = true;
    const work = mock(async () => 'written');

    expect(await withBoundedRowLock(work)).toBe('written');
    expect(work).toHaveBeenCalledTimes(1);
    expect(statements).toHaveLength(0);
  });
});

describe('isLockTimeoutError', () => {
  test('recognizes only SQLSTATE 55P03, including a nested cause', () => {
    expect(isLockTimeoutError({ code: '55P03' })).toBe(true);
    expect(isLockTimeoutError(new Error('Failed query', { cause: { code: '55P03' } }))).toBe(true);
    expect(isLockTimeoutError({ cause: { cause: { code: '55P03' } } })).toBe(true);
    expect(isLockTimeoutError({ code: '57014' })).toBe(false);
    expect(isLockTimeoutError(new Error('55P03'))).toBe(false);
    expect(isLockTimeoutError(null)).toBe(false);
  });
});
