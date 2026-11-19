// A world's pages as a tree (port of DM Companion's tree.ts): children by parent ("" for the top level), in
// LegendKeeper's order.

// LegendKeeper orders siblings by `rank`, a fractional index compared as a plain string (not by locale).
const byRank = (a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : (a.name ?? "").localeCompare(b.name ?? ""));

export function buildTree(items) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const children = new Map();
  for (const item of items) {
    // A parent that isn't listed (hidden from this key) puts the page at the top level, so it's still reachable.
    const parent = item.parentId && byId.has(item.parentId) ? item.parentId : "";
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  for (const list of children.values()) list.sort(byRank);
  return { byId, children };
}

/** The page's ancestors, from the top down. */
export function ancestors(tree, id) {
  const path = [];
  const seen = new Set([id]);
  let parent = tree.byId.get(id)?.parentId;
  while (parent && !seen.has(parent) && tree.byId.has(parent)) {
    seen.add(parent);
    const item = tree.byId.get(parent);
    path.unshift(item);
    parent = item.parentId;
  }
  return path;
}

const fold = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Pages whose name or an alias contains the filter, ignoring case and accents, in tree order. */
export function matching(tree, filter) {
  const wanted = fold(filter.trim());
  const found = [];
  const walk = (parent) => {
    for (const item of tree.children.get(parent) ?? []) {
      if ([item.name, ...(item.aliases ?? [])].some((n) => fold(n).includes(wanted))) found.push(item);
      walk(item.id);
    }
  };
  walk("");
  return found;
}

/** The page shown when none is chosen: the last one read, else the world's home page, else the first top-level page. */
export function startPage(tree, last, home) {
  return [last, home, tree.children.get("")?.[0]?.id].find((id) => id && tree.byId.has(id)) ?? null;
}
