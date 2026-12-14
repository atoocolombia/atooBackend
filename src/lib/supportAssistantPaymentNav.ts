/** Monto en COP mencionado en lenguaje natural (sin disparar pago). */
export function extractPaymentAmountCopFromText(text: string): number | null {
  const q = text.trim();
  if (!q) return null;

  const payContext = /pagar|abonar|adelant|cuota|wompi|factura|cartera|deuda|abono/i.test(q);
  if (!payContext) return null;

  const compact = q.replace(/\s+/g, " ");
  const patterns = [
    /(?:pagar|abonar|adelant\w*|deposit\w*)\s*(?:de\s+)?(?:\$|cop\s*)?([\d][\d.,]*)/i,
    /(?:\$|cop\s*)([\d][\d.,]*)/i,
    /\b([\d]{1,3}(?:\.[\d]{3})+)\b/,
    /\b([\d]{4,9})\b/,
  ];

  for (const re of patterns) {
    const m = compact.match(re);
    if (!m?.[1]) continue;
    const digits = m[1].replace(/\./g, "").replace(/,/g, "");
    const n = Number.parseInt(digits, 10);
    if (Number.isFinite(n) && n >= 1_000 && n <= 500_000_000) return n;
  }
  return null;
}

export function buildPaymentsDashboardHref(paymentAmountCop?: number): string {
  const params = new URLSearchParams();
  params.set("view", "payments");
  if (paymentAmountCop != null && paymentAmountCop > 0) {
    params.set("payAmount", String(Math.round(paymentAmountCop)));
    params.set("payOpen", "1");
  }
  return `/dashboard?${params.toString()}`;
}

export function formatPaymentNavLabel(amountCop: number | null): string {
  if (amountCop == null) return "Ir a Pagos y cartera";
  return `Pagar ${amountCop.toLocaleString("es-CO")} COP`;
}