export interface SearchField<T> {
  name: string;
  weight: number;
  kind?: "text" | "facet";
  get: (item: T) => string;
}

export interface SearchConfig<T> {
  fields: readonly SearchField<T>[];
  matchMode: "prefix" | "word";
}

interface Candidate<T> {
  item: T;
  index: number;
  covered: ReadonlySet<string>;
}

export function tokenize(text: string): string[] {
  return normalize(text)
    .replace(/['’]s(?=$|[^\p{L}\p{N}])/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

// Index-side tokens also include an apostrophe-collapsed alias for each
// possessive ("men's" -> "men", "mens") so that queries typed without the
// apostrophe still match, without altering how queries are tokenized.
export function tokenizeForIndex(text: string): string[] {
  return normalize(text)
    .replace(/([\p{L}\p{N}]+)['’]s(?=$|[^\p{L}\p{N}])/gu, "$1 $1s")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

export function searchItems<T>(items: readonly T[], query: string, config: SearchConfig<T>): T[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return [];
  }

  const all = items.map((item, index): Candidate<T> => ({
    item,
    index,
    covered: new Set(),
  }));
  let restricted: readonly Candidate<T>[] = all;
  for (const field of config.fields) {
    if (field.kind === "facet") {
      restricted = restrictByFacet(restricted, queryTokens, field, config.matchMode);
    }
  }

  const results = rank(restricted, queryTokens, config);
  // A facet that matched only part of the query must not hide items that match
  return results.length > 0 || restricted === all ? results : rank(all, queryTokens, config);
}

function rank<T>(
  candidates: readonly Candidate<T>[],
  queryTokens: readonly string[],
  config: SearchConfig<T>,
): T[] {
  return candidates
    .flatMap(({ item, index, covered }) => {
      const fields = config.fields.map((field) => ({
        weight: field.weight,
        tokens: tokenizeForIndex(field.get(item)),
      }));
      let score = 0;
      for (const queryToken of queryTokens) {
        const weights = fields
          .filter(({ tokens }) => matchesAny(tokens, queryToken, config.matchMode))
          .map(({ weight }) => weight);
        if (weights.length > 0) {
          score += Math.max(...weights);
        } else if (!covered.has(queryToken)) {
          return [];
        }
      }
      return [{ item, index, score }];
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ item }) => item);
}

// Keeps the items whose facet value matches the most query tokens; those tokens
// are then satisfied by the facet and need not match any text field.
function restrictByFacet<T>(
  candidates: readonly Candidate<T>[],
  queryTokens: readonly string[],
  field: SearchField<T>,
  matchMode: SearchConfig<T>["matchMode"],
): readonly Candidate<T>[] {
  const matched = candidates.map((candidate) => {
    const tokens = tokenizeForIndex(field.get(candidate.item));
    return {
      candidate,
      tokens: queryTokens.filter((queryToken) => matchesAny(tokens, queryToken, matchMode)),
    };
  });
  const best = matched.reduce((max, { tokens }) => Math.max(max, tokens.length), 0);
  if (best === 0) {
    return candidates;
  }
  return matched
    .filter(({ tokens }) => tokens.length === best)
    .map(({ candidate, tokens }) => ({
      ...candidate,
      covered: new Set([...candidate.covered, ...tokens]),
    }));
}

function matchesAny(
  tokens: readonly string[],
  queryToken: string,
  matchMode: "prefix" | "word",
): boolean {
  return tokens.some((token) =>
    matchMode === "prefix" ? token.startsWith(queryToken) : token === queryToken,
  );
}
