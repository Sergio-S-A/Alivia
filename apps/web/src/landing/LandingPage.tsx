import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Eye,
  FileCheck2,
  HandHeart,
  MapPin,
  Search,
  ShieldCheck,
  Truck,
  Wifi,
} from 'lucide-react';
import Wordmark from './Wordmark';
import PrivacyNotice from '../PrivacyNotice';
import { Link, navigate } from '../ui';
import './landing.css';

interface PublicSummaryTotals {
  requestsTotal: number;
  deliveriesConfirmed: number;
  unitsCommitted: number;
  unitsDelivered: number;
  communitiesReached: number;
  organizationsActive: number;
  brigadesActive: number;
  transactionsTotal: number;
}

interface PublicSummaryCase {
  code?: string;
}

interface PublicSummaryResponse {
  totals?: Partial<PublicSummaryTotals>;
  recentCases?: PublicSummaryCase[];
}

interface LiveMetric {
  label: string;
  value: number;
}

const numberFormatter = new Intl.NumberFormat('es-PE');

const WORKFLOW_STEPS = [
  {
    number: '01',
    actor: 'Comunidad',
    title: 'Pide lo necesario',
    detail: 'Registra insumos, cantidades y punto de entrega en Piura.',
  },
  {
    number: '02',
    actor: 'ONG',
    title: 'Compromete y prepara',
    detail: 'Reserva stock real en almacén y deja la carga lista.',
  },
  {
    number: '03',
    actor: 'Brigada',
    title: 'Traslada a destino',
    detail: 'Asume el envío y registra retiro, incidencias y llegada.',
  },
  {
    number: '04',
    actor: 'Comunidad',
    title: 'Confirma lo recibido',
    detail: 'Verifica cantidades, declara diferencias y obtiene su acta.',
  },
] as const;

const AUDIENCES = [
  {
    id: 'comunidades',
    title: 'Comunidades',
    summary: 'Pide insumos para tu localidad y confirma cada entrega recibida.',
    highlights: ['Punto de entrega en Piura', 'Acta PDF y manifiesto Excel'],
    icon: Building2,
    primaryLabel: 'Registrar comunidad',
    primaryTo: '/registro?tipo=COM',
    secondaryLabel: 'Ya tengo cuenta',
    secondaryTo: '/login?acceso=comunidad',
  },
  {
    id: 'ong',
    title: 'ONG',
    summary: 'Gestiona tu inventario y compromete aportes sobre necesidades reales.',
    highlights: ['Stock físico y reservado', 'Autorización de salida'],
    icon: HandHeart,
    primaryLabel: 'Participar como ONG',
    primaryTo: '/registro?tipo=ONG',
    secondaryLabel: 'Ya tengo cuenta',
    secondaryTo: '/login?acceso=aporte',
  },
  {
    id: 'brigadas',
    title: 'Brigadas',
    summary: 'Asume traslados disponibles y custodia la carga hasta destino.',
    highlights: ['Retiro y llegada en terreno', 'Reporte de incidencias'],
    icon: Truck,
    primaryLabel: 'Unirme como brigada',
    primaryTo: '/registro?tipo=BRI',
    secondaryLabel: 'Ya tengo cuenta',
    secondaryTo: '/login?acceso=traslado',
  },
  {
    id: 'ciudadania',
    title: 'Ciudadanía',
    summary: 'Verifica entregas por código o revisa el libro público sin cuenta.',
    highlights: ['Seguimiento paso a paso', 'Movimientos en CSV'],
    icon: Eye,
    primaryLabel: 'Rastrear ayuda',
    primaryTo: '/rastrear',
    secondaryLabel: 'Ver transacciones',
    secondaryTo: '/transacciones',
  },
] as const;

const AUDIT_POINTS = [
  { title: 'Código único', detail: 'Seguimiento por solicitud o despacho.' },
  { title: 'Sin supuestos', detail: 'Solo cuenta lo confirmado en destino.' },
  { title: 'Diferencias visibles', detail: 'Faltantes e incidencias quedan registrados.' },
  { title: 'Datos abiertos', detail: 'Libro público filtrable y en CSV.' },
] as const;

const PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Sin dinero de por medio',
    detail: 'Solo insumos físicos y trazabilidad.',
  },
  {
    icon: MapPin,
    title: 'Región Piura',
    detail: 'Provincias y distritos verificados.',
  },
  {
    icon: FileCheck2,
    title: 'Privacidad por diseño',
    detail: 'Cantidades agregadas, sin padrones.',
  },
  {
    icon: Wifi,
    title: 'Señal variable',
    detail: 'Borradores locales desde el celular.',
  },
] as const;

const FAQS = [
  {
    question: '¿Necesito cuenta para rastrear una entrega?',
    answer:
      'No. Rastrear ayuda y Transacciones son públicos y funcionan sin usuario ni contraseña.',
  },
  {
    question: '¿Cómo se habilita mi comunidad, ONG o brigada?',
    answer:
      'Creas tu cuenta personal, registras tu organización en Piura y el espacio se activa por aprobación administrativa o invitación vigente.',
  },
  {
    question: '¿Alivía recauda dinero o usa GPS en vivo?',
    answer:
      'No. Coordina insumos y confirmaciones paso a paso; no procesa pagos ni hace rastreo GPS continuo.',
  },
] as const;

function pickLiveMetrics(totals: PublicSummaryTotals | null): LiveMetric[] {
  if (!totals) return [];
  const candidates: LiveMetric[] = [
    { label: 'Entregas confirmadas', value: totals.deliveriesConfirmed },
    { label: 'Unidades entregadas', value: totals.unitsDelivered },
    { label: 'Solicitudes registradas', value: totals.requestsTotal },
    { label: 'Unidades comprometidas', value: totals.unitsCommitted },
    { label: 'Comunidades registradas', value: totals.communitiesReached },
    { label: 'Movimientos públicos', value: totals.transactionsTotal },
    {
      label: 'ONG y brigadas',
      value: totals.organizationsActive + totals.brigadesActive,
    },
  ];
  return candidates.filter((item) => item.value > 0).slice(0, 4);
}

