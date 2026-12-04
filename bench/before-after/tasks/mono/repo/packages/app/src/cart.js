import { money } from "@mono/core";

// A line of the cart as the receipt shows it.
export function line(item) {
  return `${item.qty} x ${item.name}: ${money(item.cents * item.qty)}`;
}
