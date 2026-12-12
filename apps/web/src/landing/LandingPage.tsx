import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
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
import { Link, navigate } from '../navigation';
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

interface PublicSummaryResponse {
  totals?: Partial<PublicSummaryTotals>;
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
    highlights: ['Punto de entrega verificado en Piura', 'Acta PDF y manifiesto Excel'],
    icon: Building2,
    primaryLabel: 'Registrar comunidad',
    primaryTo: '/registro?tipo=COM',
    secondaryLabel: 'Ingresar como comunidad',
    secondaryTo: '/login?acceso=comunidad',
  },
  {
    id: 'ong',
    title: 'ONG',
    summary: 'Gestiona tu inventario y compromete aportes sobre necesidades reales.',
    highlights: ['Control de stock físico y reservado', 'Autorización de salida por lote'],
    icon: HandHeart,
    primaryLabel: 'Participar como ONG',
    primaryTo: '/registro?tipo=ONG',
    secondaryLabel: 'Ingresar como ONG',
    secondaryTo: '/login?acceso=aporte',
  },
  {
    id: 'brigadas',
    title: 'Brigadas',
    summary: 'Asume traslados disponibles y custodia la carga hasta destino.',
    highlights: ['Registro de retiro y llegada en terreno', 'Reporte directo de incidencias'],
    icon: Truck,
    primaryLabel: 'Unirme como brigada',
    primaryTo: '/registro?tipo=BRI',
    secondaryLabel: 'Ingresar como brigada',
    secondaryTo: '/login?acceso=traslado',
  },
  {
    id: 'ciudadania',
    title: 'Ciudadanía',
    summary: 'Verifica entregas por código o revisa el libro público sin cuenta.',
    highlights: ['Seguimiento paso a paso por código', 'Movimientos filtrables en CSV'],
    icon: Eye,
    primaryLabel: 'Rastrear ayuda',
    primaryTo: '/rastrear',
    secondaryLabel: 'Ver transacciones',
    secondaryTo: '/transacciones',
  },
] as const;

const AUDIT_POINTS = [
  { title: 'Código único', detail: 'Seguimiento por solicitud (ALV) o despacho (ENV).' },
  { title: 'Sin supuestos', detail: 'Solo cuenta lo confirmado en destino.' },
  { title: 'Diferencias visibles', detail: 'Faltantes e incidencias quedan registrados.' },
  { title: 'Datos abiertos', detail: 'Libro público filtrable y descargable en CSV.' },
] as const;

const PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Sin dinero de por medio',
    detail: 'Solo insumos físicos y trazabilidad verificable.',
  },
  {
    icon: MapPin,
    title: 'Región Piura',
    detail: 'Provincias y distritos verificados según catálogo INEI.',
  },
  {
    icon: FileCheck2,
    title: 'Privacidad por diseño',
    detail: 'Cantidades agregadas, sin exponer padrones personales.',
  },
  {
    icon: Wifi,
    title: 'Señal variable',
    detail: 'Borradores locales desde el celular cuando falla el internet.',
  },
] as const;

