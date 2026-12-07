import { describe, expect, mock, test } from 'bun:test';
import type { FlatModel } from '@kortix/sdk/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { Command } from '../../primitives/command';
import { IntlTestProvider } from '../../test-utils/intl';
import type { FlatModel } from '@kortix/sdk/react';
import { ModelPickerPanel, type ModelPickerPanelProps } from './model-picker-panel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'children' in node) {
    return textOf((node as { children?: unknown[] }).children);
  }
  return '';
}

function model(partial: Partial<FlatModel> & Pick<FlatModel, 'providerID' | 'modelID'>): FlatModel {
  return {
    providerName: 'Dosco',
    modelName: partial.modelID,
    ...partial,
  };
}

const CATALOG: FlatModel[] = [
  model({ providerID: 'kortix', modelID: 'claude-opus-4-6', modelName: 'Claude Opus 4.6', capabilities: { reasoning: true } }),
  model({ providerID: 'kortix', modelID: 'claude-sonnet-4-6', modelName: 'Claude Sonnet 4.6', capabilities: { reasoning: true } }),
  model({ providerID: 'kortix', modelID: 'claude-haiku-4-5', modelName: 'Claude Haiku 4.5' }),
  model({ providerID: 'kortix', modelID: 'gpt-5-4', modelName: 'GPT-5.4', capabilities: { reasoning: true } }),
  model({ providerID: 'kortix', modelID: 'openrouter/free', modelName: 'Free Router', free: true }),
  model({
    providerID: 'antigravity',
    modelID: 'gemini-4-argon',
    modelName: 'Gemini 4 Argon',
    defaultEffort: 'medium',
    badge: 'new',
    variants: { low: {}, medium: {}, high: {}, extra: {} },
  }),
  model({
    providerID: 'antigravity',
    modelID: 'gemini-4-hydrogen',
    modelName: 'Gemini 4 Hydrogen',
    defaultEffort: 'medium',
    badge: 'new',
    variants: { low: {}, medium: {}, high: {}, extra: {} },
  }),
  model({
    providerID: 'antigravity',
    modelID: 'orchestrator-argon',
    modelName: 'Orchestrator (Argon)',
    badge: 'new',
  }),
  model({
    providerID: 'antigravity',
    modelID: 'gpt-oss-120b',
    modelName: 'GPT-OSS 120B (Medium)',
    badge: 'notice',
  }),
  model({
    providerID: 'antigravity',
    modelID: 'gemini-4-carbon',
    modelName: 'Gemini 4 Carbon',
    badge: 'unavailable',
    unavailable: true,
  }),
];

const baseProps = {
  pickableModels: CATALOG,
  searchModels: CATALOG,
  search: '',
  onSearchChange: () => {},
  onPick: () => {},
  isFavorite: () => false,
  setFavorite: () => {},
  loading: false,
  emptyState: <div>Empty</div>,
  searchEmpty: <div>No match</div>,
  connectLabel: 'Connect',
};

