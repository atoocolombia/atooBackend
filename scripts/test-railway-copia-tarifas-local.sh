#!/usr/bin/env bash
# Simula los bloques que Fernando pegará en Railway (socket local → railway_copia).
set -euo pipefail
PSQL=(env -u PGHOST -u PGHOSTADDR -u PGPASSWORD psql -P pager=off -h /var/run/postgresql -U postgres -d railway_copia)
OPS="$(cd "$(dirname "$0")/../support-knowledge/ops" && pwd)"
SQL="$OPS/railway_copia-apply-tarifas-landing.sql"

if ! "${PSQL[@]}" -c 'SELECT 1' >/dev/null 2>&1; then
  echo "SKIP: no socket /var/run/postgresql + DB railway_copia; probando DATABASE_URL local..."
  source "$(dirname "$0")/../.env" 2>/dev/null || true
  if [[ -z "${DATABASE_URL:-}" ]]; then
    echo "FAIL: sin railway_copia ni DATABASE_URL"
    exit 1
  fi
  PSQL=(psql "$DATABASE_URL" -P pager=off)
fi

echo "=== preview (ROLLBACK) ==="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c "BEGIN; $(tr '\n' ' ' < "$SQL") SELECT vr.code, vr.\"weeklyCanonCop\" FROM \"VehicleRate\" vr WHERE vr.code LIKE 'LANDING_%'; ROLLBACK;"

echo "=== apply en transacción de prueba + rollback ==="
"${PSQL[@]}" -v ON_ERROR_STOP=1 <<'EOF'
BEGIN;
\i support-knowledge/ops/railway_copia-apply-tarifas-landing.sql
SELECT u.email, vr.code, vr."weeklyCanonCop", p."installmentAmountCop", p."installmentCount"
FROM "User" u
LEFT JOIN "FleetContract" fc ON fc."userId" = u.id
LEFT JOIN "VehicleRate" vr ON vr.id = fc."vehicleRateId"
LEFT JOIN "ClientVehiclePlan" p ON p."userId" = u.id
WHERE lower(u.email) = 'cliente@gmail.com';
ROLLBACK;
EOF

echo "OK test SQL local"