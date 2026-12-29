/** Declaraciones de herramientas del asistente (texto Gemini + Live API). */
export const SUPPORT_ASSISTANT_FUNCTION_DECLARATIONS = [
  {
    name: "get_portal_process_state",
    description:
      "Estado del proceso del conductor en atoo (solicitud, prueba práctica, entrega, dashboard).",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_vehicle_and_contract_summary",
    description:
      "Vehículo asignado, plan cliente, contrato de flota y entrega (solo lectura).",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_payments_snapshot",
    description:
      "Cartera/pagos: saldo pendiente, facturas abiertas, movimientos recientes y resumen legacy del portal.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_inspections_snapshot",
    description: "Citas de revisión próximas e historial reciente de inspecciones.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_maintenance_snapshot",
    description:
      "Plan de mantenimientos del vehículo: próximo servicio, kilometraje y visitas programadas.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_application_snapshot",
    description: "Estado de la solicitud de ingreso a atoo.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_practical_test_snapshot",
    description: "Prueba práctica: si puede agendar y cita actual.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "suggest_navigation",
    description:
      "Abre una pantalla del portal para el cliente (en voz navega automáticamente; en texto muestra un botón).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        destinationId: {
          type: "string",
          description: "ID de destino permitido",
        },
        label: {
          type: "string",
          description: "Texto corto del botón en español",
        },
        paymentAmountCop: {
          type: "number",
          description:
            "Opcional: monto en COP para prellenar pago parcial en Pagos (solo con destinationId dashboard_payments). No ejecuta Wompi.",
        },
      },
      required: ["destinationId"],
    },
  },
];