import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS ?? 12);

const DEFAULT_USERS = [
  {
    id: '1234ADM',
    email: 'admin@gmail.com',
    password: 'Atoo#Adm7kP2x',
    userType: 'ADMIN',
  },
  {
    id: '1234ASE',
    email: 'asesor@gmail.com',
    password: 'Atoo#Ase9mQ4w',
    userType: 'ANALYST',
  },
  {
    id: '1234ANL',
    email: 'analista@gmail.com',
    password: 'Atoo#Anl3vR8n',
    userType: 'ANALYST',
  },
  {
    id: '1234TLL',
    email: 'taller@gmail.com',
    password: 'Atoo#Tll5hY6c',
    userType: 'WORKSHOP',
  },
  {
    id: '1234CLI',
    email: 'cliente@gmail.com',
    password: 'Atoo#Cli2nB9d',
    userType: 'USER',
  },
];

const NAMMI_GALLERY = [
  '/vehicles/dongfeng-nammi/main.png',
  '/vehicles/dongfeng-nammi/gallery/IMG_2439.JPG',
  '/vehicles/dongfeng-nammi/gallery/IMG_2442.JPG',
  '/vehicles/dongfeng-nammi/gallery/IMG_2443.JPG',
  '/vehicles/dongfeng-nammi/gallery/IMG_2444.JPG',
  '/vehicles/dongfeng-nammi/gallery/IMG_2445.JPG',
];

const SKY_GALLERY = [
  '/vehicles/dongfeng-aeolus-sky-ev01/main.png',
  '/vehicles/dongfeng-aeolus-sky-ev01/gallery/IMG_9112.JPG',
  '/vehicles/dongfeng-aeolus-sky-ev01/gallery/IMG_9113.JPG',
  '/vehicles/dongfeng-aeolus-sky-ev01/gallery/IMG_9114.JPG',
  '/vehicles/dongfeng-aeolus-sky-ev01/gallery/IMG_9115.JPG',
];

const CATALOG_VEHICLES = [
  {
    id: 'NAMMI01',
    slug: 'dongfeng-nammi',
    name: 'Dongfeng Nammi',
    subtitle: 'Eléctrico compacto ideal para la ciudad',
    type: 'CARRO',
    highlights: [
      'Diseño compacto y eficiente para uso diario en ciudad',
      'Bajo costo de operación y mantenimiento eléctrico',
      'Tecnología de asistencia al conductor (ADAS)',
      'Pantalla central inteligente con conectividad',
      'Ideal para generar ingresos en la ciudad con bajo costo de operación',
    ],
    features: ['100% eléctrico', 'Carga rápida DC', 'Bluetooth y conectividad', 'Cámara de reversa', 'ADAS de serie'],
    specs: [
      { label: 'Tipo', value: 'Hatchback eléctrico' },
      { label: 'Autonomía', value: 'Hasta ~430 km (CLTC)' },
      { label: 'Motor', value: 'Eléctrico ~70 kW' },
      { label: 'Pasajeros', value: '5' },
    ],
    badge: 'Más Popular',
    popular: true,
    weeklyPriceCop: 900_000,
    active: true,
    sortOrder: 0,
    specSheetPath: '/vehicles/dongfeng-nammi/ficha-tecnica.pdf',
    gallery: NAMMI_GALLERY,
  },
  {
    id: 'SKYEV01',
    slug: 'dongfeng-aeolus-sky-ev01',
    name: 'Dongfeng Aeolus Sky EV 01',
    subtitle: 'SUV eléctrica con mayor espacio y autonomía',
    type: 'CAMIONETA',
    highlights: [
      'SUV eléctrica con mayor espacio interior y de carga',
      'Autonomía extendida para trayectos urbanos e interurbanos',
      'Diseño moderno con iluminación LED',
      'Confort superior para conductor y pasajeros',
    ],
    features: ['SUV 100% eléctrica', 'Mayor autonomía', 'Espacio amplio', 'LED delanteros y traseros', 'Asistencias a la conducción'],
    specs: [
      { label: 'Tipo', value: 'SUV eléctrica' },
      { label: 'Autonomía', value: 'Hasta ~500 km (CLTC)' },
      { label: 'Pasajeros', value: '5' },
    ],
    badge: null,
    popular: false,
    weeklyPriceCop: 1_100_000,
    active: true,
    sortOrder: 1,
    specSheetPath: '/vehicles/dongfeng-aeolus-sky-ev01/ficha-tecnica.pdf',
    gallery: SKY_GALLERY,
  },
];

