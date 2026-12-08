import { describe, expect, it } from "vitest";
import { searchItems, tokenize, tokenizeForIndex } from "../src/search/search.js";

interface Document {
  id: number;
  title: string;
  body: string;
}

const fields = [
  { name: "title", weight: 3, get: (item: Document) => item.title },
  { name: "body", weight: 1, get: (item: Document) => item.body },
];

describe("tokenize", () => {
  it("normalizes case, accents, punctuation, and possessives", () => {
    expect(tokenize("  CAFÉ, Men's & WOMEN’S jackets!  ")).toEqual([
      "cafe", "men", "women", "jackets",
    ]);
    expect(tokenize("MENS news")).toEqual(["mens", "news"]);
    expect(tokenize("... --")).toEqual([]);
    expect(tokenize("東京 42")).toEqual(["東京", "42"]);
  });
});

describe("tokenizeForIndex", () => {
  it("adds an apostrophe-collapsed alias for possessives only", () => {
    expect(tokenizeForIndex("Men's Women’s jackets")).toEqual([
      "men", "mens", "women", "womens", "jackets",
    ]);
    expect(tokenizeForIndex("new news")).toEqual(["new", "news"]);
    expect(tokenize("men's mens")).toEqual(["men", "mens"]);
  });
});

describe("searchItems", () => {
  const items: Document[] = [
    { id: 1, title: "Blue jacket", body: "Warm wool" },
    { id: 2, title: "Blue wool jacket", body: "" },
    { id: 3, title: "Blue wool jacket", body: "Blue wool" },
    { id: 4, title: "Blue shirt", body: "Cotton" },
  ];

  it("requires every query token, including matches across fields", () => {
    expect(searchItems(items, "blue wool", { fields, matchMode: "prefix" }).map(({ id }) => id))
      .toEqual([2, 3, 1]);
    expect(searchItems(items, "blue silk", { fields, matchMode: "prefix" })).toEqual([]);
  });

  it("distinguishes prefix from whole-word matching", () => {
    expect(searchItems(items, "jack", { fields, matchMode: "prefix" }).map(({ id }) => id))
      .toEqual([1, 2, 3]);
    expect(searchItems(items, "jack", { fields, matchMode: "word" })).toEqual([]);
    expect(searchItems(items, "acket", { fields, matchMode: "prefix" })).toEqual([]);
    expect(searchItems(items, "jacket", { fields, matchMode: "word" }).map(({ id }) => id))
      .toEqual([1, 2, 3]);
  });

  it("returns no matches for a query without tokens", () => {
    expect(searchItems(items, "!!!", { fields, matchMode: "prefix" })).toEqual([]);
  });
});

describe("searchItems facets", () => {
  interface Book {
    id: number;
    title: string;
    genre: string;
  }

  const config = {
    fields: [
      { name: "title", weight: 3, get: (book: Book) => book.title },
      { name: "genre", weight: 2, kind: "facet" as const, get: (book: Book) => book.genre },
    ],
    matchMode: "prefix" as const,
  };
  const books: Book[] = [
    { id: 1, title: "Dune", genre: "Science Fiction" },
    { id: 2, title: "The Science of Cooking", genre: "Cookery" },
    { id: 3, title: "Science Fiction Writing", genre: "Reference" },
    { id: 4, title: "True Stories", genre: "Non-Fiction" },
    { id: 5, title: "Dune Messiah", genre: "Science Fiction" },
  ];
  const ids = (query: string) => searchItems(books, query, config).map(({ id }) => id);

  it("restricts results to the facet value that matches every query token", () => {
    expect(ids("science")).toEqual([1, 5]);
    expect(ids("SCIENCE fiction")).toEqual([1, 5]);
    expect(ids("cook")).toEqual([2]);
  });

  it("treats facet-matched tokens as a filter and remaining tokens as text", () => {
    expect(ids("science dune")).toEqual([1, 5]);
    expect(ids("science messiah")).toEqual([5]);
  });

  it("falls back to text search when the facet-restricted set has no full match", () => {
    expect(ids("science cooking")).toEqual([2]);
    expect(ids("science of cooking")).toEqual([2]);
    expect(ids("science nonexistent")).toEqual([]);
  });

  it("keeps every facet value that matches equally well", () => {
    expect(ids("fiction")).toEqual([1, 4, 5]);
  });

  it("falls back to text matching when no facet value matches", () => {
    expect(ids("stories")).toEqual([4]);
    expect(ids("writing")).toEqual([3]);
  });
});
