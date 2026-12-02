// Escenario didáctico precargado, no medición de inundación ni evaluación EVAR.
export const assessmentMethod = {
  version: 'mvp-qualitative-v2',
  simulated: true,
  riskSource:
    'https://sigrid.cenepred.gob.pe/docs/PARA%20PUBLICAR/CENEPRED/Manual-Evaluacion-de-Riesgos_v2.pdf',
  prioritySource: 'https://portal.indeci.gob.pe/respuesta/edan/',
  limitation:
    'Estimación de demostración. No es EVAR, EDAN ni evaluación oficial. La huella de 2017 no determina riesgo vigente.',
  riskRule:
    'Peligro (1–3) × vulnerabilidad (1–3): 1–2 bajo, 3–5 medio, 6–9 alto. Escala propia del MVP; CENEPRED utiliza cuatro niveles.',
  priorityRule:
    'Alta: agua o refugio pendientes, alimentos pendientes con desplazamiento, o necesidades pendientes con aislamiento y población vulnerable. Media: otras necesidades pendientes. Baja: sin necesidades pendientes. Dentro del mismo nivel: antigüedad e identificador estable; una cifra de personas por confirmar no se interpreta como cero.',
};
export const communityScenarios = {
  catacaos: {
    hazard: 3,
    vulnerability: 3,
    displacedPeople: 80,
    vulnerablePeople: 72,
    access: 'LIMITADO',
    hazardReason: 'Desborde con ingreso de agua a viviendas.',
    vulnerabilityReason: 'Viviendas frágiles y familias con movilidad reducida.',
  },
  'la-arena': {
    hazard: 2,
    vulnerability: 2,
    displacedPeople: 20,
    vulnerablePeople: 32,
    access: 'LIMITADO',
    hazardReason: 'Anegamiento localizado.',
    vulnerabilityReason: 'Viviendas con protección parcial y hogares dependientes.',
  },
  'cura-mori': {
    hazard: 3,
    vulnerability: 3,
    displacedPeople: 60,
    vulnerablePeople: 64,
    access: 'AISLADO',
    hazardReason: 'Inundación intensa.',
    vulnerabilityReason: 'Viviendas frágiles y dificultades de evacuación.',
  },
  'la-union': {
    hazard: 2,
    vulnerability: 3,
    displacedPeople: 40,
    vulnerablePeople: 58,
    access: 'LIMITADO',
    hazardReason: 'Anegamiento persistente.',
    vulnerabilityReason: 'Hogares con baja capacidad de recuperación.',
  },
  bernal: {
    hazard: 2,
    vulnerability: 2,
    displacedPeople: 12,
    vulnerablePeople: 24,
    access: 'NORMAL',
    hazardReason: 'Anegamiento localizado.',
    vulnerabilityReason: 'Parte de las viviendas requiere protección adicional.',
  },
  'monte-castillo': {
    hazard: 1,
    vulnerability: 2,
    displacedPeople: 0,
    vulnerablePeople: 18,
    access: 'NORMAL',
    hazardReason: 'Encharcamiento limitado.',
    vulnerabilityReason: 'Hogares dependientes con acceso disponible.',
  },
  piura: {
    hazard: 1,
    vulnerability: 1,
    displacedPeople: 0,
    vulnerablePeople: 26,
    access: 'NORMAL',
    hazardReason: 'Afectación puntual de baja intensidad.',
    vulnerabilityReason: 'Servicios y capacidad de respuesta disponibles.',
  },
};

export function assessRisk(inputs) {
  if (
    !inputs ||
    ![inputs.hazard, inputs.vulnerability].every((n) => Number.isInteger(n) && n >= 1 && n <= 3)
  )
    return {
      level: 'SIN_EVALUAR',
      simulated: true,
      reasons: ['Faltan datos de peligro o vulnerabilidad.'],
    };
  const score = inputs.hazard * inputs.vulnerability;
  return {
    level: score >= 6 ? 'ALTO' : score >= 3 ? 'MEDIO' : 'BAJO',
    score,
    hazard: inputs.hazard,
    vulnerability: inputs.vulnerability,
    simulated: true,
    reasons: [inputs.hazardReason, inputs.vulnerabilityReason],
  };
}

export function assessPriority(inputs, requests) {
  const pending = requests
    .flatMap((r) => r.balance ?? r.lines.map((l) => ({ ...l, unsatisfied: l.quantity })))
    .filter((l) => l.unsatisfied > 0);
  let population = null;
  for (const request of requests)
    if (Number.isSafeInteger(request.population) && request.population > 0)
      population =
        population === null ? request.population : Math.max(population, request.population);
  // Personas de solicitudes distintas pueden solaparse: nunca sumarlas como censo.
  const factors = {
    population,
    displacedPeople: inputs?.displacedPeople ?? null,
    vulnerablePeople: inputs?.vulnerablePeople ?? null,
    access: inputs?.access ?? 'SIN_DATOS',
  };
  let level = 'Baja',
    reason = requests.length
      ? 'Las necesidades registradas están satisfechas.'
      : 'Sin solicitudes activas; requiere confirmar necesidades.';
  if (pending.some((l) => l.productId === 'agua' || l.productId === 'carpa')) {
    level = 'Alta';
    reason = 'Agua potable o refugio aún sin recepción conforme.';
  } else if (
    pending.some((l) => l.productId === 'kit-alimentario') &&
    inputs?.displacedPeople > 0
  ) {
    level = 'Alta';
    reason = 'Alimentos pendientes para personas desplazadas.';
  } else if (pending.length && inputs?.access === 'AISLADO' && inputs?.vulnerablePeople > 0) {
    level = 'Alta';
    reason = 'Necesidades pendientes y acceso aislado con población vulnerable.';
  } else if (pending.length) {
    level = 'Media';
    reason = 'Necesidades pendientes sin un criterio de atención alta.';
  }
  return { level, simulated: true, reasons: [reason], factors, hasRequests: requests.length > 0 };
}

export function compareAttention(a, b) {
  const rank = { Alta: 0, Media: 1, Baja: 2 };
  return (
    rank[a.priority] - rank[b.priority] ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}
