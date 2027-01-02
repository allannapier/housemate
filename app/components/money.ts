import type { Product } from "@/lib/projects";

export function priceOf({ price, currency }: Product) {
  if (price === undefined) return "";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      // Whole pounds read as "£899", not "£899.00".
      ...(Number.isInteger(price) ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    }).format(price);
  } catch {
    return `${currency} ${price}`;
  }
}

/** Buy links pay a commission, so they are marked as paid links for search engines. */
export const PAID_LINK = { target: "_blank", rel: "sponsored nofollow noreferrer" };
export const COMMISSION = "We may earn a commission when you buy through links.";