function imageId(vehicleId, index) {
  return `${vehicleId}IMG${String(index).padStart(2, '0')}`;
}

const DEFAULT_LANDING_CONTENT = {
  hero: {
    badge: 'Genera ingresos con tu vehículo',
    titleBefore: 'Drive Today, ',
    titleHighlight: 'Yours Tomorrow',
    description:
      'Modelo Rent to Own: trabaja con tu auto eléctrico, paga una cuota semanal accesible y, al completar el plazo, el vehículo es tuyo.',
    primaryButtonText: 'Comenzar Ahora',
    secondaryButtonText: 'Ver Cómo Funciona',
    videoUrl: '/hero/hero-bg.mp4',
    posterUrl: '/hero/hero-poster.jpg',
    videoStoredPath: null,
    posterStoredPath: null,
    videoMimeType: null,
    posterMimeType: null,
  },
  benefits: {
    badge: 'Beneficios atoo',
    titleBefore: '¿Por Qué Elegir ',
    titleHighlight: 'atoo',
    titleAfter: '?',
    description:
      'Tu propio vehículo mientras generas ingresos, con un plan claro, cuotas semanales y camino a la propiedad.',
    items: [
      {
        icon: 'trending-up',
        title: 'Ingresos con tu vehículo',
        description:
          'Cuota semanal fija. Lo que generes trabajando con tu auto queda para ti.',
        gradient: 'from-[#1A1FE8] to-[#3D42F0]',
      },
      {
        icon: 'shield',
        title: 'Sin Enganche',
        description: 'Recibe tu vehículo sin enganche y empieza a generar ingresos desde el primer día.',
        gradient: 'from-cyan-500 to-[#1A1FE8]',
      },
      {
        icon: 'clock',
        title: 'Proceso Rápido',
        description: 'Mínimos requisitos y trámites simples en línea.',
        gradient: 'from-emerald-500 to-teal-600',
      },
      {
        icon: 'heart',
        title: 'Seguro Incluido',
        description: 'Todos nuestros vehículos incluyen seguro de cobertura amplia.',
        gradient: 'from-[#1A1FE8] to-[#6B70F5]',
      },
      {
        icon: 'wrench',
        title: 'Mantenimiento',
        description: 'Servicio y mantenimiento preventivo incluido durante el periodo de renta.',
        gradient: 'from-orange-500 to-amber-500',
      },
      {
        icon: 'percent',
        title: 'Mejores Tasas',
        description: 'Tasas competitivas y transparentes. Sin cargos ocultos.',
        gradient: 'from-[#3D42F0] to-[#1A1FE8]',
      },
    ],
  },
  steps: {
    badge: 'Proceso Simple',
    titleBefore: '¿Cómo ',
    titleHighlight: 'Funciona',
    titleAfter: '?',
    description: 'En 4 pasos tendrás tu vehículo listo para trabajar y generar ingresos',
    ctaText: 'Iniciar Mi Solicitud',
    ctaNote: '⚡ Solicitud 100% en línea',
    items: [
      {
        number: '01',
        icon: 'file-text',
        title: 'Solicitud',
        description:
          'Completa el formulario en línea con tus datos básicos. Solo necesitas INE y comprobante de domicilio.',
      },
      {
        number: '02',
        icon: 'check-circle-2',
        title: 'Aprobación',
        description:
          'Nuestro equipo revisa tu solicitud y te contactará por correo cuando tengamos una respuesta.',
      },
      {
        number: '03',
        icon: 'car',
        title: 'Entrega',
        description:
          'Elige tu vehículo, firma el contrato y empieza a generar ingresos con él el mismo día.',
      },
      {
        number: '04',
        icon: 'trophy',
        title: '¡Es Tuyo!',
        description:
          'Después de 60 meses de pagos semanales puntuales, el vehículo pasa a tu nombre.',
      },
    ],
  },
  contact: {
    badge: '¡Comienza Tu Viaje Hoy!',
    titleBefore: '¿Listo para ',
    titleHighlight: 'Yours Tomorrow',
    titleAfter: '?',
    description:
      'Únete a más de {count} que ya generan ingresos con su vehículo y construyen patrimonio',
    driverCount: '100 socios atoo',
    phoneLabel: 'Llámanos',
    phone: '+57 313 6768862',
    emailLabel: 'Escríbenos',
    email: 'administracion@smartev.com.co',
    trustItems: ['Sin enganche', 'Pagos semanales', 'Proceso digital'],
  },
};

