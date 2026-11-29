const phpFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  currencyDisplay: "symbol",
  maximumFractionDigits: 0,
});

export function formatPhp(amount: number) {
  return phpFormatter.format(amount);
}