const FAQS = [
  {
    question: '¿Necesito cuenta para rastrear una entrega?',
    answer:
      'No. Rastrear ayuda y el libro de transacciones son públicos y funcionan sin usuario ni contraseña.',
  },
  {
    question: '¿Cómo se habilita mi comunidad, ONG o brigada?',
    answer:
      'Creas tu cuenta personal, registras tu organización en Piura y el espacio se activa por aprobación administrativa o invitación vigente.',
  },
  {
    question: '¿Qué pasa si llega menos cantidad de la comprometida?',
    answer:
      'Al confirmar la recepción, la comunidad registra cantidades conformes, faltantes, daños o equivocaciones con motivo obligatorio. Las diferencias quedan visibles en el seguimiento público y en el acta.',
  },
  {
    question: '¿Funciona si se va la señal en terreno?',
    answer:
      'Sí. Los formularios operativos guardan borradores locales en tu dispositivo para que no pierdas información y puedas enviarlos al recuperar conexión.',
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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    document.title = 'Alivía · La ayuda encuentra su camino';
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/public/summary', {
      signal: controller.signal,
      priority: 'low',
    } as RequestInit)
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

      <header className={`lp-header${scrolled ? ' lp-header-scrolled' : ''}`}>
        <div className="lp-container lp-topbar">
          <Link to="/" className="lp-brand" aria-label="Alivía · Inicio">
            <Wordmark />
          </Link>

          <nav className="lp-nav" aria-label="Secciones">
            <a href="#como-funciona">Cómo funciona</a>
            <a href="#para-quien">Para quién es</a>
            <a href="#transparencia">Transparencia</a>
            <a href="#nosotros">Quiénes somos</a>
          </nav>

          <div className="lp-topbar-actions">
            <Link to="/login" className="lp-nav-link-action">
              Iniciar sesión
            </Link>
            <Link to="/registro" className="btn primary lp-nav-btn">
              Solicitar acceso
            </Link>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section id="que-es" className="lp-hero">
          <div className="lp-container lp-hero-inner">
            <div className="lp-hero-top">
              <div className="lp-hero-headline">
                <h1 id="lp-hero-title">
                  La ayuda encuentra <span>su camino</span>
                </h1>
              </div>

              <div className="lp-hero-side">
                <p className="lp-lead">
                  Coordina ayuda humanitaria en Piura: registra necesidades comunitarias, compromete
                  insumos reales y confirma cada entrega en destino.
                </p>
                <div className="lp-hero-actions">
                  <Link to="/registro" className="btn primary lp-cta">
                    Solicitar acceso
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link to="/rastrear" className="lp-hero-secondary">
                    <Search size={16} aria-hidden="true" />
                    Rastrear entrega
                  </Link>
                </div>
              </div>
            </div>

            <figure className="lp-hero-figure">
              <img
                src="/brand/alivia-landing-hero.webp"
                srcSet="/brand/alivia-landing-hero-640.webp 640w, /brand/alivia-landing-hero-960.webp 960w, /brand/alivia-landing-hero.webp 1440w"
                sizes="(max-width: 72rem) calc(100vw - 2rem), 1120px"
                width={1440}
                height={720}
                fetchPriority="high"
                decoding="async"
                alt="Almacén de ONG preparando insumos, brigada en traslado por carretera y entrega comunitaria en Piura"
              />
              <figcaption>
                Ilustración conceptual del ciclo de Alivía: almacén de ONG, traslado en brigada y
                recepción comunitaria.
              </figcaption>
            </figure>
          </div>
        </section>

        <section id="como-funciona" className="lp-section lp-section-tinted">
          <div className="lp-container">
            <header className="lp-section-row">
              <h2 id="lp-how-title">Cuatro pasos, sin entregas supuestas</h2>
              <p>Cada etapa exige confirmación real antes de avanzar al siguiente estado.</p>
            </header>

            <ol className="lp-steps" role="list">
              {WORKFLOW_STEPS.map((step) => (
                <li key={step.number} className="lp-step-item">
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

        <section id="para-quien" className="lp-section">
          <div className="lp-container">
            <header className="lp-section-row">
              <h2 id="lp-audience-title">Elige tu rol y empieza</h2>
              <p>
                Cada organización opera en su propio espacio; la ciudadanía consulta sin cuenta.
              </p>
            </header>

            <div className="lp-audience-grid">
              {AUDIENCES.map((audience) => {
                const Icon = audience.icon;
                return (
                  <article key={audience.id} className="lp-audience-col">
                    <div className="lp-audience-head">
                      <span className="lp-audience-icon" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <h3>{audience.title}</h3>
                    </div>

                    <p className="lp-audience-desc">{audience.summary}</p>

                    <ul className="lp-capabilities" role="list">
                      {audience.highlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>

                    <div className="lp-audience-footer">
                      <Link to={audience.primaryTo} className="lp-role-action">
                        <span>{audience.primaryLabel}</span>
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

        <section id="transparencia" className="lp-section lp-section-dark">
          <div className="lp-container lp-transparency-grid">
            <div className="lp-transparency-copy">
              <h2 id="lp-transparency-title">Verifica cualquier entrega por código</h2>
              <p>
                Consulta sin cuenta qué se pidió, qué salió de almacén y qué confirmó la comunidad,
                o revisa el registro público completo.
              </p>

              <form className="lp-track-form" onSubmit={handleTrackSubmit}>
                <label htmlFor="lp-track-code" className="lp-sr-only">
                  Código de seguimiento
                </label>
                <span id="lp-track-hint" className="lp-track-hint">
                  Acepta códigos de solicitud (ALV-) o de despacho (ENV-).
                </span>
                <div className="lp-track-controls">
                  <input
                    id="lp-track-code"
                    type="text"
                    value={trackingCode}
                    onChange={(event) => setTrackingCode(event.target.value)}
                    placeholder="Ej. ALV-7K9M2P o ENV-4B8Q1N"
                    aria-describedby="lp-track-hint"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={40}
                  />
                  <button type="submit" className="btn lp-track-submit">
                    <Search size={16} aria-hidden="true" />
                    Rastrear
                  </button>
                </div>
              </form>

              <div className="lp-transparency-links">
                <Link to="/transacciones" className="lp-light-link">
                  Libro de transacciones
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <span className="lp-transparency-note">Filtros públicos y exportación CSV</span>
              </div>
            </div>

            <div className="lp-transparency-side">
              {liveMetrics.length > 0 ? (
                <div className="lp-live-block">
                  <p className="lp-live-label">Actividad pública registrada</p>
                  <dl className="lp-live-grid">
                    {liveMetrics.map((metric) => (
                      <div key={metric.label} className="lp-live-cell">
                        <dt>{metric.label}</dt>
                        <dd>{numberFormatter.format(metric.value)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : (
                <div className="lp-audit-grid">
                  {AUDIT_POINTS.map((item) => (
                    <article key={item.title} className="lp-audit-cell">
                      <h3>{item.title}</h3>
                      <p>{item.detail}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section id="nosotros" className="lp-section">
          <div className="lp-container lp-closing-stack">
            <div className="lp-about-grid">
              <div className="lp-about-story">
                <h2 id="lp-about-title">Tecnología cívica hecha en Piura</h2>
                <p>
                  Alivía nació en el Reto 21 de Piura Innova con un principio simple: la tecnología
                  debe facilitar que la ayuda llegue, no estorbar en terreno. Diseñamos herramientas
                  claras y verificables para comunidades, ONG y brigadas de la región Piura.
                </p>
              </div>

              <div className="lp-pillars-grid">
                {PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <article key={pillar.title} className="lp-pillar-item">
                      <span className="lp-pillar-icon" aria-hidden="true">
                        <Icon size={18} />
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

            <div className="lp-cta-strip">
              <div className="lp-cta-strip-copy">
                <h2 id="lp-start-title">¿Listo para participar o consultar?</h2>
                <p>
                  Crea tu cuenta personal en menos de un minuto o entra directo si ya tienes acceso.
                </p>
              </div>
              <div className="lp-cta-strip-actions">
                <Link to="/registro" className="btn primary lp-cta">
                  Solicitar acceso
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link to="/login" className="lp-cta-secondary-link">
                  Iniciar sesión
                </Link>
              </div>
            </div>

            <div className="lp-faq-block">
              <h2 id="lp-faq-title">Preguntas frecuentes</h2>
              <div className="lp-faq">
                {FAQS.map((faq) => (
                  <details key={faq.question} className="lp-faq-item">
                    <summary>
                      <ChevronDown size={18} className="lp-faq-chevron" aria-hidden="true" />
                      <span>{faq.question}</span>
                    </summary>
                    <p>{faq.answer}</p>
                  </details>
                ))}
              </div>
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

          <nav className="lp-footer-nav" aria-label="Pie de página">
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
