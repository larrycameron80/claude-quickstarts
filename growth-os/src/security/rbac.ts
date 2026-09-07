/**
 * Role-based access control — who is allowed to do what, and who did it.
 *
 * A system of record that anyone can write to or export from is not a system of
 * record. RBAC gives every privileged action an actor and a permission check,
 * and lets the orchestrator stamp the acting identity onto the audit event it
 * writes — so the ledger answers not just "what happened" but "on whose
 * authority." None of this exists in a bag of SaaS logins glued together.
 */

export type Permission =
  | "event:append"
  | "orchestration:run"
  | "data:export"
  | "report:read"
  | "policy:configure";

export type Role = "admin" | "operator" | "analyst" | "viewer";

export interface Actor {
  id: string;
  role: Role;
  label?: string;
}

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ["event:append", "orchestration:run", "data:export", "report:read", "policy:configure"],
  operator: ["event:append", "orchestration:run", "report:read"],
  analyst: ["report:read", "data:export"],
  viewer: ["report:read"],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function can(actor: Actor, permission: Permission): boolean {
  return ROLE_PERMISSIONS[actor.role].includes(permission);
}

export class AuthorizationError extends Error {
  constructor(
    public readonly actor: Actor,
    public readonly permission: Permission,
  ) {
    super(`actor '${actor.id}' (${actor.role}) is not authorized for '${permission}'`);
    this.name = "AuthorizationError";
  }
}

/** Throw unless the actor holds the permission. */
export function authorize(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AuthorizationError(actor, permission);
}

/**
 * Maps opaque API keys to actors, for the HTTP layer. Keys are never logged;
 * only the resolved actor id appears in the audit trail.
 */
export class ApiKeyDirectory {
  private readonly keys = new Map<string, Actor>();

  constructor(entries: Record<string, Actor> = {}) {
    for (const [key, actor] of Object.entries(entries)) this.keys.set(key, actor);
  }

  add(key: string, actor: Actor): this {
    this.keys.set(key, actor);
    return this;
  }

  /** Resolve an API key to its actor, or null if unknown. */
  resolve(key: string | undefined | null): Actor | null {
    if (!key) return null;
    return this.keys.get(key) ?? null;
  }
}