export default function LandingPage() {
  const [trackingCode, setTrackingCode] = useState('');
  const [summary, setSummary] = useState<PublicSummaryTotals | null>(null);
  const [sampleCode, setSampleCode] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/public/summary', { signal: controller.signal, cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<PublicSummaryResponse>) : null))
      .then((payload) => {
        if (controller.signal.aborted || !payload?.totals) return;
        const t = payload.totals;
        setSummary({
          requestsTotal: Number(t.requestsTotal ?? 0),
          deliveriesConfirmed: Number(t.deliveriesConfirmed ?? 0),
          unitsCommitted: Number(t.unitsCommitted ?? 0),
          unitsDelivered: Number(t.unitsDelivered ?? 0),
          communitiesReached: Number(t.communitiesReached ?? 0),
          organizationsActive: Number(t.organizationsActive ?? 0),
          brigadesActive: Number(t.brigadesActive ?? 0),
          transactionsTotal: Number(t.transactionsTotal ?? 0),
        });
        const firstCode = payload.recentCases?.[0]?.code;
        if (typeof firstCode === 'string' && firstCode.trim()) setSampleCode(firstCode.trim());
      })
      .catch(() => {
        // Optional progressive data; the page stays complete without it.
      });
    return () => controller.abort();
  }, []);

  const liveMetrics = pickLiveMetrics(summary);

  function handleTrackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = trackingCode.trim().toUpperCase();
    navigate(cleaned ? `/rastrear/${encodeURIComponent(cleaned)}` : '/rastrear');
  }

  return (
    <div className="lp-page">
      <a href="#main" className="skip-link">
        Ir al contenido
      </a>

      <header className="lp-header">
        <div className="lp-container lp-topbar">
          <Link to="/landing" className="lp-brand" aria-label="Alivía · Presentación">
            <Wordmark />
          </Link>

          <nav className="lp-nav" aria-label="Secciones">
            <a href="#como-funciona">Cómo funciona</a>
            <a href="#para-quien">Para quién es</a>
            <a href="#transparencia">Transparencia</a>
            <a href="#nosotros">Quiénes somos</a>
          </nav>

          <div className="lp-topbar-actions">
            <Link to="/login" className="btn secondary lp-nav-btn">
              Iniciar sesión
            </Link>
            <Link to="/registro" className="btn primary lp-nav-btn">
              Solicitar acceso
            </Link>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section id="que-es" className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-container lp-hero-inner">
            <div className="lp-hero-top">
              <div className="lp-hero-headline">
                <span className="lp-eyebrow">Ayuda humanitaria · Región Piura</span>
                <h1 id="lp-hero-title">
                  La ayuda encuentra <span>su camino</span>
                </h1>
              </div>

              <div className="lp-hero-side">
                <p className="lp-lead">
                  Conectamos comunidades, ONG y brigadas para registrar necesidades, comprometer
                  insumos reales y confirmar cada entrega en destino.
                </p>
                <div className="lp-hero-actions">
                  <Link to="/registro" className="btn primary lp-cta">
                    Solicitar acceso
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link to="/rastrear" className="btn secondary lp-cta">
                    <Search size={16} aria-hidden="true" />
                    Rastrear entrega
                  </Link>
                </div>
              </div>
            </div>

            <figure className="lp-hero-figure">
              <img
                src="/brand/alivia-landing-hero.jpg"
                width={1440}
                height={720}
                alt="Ilustración del ciclo de Alivía: almacén de ONG, traslado de brigada y entrega en comunidad"
              />
              <figcaption>
                Ilustración conceptual: almacén de ONG, traslado en brigada y recepción comunitaria.
              </figcaption>
            </figure>
          </div>
        </section>

        <section
          id="como-funciona"
          className="lp-section lp-section-tinted"
          aria-labelledby="lp-how-title"
        >
          <div className="lp-container">
            <header className="lp-section-row">
              <div>
                <span className="lp-kicker">Cómo funciona</span>
                <h2 id="lp-how-title">Cuatro pasos, sin entregas supuestas</h2>
              </div>
              <p>Cada etapa exige confirmación real antes de avanzar al siguiente estado.</p>
            </header>

            <ol className="lp-steps">
              {WORKFLOW_STEPS.map((step) => (
                <li key={step.number} className="lp-step-card">
                  <div className="lp-step-meta">
                    <span className="lp-step-number" aria-hidden="true">
                      {step.number}
                    </span>
                    <span className="lp-step-actor">{step.actor}</span>
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.detail}</p>
                </li>
              ))}
            </ol>

            <p className="lp-governance-line">
              <ShieldCheck size={16} aria-hidden="true" />
              Altas de comunidades, ONG y brigadas habilitadas por aprobación o invitación en Piura.
            </p>
          </div>
        </section>

        <section id="para-quien" className="lp-section" aria-labelledby="lp-audience-title">
          <div className="lp-container">
            <header className="lp-section-row">
              <div>
                <span className="lp-kicker">Para quién es</span>
                <h2 id="lp-audience-title">Elige tu rol y empieza</h2>
              </div>
              <p>
                Cada organización opera en su propio espacio; la ciudadanía consulta sin cuenta.
              </p>
            </header>

            <div className="lp-audience-grid">
              {AUDIENCES.map((audience) => {
                const Icon = audience.icon;
                return (
                  <article key={audience.id} className="lp-audience-card">
                    <div className="lp-audience-head">
                      <span className="lp-audience-icon" aria-hidden="true">
                        <Icon size={19} />
                      </span>
                      <h3>{audience.title}</h3>
                    </div>
                    <p className="lp-audience-desc">{audience.summary}</p>
                    <ul className="lp-tags" aria-label={`Capacidades de ${audience.title}`}>
                      {audience.highlights.map((tag) => (
                        <li key={tag}>{tag}</li>
                      ))}
                    </ul>
                    <div className="lp-audience-footer">
                      <Link to={audience.primaryTo} className="btn primary lp-card-btn">
                        {audience.primaryLabel}
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                      <Link to={audience.secondaryTo} className="lp-subtle-link">
                        {audience.secondaryLabel}
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="transparencia" className="lp-section lp-section-tight">
          <div className="lp-container">
            <div className="lp-transparency-panel" aria-labelledby="lp-transparency-title">
              <div className="lp-transparency-copy">
                <span className="lp-kicker lp-kicker-light">Transparencia · Sin cuenta</span>
                <h2 id="lp-transparency-title">Verifica cualquier entrega por código</h2>
                <p>
                  Revisa qué se pidió, qué salió de almacén y qué confirmó la comunidad, o abre el
                  libro público de transacciones.
                </p>

                <form className="lp-track-form" onSubmit={handleTrackSubmit}>
                  <label htmlFor="lp-track-code" className="lp-sr-only">
                    Código de seguimiento
                  </label>
                  <input
                    id="lp-track-code"
                    type="text"
                    value={trackingCode}
                    onChange={(event) => setTrackingCode(event.target.value)}
                    placeholder={`Ej. ${sampleCode || 'ALV-7K9M2P'}`}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={40}
                  />
                  <button type="submit" className="btn lp-track-submit">
                    <Search size={16} aria-hidden="true" />
                    Rastrear
                  </button>
                </form>

                <div className="lp-transparency-links">
                  {sampleCode && (
                    <Link
                      to={`/rastrear/${encodeURIComponent(sampleCode)}`}
                      className="lp-light-link"
                    >
                      Ver ejemplo ({sampleCode})
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  )}
                  <Link to="/transacciones" className="lp-light-link">
                    Libro de transacciones
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="lp-transparency-side">
                {liveMetrics.length > 0 ? (
                  <div className="lp-live-box" aria-label="Resumen público en vivo">
                    <span className="lp-live-label">Actividad pública registrada</span>
                    <dl className="lp-live-grid">
                      {liveMetrics.map((metric) => (
                        <div key={metric.label}>
                          <dt>{metric.label}</dt>
                          <dd>{numberFormatter.format(metric.value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : (
                  <div className="lp-audit-grid" aria-label="Qué puedes auditar">
                    {AUDIT_POINTS.map((item) => (
                      <article key={item.title} className="lp-audit-card">
                        <h3>{item.title}</h3>
                        <p>{item.detail}</p>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <section id="nosotros" className="lp-section" aria-labelledby="lp-about-title">
          <div className="lp-container lp-closing-stack">
            <div className="lp-about-grid">
              <div className="lp-about-story">
                <span className="lp-kicker">Quiénes somos</span>
                <h2 id="lp-about-title">Tecnología cívica hecha en Piura</h2>
                <p>
                  Alivía nació en el Reto 21 de Piura Innova con un principio simple: la tecnología
                  debe facilitar que la ayuda llegue, no estorbar en terreno. Diseñamos herramientas
                  claras y verificables para comunidades, ONG y brigadas de la región Piura.
                </p>
              </div>

              <div className="lp-pillars-grid" aria-label="Principios de Alivía">
                {PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <article key={pillar.title} className="lp-pillar-item">
                      <span className="lp-pillar-icon" aria-hidden="true">
                        <Icon size={17} />
                      </span>
                      <div>
                        <h3>{pillar.title}</h3>
                        <p>{pillar.detail}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            <div className="lp-cta-banner" aria-labelledby="lp-start-title">
              <div>
                <h2 id="lp-start-title">¿Listo para participar o consultar?</h2>
                <p>Crea tu cuenta en menos de un minuto o entra directo si ya tienes acceso.</p>
              </div>
              <div className="lp-cta-banner-actions">
                <Link to="/registro" className="btn primary lp-cta">
                  Solicitar acceso
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link to="/login" className="btn secondary lp-cta">
                  Iniciar sesión
                </Link>
              </div>
            </div>

            <div className="lp-faq" aria-label="Preguntas frecuentes">
              {FAQS.map((faq) => (
                <details key={faq.question} className="lp-faq-item">
                  <summary>{faq.question}</summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <div className="lp-footer-brand">
            <Wordmark />
            <span>Región Piura, Perú</span>
          </div>

          <nav className="lp-footer-nav" aria-label="Enlaces de pie de página">
            <Link to="/login">Iniciar sesión</Link>
            <Link to="/registro">Solicitar acceso</Link>
            <Link to="/rastrear">Rastrear</Link>
            <Link to="/transacciones">Transacciones</Link>
            <PrivacyNotice compact closeLabel="Cerrar" />
          </nav>
        </div>
      </footer>
    </div>
  );
}
