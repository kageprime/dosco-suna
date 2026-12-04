'use client';

/**
 * The workspace default account for a subscription provider, in the provider
 * header on Manage models → Providers.
 *
 * A session that picked no account for a provider rotates across every shared
 * login. This control names one to pay first — the choice lives on the project
 * (`provider_account_pins`), so it applies to every session in the workspace,
 * and a session that picked its own account still wins. "Rotate through every
 * account" clears the pin.
 *
 * Only a login shared with the whole workspace can be the default: an
 * unattended session cannot reach a personal one. The server enforces the same
 * rule (`PROVIDER_ACCOUNT_NOT_SHARED`).
 */

import { useQuery } from '@tanstack/react-query';
import {
  CaretDownIcon,
  CheckIcon,
} from '@phosphor-icons/react';
import {
  getProjectDetail,
} from '@kortix/sdk';
import {
  qk,
  useAccountSecretResources,
  useProviderAccountPins,
} from '@kortix/sdk/react';

import { useTranslations } from '../../../i18n';
import { cn } from '../../../lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../primitives/dropdown-menu';
import { errorToast } from '../../../primitives/toast';

/** Providers whose stored credential is a subscription login with accounts. */
const ACCOUNT_PROVIDERS: ReadonlySet<string> = new Set(['codex', 'claude-agent', 'antigravity']);

export function ProviderAccountDefault({
  projectId,
  providerId,
  canWrite,
}: {
  projectId: string;
  providerId: string;
  canWrite: boolean;
}) {
  const t = useTranslations('pooledSecrets');
  const enabled = ACCOUNT_PROVIDERS.has(providerId);

  const project = useQuery({
    queryKey: qk.project.detail(projectId),
    queryFn: () => getProjectDetail(projectId),
    enabled,
  });
  const accountId = project.data?.project?.account_id;

  const resources = useAccountSecretResources(enabled ? accountId : null, projectId);
  const pins = useProviderAccountPins(projectId);

  if (!enabled) return null;

  // Only a login the whole workspace can use is eligible; a personal login
  // cannot lead rotation for a session that acts for nobody.
  const logins = (resources.data?.secrets ?? []).filter(
    (secret) =>
      secret.provider_id === providerId &&
      secret.access_mode === 'project' &&
      secret.active &&
      secret.can_use,
  );
  if (logins.length === 0) return null;

  const pinnedId = pins.data?.pins[providerId] ?? null;
  const pinned = pinnedId ? (logins.find((login) => login.secret_id === pinnedId) ?? null) : null;
  const editable = canWrite && pins.data?.can_edit === true && !pins.setPin.isPending;
  const currentLabel = pinned?.label ?? t('subscriptionSwitcherDefault');

  const choose = (secretId: string | null) => {
    if (!editable) return;
    void pins.setPin.mutateAsync({ providerId, secretId }).catch((error: unknown) =>
      errorToast(error instanceof Error ? error.message : t('providerAccountError')),
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={!editable}
          aria-label={t('providerAccount')}
          title={currentLabel}
          className={cn(
            'text-muted-foreground hover:text-foreground hover:bg-hover flex h-7 max-w-40 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-[color,background-color] duration-(--duration-normal) outline-none',
            'disabled:cursor-default disabled:opacity-60',
          )}
        >
          <span className="truncate">{currentLabel}</span>
          <CaretDownIcon className="size-3 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem disabled={!editable} onSelect={() => choose(null)}>
          <span className="min-w-0 flex-1 truncate">{t('subscriptionSwitcherDefault')}</span>
          {pinnedId === null ? <CheckIcon className="size-3.5 shrink-0" /> : null}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {logins.map((login) => (
          <DropdownMenuItem
            key={login.secret_id}
            disabled={!editable}
            onSelect={() => choose(login.secret_id)}
          >
            <span className="min-w-0 flex-1 truncate">{login.label}</span>
            {login.secret_id === pinned?.secret_id ? (
              <CheckIcon className="size-3.5 shrink-0" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
