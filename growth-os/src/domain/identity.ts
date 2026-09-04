/**
 * Identity resolution — the prerequisite a "360° view" quietly depends on.
 *
 * In real data the same person arrives as several contact records: an ad-click
 * lead, a phone caller, a newsletter signup. If those are never merged, every
 * downstream number (close rate, LTV, attribution) is fragmented and wrong. A
 * fragmented agency stack rarely reconciles identities across its separate
 * tools; here it is a deterministic pass over the one log.
 *
 * The algorithm is union-find over shared, normalized identifiers (email,
 * phone): any two contacts that share an email or a phone number collapse into
 * one identity cluster, transitively.
 */
import type { EventStore } from "../core/eventStore";

function normEmail(email?: string): string | null {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return e.includes("@") ? e : null;
}

function normPhone(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 7 ? digits : null;
}

class UnionFind {
  private parent = new Map<string, string>();
  add(x: string): void {
    if (!this.parent.has(x)) this.parent.set(x, x);
  }
  find(x: string): string {
    this.add(x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root) as string;
    // Path compression.
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur) as string;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export interface IdentityCluster {
  /** Canonical id (lexicographically smallest member) for stable output. */
  canonicalId: string;
  contactIds: string[];
  /** The shared identifiers that caused the merge. */
  emails: string[];
  phones: string[];
}

export interface IdentityGraph {
  clusters: IdentityCluster[];
  /** Map every contactId to its canonical identity id. */
  canonicalOf: Record<string, string>;
  /** Contacts collapsed away by merging (contacts − clusters). */
  duplicatesRemoved: number;
}

/** Resolve all contacts in the store into identity clusters. */
export function resolveIdentities(store: EventStore): IdentityGraph {
  const uf = new UnionFind();
  const emailOwners = new Map<string, string[]>();
  const phoneOwners = new Map<string, string[]>();
  const contactEmails = new Map<string, Set<string>>();
  const contactPhones = new Map<string, Set<string>>();

  for (const id of store.contactIds()) uf.add(id);

  for (const event of store.all()) {
    if (event.type !== "ContactIdentified") continue;
    const cid = event.contactId;
    const email = normEmail(event.traits.email);
    const phone = normPhone(event.traits.phone);
    if (email) {
      (emailOwners.get(email) ?? emailOwners.set(email, []).get(email)!).push(cid);
      (contactEmails.get(cid) ?? contactEmails.set(cid, new Set()).get(cid)!).add(email);
    }
    if (phone) {
      (phoneOwners.get(phone) ?? phoneOwners.set(phone, []).get(phone)!).push(cid);
      (contactPhones.get(cid) ?? contactPhones.set(cid, new Set()).get(cid)!).add(phone);
    }
  }

  for (const owners of [...emailOwners.values(), ...phoneOwners.values()]) {
    for (let i = 1; i < owners.length; i++) {
      uf.union(owners[0] as string, owners[i] as string);
    }
  }

  // Group by root.
  const groups = new Map<string, string[]>();
  for (const id of store.contactIds()) {
    const root = uf.find(id);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(id);
  }

  const clusters: IdentityCluster[] = [];
  const canonicalOf: Record<string, string> = {};
  for (const members of groups.values()) {
    members.sort();
    const canonicalId = members[0] as string;
    const emails = new Set<string>();
    const phones = new Set<string>();
    for (const m of members) {
      contactEmails.get(m)?.forEach((e) => emails.add(e));
      contactPhones.get(m)?.forEach((p) => phones.add(p));
      canonicalOf[m] = canonicalId;
    }
    clusters.push({
      canonicalId,
      contactIds: members,
      emails: [...emails].sort(),
      phones: [...phones].sort(),
    });
  }
  clusters.sort((a, b) => (a.canonicalId < b.canonicalId ? -1 : 1));

  const duplicatesRemoved = store.contactIds().length - clusters.length;
  return { clusters, canonicalOf, duplicatesRemoved };
}
