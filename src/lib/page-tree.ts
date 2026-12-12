import type { Page } from './types';

export interface PageNode {
  page: Page;
  children: PageNode[];
}

export interface PageTreeIndex {
  /** Top-level pages, in position order. */
  roots: PageNode[];
  /** Every sidebar-eligible page (also those hidden below database items), by id. */
  nodes: Map<string, PageNode>;
}

function byPosition(a: Page, b: Page): number {
  return a.position - b.position || a.created_at.localeCompare(b.created_at);
}

/**
 * Builds the sidebar tree with unlimited nesting. Templates and Trash are left out. Items of a
 * database are listed inside the database view, not in the sidebar, so they (and anything
 * nested below them) are reachable through `nodes` but never appear under `roots`.
 * A page whose parent is missing (for example trashed) is shown at the top level, and a
 * corrupt parent cycle can never produce an infinite structure.
 */
export function buildPageTree(pages: Page[]): PageTreeIndex {
  const eligible = pages.filter((p) => !p.is_template && !p.archived).sort(byPosition);
  const nodes = new Map<string, PageNode>();
  for (const page of eligible) nodes.set(page.id, { page, children: [] });

  const roots: PageNode[] = [];
  for (const node of nodes.values()) {
    const parentId = node.page.parent_id;
    const parent = parentId && parentId !== node.page.id ? nodes.get(parentId) : undefined;
    if (!parent) {
      roots.push(node);
      continue;
    }
    parent.children.push(node);
  }

  // Remove anything that is only reachable through a database item (or that sits in a cycle).
  const reachable = new Set<string>();
  const walk = (node: PageNode) => {
    if (reachable.has(node.page.id)) return;
    reachable.add(node.page.id);
    if (node.page.is_database) return;
    node.children.forEach(walk);
  };
  roots.forEach(walk);
  const visibleRoots = roots.filter((r) => reachable.has(r.page.id));
  const prune = (node: PageNode, seen: Set<string>) => {
    seen.add(node.page.id);
    node.children = node.children.filter((c) => !seen.has(c.page.id));
    if (node.page.is_database) node.children = [];
    node.children.forEach((c) => prune(c, seen));
  };
  const seen = new Set<string>();
  visibleRoots.forEach((r) => prune(r, seen));
  return { roots: visibleRoots, nodes };
}

/** Ancestors of a page from the top level down to its parent (the page itself is not included). */
export function getAncestors(pages: Page[], pageId: string): Page[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const chain: Page[] = [];
  const seen = new Set<string>([pageId]);
  let cursor = byId.get(pageId)?.parent_id ?? null;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const parent = byId.get(cursor);
    if (!parent) break;
    chain.unshift(parent);
    cursor = parent.parent_id;
  }
  return chain;
}

/** "Proyek Klien / Kampanye Q1" for the ancestors of a page, or '' for a top-level page. */
export function getPagePath(pages: Page[], pageId: string): string {
  return getAncestors(pages, pageId)
    .map((p) => p.title || 'Untitled')
    .join(' / ');
}

/** Ids of every ancestor of the page, used to auto-expand the tree to the open page. */
export function getAncestorIds(pages: Page[], pageId: string): string[] {
  return getAncestors(pages, pageId).map((p) => p.id);
}

/** Pages in the order they appear on screen (expanded nodes only), for keyboard navigation. */
export function flattenVisible(nodes: PageNode[], expanded: ReadonlySet<string>): PageNode[] {
  const out: PageNode[] = [];
  const visit = (node: PageNode) => {
    out.push(node);
    if (expanded.has(node.page.id)) node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

/** Longest chain of nested pages below (and including) the node, 1 for a leaf. */
export function treeDepth(node: PageNode): number {
  return 1 + node.children.reduce((max, c) => Math.max(max, treeDepth(c)), 0);
}
