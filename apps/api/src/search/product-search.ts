import type { Product } from "../domain/catalogue.js";
import type { SearchConfig } from "./search.js";

export const productSearchConfig: SearchConfig<Product> = {
  fields: [
    { name: "title", weight: 3, get: (product) => product.title },
    { name: "category", weight: 2, kind: "facet", get: (product) => product.category },
    { name: "description", weight: 1, get: (product) => product.description },
  ],
  matchMode: "prefix",
};