describe('ModelPickerPanel', () => {
  test('renders flat provider groups, pill badges, effort zone, usage, and always-visible search', () => {
    const html = renderToStaticMarkup(
      <IntlTestProvider locale="en" onError={() => {}}>
        <Command shouldFilter={false}>
          <ModelPickerPanel
            {...baseProps}
            browseModels={CATALOG}
            selected={{ providerID: 'antigravity', modelID: 'gemini-4-argon' }}
            onViewUsage={() => {}}
            effort={{
              choices: ['low', 'medium', 'high', 'extra'],
              selectedVariant: 'high',
              onChange: () => {},
            }}
          />
        </Command>
      </IntlTestProvider>,
    );

    expect(html).toContain('Search models');
    expect(html).toContain('Gemini 4 Argon');
    expect(html).toContain('Orchestrator (Argon)');
    expect(html).toContain('GPT-OSS 120B (Medium)');
    expect(html).toContain('New');
    expect(html).toContain('Notice');
    expect(html).toContain('Effort');
    expect(html).toContain('High');
    expect(html).toContain('Auto');
    expect(html).toContain('Usage details');
    expect(html).toContain('scrollbar-hide');
    expect(html).toContain('max-h-[300px]');
    expect(html).not.toContain('overflow-visible');
    // Flat: no collapsible section controls, no provider tabs.
    expect(html).not.toContain('role="tab"');
  });

  test('hides unavailable models behind a toggle; the selected model stays visible', () => {
    const selected = renderToStaticMarkup(
      <IntlTestProvider locale="en" onError={() => {}}>
        <Command shouldFilter={false}>
          <ModelPickerPanel
            {...baseProps}
            browseModels={CATALOG}
            selected={{ providerID: 'antigravity', modelID: 'gemini-4-hydrogen' }}
          />
        </Command>
      </IntlTestProvider>,
    );

    // Unavailable rows hide; provider groups are flat; show/hide toggle appears.
    expect(selected).not.toContain('Gemini 4 Carbon');
    expect(selected).toContain('Show unavailable models');
    expect(selected).toContain('Dosco');
    expect(selected).toContain('Google Antigravity');
    expect(selected).toContain('Claude Opus 4.6');
    expect(selected).toContain('Gemini 4 Hydrogen');

    // Selecting the unavailable model keeps it on screen even while hidden.
    const selectedUnavailable = renderToStaticMarkup(
      <IntlTestProvider locale="en" onError={() => {}}>
        <Command shouldFilter={false}>
          <ModelPickerPanel
            {...baseProps}
            browseModels={CATALOG}
            selected={{ providerID: 'antigravity', modelID: 'gemini-4-carbon' }}
          />
        </Command>
      </IntlTestProvider>,
    );
    expect(selectedUnavailable).toContain('Gemini 4 Carbon');
    expect(selectedUnavailable).toContain('Unavailable');
  });

  test('show unavailable toggle reveals hidden rows', async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <IntlTestProvider locale="en" onError={() => {}}>
          <Command shouldFilter={false}>
            <ModelPickerPanel
              {...baseProps}
              browseModels={CATALOG}
              selected={{ providerID: 'antigravity', modelID: 'gemini-4-hydrogen' }}
            />
          </Command>
        </IntlTestProvider>,
      );
    });

    expect(textOf(renderer.toJSON())).not.toContain('Gemini 4 Carbon');
    const toggle = renderer.root.find(
      (node) => node.type === 'button' && textOf(node).includes('Show unavailable models'),
    );
    await act(async () => {
      toggle.props.onClick();
    });
    expect(textOf(renderer.toJSON())).toContain('Gemini 4 Carbon');
    renderer.unmount();
  });

  test('effort is a segmented radiogroup; picking a level calls onChange', async () => {
    const onVariantChange = mock(() => {});
    let renderer!: ReactTestRenderer;

    await act(async () => {
      renderer = create(
        <IntlTestProvider locale="en" onError={() => {}}>
          <Command shouldFilter={false}>
            <ModelPickerPanel
              {...baseProps}
              browseModels={CATALOG}
              selected={{ providerID: 'antigravity', modelID: 'gemini-4-hydrogen' }}
              effort={{
                choices: ['low', 'medium', 'high', 'extra'],
                selectedVariant: 'medium',
                onChange: onVariantChange,
              }}
            />
          </Command>
        </IntlTestProvider>,
      );
    });

    const group = renderer.root.find((node) => node.props.role === 'radiogroup' && node.props['aria-label'] === 'Effort');
    const radios = group.findAll((node) => node.type === 'button' && node.props.role === 'radio');
    expect(radios.map((n) => textOf(n).trim())).toEqual(['Auto', 'Low', 'Medium', 'High', 'Extra']);

    const extra = radios.find((n) => textOf(n).trim() === 'Extra')!;
    await act(async () => {
      extra.props.onClick();
    });
    expect(onVariantChange).toHaveBeenCalledWith('extra');

    renderer.unmount();
  });

  test('favorites are lifted to a Favorites group and removed from their provider group', () => {
    const html = renderToStaticMarkup(
      <IntlTestProvider locale="en" onError={() => {}}>
        <Command shouldFilter={false}>
          <ModelPickerPanel
            {...baseProps}
            browseModels={CATALOG}
            selected={null}
            isFavorite={(m) => m.modelID === 'claude-sonnet-4-6'}
          />
        </Command>
      </IntlTestProvider>,
    );

    expect(html).toContain('Favorites');
    // Appears exactly once in the list body (the star's aria-label also names it).
    const occurrences = html.split('>Claude Sonnet 4.6<').length - 1;
    expect(occurrences).toBe(1);
  });
});

