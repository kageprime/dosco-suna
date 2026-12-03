'use client';

/**
 * The account zone of the model picker, in two parts:
 *
 *  - `SubscriptionAccountZone` is the compact footer under the list. It names
 *    the login that pays for the selected subscription model, lets the member
 *    step to the previous / next login with the arrows, and meters how much of
 *    that model's allowance the login has spent. "Workspace default" means the
 *    provider rotates across every connected login.
 *  - `SubscriptionAccountsView` is the sub-view the footer opens: the full list
 *    of logins, each with its own quota for the selected model, plus the
 *    workspace-default row that clears the pin.
 *
 * The choice IS the session's provider key pool for that provider, pinned to
 * one login — the same pool Customize → Models and the session-overrides
 * "Provider keys" row read and write (`useSessionProviderSecretPools`). No
 * second source of truth: picking a login here writes the pool, and the
 * gateway resolves the turn's credential from it (resolve-candidates'
 * `selectedPool`). "Workspace default" clears the pin, handing the provider
 * back to rotation.
 *
 * Data comes from the same reads those surfaces use: `useProviderKeyChoices`
 * (the account's usable gateway logins, personal-key scoped to this session)
 * and the pool list. The usage shown per login is the snapshot those reads
 * carry — the same numbers the provider sheet renders (`subscription-usage`);
 * a login the provider has not reported on yet shows none.
 *
 * Only an existing session can switch: a pool belongs to a session, so a
 * pre-create composer renders nothing.
 */

import type { SubscriptionUsage, SubscriptionUsageWindow } from '@kortix/sdk';
import { useSessionProviderSecretPools, type FlatModel } from '@kortix/sdk/react';
import { CaretLeftIcon, CaretRightIcon, GaugeIcon, PlusIcon } from '@phosphor-icons/react';
import type { KeyboardEvent } from 'react';
import { useLocale, useTranslations } from '../../i18n';
import { needsReconnection } from '../../internal/lib/account-secret-access';
import { cn } from '../../lib/utils';
import { useSessionIds } from '../../providers/session-ids';
import Loading from '../../primitives/loading';
import {
  isAntigravitySubscriptionModel,
  isClaudeSubscriptionModel,
  isSubscriptionModel,
  pickerModelName,
} from './model-tags';
import {
  accountLine,
  formatReset,
  isBlockingWindow,
  loginLimit,
  USAGE_TONE_BAR,
  USAGE_TONE_TEXT,
  usageTone,
  type UsageTone,
} from './subscription-windows';
import { useProviderKeyChoices } from '../overrides/provider-secret-pool-editor';

export type SubscriptionProvider = 'codex' | 'claude-agent' | 'antigravity';

/** The model facts the quota meter needs: its id picks the model window. */
export type SubscriptionModelRef = Pick<FlatModel, 'providerID' | 'modelID' | 'modelName'>;

type SubscriptionLogin = ReturnType<typeof useProviderKeyChoices>['keys'][number];

/** The provider whose pooled logins pay for a subscription model. Null for every other model. */
export function subscriptionProviderOf(
  model: Pick<FlatModel, 'providerID' | 'modelID'> & { provider?: string | null },
): SubscriptionProvider | null {
  if (isSubscriptionModel(model)) return 'codex';
  if (isClaudeSubscriptionModel(model)) return 'claude-agent';
  if (isAntigravitySubscriptionModel(model)) return 'antigravity';
  return null;
}

/**
 * The window to show beside a login: the fullest one still in force that
 * gates its model calls (`isBlockingWindow`, the rule the provider sheet's
 * summary and the gateway's limit state share). For Antigravity, falls back
 * to the fullest active model quota window. Null when nothing is reported.
 */
