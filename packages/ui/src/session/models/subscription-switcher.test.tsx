import { describe, expect, test } from 'bun:test';
import type { SubscriptionUsage } from '@kortix/sdk';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { IntlTestProvider } from '../../test-utils/intl';
import {
  SubscriptionAccountZone,
  SubscriptionAccountsView,
  SubscriptionRowMeter,
  antigravityWindowId,
  modelQuotaWindow,
  peakBlockingWindow,
  subscriptionProviderOf,
} from './subscription-switcher';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const model = (providerID: string, modelID: string) => ({ providerID, modelID, modelName: modelID });

describe('subscriptionProviderOf', () => {
  test('a Claude subscription model resolves to claude-agent; ChatGPT to codex; Antigravity to antigravity', () => {
    expect(subscriptionProviderOf(model('claude-agent', 'claude-opus-4-6'))).toBe('claude-agent');
    expect(subscriptionProviderOf(model('kortix', 'codex/gpt-5-3-codex'))).toBe('codex');
    expect(subscriptionProviderOf(model('antigravity', 'gemini-4-hydrogen'))).toBe('antigravity');
    expect(subscriptionProviderOf(model('openrouter', 'x'))).toBe(null);
  });
});

describe('peakBlockingWindow', () => {
  const usage = (windows: Array<{ id: string; used_percent: number; resets_at?: string | null }>, limited = false): SubscriptionUsage => ({
    windows: windows.map((w) => ({ window_minutes: null, resets_at: null, ...w })),
    limited,
    observed_at: '2026-11-11T00:00:00Z',
    source: 'usage_endpoint',
  });

  test('the fullest window still in force that gates the login', () => {
    const u = usage([
      { id: 'five_hour', used_percent: 20 },
      { id: 'weekly', used_percent: 80 },
      { id: 'code_review', used_percent: 100 }, // never blocks
    ]);
    expect(peakBlockingWindow(u, Date.now(), 'claude-agent')?.used_percent).toBe(80);
  });

  test('a window whose reset passed no longer limits anything', () => {
    const u = usage([{ id: 'weekly', used_percent: 100, resets_at: '2020-01-01T00:00:00Z' }]);
    expect(peakBlockingWindow(u, Date.now(), 'claude-agent')).toBe(null);
  });

  test('antigravity falls back to the fullest active model quota window', () => {
    const u = usage([{ id: 'model_gemini_4_hydrogen', used_percent: 96 }]);
    expect(peakBlockingWindow(u, Date.now(), 'antigravity')?.id).toBe('model_gemini_4_hydrogen');
  });
});

describe('antigravity quota window', () => {
  test('antigravityWindowId slugs the curated id and strips effort suffix', () => {
    expect(antigravityWindowId('antigravity/gemini-4-hydrogen')).toBe('model_gemini_4_hydrogen');
    expect(antigravityWindowId('gemini-4-hydrogen-high')).toBe('model_gemini_4_hydrogen');
    expect(antigravityWindowId('Gemini 4 Hydrogen')).toBe('model_gemini_4_hydrogen');
  });

  test('modelQuotaWindow prefers the selected model window for antigravity', () => {
    const u: SubscriptionUsage = {
      windows: [
        { id: 'model_gemini_4_hydrogen', window_minutes: null, used_percent: 96, resets_at: null },
        { id: 'model_gemini_4_argon', window_minutes: null, used_percent: 10, resets_at: null },
      ],
      limited: false,
      observed_at: '2026-11-11T00:00:00Z',
      source: 'usage_endpoint',
    };
    expect(modelQuotaWindow(u, 'gemini-4-hydrogen', 'antigravity', Date.now())?.used_percent).toBe(96);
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

describe('account zone renders nothing without a session', () => {
  test('pre-create composer has no account zone', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IntlTestProvider locale="en" onError={() => {}}>
        <SubscriptionAccountZone
          providerId="claude-agent"
          model={model('claude-agent', 'claude-opus-4-6')}
          onOpenAccounts={() => {}}
        />
      </IntlTestProvider>
        </QueryClientProvider>,
    );
    expect(html).toBe('');
  });

  test('accounts view renders nothing without logins', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IntlTestProvider locale="en" onError={() => {}}>
        <SubscriptionAccountsView
          providerId="claude-agent"
          model={model('claude-agent', 'claude-opus-4-6')}
          onBack={() => {}}
        />
      </IntlTestProvider>
        </QueryClientProvider>,
    );
    expect(html).toBe('');
  });
});