const managed: FlatModel = { providerID: 'kortix', providerName: 'Kortix', modelID: 'glm-5.3-flash', modelName: 'GLM 5.3 Flash', provider: 'kortix' };
const claudePlan: FlatModel = { providerID: 'claude-agent', providerName: 'Claude subscription', modelID: 'claude-opus-5-5', modelName: 'Opus 5.5', provider: 'claude-agent' };

async function renderPanel(props: Partial<ModelPickerPanelProps>) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <IntlTestProvider>
        <Command>
          <ModelPickerPanel
            browseModels={[managed]}
            pickableModels={[managed]}
            searchModels={[]}
            search=""
            onSearchChange={() => {}}
            selected={null}
            onPick={() => {}}
            isFavorite={() => false}
            setFavorite={() => {}}
            loading={false}
            emptyState={null}
            searchEmpty={<p>No match</p>}
            connectLabel="Connect"
            {...props}
          />
        </Command>
      </IntlTestProvider>,
    );
  });
  const click = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
  };
  const tab = (label: string) => host.querySelector(`[role="tab"][aria-label="${label}"]`);
  const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text);
  const cleanup = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  return { host, click, tab, button, cleanup };
}

test('a disconnected Claude plan gets its own tab with Connect Claude, like ChatGPT', async () => {
  const onConnectClaude = jest.fn();
  const onConnectChatGpt = jest.fn();
  const view = await renderPanel({ onConnectClaude, onConnectChatGpt });
  try {
    const claudeTab = view.tab('Claude');
    expect(claudeTab).not.toBeNull();
    await view.click(claudeTab!);
    const connect = view.button('Connect Claude');
    expect(connect).toBeDefined();
    await view.click(connect!);
    expect(onConnectClaude).toHaveBeenCalledTimes(1);
    expect(onConnectChatGpt).not.toHaveBeenCalled();

    await view.click(view.tab('ChatGPT')!);
    expect(view.button('Connect Claude')).toBeUndefined();
    await view.click(view.button('Connect ChatGPT')!);
    expect(onConnectChatGpt).toHaveBeenCalledTimes(1);
  } finally {
    await view.cleanup();
  }
});

test('no Claude tab when the plan cannot be connected here', async () => {
  const view = await renderPanel({});
  try {
    expect(view.tab('Claude')).toBeNull();
  } finally {
    await view.cleanup();
  }
});

test('a connected Claude plan lists its models in the Claude tab, with no Connect button', async () => {
  const onPick = jest.fn();
  const view = await renderPanel({ browseModels: [managed, claudePlan], pickableModels: [managed, claudePlan], onPick });
  try {
    await view.click(view.tab('Claude')!);
    expect(view.button('Connect Claude')).toBeUndefined();
    const row = Array.from(view.host.querySelectorAll('[cmdk-item]')).find((el) => el.textContent?.includes('Opus'));
    expect(row).toBeDefined();
    await view.click(row!);
    expect(onPick).toHaveBeenCalledWith(claudePlan);
  } finally {
    await view.cleanup();
  }
});

test('a search miss shows the search empty state, never the Claude sign-in', async () => {
  const view = await renderPanel({ search: 'nothing-matches', onConnectClaude: () => {} });
  try {
    expect(view.host.textContent).toContain('No match');
    expect(view.button('Connect Claude')).toBeUndefined();
  } finally {
    await view.cleanup();
  }
});

test('Claude as the only provider: an empty catalog still offers Connect Claude on its tab', async () => {
  const onConnectClaude = jest.fn();
  const view = await renderPanel({ browseModels: [], pickableModels: [], emptyState: <p>No models</p>, onConnectClaude, onConnectChatGpt: () => {} });
  try {
    await view.click(view.tab('Claude')!);
    await view.click(view.button('Connect Claude')!);
    expect(onConnectClaude).toHaveBeenCalledTimes(1);
    // ChatGPT's tab keeps the empty state it showed before.
    await view.click(view.tab('ChatGPT')!);
    expect(view.host.textContent).toContain('No models');
  } finally {
    await view.cleanup();
  }
});