export function peakBlockingWindow(
  usage: SubscriptionUsage | null | undefined,
  now: number,
  providerId?: SubscriptionProvider,
): SubscriptionUsageWindow | null {
  if (!usage) return null;
  let peak: SubscriptionUsageWindow | null = null;
  for (const window of usage.windows) {
    if (!isBlockingWindow(window.id)) continue;
    if (window.resets_at && Date.parse(window.resets_at) <= now) continue;
    if (!peak || window.used_percent > peak.used_percent) peak = window;
  }
  if (!peak && providerId === 'antigravity') {
    for (const window of usage.windows) {
      if (window.resets_at && Date.parse(window.resets_at) <= now) continue;
      if (!peak || window.used_percent > peak.used_percent) peak = window;
    }
  }
  return peak;
}

/**
 * The usage-window id a model's quota is stored under (`model_gemini_4_hydrogen`).
 * The server's twin is `antigravityModelWindowId` in
 * `credentials/antigravity-cloudcode.ts`; both slug the same curated id.
 */
export function antigravityWindowId(modelID: string): string {
  const bare = modelID
    .replace(/^antigravity\//, '')
    .replace(/-(?:low|medium|high|extra|max|tiered)$/, '');
  return `model_${bare.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
}

/**
 * The window the footer describes: the selected model's own quota when the
 * provider reports one (Antigravity), else the fullest blocking window that
 * gates every model on the login (ChatGPT, Claude).
 */
export function modelQuotaWindow(
  usage: SubscriptionUsage | null | undefined,
  modelID: string,
  providerId: SubscriptionProvider,
  now: number,
): SubscriptionUsageWindow | null {
  if (!usage) return null;
  if (providerId === 'antigravity') {
    const id = antigravityWindowId(modelID);
    const exact = usage.windows.find(
      (window) => window.id === id && (!window.resets_at || Date.parse(window.resets_at) > now),
    );
    if (exact) return exact;
  }
  return peakBlockingWindow(usage, now, providerId);
}

interface LoginQuota {
  percent: number;
  tone: UsageTone;
  left: number;
  exhausted: boolean;
  /** When capacity comes back: the full window's reset, else the provider's limit. */
  until: string | null;
}

/** What one login has left for the selected model, or null when the provider reports nothing. */
function loginQuota(
  login: SubscriptionLogin,
  providerId: SubscriptionProvider,
  modelID: string,
  now: number,
): LoginQuota | null {
  const usage = login.usage ?? null;
  const limit = loginLimit(usage, now);
  if (limit.limited) {
    return { percent: 100, tone: 'limited', left: 0, exhausted: true, until: limit.until };
  }
  const window = modelQuotaWindow(usage, modelID, providerId, now);
  if (!window) return null;
  const percent = Math.max(0, Math.min(100, Math.round(window.used_percent)));
  return {
    percent,
    tone: usageTone(window, false),
    left: 100 - percent,
    exhausted: percent >= 100,
    until: window.resets_at,
  };
}

/**
 * One read for both halves of the zone: the logins, the session's pinned pool,
 * whether the member may write it, and the clock the snapshot ages against.
 * Both halves mount one at a time, so the shared query cache carries the data.
 */
function useSubscriptionLogins(providerId: SubscriptionProvider) {
  const { projectId, sessionId } = useSessionIds();
  const pools = useSessionProviderSecretPools(projectId ?? null, sessionId ?? null);
  const keys = useProviderKeyChoices(projectId ?? '', sessionId);

  const logins = keys.keys.filter((login) => login.provider_id === providerId);
  const pinned = pools.data?.pools.find((pool) => pool.provider_id === providerId)?.secret_ids ?? null;
  // A pool of several logins rotates; the zone reads that as the default.
  const pinnedId = pinned && pinned.length === 1 ? pinned[0]! : null;
  const pending = pools.setPool.isPending;
  const pendingId = pending ? (pools.setPool.variables?.secretIds?.[0] ?? null) : null;
  // The clock the usage reads judge resets by: the pool read's own timestamp,
  // falling back to now. A pane left open ages past it like any snapshot.
  const now = pools.dataUpdatedAt || Date.now();

  const pick = (secretId: string | null) => {
    void pools.setPool.mutateAsync({ providerId, secretIds: secretId ? [secretId] : null });
  };

  return {
    sessionId,
    logins,
    pinnedId,
    pending,
    pendingId,
    canEdit: pools.data?.can_edit === true,
    now,
    pick,
  };
}

/**
 * Compact account footer: one login, the quota bar for the selected model, and
 * arrows that step through the connected logins. Renders nothing without a
 * started session and a switchable login, so a pre-create composer has no dead
 * sub-view.
 */
export function SubscriptionAccountZone({
  providerId,
  model,
  onOpenAccounts,
  onViewUsage,
}: {
  providerId: SubscriptionProvider;
  model: SubscriptionModelRef;
  onOpenAccounts: () => void;
  onViewUsage?: () => void;
}) {
  const t = useTranslations('pooledSecrets');
  const tUsage = useTranslations('subscriptionUsage');
  const locale = useLocale();
  const { sessionId, logins, pinnedId, pending, canEdit, now, pick } = useSubscriptionLogins(providerId);

  if (!sessionId || logins.length === 0) return null;

  const active = pinnedId ? (logins.find((login) => login.secret_id === pinnedId) ?? null) : null;
  const activeIndex = active ? logins.indexOf(active) : -1;
  const quota = active ? loginQuota(active, providerId, model.modelID, now) : null;
  const modelName = pickerModelName(model);

  const cycle = (delta: -1 | 1) => {
    if (!canEdit || pending) return;
    const count = logins.length;
    // Rotation has no current login: forward starts at the first, backward at the last.
    const base = activeIndex >= 0 ? activeIndex : delta > 0 ? -1 : 0;
    const next = logins[(base + delta + count) % count];
    if (next) pick(next.secret_id);
  };

  return (
    <div className="border-border/60 border-t px-2.5 py-2" data-subscription-account-zone="">
      <div className="flex items-center gap-1">
        <CycleButton
          label={tUsage('previousAccount')}
          disabled={!canEdit || pending}
          onClick={() => cycle(-1)}
        >
          <CaretLeftIcon className="size-3.5" />
        </CycleButton>

        <button
          type="button"
          onClick={onOpenAccounts}
          className="hover:bg-hover focus-visible:bg-hover focus-visible:ring-kortix-base flex min-w-0 flex-1 cursor-pointer flex-col rounded-md px-1.5 py-0.5 text-left outline-none focus-visible:ring-2"
        >
          <span className="text-muted-foreground text-xs leading-tight">
            {active
              ? tUsage('activeAccount', { index: activeIndex + 1, count: logins.length })
              : tUsage('activeAccountRotating')}
          </span>
          <span className="text-foreground min-w-0 truncate text-sm font-medium leading-tight">
            {active?.label ?? t('projectDefaultShort')}
          </span>
        </button>

        <CycleButton
          label={tUsage('nextAccount')}
          disabled={!canEdit || pending}
          onClick={() => cycle(1)}
        >
          <CaretRightIcon className="size-3.5" />
        </CycleButton>
      </div>

      {quota ? (
        <>
          <div
            role="meter"
            aria-valuenow={quota.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={tUsage('quotaUsed', { model: modelName })}
            className="bg-hover mt-2 block h-1.5 w-full overflow-hidden rounded-full"
          >
            <span
              className={cn('block h-full rounded-full', USAGE_TONE_BAR[quota.tone])}
              style={{ width: `${quota.percent}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground min-w-0 truncate">
              {modelName} ·{' '}
              <span className={USAGE_TONE_TEXT[quota.tone]}>
                {quota.exhausted
                  ? tUsage('exhausted')
                  : tUsage('quotaLeft', { percent: quota.left })}
              </span>
            </span>
            {quota.until ? (
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {tUsage('resets', { time: formatReset(quota.until, now, locale) })}
              </span>
            ) : null}
          </div>
        </>
      ) : (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground min-w-0 truncate">
            {active ? tUsage('notReported') : t('subscriptionSwitcherDefault')}
          </span>
          {onViewUsage ? <UsageDetailsButton onClick={onViewUsage} /> : null}
        </div>
      )}
    </div>
  );
}

function CycleButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'border-border/60 text-muted-foreground hover:bg-hover hover:text-foreground flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors outline-none',
        'focus-visible:ring-kortix-base focus-visible:ring-2',
        'disabled:pointer-events-none disabled:cursor-default disabled:opacity-40',
      )}
    >
      {children}
    </button>
  );
}

function UsageDetailsButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations('modelSelector');
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer text-xs underline-offset-2 hover:underline"
    >
      {t('usageDetails')}
    </button>
  );
}

/**
 * The account picker: every login with its quota for the selected model, the
 * workspace-default row that hands the provider back to rotation, and the way
 * to connect one more login. Replaces the model list while it is open.
 */
export function SubscriptionAccountsView({
  providerId,
  model,
  onBack,
  onConnectAccount,
  onViewUsage,
}: {
  providerId: SubscriptionProvider;
  model: SubscriptionModelRef;
  onBack: () => void;
  onConnectAccount?: () => void;
  onViewUsage?: () => void;
}) {
  const t = useTranslations('pooledSecrets');
  const tUsage = useTranslations('subscriptionUsage');
  const tModel = useTranslations('modelSelector');
  const locale = useLocale();
  const { sessionId, logins, pinnedId, pending, pendingId, canEdit, now, pick } =
    useSubscriptionLogins(providerId);

  if (!sessionId || logins.length === 0) return null;

  const modelName = pickerModelName(model);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Same contract as the reasoning pane: Escape bubbles (the popover closes),
    // modifiers and Tab stay with the panel, the arrows walk the radios, every
    // other key stops so cmdk never selects a model row.
    if (event.key === 'Escape' || event.key === 'Tab') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.stopPropagation();
    const radios = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    const index = radios.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % radios.length
        : event.key === 'ArrowUp'
          ? (index - 1 + radios.length) % radios.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? radios.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    radios[next]?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-subscription-accounts-view="">
      <button
        type="button"
        onClick={onBack}
        className="border-border/60 text-foreground hover:bg-hover focus-visible:bg-hover focus-visible:ring-kortix-base flex h-10 w-full shrink-0 cursor-pointer items-center gap-1.5 border-b px-3 text-sm font-medium outline-none focus-visible:ring-2"
      >
        <CaretLeftIcon className="size-3.5 shrink-0" />
        {tModel('accountView')}
      </button>

      <div className="shrink-0 px-3 pt-2.5 pb-1">
        <div className="text-muted-foreground text-xs font-medium">{tModel('chooseAccount')}</div>
        <div className="text-muted-foreground mt-0.5 text-xs">
          {tModel('quotaFor', { model: modelName })}
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label={tModel('chooseAccount')}
        onKeyDown={onKeyDown}
        className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1 pb-1"
      >
        <AccountRow
          label={t('projectDefaultShort')}
          subline={t('subscriptionSwitcherDefault')}
          checked={pinnedId === null}
          editable={canEdit}
          disabled={pending}
          onSelect={() => {
            if (!pending) pick(null);
          }}
        />

        {logins.map((login) => {
          const quota = loginQuota(login, providerId, model.modelID, now);
          const broken = needsReconnection(login);
          const forbidden = providerId === 'claude-agent' && login.verification?.status === 'invalid';
          const checked = login.secret_id === pinnedId;

          const status = broken ? (
            <span className="text-muted-foreground shrink-0 text-xs">
              {t('needsReconnection')}
            </span>
          ) : forbidden ? (
            <span className="text-kortix-orange shrink-0 text-xs">
              {t('refusedByAnthropic')}
            </span>
          ) : pendingId === login.secret_id ? (
            <Loading className="text-muted-foreground! size-3.5 shrink-0" />
          ) : quota ? (
            <span className={cn('shrink-0 text-xs tabular-nums', USAGE_TONE_TEXT[quota.tone])}>
              {quota.exhausted
                ? tUsage('exhausted')
                : tUsage('quotaLeft', { percent: quota.left })}
            </span>
          ) : (
            <span className="text-muted-foreground shrink-0 text-xs">
              {tUsage('notReported')}
            </span>
          );

          return (
            <AccountRow
              key={login.secret_id}
              label={login.label}
              subline={accountLine(login.provider_account, login.label)}
              checked={checked}
              editable={canEdit}
              disabled={pending}
              onSelect={() => {
                if (!pending) pick(login.secret_id);
              }}
              ariaLabel={t('subscriptionSwitcherUse', { label: login.label })}
              busy={pendingId === login.secret_id}
              status={status}
              quota={quota}
              reset={
                quota?.until ? tUsage('resets', { time: formatReset(quota.until, now, locale) }) : null
              }
            />
          );
        })}
      </div>

      {canEdit && onConnectAccount ? (
        <button
          type="button"
          onClick={onConnectAccount}
          className="border-border/60 text-primary hover:bg-hover focus-visible:bg-hover focus-visible:ring-kortix-base flex h-9 w-full shrink-0 cursor-pointer items-center gap-1.5 border-t px-3 text-sm font-medium outline-none focus-visible:ring-2"
        >
          <PlusIcon className="size-3.5 shrink-0" />
          {tModel('connectAnother')}
        </button>
      ) : null}

      {onViewUsage ? (
        <button
          type="button"
          onClick={onViewUsage}
          className="border-border/60 text-muted-foreground hover:text-foreground hover:bg-hover focus-visible:bg-hover focus-visible:ring-kortix-base flex h-9 w-full shrink-0 cursor-pointer items-center gap-1.5 border-t px-3 text-xs font-medium outline-none focus-visible:ring-2"
        >
          <GaugeIcon className="size-3.5 shrink-0" />
          {tModel('usageDetails')}
        </button>
      ) : null}

      {canEdit ? null : (
        <p className="text-muted-foreground shrink-0 px-3 pb-2 text-xs">{t('readOnlyPool')}</p>
      )}
    </div>
  );
}

