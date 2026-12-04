// Shared helpers for every package.

// cents as a price, like "$12.50"
export function money(cents, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}
