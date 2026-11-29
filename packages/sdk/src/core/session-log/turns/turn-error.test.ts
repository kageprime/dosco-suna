/**
 * The store → sentence seam. A failed turn's error object is what the daemon
 * persists and the transcript reads; this file feeds that stored shape through
 * the same SDK calls `/debug/turn-error` uses and checks the two strings the UI
 * treats as different: the sentence in the row, the body in the fold.
 */
import { describe, expect, test } from 'bun:test';
import { sessionLogOfV1Rows } from '../v1-view';
import { sessionLogTurns } from './index';

function turnErrorOf(error: unknown) {
  const rows = [
    { info: { id: 'u', sessionID: 's', role: 'user', time: { created: 1 } }, parts: [] },
    { info: { id: 'a', sessionID: 's', role: 'assistant', parentID: 'u', time: { created: 2 }, error }, parts: [] },
  ];
  return sessionLogTurns(sessionLogOfV1Rows('s', 's', rows as never).threads[0]!)[0]!.error!;
}

// A Google 429 relayed verbatim by the gateway: no gateway envelope, only the
// provider's own body inside the daemon's `data.message`.
const body = {
  error: {
    code: 429,
    message: 'Individual quota reached. Please upgrade your subscription.',
    status: 'RESOURCE_EXHAUSTED',
    details: [{ reason: 'QUOTA_EXHAUSTED' }],
  },
};
const raw = `429: ${JSON.stringify(body)}`;
const stored = { name: 'UnknownError', code: 'rate_limit', data: { message: raw, statusCode: 429 } };

describe('SessionLogTurnError — a relayed provider 429', () => {
  test('the checkpoint reads a sentence, the disclosure keeps the body', () => {
    const turnError = turnErrorOf(stored);
    expect(turnError.message).toBe('Individual quota reached. Please upgrade your subscription.');
    expect(turnError.raw).toBe(raw);
  });

  test('the sentence never contains the serialized body', () => {
    expect(turnErrorOf(stored).message).not.toContain('{"error"');
  });
});