function landingContentNeedsIncomeCopyRefresh(content) {
  if (!content || typeof content !== 'object') return true;
  const hero = content.hero;
  const desc = hero && typeof hero.description === 'string' ? hero.description : '';
  return /Uber|DiDi|Beat|plataformas de transporte/i.test(desc);
}

/** Teléfono, correo y textos de marketing (sin plazos de 24h). Se aplican en cada deploy/seed. */
function applyLandingContentPatches(content) {
  if (!content || typeof content !== 'object') return content;
  const contact = content.contact && typeof content.contact === 'object' ? content.contact : {};
  const steps = content.steps && typeof content.steps === 'object' ? content.steps : {};
  const benefits = content.benefits && typeof content.benefits === 'object' ? content.benefits : {};
  const benefitItems = Array.isArray(benefits.items) ? benefits.items : [];
  const stepItems = Array.isArray(steps.items) ? steps.items : [];

  const patchedBenefitItems = benefitItems.map((card) => {
    if (!card || typeof card !== 'object') return card;
    if (card.title === 'Proceso Rápido') {
      return {
        ...card,
        description: DEFAULT_LANDING_CONTENT.benefits.items.find((c) => c.title === 'Proceso Rápido')
          ?.description,
      };
    }
    return card;
  });

  const patchedStepItems = stepItems.map((item) => {
    if (!item || typeof item !== 'object') return item;
    if (item.title === 'Aprobación' || item.number === '02') {
      return {
        ...item,
        description: DEFAULT_LANDING_CONTENT.steps.items.find((s) => s.title === 'Aprobación')
          ?.description,
      };
    }
    return item;
  });

  return {
    ...content,
    benefits: {
      ...benefits,
      items: patchedBenefitItems.length ? patchedBenefitItems : DEFAULT_LANDING_CONTENT.benefits.items,
    },
    steps: {
      ...steps,
      ctaNote: DEFAULT_LANDING_CONTENT.steps.ctaNote,
      items: patchedStepItems.length ? patchedStepItems : DEFAULT_LANDING_CONTENT.steps.items,
    },
    contact: {
      ...contact,
      phone: DEFAULT_LANDING_CONTENT.contact.phone,
      email: DEFAULT_LANDING_CONTENT.contact.email,
      trustItems: DEFAULT_LANDING_CONTENT.contact.trustItems,
    },
  };
}

