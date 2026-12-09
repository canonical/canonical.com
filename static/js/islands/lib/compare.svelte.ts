import type { Product } from "./types";

export const MAX_COMPARE = 3;

type CompareItem = Pick<Product, "id" | "name" | "url">;

/**
 * State shared by the product finder and the comparison tray, two separate
 * islands on the same page. Sharing works because every island comes from one
 * Vite build, so they all import this same module instance.
 *
 * Only change it from event handlers, which run in the browser. During the
 * build-time render every island shares this module, so writing to it there
 * would carry over from one island's render into the next.
 */
class CompareStore {
  items = $state<CompareItem[]>([]);

  get full(): boolean {
    return this.items.length >= MAX_COMPARE;
  }

  has(id: string): boolean {
    return this.items.some((item) => item.id === id);
  }

  toggle(product: CompareItem): void {
    if (this.has(product.id)) {
      this.items = this.items.filter((item) => item.id !== product.id);
    } else if (!this.full) {
      const { id, name, url } = product;
      this.items = [...this.items, { id, name, url }];
    }
    this.announce();
  }

  clear(): void {
    this.items = [];
    this.announce();
  }

  /** Lets plain page scripts (analytics, for example) follow along. */
  private announce(): void {
    document.dispatchEvent(
      new CustomEvent("islands:compare-changed", {
        detail: { ids: this.items.map((item) => item.id) },
      })
    );
  }
}

export const compare = new CompareStore();
