/** Motor de cartera v1 (obligaciones semanales). Activar en prod y staging cuando esté listo. */
export function isWalletEngineEnabled(): boolean {
  const raw = process.env.WALLET_ENGINE_V1?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}