async function seedCatalog() {
  const existingLanding = await prisma.landingSettings.findUnique({ where: { id: 'default' } });
  const landingContent = applyLandingContentPatches(
    existingLanding?.content && !landingContentNeedsIncomeCopyRefresh(existingLanding.content)
      ? existingLanding.content
      : DEFAULT_LANDING_CONTENT,
  );

  await prisma.landingSettings.upsert({
    where: { id: 'default' },
    update: { content: landingContent },
    create: {
      id: 'default',
      maxVisibleVehicles: 10,
      content: applyLandingContentPatches(DEFAULT_LANDING_CONTENT),
    },
  });

  // Migración puntual del precio por defecto antiguo ($207.000).
  // No pisa precios personalizados desde el panel admin.
  await prisma.catalogVehicle.updateMany({
    where: { slug: 'dongfeng-nammi', weeklyPriceCop: 207_000 },
    data: { weeklyPriceCop: 900_000 },
  });
  await prisma.catalogVehicle.updateMany({
    where: { slug: 'dongfeng-aeolus-sky-ev01', weeklyPriceCop: 207_000 },
    data: { weeklyPriceCop: 1_100_000 },
  });

  for (const v of CATALOG_VEHICLES) {
    await prisma.catalogVehicle.upsert({
      where: { slug: v.slug },
      // No sobrescribir datos editables del admin en cada redeploy/restart.
      update: {},
      create: {
        id: v.id,
        slug: v.slug,
        name: v.name,
        subtitle: v.subtitle,
        type: v.type,
        highlights: v.highlights,
        features: v.features,
        specs: v.specs,
        badge: v.badge,
        popular: v.popular,
        weeklyPriceCop: v.weeklyPriceCop,
        active: v.active,
        sortOrder: v.sortOrder,
        specSheetPath: v.specSheetPath,
      },
    });

    const count = await prisma.catalogVehicleImage.count({ where: { vehicleId: v.id } });
    if (count > 0) continue;

    for (let i = 0; i < v.gallery.length; i++) {
      const publicUrl = v.gallery[i];
      await prisma.catalogVehicleImage.create({
        data: {
          id: imageId(v.id, i),
          vehicleId: v.id,
          publicUrl,
          originalName: publicUrl.split('/').pop() ?? 'image',
          mimeType: publicUrl.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
          sortOrder: i,
          isPrimary: i === 0,
        },
      });
    }
    console.log(`Catálogo listo: ${v.name}`);
  }
}

async function seedWorkshops() {
  const workshopUser = await prisma.user.findUnique({ where: { email: 'taller@gmail.com' } });
  if (!workshopUser) return;

  const primary = await prisma.workshop.upsert({
    where: { id: 'TLLBOG01' },
    update: {
      name: 'TecnoMecánica Drive Bogotá Norte',
      address: 'Calle 170 #54-20',
      city: 'Bogotá',
      phone: '601 555 0101',
      active: true,
      userId: workshopUser.id,
    },
    create: {
      id: 'TLLBOG01',
      name: 'TecnoMecánica Drive Bogotá Norte',
      address: 'Calle 170 #54-20',
      city: 'Bogotá',
      phone: '601 555 0101',
      active: true,
      userId: workshopUser.id,
    },
  });

  await prisma.workshop.upsert({
    where: { id: 'TLLMED01' },
    update: {
      name: 'Centro de Diagnóstico El Poblado',
      address: 'Carrera 43A #16-145',
      city: 'Medellín',
      phone: '604 555 0202',
      active: true,
    },
    create: {
      id: 'TLLMED01',
      name: 'Centro de Diagnóstico El Poblado',
      address: 'Carrera 43A #16-145',
      city: 'Medellín',
      phone: '604 555 0202',
      active: true,
    },
  });

  const today = new Date();
  const dates = [0, 1, 2, 3, 7].map((offset) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  });

  for (const workshopId of [primary.id, 'TLLMED01']) {
    for (const date of dates) {
      await prisma.workshopAvailabilitySlot.upsert({
        where: {
          workshopId_date_startTime: {
            workshopId,
            date,
            startTime: '08:00',
          },
        },
        update: { endTime: '12:00', maxAppointments: 4 },
        create: {
          id: `SL${workshopId}${date.replace(/-/g, '')}0800`,
          workshopId,
          date,
          startTime: '08:00',
          endTime: '12:00',
          maxAppointments: 4,
        },
      });
      await prisma.workshopAvailabilitySlot.upsert({
        where: {
          workshopId_date_startTime: {
            workshopId,
            date,
            startTime: '14:00',
          },
        },
        update: { endTime: '18:00', maxAppointments: 3 },
        create: {
          id: `SL${workshopId}${date.replace(/-/g, '')}1400`,
          workshopId,
          date,
          startTime: '14:00',
          endTime: '18:00',
          maxAppointments: 3,
        },
      });
    }
  }

  console.log('Talleres y disponibilidad listos');
}

