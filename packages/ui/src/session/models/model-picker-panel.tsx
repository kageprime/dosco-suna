'use client';

import type { FlatModel } from '@kortix/sdk/react';
import {
  CaretRightIcon as ChevronRight,
  CheckIcon,
  GaugeIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  StarIcon,
} from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import { useTranslations } from '../../i18n';
import { MODEL_SELECTOR_PROVIDER_IDS, ProviderLogo } from '../../internal/lib/provider-branding';
import { cn } from '../../lib/utils';
import { foreignDialogOpen, openDialogs } from '../../lib/z-stack';
import { CommandGroup, CommandInput, CommandItem, CommandList } from '../../primitives/command';
import Loading from '../../primitives/loading';
import { Tag } from '../../primitives/tag';
import { effortLabel } from '../composer/reasoning-effort-selector';
import { isPickerGroupOpen, modelItemValue, pickerGroupId, pickerGroupLabel } from './model-grouping';
import { pickerModelName, shouldShowFreeTag } from './model-tags';

type ModelRef = { providerID: string; modelID: string };

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
const SHORTCUT_ROWS = 9;

const SCROLLBAR_HIDE_CLASS =
  'scrollbar-hide [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden';

/** Provider groups the member collapsed by hand, keyed by resolved provider id. */
const GROUP_TOGGLE_KEY = 'kortix.model-picker.group-toggles.v1';

function readToggledGroups(): Map<string, boolean> {
  if (typeof window === 'undefined') return new Map();
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(GROUP_TOGGLE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map();
    return new Map(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
      ),
    );
  } catch {
    return new Map();
  }
}

function persistToggledGroups(next: ReadonlyMap<string, boolean>): void {
  try {
    window.localStorage.setItem(GROUP_TOGGLE_KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    // Private mode or a full quota: the choice still holds for this mount.
  }
}

const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined) =>
  !!a && !!b && a.providerID === b.providerID && a.modelID === b.modelID;

const modelKey = (m: ModelRef) => `${m.providerID}:${m.modelID}`;

function modelEffortChoices(model: FlatModel): string[] {
  const keys = model.variants ? Object.keys(model.variants) : [];
  return Array.from(new Set(keys.filter((v) => typeof v === 'string' && v.length > 0)));
}

/** A model the provider says cannot run a turn right now (quota, deprecation). */
const isUnavailableModel = (model: FlatModel) =>
  model.unavailable === true || model.badge === 'unavailable';

export interface ModelPickerPanelProps {
  /** Every pickable model with no search applied: groups and shortcuts read these. */
  browseModels: FlatModel[];
  /**
   * Every model the member may pick, before the default-view curation. Favorites
   * read these: a model starred from a search stays in Favorites after the
   * search is cleared, though the default view would hide it.
   */
  pickableModels: FlatModel[];
  /** The models that match the search box. Used only while a search is typed. */
  searchModels: FlatModel[];
  search: string;
  onSearchChange: (value: string) => void;
  /** Controls at the right end of the search field (connect, manage). */
  searchRight?: ReactNode;
  selected: ModelRef | null;
  /** Workspace default model, tagged in the list so it stays identifiable. */
  accountDefault?: ModelRef | null;
  onPick: (model: FlatModel) => void;
  isFavorite: (model: ModelRef) => boolean;
  setFavorite: (model: ModelRef, on: boolean) => void;
  /** Models or entitlements still load. */
  loading: boolean;
  /** Nothing is pickable at all: the connect / upgrade empty state. */
  emptyState: ReactNode;
  /** The search matched nothing. */
  searchEmpty: ReactNode;
  /** Present when the member can connect a ChatGPT plan from here. */
  onConnectChatGpt?: () => void;
  /** Tag for a model whose provider is not connected. */
  connectLabel: string;
  /** Opens provider usage / connection management ("Usage details"). */
  onViewUsage?: () => void;
  /**
   * Another dialog opened (the command palette, a modal). The popover sits
   * above every top-level dialog, so it must close rather than float over it.
   */
  onForeignDialog?: () => void;
  /** Thinking effort for the selected model: the segmented zone under the list. */
  effort?: {
    choices: readonly string[];
    selectedVariant: string | null | undefined;
    onChange: (variant: string | null) => void;
  };
  /** Focus the search field on mount. False in an inline pane that owns focus. */
  autoFocusSearch?: boolean;
}

/**
 * The model picker: search, a list of collapsible provider groups, and an
 * always-visible effort zone. One job per zone — the list picks the model,
 * effort tunes it. Which account pays is a workspace default, set in
 * Manage models → providers, not a per-pick control here.
 *
 * Favorites are lifted into their own group and removed from their provider
 * group, so a starred model appears once. A provider group collapses from its
 * header; the state persists across opens, and a search opens every group so a
 * match is never hidden.
 */
