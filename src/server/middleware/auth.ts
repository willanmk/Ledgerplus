import { FastifyReply, FastifyRequest } from 'fastify';
import { Pool } from 'pg';

/**
 * Shared auth/ownership guards for route handlers.
 *
 * These replace the ~30 hand-rolled copies of
 * `if (!request.session.userId) return reply.code(401).send(...)` and the
 * ~27 copies of the "SELECT id FROM organizations WHERE id = $1 AND
 * user_id = $2" ownership check that were previously duplicated across
 * every b1-b8/workspace/phase2 route file.
 *
 * Usage inside a handler:
 *   if (!requireAuth(request, reply)) return;
 *   if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
 *
 * Both helpers send the error response themselves and return a boolean so
 * callers can `if (!helper(...)) return;` without duplicating the
 * reply.code(...).send(...) boilerplate at every call site.
 */

/**
 * Ensures the request carries an authenticated session. Sends a 401 and
 * returns false if not; returns true (and does nothing) if authenticated.
 */
export function requireAuth(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.session.userId) {
    reply.code(401).send({
      success: false,
      error: { code: 'UNAUTHORIZED' },
    });
    return false;
  }
  return true;
}

/**
 * Ensures the request has both an authenticated session AND an active
 * workspace/org selected (used by routes that key everything off
 * `request.session.orgId` rather than a `:workspaceId` path param).
 */
export function requireAuthWithWorkspace(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.session.userId || !request.session.orgId) {
    reply.code(401).send({
      success: false,
      error: { code: 'UNAUTHORIZED' },
    });
    return false;
  }
  return true;
}

/**
 * Verifies that `userId` owns the workspace `workspaceId` (i.e. is the
 * organizations.user_id for that row). Sends a 403 ACCESS_DENIED and
 * returns false if not; returns true if ownership holds.
 *
 * This is the single source of truth for the ownership check that used to
 * be inlined as raw SQL in b1/b2/b3/b6/b7/b8/workspace route files.
 */
export async function requireWorkspaceOwnership(
  pool: Pool,
  reply: FastifyReply,
  workspaceId: number,
  userId: number
): Promise<boolean> {
  const result = await pool.query('SELECT id FROM organizations WHERE id = $1 AND user_id = $2', [
    workspaceId,
    userId,
  ]);

  if (result.rows.length === 0) {
    reply.code(403).send({
      success: false,
      error: { code: 'ACCESS_DENIED' },
    });
    return false;
  }

  return true;
}

/**
 * Verifies that `userId` owns BOTH `workspaceIdA` and `workspaceIdB`
 * (used by the owner-bridge routes, which always operate on a
 * personal+business workspace pair). Sends a 403 ACCESS_DENIED and
 * returns false if either workspace isn't owned by the user.
 */
export async function requireDualWorkspaceOwnership(
  pool: Pool,
  reply: FastifyReply,
  workspaceIdA: number,
  workspaceIdB: number,
  userId: number
): Promise<boolean> {
  const result = await pool.query(
    `SELECT id FROM organizations
     WHERE user_id = $1 AND id IN ($2, $3)`,
    [userId, workspaceIdA, workspaceIdB]
  );

  if (result.rows.length !== 2) {
    reply.code(403).send({
      success: false,
      error: { code: 'ACCESS_DENIED' },
    });
    return false;
  }

  return true;
}