async function seedClientDemo() {
  const client = await prisma.user.findUnique({ where: { email: 'cliente@gmail.com' } });
  if (!client) return;

  const deliveredAt = new Date();
  deliveredAt.setMonth(deliveredAt.getMonth() - 3);
  const nextInspectionDueAt = new Date();
  nextInspectionDueAt.setMonth(nextInspectionDueAt.getMonth() + 3);

  await prisma.clientVehiclePlan.upsert({
    where: { userId: client.id },
    update: {
      vehicleName: 'Dongfeng Nammi',
      vin: 'LNBM2EV3XDEMO1234',
      deliveredAt,
      nextInspectionDueAt,
      installmentAmountCop: 50_000,
      installmentCount: 26,
    },
    create: {
      userId: client.id,
      vehicleName: 'Dongfeng Nammi',
      vin: 'LNBM2EV3XDEMO1234',
      deliveredAt,
      nextInspectionDueAt,
      installmentAmountCop: 50_000,
      installmentCount: 26,
    },
  });

  await prisma.userIdentityExtraction.upsert({
    where: { userId: client.id },
    update: { firstName: 'Cliente', lastName: 'Demo', idDocumentNumber: '1012345678' },
    create: {
      userId: client.id,
      firstName: 'Cliente',
      lastName: 'Demo',
      idDocumentNumber: '1012345678',
    },
  });

  await prisma.clientBillingExtra.upsert({
    where: { id: 'BEXTRA-DEMO-INS' },
    update: {
      label: 'Seguro todo riesgo adicional',
      description: 'Cobertura ampliada acordada con atoo',
      category: 'insurance',
      amountCop: 85000,
      active: true,
      sortOrder: 0,
    },
    create: {
      id: 'BEXTRA-DEMO-INS',
      userId: client.id,
      label: 'Seguro todo riesgo adicional',
      description: 'Cobertura ampliada acordada con atoo',
      category: 'insurance',
      amountCop: 85000,
      active: true,
      sortOrder: 0,
    },
  });

  await prisma.clientServiceOffer.upsert({
    where: { id: 'OFFER-DEMO-ASSIST' },
    update: {
      title: 'Asistencia vial premium',
      bannerTitle: '¿Quieres grúa ilimitada y cambio de llanta en ruta?',
      bannerSubtitle: 'Servicio nuevo para clientes atoo en Bogotá',
      detailBody:
        'Incluye grúa sin límite de eventos en el año, cambio de llanta en sitio y batería de arranque.\n\nEl cargo se suma a tu cuenta de cobro mensual mientras mantengas el servicio activo.',
      extraItems: [
        {
          label: 'Asistencia vial premium',
          amountCop: 135000,
          description: 'Valor total del servicio anual prorrateado en cuotas',
        },
      ],
      deferMonths: 3,
      active: true,
    },
    create: {
      id: 'OFFER-DEMO-ASSIST',
      title: 'Asistencia vial premium',
      bannerTitle: '¿Quieres grúa ilimitada y cambio de llanta en ruta?',
      bannerSubtitle: 'Servicio nuevo para clientes atoo en Bogotá',
      detailBody:
        'Incluye grúa sin límite de eventos en el año, cambio de llanta en sitio y batería de arranque.\n\nPuedes pagarlo en cuotas mensuales según el plan que aceptes (ver desglose en este aviso).',
      extraItems: [
        {
          label: 'Asistencia vial premium',
          amountCop: 135000,
          description: 'Valor total del servicio',
        },
      ],
      deferMonths: 3,
      active: true,
    },
  });

  const workshopBillingStart = new Date();
  const wYear = workshopBillingStart.getFullYear();
  const wMonth = workshopBillingStart.getMonth() + 1;
  const workshopTotal = 450_000;
  const workshopDefer = 3;
  const workshopMonthly = Math.ceil(workshopTotal / workshopDefer);

  const demoVehicleHistory = [
    {
      id: 'VHIST-DEMO-MULTA',
      eventType: 'OTHER',
      title: 'Comparendo — exceso de velocidad',
      description:
        'Multa registrada por cámara en Autopista Norte (circulación a 92 km/h en zona de 60 km/h). Valor referencia: $546.000 COP. Pendiente de pago con descuento del 50% si se paga antes del vencimiento.',
      monthsAgo: 2,
      metadata: { kind: 'traffic_fine', amountCop: 546_000, status: 'pending_payment', code: 'C29' },
    },
    {
      id: 'VHIST-DEMO-ACCIDENT',
      eventType: 'DAMAGE',
      title: 'Colisión leve en intersección',
      description:
        'Impacto en cruce de calle 80 con carrera 68. Daño en paragolpes delantero y faro derecho. Reporte FURAT radicado; cobertura todo riesgo aplicada sin lesionados.',
      monthsAgo: 5,
      metadata: { kind: 'accident', severity: 'minor', furat: 'DEMO-FURAT-2026-0412' },
    },
    {
      id: 'VHIST-DEMO-PARTS',
      eventType: 'PART_REPLACEMENT',
      title: 'Cambio de paragolpes y faro LED',
      description:
        'Reemplazo autorizado por aseguradora: paragolpes delantero, soporte de faro y módulo LED derecho. Trabajo en Taller Demo Bogotá; piezas originales Dongfeng Nammi.',
      monthsAgo: 4,
      metadata: {
        kind: 'parts',
        workshop: 'Taller Demo Bogotá',
        parts: ['Paragolpes delantero', 'Faro LED derecho', 'Soporte faro'],
      },
    },
    {
      id: 'VHIST-DEMO-PERIODIC',
      eventType: 'PERIODIC_REVIEW',
      title: 'Revisión periódica 10.000 km',
      description:
        'Revisión de suspensión, frenos regenerativos, líquido de frenos y software BMS. Resultado satisfactorio; próxima revisión a los 20.000 km.',
      monthsAgo: 1,
      metadata: { kind: 'periodic', odometerKm: 10_240 },
    },
    {
      id: 'VHIST-DEMO-TECHNO',
      eventType: 'TECHNOMECHANICAL',
      title: 'Revisión tecnomecánica aprobada',
      description:
        'RTM vigente hasta noviembre 2027. Sin observaciones en frenos, dirección, luces y emisiones (vehículo eléctrico).',
      monthsAgo: 6,
      metadata: { kind: 'technomechanical', result: 'approved', validUntil: '2027-11-30' },
    },
  ];

  for (const row of demoVehicleHistory) {
    const occurredAt = new Date();
    occurredAt.setMonth(occurredAt.getMonth() - row.monthsAgo);
    const { monthsAgo: _m, ...data } = row;
    await prisma.vehicleHistoryEvent.upsert({
      where: { id: data.id },
      update: {
        userId: client.id,
        eventType: data.eventType.trim(),
        title: data.title,
        description: data.description,
        occurredAt,
        metadata: data.metadata,
      },
      create: {
        id: data.id,
        userId: client.id,
        eventType: data.eventType.trim(),
        title: data.title,
        description: data.description,
        occurredAt,
        metadata: data.metadata,
      },
    });
  }

  await prisma.clientWorkshopPaymentPlan.upsert({
    where: { id: 'WKSHOP-DEMO-BRAKES' },
    update: {
      userId: client.id,
      suggestionId: null,
      workshopName: 'Taller Demo Bogotá',
      title: 'Rectificación de frenos (demo)',
      totalCostCop: workshopTotal,
      monthlyChargeCop: workshopMonthly,
      deferMonths: workshopDefer,
      installmentsTotal: workshopDefer,
      installmentsRemaining: workshopDefer,
      billingStartYear: wYear,
      billingStartMonth: wMonth,
      active: true,
    },
    create: {
      id: 'WKSHOP-DEMO-BRAKES',
      userId: client.id,
      suggestionId: null,
      workshopName: 'Taller Demo Bogotá',
      title: 'Rectificación de frenos (demo)',
      totalCostCop: workshopTotal,
      monthlyChargeCop: workshopMonthly,
      deferMonths: workshopDefer,
      installmentsTotal: workshopDefer,
      installmentsRemaining: workshopDefer,
      billingStartYear: wYear,
      billingStartMonth: wMonth,
      active: true,
    },
  });

  console.log('Cliente demo listo: cliente@gmail.com');
  await seedWalletCarteraDemo(client);
}

