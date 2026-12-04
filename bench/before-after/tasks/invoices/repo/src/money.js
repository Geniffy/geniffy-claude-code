// Copyright Northwind Ltd. Licensed under the MIT License.

/** Rounds an amount to two decimals, the way invoices show it. */
export function round2(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}
