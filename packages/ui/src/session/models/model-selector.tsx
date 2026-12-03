'use client';

import { Button } from '../../primitives/button';
import {
  Command,
  CommandPopover,
  CommandPopoverContent,
  CommandPopoverTrigger,
} from '../../primitives/command';
import { TRIGGER_CARET_CLASS, triggerVariants } from '../../primitives/trigger-variants';
import type { ProviderModalTab } from '../../internal/stores/provider-modal-store';
import { useProviderModalStore } from '../../internal/stores/provider-modal-store';
import {
  type FlatModel,
  type ProviderListResponse,
  useModelAccess,
  useModelStore,
} from '@kortix/sdk/react';
import {
  CaretDownIcon as ChevronDown,
  CreditCardIcon as CreditCard,
  KeyIcon as KeyRound,
  PlusIcon as Plus,
  SlidersHorizontalIcon as SlidersHorizontal,
} from '@phosphor-icons/react';
import { useTranslations } from '../../i18n';
import { useSessionIds } from '../../providers/session-ids';
import { useUiComponents } from '../../providers/ui-provider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ModelSearchEmpty } from './model-search-empty';
import { resolveAvailableSelectedModel, unavailableModelConnection } from './model-availability';
import { modelInDefaultView } from '@kortix/sdk';
import {
  isAntigravitySubscriptionModel,
  isClaudeSubscriptionModel,
  pickerModelName,
} from './model-tags';
import { useModelConnectionGate } from './use-model-connection-gate';
import { ModelPickerPanel } from './model-picker-panel';
import { PickerUsageView } from './picker-usage-view';
import { effortLabel, reasoningEffortChoices } from '../composer/reasoning-effort-selector';
import {
  SubscriptionAccountZone,
  SubscriptionAccountsView,
  subscriptionProviderOf,
  type SubscriptionProvider,
} from './subscription-switcher';
import Hint from '../../primitives/hint';
import { PROJECT_ACTIONS } from '../../internal/lib/project-actions';
import { useProjectPageCans } from '../../internal/lib/use-project-can';
import { Tag } from '../../primitives/tag';
import { cn } from '../../lib/utils';

type ModelRef = { providerID: string; modelID: string };

// Re-export for consumers
export { Tag };

export function ConnectProviderDialog({
  open,
  onOpenChange,
  providers: _providers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providers: ProviderListResponse | undefined;
}) {
  const { openProviderModal, closeProviderModal } = useProviderModalStore();

  useEffect(() => {
    if (open) openProviderModal('providers');
    else closeProviderModal();
  }, [open, openProviderModal, closeProviderModal]);

  const isStoreOpen = useProviderModalStore((s) => s.isOpen);
  useEffect(() => {
    if (!isStoreOpen && open) onOpenChange(false);
  }, [isStoreOpen, open, onOpenChange]);

  return null;
}

/**
 * The one default this picker displays: the WORKSPACE default model (the
 * project default — a workspace is one account and its project). The
 * `accountDefault` / `onSetAccountDefault` names are a public prop contract;
 * the host passes the project default through them. Setting it happens in the
 * provider modal's Models tab, not here; `onSetAccountDefault` is kept for
 * hosts that render their own control against it.
 */
export interface ModelDefaultControls {
  accountDefault?: ModelRef | null;
  onSetAccountDefault: (model: ModelRef) => void;
}

/**
 * Thinking effort, in the picker's segmented zone under the list. It is the
 * session's model variant: the same value `ReasoningEffortSelector` sets.
 */
export interface ModelReasoningControls {
  /** The selected model's variant ids (`Object.keys(model.variants)`). */
  variants: readonly string[] | undefined;
  /** The session's current variant, or null = model default. */
  selectedVariant: string | null | undefined;
  /** Absent = the host cannot apply a variant: no zone. */
  onVariantChange?: (variant: string | null) => void;
}