/** Contrato de cartera para pruebas Wompi (requiere SEED_WALLET_DEMO=true y migración wallet). */
async function seedWalletCarteraDemo(client) {
  if (process.env.SEED_WALLET_DEMO !== 'true' && process.env.SEED_WALLET_DEMO !== '1') {
    return;
  }
  if (!client) return;

  const rate = await prisma.vehicleRate.upsert({
    where: { code: 'DEMO_NAMMI_50K' },
    update: {
      label: 'Nammi demo cartera',
      vehicleCategory: 'NAMMI',
      weeklyCanonCop: 50_000,
      includedKm: 5500,
      extraKmRateCop: 400,
      active: true,
    },
    create: {
      id: 'RATE-DEMO-50K',
      code: 'DEMO_NAMMI_50K',
      label: 'Nammi demo cartera',
      vehicleCategory: 'NAMMI',
      weeklyCanonCop: 50_000,
      includedKm: 5500,
      extraKmRateCop: 400,
      validFrom: new Date(),
      active: true,
    },
  });

  await prisma.fleetContract.upsert({
    where: { userId: client.id },
    update: {
      vehiclePlate: 'DEMO-205',
      vehicleCategory: 'NAMMI',
      vehicleRateId: rate.id,
      status: 'ACTIVE',
    },
    create: {
      id: 'FC-DEMO-CLIENTE',
      userId: client.id,
      vehiclePlate: 'DEMO-205',
      vehicleCategory: 'NAMMI',
      vehicleRateId: rate.id,
      startedAt: new Date(Date.now() - 90 * 86400000),
      status: 'ACTIVE',
      exemptWeeksTotal: 4,
      exemptWeeksUsed: 0,
    },
  });

  console.log('Cartera demo: contrato y tarifa 50.000 para cliente@gmail.com');
}

