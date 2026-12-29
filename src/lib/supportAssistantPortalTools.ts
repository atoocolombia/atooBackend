import { InspectionAppointmentStatus } from "@prisma/client";
import { getClientAccessState } from "./clientAccess.js";
import { buildClientPaymentSummary } from "./clientPaymentSummary.js";
import { buildWalletAccount } from "./walletAccount.js";
import { isWalletEngineEnabled } from "./walletFeature.js";
import { listClientInspectionHistory } from "./inspectionHistory.js";
import { loadClientMaintenanceDashboard } from "./vehicleMaintenanceService.js";
import { prisma } from "./prisma.js";
import {
  resolveSupportNavDestination,
  toNavigateAction,
  type SupportChatNavigateAction,
} from "./supportAssistantNavigation.js";

export const PORTAL_TOOL_NAMES = [
  "get_portal_process_state",
  "get_vehicle_and_contract_summary",
  "get_payments_snapshot",
  "get_inspections_snapshot",
  "get_maintenance_snapshot",
  "get_application_snapshot",
  "get_practical_test_snapshot",
  "suggest_navigation",
] as const;

export type PortalToolName = (typeof PORTAL_TOOL_NAMES)[number];

function trimPaymentsSummary(summary: Awaited<ReturnType<typeof buildClientPaymentSummary>>) {
  return {
    paymentStatus: summary.paymentStatus,
    weeklyPaymentCop: summary.weeklyPaymentCop,
    totalPaidCop: summary.totalPaidCop,
    installmentsPaid: summary.installmentsPaid,
    planInstallments: summary.planInstallments,
    remainingInstallments: summary.remainingInstallments,
    depositPaid: summary.depositPaid,
    depositAmountCop: summary.depositAmountCop,
    nextPaymentDueAt: summary.nextPaymentDueAt,
    lastPaidAt: summary.lastPaidAt,
    progressPercent: summary.progressPercent,
    recentHistory: summary.history.slice(0, 6).map((h) => ({
      amountCop: h.amountCop,
      paidAt: h.paidAt,
      kind: h.kind,
      paymentMethodLabel: h.paymentMethodLabel,
    })),
  };
}

function trimWallet(account: NonNullable<Awaited<ReturnType<typeof buildWalletAccount>>>) {
  return {
    totalPendingCop: account.totalPendingCop,
    overdueInvoicesCount: account.overdueInvoicesCount,
    contract: {
      vehiclePlate: account.contract.vehiclePlate,
      vehicleCategory: account.contract.vehicleCategory,
      weeklyCanonCop: account.contract.weeklyCanonCop,
      status: account.contract.status,
    },
    openInvoices: account.invoices.slice(0, 6).map((inv) => ({
      servicePeriodLabel: inv.servicePeriodLabel,
      status: inv.status,
      pendingCop: inv.pendingCop,
      paymentDueAt: inv.paymentDueAt,
      lines: inv.lines.slice(0, 4).map((l) => ({
        label: l.label,
        amountCop: l.amountCop,
        installmentCurrent: l.installmentCurrent,
        installmentTotal: l.installmentTotal,
      })),
    })),
    recentPayments: account.recentPayments.slice(0, 6).map((p) => ({
      amountCop: p.amountCop,
      paidAt: p.paidAt,
      paymentMethod: p.paymentMethod,
      source: p.source,
    })),
    recentWompiIntents: account.recentWompiIntents.slice(0, 4).map((i) => ({
      amountCop: i.amountCop,
      status: i.status,
      createdAt: i.createdAt,
      walletApplied: i.walletApplied,
    })),
  };
}

