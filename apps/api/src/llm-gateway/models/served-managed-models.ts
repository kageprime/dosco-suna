import { config } from '../../config';
import { managedTransportAvailable } from '../resolution/descriptors';
import {
  freeManagedModels,
  platformDefaultFreeModelId,
} from './free-models';
import {
  automaticManagedModel,
  managedLineup,
  resolvePlatformDefaultModelId,
  type ManagedModel,
} from './managed-models';

export { platformDefaultFreeModelId };

function deduplicateModels(models: readonly ManagedModel[]): readonly ManagedModel[] {
  const seen = new Set<string>();
  const deduped: ManagedModel[] = [];
  for (const model of models) {
    if (!seen.has(model.id)) {
      seen.add(model.id);
      deduped.push(model);
    }
  }
  return deduped;
}

/**
 * The managed lineup this deployment can serve now: Platinum/OpenRouter paid list,
 * plus Dosco's free managed models when free tier is enabled and their transports are available.
 */
export function servedManagedModels(): readonly ManagedModel[] {
  const freeModels = config.KORTIX_MANAGED_FREE_TIER_ENABLED ? freeManagedModels() : [];
  return deduplicateModels([...managedLineup(), ...freeModels].filter(managedTransportAvailable));
}

/** The designated free models served on this deployment. */
export function servedFreeManagedModels(): readonly ManagedModel[] {
  if (!config.KORTIX_MANAGED_FREE_TIER_ENABLED) return [];
  return deduplicateModels(freeManagedModels().filter(managedTransportAvailable));
}

/**
 * The platform default model this deployment can actually serve. Read this
 * anywhere a route ADVERTISES the default (`/model-picker`, `/model-defaults`)
 * or RESOLVES it (gateway routing) — never `config.LLM_GATEWAY_DEFAULT_MODEL`
 * directly, which is only what the operator asked for.
 */
export function platformDefaultModelId(): string {
  return resolvePlatformDefaultModelId(config.LLM_GATEWAY_DEFAULT_MODEL ?? '', servedManagedModels());
}

/** The platform vision model: the configured one when served, else the automatic choice among served models that read images. */
export function platformVisionModelId(): string {
  const configured = (config.LLM_GATEWAY_VISION_MODEL ?? '').trim();
  const served = servedManagedModels();
  if (configured && (configured.includes('/') || served.some((m) => m.id === configured && m.vision))) return configured;
  return automaticManagedModel(served, (m) => m.vision)?.id ?? configured;
}
