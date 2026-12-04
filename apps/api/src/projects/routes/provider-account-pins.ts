import { createRoute, z } from '@hono/zod-openapi';
import { auth, errors, json } from '../../openapi';
import { PROJECT_ACTIONS } from '../../iam';
import { mayUseProviderKeys, providerEnvVarOf } from '../../secrets/provider-key-selection';
import { readProviderAccountPins, writeProviderAccountPin } from '../../secrets/provider-account-pins';
import { assertProjectCapability, loadProjectForUser, projectCapabilityAllowed } from '../lib/access';
import { projectsApp } from '../lib/app';

const Params = z.object({ workspaceId: z.string().uuid() });
const ProviderParams = z.object({ workspaceId: z.string().uuid(), providerId: z.string().min(1).max(100) });
const Pins = z.record(z.string(), z.string());
const Pin = z.object({ provider_id: z.string(), secret_id: z.string().nullable() });
const Input = z.object({ secret_id: z.string().uuid().nullable() }).strict();

/**
 * The account that pays first for a provider across the workspace, set from
 * Manage models → providers. A session with no account picked for the provider
 * rotates; this names one to lead the rotation, and the account must be shared
 * with the whole workspace so every member's session — including an unattended
 * one — can reach it. A session that picked its own account still wins.
 */
export function registerProviderAccountPinsRoutes(): void {
  projectsApp.openapi(createRoute({
    method: 'get', path: '/{workspaceId}/provider-account-pins',
    tags: ['models'], summary: 'List the workspace default account for each provider', ...auth,
    request: { params: Params },
    responses: { 200: json(z.object({ pins: Pins, can_edit: z.boolean() }), 'Workspace account defaults'), ...errors(403, 404) },
  }), async (c) => {
    const { workspaceId: projectId } = c.req.param();
    const loaded = await loadProjectForUser(c, projectId, 'read');
    if (!loaded) return c.json({ error: 'Not found' }, 404);
    await assertProjectCapability(c, loaded.userId, loaded.row.accountId, projectId, PROJECT_ACTIONS.PROJECT_MODEL_READ);
    const [pins, canEdit] = await Promise.all([
      readProviderAccountPins(projectId),
      projectCapabilityAllowed(c, loaded.userId, loaded.row.accountId, projectId, PROJECT_ACTIONS.PROJECT_MODEL_WRITE),
    ]);
    return c.json({ pins, can_edit: canEdit });
  });

  projectsApp.openapi(createRoute({
    method: 'put', path: '/{workspaceId}/provider-account-pins/{providerId}',
    tags: ['models'], summary: 'Set or clear the workspace default account for one provider', ...auth,
    request: { params: ProviderParams, body: { content: { 'application/json': { schema: Input } } } },
    responses: { 200: json(Pin, 'Workspace account default'), ...errors(400, 403, 404) },
  }), async (c) => {
    const { workspaceId: projectId, providerId } = c.req.param();
    const loaded = await loadProjectForUser(c, projectId, 'write');
    if (!loaded) return c.json({ error: 'Not found' }, 404);
    await assertProjectCapability(c, loaded.userId, loaded.row.accountId, projectId, PROJECT_ACTIONS.PROJECT_MODEL_WRITE);
    if (!providerEnvVarOf(providerId)) return c.json({ error: 'Unknown provider' }, 400);
    const parsed = Input.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid secret id' }, 400);
    const secretId = parsed.data.secret_id;
    if (secretId) {
      // `grantUserId: null`: a shared session reaches only accounts shared with
      // the whole workspace, so a personal one cannot be the workspace default.
      const usable = await mayUseProviderKeys({
        accountId: loaded.row.accountId, projectId, grantUserId: null, providerId, ids: [secretId],
      });
      if (!usable) {
        return c.json({
          error: 'The default account must be shared with the whole workspace',
          code: 'PROVIDER_ACCOUNT_NOT_SHARED',
        }, 400);
      }
    }
    await writeProviderAccountPin(projectId, providerId, secretId);
    return c.json({ provider_id: providerId, secret_id: secretId });
  });
}
