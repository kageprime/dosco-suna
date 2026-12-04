import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { SubscriptionRowMeter, subscriptionProviderOf } from './subscription-switcher';

const model = (providerID: string, modelID: string) => ({ providerID, modelID, modelName: modelID });

describe('subscriptionProviderOf', () => {
  test('a Claude subscription model resolves to claude-agent; ChatGPT to codex; Antigravity to antigravity', () => {
    expect(subscriptionProviderOf(model('claude-agent', 'claude-opus-4-6'))).toBe('claude-agent');
    expect(subscriptionProviderOf(model('kortix', 'codex/gpt-5-3-codex'))).toBe('codex');
    expect(subscriptionProviderOf(model('antigravity', 'gemini-4-hydrogen'))).toBe('antigravity');
    expect(subscriptionProviderOf(model('openrouter', 'x'))).toBe(null);
  });
});

describe('SubscriptionRowMeter', () => {
  test('renders a bar in the tone hue and its label', () => {
    const html = renderToStaticMarkup(<SubscriptionRowMeter text="80% · Weekly" percent={80} tone="near" />);
    expect(html).toContain('80% · Weekly');
    expect(html).toContain('bg-kortix-orange');
    expect(html).toContain('width:80%');
  });
});