export function ModelPickerPanel({
  browseModels,
  pickableModels,
  searchModels,
  search,
  onSearchChange,
  searchRight,
  selected,
  accountDefault,
  onPick,
  isFavorite,
  setFavorite,
  loading,
  emptyState,
  searchEmpty,
  onConnectChatGpt,
  connectLabel,
  onViewUsage,
  effort,
  autoFocusSearch = false,
  onForeignDialog,
}: ModelPickerPanelProps) {
  const t = useTranslations('modelSelector');
  const tPooled = useTranslations('pooledSecrets');

  const [showUnavailable, setShowUnavailable] = useState(false);
  const [toggledGroups, setToggledGroups] = useState<Map<string, boolean>>(readToggledGroups);
  const groupListId = useId();
  const searching = search.trim().length > 0;

  const toggleGroup = useCallback((providerID: string, open: boolean) => {
    setToggledGroups((previous) => {
      const next = new Map(previous);
      next.set(providerID, open);
      persistToggledGroups(next);
      return next;
    });
  }, []);

  // Mounted only while the popover is open.
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!onForeignDialog) return;
    const host = new Set<Element>(openDialogs());
    const check = () => {
      if (foreignDialogOpen(rootRef.current, host)) onForeignDialog();
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state'],
    });
    return () => observer.disconnect();
  }, [onForeignDialog]);

  const rows = searching ? searchModels : browseModels;

  /**
   * Unavailable rows hide behind the toggle, like the design. The selected
   * model is exempt: hiding it would take the check off screen while the
   * trigger above still names it. `available: false` is NOT this state — that
   * model is offered but needs a connection, and its row is the way to open it.
   */
  const visibleRows = useMemo(
    () =>
      rows.filter(
        (model) => showUnavailable || !isUnavailableModel(model) || sameModel(selected, model),
      ),
    [rows, showUnavailable, selected],
  );

  const hasUnavailable = useMemo(() => rows.some(isUnavailableModel), [rows]);

  const favoriteRows = useMemo(
    () => (searching ? [] : visibleRows.filter(isFavorite)),
    [searching, visibleRows, isFavorite],
  );

  const sections = useMemo(() => {
    const groups = new Map<string, { providerID: string; providerName: string; models: FlatModel[] }>();
    for (const model of visibleRows) {
      // A favorite leaves its provider group while the Favorites group is on
      // screen; during a search the favorites group is off, so every hit stays
      // under its provider heading.
      if (!searching && isFavorite(model)) continue;
      const groupID = pickerGroupId(model);
      const existing = groups.get(groupID);
      if (existing) {
        existing.models.push(model);
      } else {
        groups.set(groupID, {
          providerID: groupID,
          providerName: pickerGroupLabel(groupID, model),
          models: [model],
        });
      }
    }
    const orderedGroups = Array.from(groups.values()).sort((a, b) => {
      const ai = MODEL_SELECTOR_PROVIDER_IDS.indexOf(a.providerID);
      const bi = MODEL_SELECTOR_PROVIDER_IDS.indexOf(b.providerID);
      if (ai >= 0 && bi < 0) return -1;
      if (ai < 0 && bi >= 0) return 1;
      if (ai >= 0 && bi >= 0) return ai - bi;
      return a.providerName.localeCompare(b.providerName);
    });
    return orderedGroups;
  }, [visibleRows, searching, isFavorite]);

  const showChatGptConnect =
    !searching && !!onConnectChatGpt && !sections.some((section) => section.providerID === 'chatgpt');

  const shortcutModels = useMemo(
    () => [...favoriteRows, ...sections.flatMap((section) => section.models)],
    [favoriteRows, sections],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(IS_MAC ? event.metaKey : event.ctrlKey) || event.altKey || event.shiftKey) return;
    if (!/^[1-9]$/.test(event.key)) return;
    const model = shortcutModels[Number(event.key) - 1];
    if (!model || isUnavailableModel(model)) return;
    event.preventDefault();
    event.stopPropagation();
    onPick(model);
  };

  const onEffortKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const radios = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    const index = radios.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (index + 1) % radios.length
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (index - 1 + radios.length) % radios.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? radios.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    radios[next]?.focus();
  }, []);

  const renderModelRow = (model: FlatModel, keyPrefix: string) => (
    <PickerRow
      key={`${keyPrefix}:${modelKey(model)}`}
      model={model}
      isSelected={sameModel(selected, model)}
      isAccountDefault={sameModel(accountDefault, model)}
      favorite={isFavorite(model)}
      onToggleFavorite={(on) => setFavorite(model, on)}
      onSelect={() => onPick(model)}
      connectLabel={connectLabel}
    />
  );

  let body: ReactNode;
  if (loading) {
    body = (
      <div className="flex h-32 items-center justify-center" role="status" aria-label={t('loading')}>
        <Loading className="text-muted-foreground size-4 shrink-0" />
      </div>
    );
  } else if (browseModels.length === 0 && !searching) {
    body = emptyState;
  } else if (searching && rows.length === 0) {
    body = searchEmpty;
  } else {
    body = (
      <>
        {favoriteRows.length > 0 ? (
          <CommandGroup
            heading={
              <span className="text-muted-foreground flex items-center gap-1.5 font-medium">
                <StarIcon weight="fill" className="text-kortix-orange size-3" />
                <span>{t('favorites')}</span>
              </span>
            }
            forceMount
            className="p-0.5"
          >
            {favoriteRows.map((model) => renderModelRow(model, 'fav'))}
          </CommandGroup>
        ) : null}

        {sections.map((section, index) => {
          const open = isPickerGroupOpen({
            groupIndex: index,
            groupProviderID: section.providerID,
            hasSearch: searching,
            containsSelected: section.models.some((model) => sameModel(selected, model)),
            totalGroups: sections.length,
            toggled: toggledGroups,
          });
          const modelsID = `${groupListId}-${section.providerID}`;

          return (
            <div key={section.providerID}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? modelsID : undefined}
                onClick={() => toggleGroup(section.providerID, !open)}
                onKeyDown={keepKeyOnButton}
                className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center gap-1.5 px-2 py-1.5 text-xs font-medium transition-colors outline-none"
              >
                <ChevronRight
                  className={cn(
                    'size-3 shrink-0 opacity-70 transition-transform',
                    open && 'rotate-90',
                  )}
                />
                <ProviderLogo
                  providerID={section.providerID}
                  name={section.providerName}
                  size="xs"
                  className="size-3.5 shrink-0 rounded-none bg-transparent opacity-80"
                />
                <span className="truncate">{section.providerName}</span>
              </button>

              {open ? (
                <CommandGroup forceMount id={modelsID} className="p-0.5">
                  {section.models.map((model) => renderModelRow(model, section.providerID))}
                </CommandGroup>
              ) : null}
            </div>
          );
        })}

        {!searching && hasUnavailable ? (
          <button
            type="button"
            onClick={() => setShowUnavailable((value) => !value)}
            onKeyDown={keepKeyOnButton}
            aria-pressed={showUnavailable}
            className="text-muted-foreground hover:text-foreground w-full cursor-pointer px-2.5 py-1.5 text-left text-xs transition-colors"
          >
            {showUnavailable ? t('hideUnavailable') : t('showUnavailable')}
          </button>
        ) : null}

        {showChatGptConnect ? (
          <CommandGroup forceMount className="p-0.5">
            <CommandItem
              value="connect-chatgpt"
              onSelect={onConnectChatGpt}
              className="h-9 cursor-pointer justify-between gap-2 px-2 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ProviderLogo
                  providerID="chatgpt"
                  name="ChatGPT"
                  size="xs"
                  className="size-4 shrink-0 rounded-none bg-transparent"
                />
                <span className="text-foreground truncate font-medium">ChatGPT</span>
              </span>
              <Tag>{tPooled('connectChatGpt')}</Tag>
            </CommandItem>
          </CommandGroup>
        ) : null}
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      className="bg-popover text-popover-foreground relative flex min-w-0 flex-col overflow-hidden rounded-md font-sans"
      onKeyDown={onKeyDown}
    >
      <div className="border-border/60 border-b p-2">
        <CommandInput
          compact
          autoFocus={autoFocusSearch}
          placeholder={t('search')}
          value={search}
          onValueChange={onSearchChange}
          wrapperClassName="h-9 gap-2 rounded-md border-b-0 bg-hover px-2.5 focus-within:ring-1 focus-within:ring-ring"
          className="h-9 py-1 text-sm"
          leftElement={<MagnifyingGlassIcon className="text-muted-foreground size-3.5 shrink-0" />}
          rightElement={searchRight}
        />
      </div>

      <CommandList
        className={cn(
          SCROLLBAR_HIDE_CLASS,
          'max-h-[300px] min-h-0 flex-1 overflow-y-auto px-1 py-1',
        )}
      >
        {body}
      </CommandList>

      {effort && effort.choices.length > 0 ? (
        <div className="border-border/60 flex items-center justify-between gap-3 border-t px-3 py-2">
          <span className="text-muted-foreground shrink-0 text-xs font-medium">{t('effort')}</span>
          <div
            role="radiogroup"
            aria-label={t('effort')}
            onKeyDown={onEffortKeyDown}
            className="bg-hover flex shrink-0 items-center gap-0.5 rounded-md p-0.5"
          >
            <EffortOption
              label={t('autoEffort')}
              active={effort.selectedVariant == null}
              onSelect={() => effort.onChange(null)}
            />
            {effort.choices.map((choice) => (
              <EffortOption
                key={choice}
                label={effortLabel(choice)}
                active={effort.selectedVariant === choice}
                onSelect={() => effort.onChange(choice)}
              />
            ))}
          </div>
        </div>
      ) : null}

      {onViewUsage ? (
        <div className="border-border/60 border-t p-1">
          <button
            type="button"
            onClick={onViewUsage}
            onKeyDown={keepKeyOnButton}
            className="text-muted-foreground hover:bg-hover hover:text-foreground flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-xs font-medium transition-colors outline-none"
          >
            <span className="flex items-center gap-2">
              <GaugeIcon className="size-3.5 shrink-0" />
              <span>{t('usageDetails')}</span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

function EffortOption({
  label,
  active,
  onSelect,
}: {
  label: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      tabIndex={active ? 0 : -1}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onSelect}
      className={cn(
        'h-6 shrink-0 cursor-pointer rounded-sm px-2 text-xs transition-colors outline-none',
        active
          ? 'bg-surface text-foreground font-medium shadow-sm'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );
}

function keepKeyOnButton(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
}

function PickerRow({
  model,
  isSelected,
  isAccountDefault,
  favorite,
  onToggleFavorite,
  onSelect,
  connectLabel,
}: {
  model: FlatModel;
  isSelected: boolean;
  isAccountDefault: boolean;
  favorite: boolean;
  onToggleFavorite: (on: boolean) => void;
  onSelect: () => void;
  connectLabel: string;
}) {
  const t = useTranslations('modelSelector');
  const unavailable = isUnavailableModel(model);
  const disconnected = model.available === false;
  const groupID = pickerGroupId(model);
  const displayName = pickerModelName(model);
  const badge = model.badge;

  return (
    <CommandItem
      value={modelItemValue('model', model)}
      title={model.description || model.modelID}
      disabled={unavailable}
      onSelect={() => {
        if (unavailable) return;
        onSelect();
      }}
      className={cn(
        'group h-9 justify-between gap-2 rounded-md pl-2.5 pr-1 text-sm',
        unavailable
          ? 'cursor-not-allowed opacity-45 hover:bg-transparent'
          : 'cursor-pointer hover:bg-hover [&:not([data-nav=pointer]_*)]:data-[selected=true]:bg-hover',
        isSelected &&
          !unavailable &&
          'bg-active [&:not([data-nav=pointer]_*)]:data-[selected=true]:bg-active',
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        <ProviderLogo
          providerID={groupID}
          name={pickerGroupLabel(groupID, model)}
          size="xs"
          className="size-4 shrink-0 rounded-none bg-transparent opacity-85"
        />

        <span
          className={cn(
            'truncate leading-tight',
            unavailable || disconnected
              ? 'text-muted-foreground font-normal'
              : isSelected
                ? 'text-foreground font-medium'
                : 'text-foreground font-normal',
          )}
        >
          {displayName}
        </span>

        {badge === 'new' && !unavailable ? (
          <span className="bg-kortix-orange/15 text-foreground inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs font-medium leading-none">
            <span>New</span>
            <InfoIcon className="text-kortix-orange size-3 shrink-0" />
          </span>
        ) : badge === 'notice' && !unavailable ? (
          <span className="bg-kortix-blue/15 text-foreground inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs font-medium leading-none">
            <span>Notice</span>
            <InfoIcon className="text-kortix-blue size-3 shrink-0" />
          </span>
        ) : null}

        {isAccountDefault && !unavailable ? <Tag>{t('yourDefault')}</Tag> : null}

        <span className="flex-1" />

        {unavailable ? (
          <Tag>{t('unavailable')}</Tag>
        ) : disconnected ? (
          <Tag>{connectLabel}</Tag>
        ) : shouldShowFreeTag(model) ? (
          <Tag variant="free">{t('free')}</Tag>
        ) : null}
      </span>

      <span className="flex shrink-0 items-center gap-0.5">
        {!unavailable ? (
          <button
            type="button"
            aria-label={
              favorite
                ? t('removeFavorite', { model: model.modelName })
                : t('addFavorite', { model: model.modelName })
            }
            aria-pressed={favorite}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={keepKeyOnButton}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite(!favorite);
            }}
            className={cn(
              'hover:bg-active flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors',
              favorite
                ? 'text-kortix-orange'
                : 'text-muted-foreground hover:text-kortix-orange',
            )}
          >
            <StarIcon weight={favorite ? 'fill' : 'regular'} className="size-3.5" />
          </button>
        ) : (
          <span className="size-6 shrink-0" />
        )}

        <span className="flex size-4 shrink-0 items-center justify-center">
          {isSelected ? <CheckIcon className="text-foreground size-4" /> : null}
        </span>
      </span>
    </CommandItem>
  );
}