export interface ModelSelectorProps {
  models: FlatModel[];
  selectedModel: { providerID: string; modelID: string } | null;
  onSelect: (model: { providerID: string; modelID: string } | null) => void;
  providers?: ProviderListResponse;
  defaultControls?: ModelDefaultControls;
  unsetLabel?: string;
  disabled?: boolean;
  modelsLoading?: boolean;
  triggerLabelClassName?: string;
  /** `secondary` for a page-level control; the composer keeps `ghost`. */
  triggerVariant?: 'ghost' | 'secondary';
  /**
   * `field`: the full-width `h-9` form-field box, the same as `AgentSelector`'s.
   * `inline`: no trigger and no popover. The search and the list render in
   * place and fill their parent (a flex column), for a host panel that already
   * owns the surface: the `chat_input` control's right pane.
   */
  appearance?: 'chip' | 'field' | 'inline';

  projectId?: string;

  /**
   * Offer the member's own ChatGPT subscription at
   * the end of the list. Only an interactive session can use a personal
   * account; a scheduled or background run cannot, so its pickers leave this off.
   */
  offerProviderAccounts?: boolean;

  /** Controlled open state. Omit for the trigger-owned default. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;

  /**
   * Thinking effort in the same popover (`chip` appearance only). When the
   * selected model publishes variants, the popover grows a segmented zone
   * with Auto + those levels, and the trigger names the level after the model.
   */
  reasoning?: ModelReasoningControls;
}

