// Which pages a collection block selects (port of DM Companion's collection.ts), from the downloaded tree and the
// links in the index. Null when the reader can't work a filter out (properties, text, dates…).

// Fields of a page the reader can compare; LegendKeeper's other fields aren't in the downloaded tree.
const FIELDS = { id: (i) => i.id, name: (i) => i.name, parentId: (i) => i.parentId };

/** `links`: which pages each page links to, by page id; null until known. */
function matches(item, filter, self, links) {
  const resolve = (v) => (v === "$self" ? self : v);
  const tagsOf = item.tags ?? [];
  // Backlinks: pages whose content or properties link to the page `value`.
  if (filter.filterType === "field" && filter.scope === "edges") {
    if (!links || filter.field !== "targetId" || filter.operator !== "equals") return null;
    return (links[item.id] ?? []).includes(String(resolve(filter.value)));
  }
  switch (filter.filterType) {
    case "tag": {
      // Tags match exactly, including case; "has all" of no tags selects nothing (as LegendKeeper documents).
      const tags = filter.tags ?? [];
      if (filter.operator === "has_all") return tags.length > 0 && tags.every((t) => tagsOf.includes(t));
      if (filter.operator === "has_any") return tags.some((t) => tagsOf.includes(t));
      if (filter.operator === "has_none") return !tags.some((t) => tagsOf.includes(t));
      return null;
    }
    case "id": {
      const ids = (filter.ids ?? []).map((id) => String(resolve(id)));
      if (filter.operator === "in") return ids.includes(item.id);
      if (filter.operator === "not_in") return !ids.includes(item.id);
      return null;
    }
    case "field": {
      const read = filter.scope ? undefined : FIELDS[filter.field ?? ""];
      if (!read) return null;
      const have = read(item) ?? "";
      const value = resolve(filter.value);
      const list = Array.isArray(value) ? value.map((v) => String(resolve(v))) : [];
      switch (filter.operator) {
        case "equals": return have === String(value ?? "");
        case "not_equals": return have !== String(value ?? "");
        case "contains": return have.includes(String(value));
        case "starts_with": return have.startsWith(String(value));
        case "ends_with": return have.endsWith(String(value));
        case "in": return list.includes(have);
        case "not_in": return !list.includes(have);
        default: return null;
      }
    }
    case "composite": {
      const results = (filter.filters ?? []).map((f) => matches(item, f, self, links));
      if (results.includes(null)) return null;
      if (filter.operator === "and") return results.every(Boolean);
      if (filter.operator === "or") return results.some(Boolean);
      if (filter.operator === "not") return !results.some(Boolean);
      return null;
    }
    default:
      return null;
  }
}

/** The pages a collection's filter selects, in tree order; `self` is the page holding the collection ("$self"). */
export function select(tree, filter, self, links = null) {
  const all = [...tree.byId.values()];
  // An unknown filter is unknown for every page, so trying the first page is enough to give up early.
  if (all.length && matches(all[0], filter, self, links) === null) return null;
  const found = [];
  const walk = (parent) => {
    for (const item of tree.children.get(parent) ?? []) {
      if (matches(item, filter, self, links)) found.push(item);
      walk(item.id);
    }
  };
  walk("");
  return found;
}
