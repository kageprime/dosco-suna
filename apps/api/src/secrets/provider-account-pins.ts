/**
 * The workspace's default provider account, one per provider.
 *
 * A session that picked no account for a provider rotates across every account
 * it may use. A workspace manager can name one instead from Manage models →
 * providers; that account then pays first for every session in the workspace,
 * and the others stay behind it as a fallback. Stored in
 * `projects.metadata.provider_account_pins` so no migration is needed and the
 * gateway reads it at use time (a removed account stops being the default on
 * the next call).
 *
 * The key is the same one sessions pin themselves with
 * (`projectSessions.metadata.provider_account_pins`), so routing reads one
 * shape from both places.
 *
 * `projects` is read through `workspaces/rows.projectsView` and written through
 * `workspaces/rows.updateProjectRows` (kortix-api/workspace-store-only).
 */
import { eq, sql } from 'drizzle-orm';
import { db } from '../shared/db';
import { projectsView, updateProjectRows } from '../workspaces/rows';

export const PROVIDER_ACCOUNT_PINS_KEY = 'provider_account_pins';

/** Every provider default in the workspace, `providerId → secretId`. Never reads a value. */
export async function readProviderAccountPins(projectId: string): Promise<Record<string, string>> {
  const [row] = await db
    .select({ pins: sql<Record<string, string> | null>`${projectsView.metadata} -> ${PROVIDER_ACCOUNT_PINS_KEY}` })
    .from(projectsView)
    .where(eq(projectsView.projectId, projectId))
    .limit(1);
  const pins = row?.pins;
  if (!pins || typeof pins !== 'object') return {};
  return Object.fromEntries(
    Object.entries(pins).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

/** The workspace's default account for one provider, or null when it rotates. */
export async function readProviderAccountPin(projectId: string, providerId: string): Promise<string | null> {
  return (await readProviderAccountPins(projectId))[providerId] ?? null;
}

/** Set (`secretId`) or clear (`null`) one provider's workspace default. */
export async function writeProviderAccountPin(
  projectId: string,
  providerId: string,
  secretId: string | null,
): Promise<void> {
  const nextPins = secretId
    ? sql`coalesce(${projectsView.metadata} -> ${PROVIDER_ACCOUNT_PINS_KEY}, '{}'::jsonb) || jsonb_build_object(${providerId}::text, ${secretId}::text)`
    : sql`coalesce(${projectsView.metadata} -> ${PROVIDER_ACCOUNT_PINS_KEY}, '{}'::jsonb) - ${providerId}::text`;
  await updateProjectRows(eq(projectsView.projectId, projectId), {
    metadata: sql`coalesce(${projectsView.metadata}, '{}'::jsonb) || jsonb_build_object(${PROVIDER_ACCOUNT_PINS_KEY}::text, ${nextPins})`,
  });
}