export async function runPortalReadTool(
  name: string,
  _args: Record<string, unknown>,
  userId: string,
): Promise<{ result: unknown; navigationActions?: SupportChatNavigateAction[] }> {
  const tool = name as PortalToolName;
  if (!PORTAL_TOOL_NAMES.includes(tool)) {
    throw new Error(`Herramienta no permitida: ${name}`);
  }

  switch (tool) {
    case "get_portal_process_state": {
      const access = await getClientAccessState(userId);
      return {
        result: {
          phase: access.phase,
          hasVehicleDelivered: access.hasVehicleDelivered,
          applicationStatus: access.applicationStatus,
          deliveryStatus: access.deliveryStatus,
          message: access.message,
        },
      };
    }
    case "get_vehicle_and_contract_summary": {
      const [plan, contract, delivery] = await Promise.all([
        prisma.clientVehiclePlan.findUnique({
          where: { userId },
          select: {
            vehicleName: true,
            vin: true,
            deliveredAt: true,
            nextInspectionDueAt: true,
            installmentAmountCop: true,
            installmentCount: true,
            depositAmountCop: true,
          },
        }),
        prisma.fleetContract.findUnique({
          where: { userId },
          select: {
            vehiclePlate: true,
            vehicleCategory: true,
            status: true,
            exemptWeeksTotal: true,
            exemptWeeksUsed: true,
            vehicleRate: { select: { weeklyCanonCop: true } },
          },
        }),
        prisma.vehicleDelivery.findFirst({
          where: { userId },
          orderBy: { createdAt: "desc" },
          select: {
            status: true,
            brand: true,
            line: true,
            model: true,
            clientConfirmedAt: true,
          },
        }),
      ]);
      return {
        result: {
          vehiclePlan: plan,
          fleetContract: contract
            ? {
                vehiclePlate: contract.vehiclePlate,
                vehicleCategory: contract.vehicleCategory,
                status: contract.status,
                weeklyCanonCop: contract.vehicleRate.weeklyCanonCop,
                exemptWeeksTotal: contract.exemptWeeksTotal,
                exemptWeeksUsed: contract.exemptWeeksUsed,
              }
            : null,
          delivery: delivery
            ? {
                status: delivery.status,
                vehicleLabel: [delivery.brand, delivery.line, delivery.model].filter(Boolean).join(" "),
                clientConfirmedAt: delivery.clientConfirmedAt?.toISOString() ?? null,
              }
            : null,
        },
      };
    }
    case "get_payments_snapshot": {
      const legacy = await buildClientPaymentSummary(userId).catch(() => null);
      const walletOn = isWalletEngineEnabled();
      const wallet = walletOn ? await buildWalletAccount(userId).catch(() => null) : null;
      return {
        result: {
          walletEngineEnabled: walletOn,
          legacyPayments: legacy ? trimPaymentsSummary(legacy) : null,
          walletAccount: wallet ? trimWallet(wallet) : null,
        },
      };
    }
    case "get_inspections_snapshot": {
      const today = new Date().toISOString().slice(0, 10);
      const [upcoming, history] = await Promise.all([
        prisma.inspectionAppointment.findMany({
          where: {
            userId,
            appointmentDate: { gte: today },
            status: {
              notIn: [
                InspectionAppointmentStatus.CANCELLED,
                InspectionAppointmentStatus.COMPLETED,
              ],
            },
          },
          orderBy: [{ appointmentDate: "asc" }, { appointmentTime: "asc" }],
          take: 5,
          include: { workshop: { select: { name: true, city: true } } },
        }),
        listClientInspectionHistory(userId),
      ]);
      return {
        result: {
          upcoming: upcoming.map((a) => ({
            id: a.id,
            date: a.appointmentDate,
            time: a.appointmentTime,
            status: a.status,
            kind: a.kind,
            workshopName: a.workshop.name,
            workshopCity: a.workshop.city,
            reason: a.reason,
          })),
          completedRecent: history.slice(0, 4).map((h) => ({
            completedAt: h.completedAt,
            appointmentDate: h.appointmentDate,
            workshopName: h.workshopName,
            checklistCompleted: h.checklistSummary.completed,
            checklistTotal: h.checklistSummary.total,
            urgentProcedures: h.procedures.filter((p) => p.isUrgent).length,
          })),
        },
      };
    }
    case "get_maintenance_snapshot": {
      const maintenance = await loadClientMaintenanceDashboard(userId);
      return {
        result: {
          planId: maintenance.planId,
          vehicleName: maintenance.vehicleName,
          latestOdometerKm: maintenance.latestOdometerKm,
          next: maintenance.next,
          needsDeliveryDate: maintenance.needsDeliveryDate,
          needsOdometer: maintenance.needsOdometer,
          upcomingVisits: maintenance.visits
            .filter((v) => v.status !== "completed")
            .slice(0, 4)
            .map((v) => ({
              id: v.id,
              title: v.title,
              status: v.status,
              targetKm: v.targetKm,
              targetDateIso: v.targetDateIso,
            })),
        },
        navigationActions: [
          toNavigateAction("dashboard_maintenance", "Ver mantenimientos"),
        ].filter((x): x is NonNullable<typeof x> => x != null),
      };
    }
    case "get_application_snapshot": {
      const app = await prisma.application.findUnique({
        where: { userId },
        select: {
          status: true,
          submittedAt: true,
          practicalTestSchedulingEnabled: true,
          rejectionReason: true,
        },
      });
      return {
        result: app
          ? {
              status: app.status,
              submittedAt: app.submittedAt?.toISOString() ?? null,
              practicalTestSchedulingEnabled: app.practicalTestSchedulingEnabled,
              rejectionReason: app.rejectionReason,
            }
          : { status: null, message: "No hay solicitud registrada para este usuario." },
      };
    }
    case "get_practical_test_snapshot": {
      const app = await prisma.application.findUnique({
        where: { userId },
        include: { practicalTestAppointment: true },
      });
      return {
        result: {
          schedulingEnabled: app?.practicalTestSchedulingEnabled === true,
          applicationStatus: app?.status ?? null,
          appointment: app?.practicalTestAppointment
            ? {
                date: app.practicalTestAppointment.date,
                startTime: app.practicalTestAppointment.startTime,
                endTime: app.practicalTestAppointment.endTime,
                status: app.practicalTestAppointment.status,
              }
            : null,
        },
      };
    }
    case "suggest_navigation": {
      const destinationId = String(_args.destinationId ?? "").trim();
      const label = typeof _args.label === "string" ? _args.label : undefined;
      const amountRaw = _args.paymentAmountCop;
      let paymentAmountCop: number | null = null;
      if (typeof amountRaw === "number" && Number.isFinite(amountRaw) && amountRaw > 0) {
        paymentAmountCop = amountRaw;
      } else if (typeof amountRaw === "string" && amountRaw.trim()) {
        const n = Number(amountRaw);
        if (Number.isFinite(n) && n > 0) paymentAmountCop = n;
      }
      const dest = resolveSupportNavDestination(destinationId);
      if (!dest) {
        return { result: { ok: false, error: "destinationId no permitido" } };
      }
      const action = toNavigateAction(destinationId, label, {
        paymentAmountCop: paymentAmountCop ?? undefined,
      });
      return {
        result: { ok: true, destinationId: dest.id, label: action?.label, href: action?.href },
        navigationActions: action ? [action] : [],
      };
    }
    default:
      throw new Error(`Herramienta desconocida: ${name}`);
  }
}