function AccountRow({
  label,
  subline,
  checked,
  editable,
  disabled,
  onSelect,
  ariaLabel,
  busy,
  status,
  quota,
  reset,
}: {
  label: string;
  subline: string | null;
  checked: boolean;
  editable: boolean;
  disabled: boolean;
  onSelect: () => void;
  ariaLabel?: string;
  busy?: boolean;
  status?: React.ReactNode;
  quota?: LoginQuota | null;
  reset?: string | null;
}) {
  const tUsage = useTranslations('subscriptionUsage');
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-busy={busy || undefined}
      tabIndex={checked ? 0 : -1}
      // A save in flight blocks a second pick with `aria-disabled`, not
      // `disabled`: a disabled button drops the keyboard focus it holds.
      disabled={!editable}
      aria-disabled={disabled || undefined}
      onClick={onSelect}
      className={cn(
        'flex w-full cursor-pointer flex-col gap-1.5 rounded-md px-2.5 py-2 text-left outline-none transition-colors duration-fast',
        'hover:bg-hover focus-visible:bg-hover focus-visible:ring-kortix-base focus-visible:ring-2',
        'disabled:pointer-events-none disabled:opacity-50',
        checked && 'bg-active hover:bg-active',
      )}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
        {checked ? (
          <span className="bg-primary/10 text-primary shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium leading-none">
            {tUsage('active')}
          </span>
        ) : null}
        {status}
      </span>

      {quota ? (
        <span className="bg-hover block h-1 w-full overflow-hidden rounded-full" aria-hidden>
          <span
            className={cn('block h-full rounded-full', USAGE_TONE_BAR[quota.tone])}
            style={{ width: `${quota.percent}%` }}
          />
        </span>
      ) : null}

      {(subline || reset) && (
        <span className="flex w-full min-w-0 items-center justify-between gap-2">
          <span className="text-muted-foreground min-w-0 truncate text-xs">{subline}</span>
          {reset ? (
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{reset}</span>
          ) : null}
        </span>
      )}
    </button>
  );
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
