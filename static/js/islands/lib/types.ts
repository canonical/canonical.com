/** A product from the "products" section of navigation.yaml. */
export interface Product {
  id: string;
  name: string;
  description: string;
  url: string;
  /** Meganav sections the product is listed under (excluding "Featured"). */
  categories: string[];
  /** Listed in the meganav's "Featured" section. */
  featured: boolean;
}

export interface CategoryCount {
  label: string;
  count: number;
}