export function ModelSelector({
  models,
  selectedModel,
  onSelect,
  defaultControls,
  unsetLabel,
  disabled = false,
  modelsLoading = false,
  triggerLabelClassName,
  triggerVariant = 'ghost',
  appearance = 'chip',
  offerProviderAccounts = false,
  open: openProp,
  onOpenChange,
  reasoning,
}: ModelSelectorProps) {
  const tModel = useTranslations('modelSelector');
  const t = useTranslations('threads');

  // Controlled when `open` is supplied, uncontrolled otherwise. `setOpen` is
  // the single write path; a controlled parent hears about every close.
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const [search, setSearch] = useState('');
  const {
    canConnectProvider,
    openConnectProvider,
    openUpgrade,
    modal: connectionModal,
    entitlementsPending,
    isSelectableModel,
    showUpgradeOption,
  } = useModelConnectionGate(models);

  const projectId = useSessionIds().projectId ?? null;
  const tPooled = useTranslations('pooledSecrets');
  const { ProviderAccountsModal } = useUiComponents();
  const chatGptPossible =
    !!ProviderAccountsModal && offerProviderAccounts && !!projectId;
  const modelAccess = useModelAccess(chatGptPossible ? projectId : null);
  const chatGptAvailable =
    chatGptPossible && !(modelAccess.data?.disabledProviders ?? []).includes('codex');
  const [chatGptOpen, setChatGptOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [accountViewOpen, setAccountViewOpen] = useState(false);
  // Every write this picker offers is `project.model.write` on the API.
  const caps = useProjectPageCans(projectId ?? undefined);
  const canManageModels =
    !projectId || caps[PROJECT_ACTIONS.PROJECT_MODEL_WRITE]?.allowed === true;

  const availableSelectedModel = entitlementsPending
    ? selectedModel
    : resolveAvailableSelectedModel(selectedModel, isSelectableModel);
  const current = models.find(
    (m) =>
      m.providerID === availableSelectedModel?.providerID &&
      m.modelID === availableSelectedModel?.modelID,
  );
  // The pill names the model, never its plan suffix: "GPT-6 Luna", not "GPT-6 Luna (ChatGPT)".
  const displayName = (current && pickerModelName(current)) || unsetLabel || t('noModel');
  const triggerLoading = !current && (modelsLoading || entitlementsPending);
  const triggerLabel = triggerLoading
    ? <span className="bg-primary/10 inline-block h-3.5 w-20 animate-pulse rounded-md" aria-hidden="true" />
    : displayName;

  // A subscription model names the login that pays for it: the picker grows a
  // compact account footer under the list, so switching the ChatGPT or Claude
  // login a turn runs on needs no trip to Customize.
  const subscriptionProvider: SubscriptionProvider | null = current ? subscriptionProviderOf(current) : null;

  const effortChoices =
    appearance === 'chip'
      ? reasoningEffortChoices(reasoning?.variants, !!reasoning?.onVariantChange)
      : [];
  const showEffort = effortChoices.length > 0 && !!reasoning?.onVariantChange;
  // A stale per-model pick reads as Auto, the same rule as the strip.
  const currentEffort =
    reasoning?.selectedVariant && effortChoices.includes(reasoning.selectedVariant)
      ? reasoning.selectedVariant
      : null;

  useEffect(() => {
    if (!open) {
      setSearch('');
      setUsageOpen(false);
      // Back to the list on every open; sub-views are not preferences.
      setAccountViewOpen(false);
    }
  }, [open]);

  // The store's visibility rule (newest per family + flagships + user pins)
  // curates the NO-SEARCH view for native providers. See modelInDefaultView.
  const pickerModelStore = useModelStore(models);
  const filterModels = useCallback(
    (query: string) => {
      const q = query.toLowerCase();
      return models
        .filter(
          (m) =>
            m.enabled !== false &&
            !(isClaudeSubscriptionModel(m) && m.available === false) &&
            !(isAntigravitySubscriptionModel(m) && m.available === false) &&
            (!q ||
              (m.modelName || '').toLowerCase().includes(q) ||
              (m.modelID || '').toLowerCase().includes(q) ||
              (m.providerName || '').toLowerCase().includes(q)) &&
            modelInDefaultView(m, {
              search: query,
              isStoreVisible: pickerModelStore.isVisible,
              selected: selectedModel,
            }),
        )
        .sort((a, b) => {
          if (isAntigravitySubscriptionModel(a) && isAntigravitySubscriptionModel(b)) return 0;
          return a.modelName.localeCompare(b.modelName);
        });
    },
    [models, pickerModelStore.isVisible, selectedModel],
  );
  const visibleModels = useMemo(() => filterModels(search), [filterModels, search]);
  const browseModels = useMemo(() => filterModels(''), [filterModels]);
  // Favorites skip the default-view curation: a starred model stays listed.
  const pickableModels = useMemo(
    () =>
      models.filter(
        (m) =>
          m.enabled !== false &&
          !(isClaudeSubscriptionModel(m) && m.available === false) &&
          !(isAntigravitySubscriptionModel(m) && m.available === false),
      ),
    [models],
  );

  const handleOpenProviderModal = useCallback(
    (tab: ProviderModalTab, providerId?: string) => {
      setOpen(false);
      openConnectProvider(tab, providerId);
    },
    [openConnectProvider, setOpen],
  );

  const handleOpenUsage = useCallback(() => {
    setAccountViewOpen(false);
    setUsageOpen(true);
  }, []);

  const handleOpenAccounts = useCallback(() => setAccountViewOpen(true), []);

  const handleOpenChatGpt = useCallback(() => {
    setOpen(false);
    setChatGptOpen(true);
  }, [setOpen]);

  const handleSelect = useCallback(
    (model: FlatModel) => {
      if (model.unavailable) return;
      // An unavailable model is never chosen: the turn would fail after Send.
      const connect = unavailableModelConnection(model, { chatGptAvailable });
      if (connect === 'chatgpt') return handleOpenChatGpt();
      if (connect === 'claude' || connect === 'antigravity' || connect === 'provider') return handleOpenProviderModal('providers');
      onSelect({ providerID: model.providerID, modelID: model.modelID });
      // The chip popover stays open: a model and its thinking level are set
      // in one visit, and Escape or a click outside closes it.
      if (appearance !== 'chip') setOpen(false);
    },
    [onSelect, setOpen, chatGptAvailable, handleOpenChatGpt, handleOpenProviderModal, appearance],
  );

  const handleEffortChange = useCallback(
    (variant: string | null) => reasoning?.onVariantChange?.(variant),
    [reasoning],
  );

  const closePicker = useCallback(() => setOpen(false), [setOpen]);

  const handleUpgrade = useCallback(() => {
    setOpen(false);
    openUpgrade();
  }, [openUpgrade, setOpen]);

  const handleConnectAnotherAccount = useCallback(() => {
    setAccountViewOpen(false);
    // ChatGPT adds a login in its own accounts sheet; the others connect in
    // the provider sheet. Both leave this popover.
    if (subscriptionProvider === 'codex' && chatGptAvailable) handleOpenChatGpt();
    else handleOpenProviderModal('providers');
  }, [subscriptionProvider, chatGptAvailable, handleOpenChatGpt, handleOpenProviderModal]);

  const searchRight =
    canManageModels && canConnectProvider ? (
      <div className="-mr-0.5 flex shrink-0 items-center gap-0.5">
        <Hint label={tModel('connectProvider')} side="top" className="z-50">
          <button
            type="button"
            aria-label={tModel('addProvider')}
            onClick={() => handleOpenProviderModal('providers')}
            className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-8 cursor-pointer items-center justify-center rounded-md transition-colors"
          >
            <Plus className="size-4" />
          </button>
        </Hint>
        <Hint label={tModel('manageModels')} side="top" className="z-50">
          <button
            type="button"
            aria-label={tModel('manageModels')}
            onClick={() => handleOpenProviderModal('models')}
            className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-8 cursor-pointer items-center justify-center rounded-md transition-colors"
          >
            <SlidersHorizontal className="size-4" />
          </button>
        </Hint>
      </div>
    ) : undefined;

  const searchEmptyState = (
    <ModelSearchEmpty
      search={search}
      modelCount={pickableModels.length}
      onClear={() => setSearch('')}
      onUpgrade={showUpgradeOption ? handleUpgrade : undefined}
    />
  );

  const noModelsState = (
    <div className="px-3 py-5 text-center">
      <div className="text-foreground text-sm font-medium">{tModel('empty.title')}</div>
      <p className="text-muted-foreground mx-auto mt-1 max-w-[220px] text-xs leading-5">
        {showUpgradeOption ? tModel('empty.upgradeDescription') : tModel('empty.description')}
      </p>
      <div className="mt-4 flex items-center justify-center gap-2">
        {showUpgradeOption && (
          <Button type="button" size="xs" onClick={handleUpgrade}>
            <CreditCard className="size-3.5" />
            {tModel('upgrade')}
          </Button>
        )}
        {canConnectProvider && (
          <Button
            type="button"
            size="xs"
            variant={showUpgradeOption ? 'outline' : 'default'}
            onClick={() => handleOpenProviderModal('providers')}
          >
            <KeyRound className="size-3.5" />
            {tModel('connectProvider')}
          </Button>
        )}
      </div>
    </div>
  );

  const modals = (
    <>
      {connectionModal}
      {projectId && chatGptPossible && ProviderAccountsModal && (
        <ProviderAccountsModal projectId={projectId} providerId="codex" open={chatGptOpen} onOpenChange={setChatGptOpen} />
      )}
    </>
  );

  const subscriptionModel = current ?? null;
  const accountFooter =
    subscriptionProvider && subscriptionModel ? (
      <SubscriptionAccountZone
        providerId={subscriptionProvider}
        model={subscriptionModel}
        onOpenAccounts={handleOpenAccounts}
        onViewUsage={projectId ? handleOpenUsage : undefined}
      />
    ) : undefined;

  const panelEffort = showEffort
    ? {
        choices: effortChoices,
        selectedVariant: reasoning?.selectedVariant,
        onChange: handleEffortChange,
      }
    : undefined;

  const pickerSurface = (
    subscriptionProvider && subscriptionModel && accountViewOpen ? (
      <SubscriptionAccountsView
        providerId={subscriptionProvider}
        model={subscriptionModel}
        onBack={() => setAccountViewOpen(false)}
        onConnectAccount={handleConnectAnotherAccount}
        onViewUsage={projectId ? handleOpenUsage : undefined}
      />
    ) : (
      <ModelPickerPanel
        browseModels={browseModels}
        pickableModels={pickableModels}
        searchModels={visibleModels}
        search={search}
        onSearchChange={setSearch}
        searchRight={searchRight}
        selected={availableSelectedModel ?? null}
        accountDefault={defaultControls?.accountDefault ?? null}
        onPick={handleSelect}
        isFavorite={pickerModelStore.isFavorite}
        setFavorite={pickerModelStore.setFavorite}
        loading={modelsLoading || entitlementsPending}
        emptyState={noModelsState}
        searchEmpty={searchEmptyState}
        onConnectChatGpt={chatGptAvailable ? handleOpenChatGpt : undefined}
        connectLabel={tPooled('connect')}
        onViewUsage={projectId ? handleOpenUsage : undefined}
        effort={panelEffort}
        footer={accountFooter}
        autoFocusSearch
        onForeignDialog={closePicker}
      />
    )
  );

  const inline = appearance === 'inline';
  if (inline) {
    return (
      <>
        {modals}
        <div className="flex min-h-0 flex-1 flex-col">
          {usageOpen ? (
            <PickerUsageView
              projectId={projectId}
              preferredProvider={subscriptionProvider ?? 'antigravity'}
              onBack={() => setUsageOpen(false)}
              onManageProviders={canConnectProvider ? (id) => handleOpenProviderModal('providers', id ?? 'google') : undefined}
            />
          ) : (
            <Command shouldFilter={false} className="min-h-0 flex-1 rounded-none bg-transparent">
              {pickerSurface}
            </Command>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {modals}
      <CommandPopover
        open={disabled ? false : open}
        onOpenChange={(next) => !disabled && setOpen(next)}
      >
        <CommandPopoverTrigger>
          {appearance === 'field' ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={triggerLoading ? tModel('loading') : undefined}
              className={cn(triggerVariants(), 'h-9 w-full')}
            >
              <span className="truncate">{triggerLabel}</span>
              {disabled ? null : <ChevronDown className={cn(TRIGGER_CARET_CLASS, 'size-4')} />}
            </button>
          ) : (
            <Button
              type="button"
              aria-label={triggerLoading ? tModel('loading') : undefined}
              variant={triggerVariant}
              size="sm"
              className={cn(
                'min-w-0 shrink rounded-md h-7 px-2 text-xs font-medium gap-1.5 hit-area-y-2',
                triggerVariant === 'ghost' ? 'text-muted-foreground hover:text-foreground' : 'bg-surface/80 hover:bg-surface border border-border/40',
              )}
            >
              <span className={cn('max-w-28 truncate text-foreground font-medium', triggerLabelClassName)}>{triggerLabel}</span>
              {showEffort && (
                <span className="shrink-0 text-muted-foreground font-normal">
                  {currentEffort
                    ? effortLabel(currentEffort)
                    : current?.defaultEffort
                      ? effortLabel(current.defaultEffort)
                      : t('auto')}
                </span>
              )}
              <ChevronDown
                className={cn(
                  'duration-moderate size-3 text-muted-foreground transition-transform ease-out shrink-0',
                  open && 'rotate-180',
                )}
              />
            </Button>
          )}
        </CommandPopoverTrigger>

        {/* Dosco model sheet: one clipped surface, one bounded scroll region, no nested floating cards. */}
        <CommandPopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="w-[min(24rem,calc(100vw-1.5rem))] max-h-[calc(100vh-1rem)] overflow-hidden rounded-md border border-border bg-popover p-0 text-popover-foreground shadow-md"
        >
          <div
            data-model-sheet="single-surface"
            className="bg-popover text-popover-foreground flex min-w-0 flex-col overflow-hidden rounded-md"
          >
            {usageOpen ? (
              <PickerUsageView
                projectId={projectId}
                preferredProvider={subscriptionProvider ?? 'antigravity'}
                onBack={() => setUsageOpen(false)}
                onManageProviders={canConnectProvider ? (id) => handleOpenProviderModal('providers', id ?? 'google') : undefined}
              />
            ) : (
              <div
                className="flex min-h-0 flex-1 flex-col"
                onKeyDown={(event) => {
                  // Escape backs out of the account sub-view before it closes the popover.
                  if (accountViewOpen && event.key === 'Escape') {
                    event.stopPropagation();
                    setAccountViewOpen(false);
                  }
                }}
              >
                {pickerSurface}
              </div>
            )}
          </div>
        </CommandPopoverContent>
      </CommandPopover>
    </>
  );
}
