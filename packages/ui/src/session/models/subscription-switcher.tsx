'use client';

/**
 * Subscription logins in the picker and the provider sheet: which provider a
 * model bills to, and the one-line usage meter those surfaces share.
 *
 * Which login pays is no longer a per-session choice in the model picker. A
 * workspace default account is set in Manage models → providers
 * (`provider-account-default`), and a session that picked nothing rotates
 * across the shared logins. The picker only picks the model.
 */

import type { FlatModel } from '@kortix/sdk/react';
import { cn } from '../../lib/utils';
import {
  isAntigravitySubscriptionModel,
  isClaudeSubscriptionModel,
  isSubscriptionModel,
} from './model-tags';
import { USAGE_TONE_BAR, type UsageTone } from './subscription-windows';

export type SubscriptionProvider = 'codex' | 'claude-agent' | 'antigravity';

/** The provider whose shared logins pay for a subscription model. Null for every other model. */
export function subscriptionProviderOf(
  model: Pick<FlatModel, 'providerID' | 'modelID'> & { provider?: string | null },
): SubscriptionProvider | null {
  if (isSubscriptionModel(model)) return 'codex';
  if (isClaudeSubscriptionModel(model)) return 'claude-agent';
  if (isAntigravitySubscriptionModel(model)) return 'antigravity';
  return null;
}

/** A login's usage at a glance: a short bar in the tone's hue, then its label. */
export function SubscriptionRowMeter({ text, percent, tone }: { text: string; percent: number; tone: UsageTone }) {
  return (
    <span className="text-muted-foreground flex shrink-0 items-center gap-2 text-xs tabular-nums" data-subscription-usage-row="">
      <span className="bg-muted block h-1 w-10 overflow-hidden rounded-full" aria-hidden>
        <span className={cn('block h-full', USAGE_TONE_BAR[tone])} style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      <span className="max-w-72 truncate">{text}</span>
    </span>
  );
}
