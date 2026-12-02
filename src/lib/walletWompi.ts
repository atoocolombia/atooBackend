import { WompiPaymentIntentStatus, WompiPaymentKind } from "@prisma/client";
import { generateMixedId } from "./generateMixedId.js";
import { getWompiConfig, isWompiConfigured } from "./wompiConfig.js";
import { resolveWompiRedirectUrl } from "./wompiRedirect.js";
import { buildWompiIntegritySignature, copToCents } from "./wompiIntegrity.js";
import { prisma } from "./prisma.js";
import { sumWalletPendingCop } from "./walletAllocate.js";
import { isWalletEngineEnabled } from "./walletFeature.js";
import type { WompiWidgetSessionDto } from "./wompiPaymentService.js";

function buildReference(): string {
  return `atoo-${generateMixedId().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32)}`;
}

export async function createWalletWompiWidgetSession(
  userId: string,
  amountCopRequested?: number,
  redirectUrlRequested?: string,
): Promise<WompiWidgetSessionDto> {
  if (!isWalletEngineEnabled()) {
    throw Object.assign(new Error("Motor de cartera no activo"), { statusCode: 503 });
  }
  if (!isWompiConfigured()) {
    throw Object.assign(new Error("Los pagos en línea no están disponibles"), { statusCode: 503 });
  }

  const contract = await prisma.fleetContract.findUnique({ where: { userId } });
  if (!contract) {
    throw Object.assign(new Error("No tienes contrato de cartera activo"), { statusCode: 404 });
  }

  const pending = await sumWalletPendingCop(userId);
  const isAdvanceOnly = pending <= 0;

  let amountCop: number;
  if (isAdvanceOnly) {
    if (amountCopRequested == null) {
      throw Object.assign(new Error("Indica el monto del adelanto"), { statusCode: 400 });
    }
    amountCop = Math.round(amountCopRequested);
  } else {
    amountCop = amountCopRequested != null ? Math.round(amountCopRequested) : pending;
  }

  if (amountCop <= 0) {
    throw Object.assign(new Error("Indica un monto mayor que cero"), { statusCode: 400 });
  }
  if (!isAdvanceOnly && amountCop > pending) {
    throw Object.assign(
      new Error(`El monto no puede superar tu saldo pendiente (${pending.toLocaleString("es-CO")} COP)`),
      { statusCode: 400 },
    );
  }

  const redirectUrl = resolveWompiRedirectUrl(redirectUrlRequested);
  const kind = WompiPaymentKind.WALLET_ABONO;

  // Wompi no permite reutilizar referencia aunque el intent siga PENDING en BD.
  await prisma.wompiPaymentIntent.updateMany({
    where: { userId, kind, status: WompiPaymentIntentStatus.PENDING },
    data: { status: WompiPaymentIntentStatus.VOIDED },
  });

  const reference = buildReference();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { identityExtraction: true },
  });
  if (!user?.email) {
    throw Object.assign(new Error("Tu cuenta no tiene correo registrado"), { statusCode: 400 });
  }

  const config = getWompiConfig();
  const amountInCents = copToCents(amountCop);
  const integritySignature = buildWompiIntegritySignature({
    reference,
    amountInCents,
    integritySecret: config.integritySecret,
  });

  await prisma.wompiPaymentIntent.create({
    data: {
      id: generateMixedId(),
      userId,
      kind,
      amountCop,
      reference,
    },
  });

  const customerFullName = user.identityExtraction
    ? [user.identityExtraction.firstName, user.identityExtraction.lastName].filter(Boolean).join(" ").trim()
    : null;

  return {
    publicKey: config.publicKey,
    currency: "COP",
    amountInCents,
    amountCop,
    reference,
    integritySignature,
    redirectUrl,
    kind: "wallet",
    customerEmail: user.email,
    customerFullName: customerFullName || null,
  };
}