export function detectPortalToolsForFallback(question: string, topic: number): PortalToolName[] {
  const q = question.toLowerCase();
  const picks = new Set<PortalToolName>(["get_portal_process_state"]);

  if (/veh[ií]culo|placa|vin|contrato|arrendamiento|flota/i.test(q) || topic === 1 || topic === 2) {
    picks.add("get_vehicle_and_contract_summary");
  }
  if (/pago|cuota|cartera|saldo|wompi|dep[oó]sito|vencim|factura|abono/i.test(q) || topic === 3) {
    picks.add("get_payments_snapshot");
  }
  if (/revisi[oó]n|taller|cita|inspecci/i.test(q)) {
    picks.add("get_inspections_snapshot");
  }
  if (/mantenimiento|aceite|frenos|filtro|refrigerante|llantas|plumillas|reductor|od[oó]metro/i.test(q)) {
    picks.add("get_maintenance_snapshot");
  }
  if (/solicitud|postul|aplicaci/i.test(q)) {
    picks.add("get_application_snapshot");
  }
  if (/prueba pr[aá]ctica|agenda.*prueba|conducir/i.test(q)) {
    picks.add("get_practical_test_snapshot");
  }
  if (/lleva|abre|ir a|navega|d[oó]nde veo|ver (mis )?pagos|panel|dashboard/i.test(q)) {
    picks.add("get_vehicle_and_contract_summary");
    picks.add("get_payments_snapshot");
  }

  return [...picks];
}

export async function buildPortalContextBundle(
  userId: string,
  tools: PortalToolName[],
): Promise<string> {
  const chunks: string[] = [];
  for (const name of tools) {
    try {
      const { result } = await runPortalReadTool(name, {}, userId);
      chunks.push(`### ${name}\n${JSON.stringify(result, null, 2)}`);
    } catch (err) {
      chunks.push(
        `### ${name}\n(error al leer: ${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }
  return chunks.join("\n\n");
}