async function main() {
  for (const user of DEFAULT_USERS) {
    const passwordHash = await bcrypt.hash(user.password, BCRYPT_ROUNDS);
    await prisma.user.upsert({
      where: { email: user.email },
      update: { passwordHash, userType: user.userType },
      create: {
        id: user.id,
        email: user.email,
        passwordHash,
        userType: user.userType,
      },
    });
    console.log(`Usuario listo: ${user.email} (${user.userType})`);
  }

  const mergedAdvisors = await prisma.user.updateMany({
    where: { userType: 'ADVISOR' },
    data: { userType: 'ANALYST' },
  });
  if (mergedAdvisors.count > 0) {
    console.log(`Perfiles asesor unificados a analista: ${mergedAdvisors.count} usuario(s).`);
  }

  await seedCatalog();
  await seedWorkshops();
  await seedClientDemo();
  await seedTrainingVideos();
}

/** Capacitaciones demo (YouTube) visibles en el dashboard del cliente. */
async function seedTrainingVideos() {
  const defaults = [
    {
      id: 'TRN-YT-MANDATORY-DEMO',
      title: 'Capacitación obligatoria — inducción al vehículo eléctrico',
      description: 'Video introductorio obligatorio para todos los clientes atoo.',
      kind: 'MANDATORY',
      priceCop: null,
      sortOrder: 0,
      youtubeUrl: 'https://www.youtube.com/watch?v=DNR3Vj56xaA',
    },
    {
      id: 'TRN-YT-OPTIONAL-DEMO',
      title: 'Capacitación opcional — conducción avanzada EV',
      description: 'Contenido opcional de pago. Solicita acceso y confirma el pago con atoo.',
      kind: 'OPTIONAL',
      priceCop: 50000,
      sortOrder: 1,
      youtubeUrl: 'https://www.youtube.com/watch?v=c2ANsuMXT4o',
    },
  ];

  for (const v of defaults) {
    await prisma.trainingVideo.upsert({
      where: { id: v.id },
      update: {
        title: v.title,
        description: v.description,
        kind: v.kind,
        priceCop: v.priceCop,
        sortOrder: v.sortOrder,
        published: true,
        youtubeUrl: v.youtubeUrl,
        storedPath: null,
        mimeType: 'video/youtube',
        sizeBytes: null,
        originalName: null,
      },
      create: {
        id: v.id,
        title: v.title,
        description: v.description,
        kind: v.kind,
        priceCop: v.priceCop,
        sortOrder: v.sortOrder,
        published: true,
        youtubeUrl: v.youtubeUrl,
        storedPath: null,
        mimeType: 'video/youtube',
        sizeBytes: null,
        originalName: null,
      },
    });
  }
  console.log('Capacitaciones demo (YouTube) listas.');
}

main()
  .catch((err) => {
    console.error('Error en seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
