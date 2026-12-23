/** All money is stored and passed as integer paise. Display only here. */
const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

export function formatMoney(paise: number): string {
  return inr.format(paise / 100);
}
