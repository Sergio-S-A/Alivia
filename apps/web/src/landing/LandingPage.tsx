import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowRight, ChevronDown, Search } from 'lucide-react';
import Wordmark from './Wordmark';
import PrivacyNotice from '../PrivacyNotice';
import { Link, navigate } from '../navigation';
import './landing.css';

const STEPS = [
  { title: 'Solicitud', detail: 'Una comunidad pide agua e indica dónde entregarla.' },
  { title: 'Envío', detail: 'Una organización envía 50 botellas.' },
  { title: 'Traslado', detail: 'La brigada recoge el agua y la lleva a la comunidad.' },
  { title: 'Recepción', detail: 'La comunidad cuenta las botellas y confirma que recibió 40.' },
];

const ROLES = [
  { label: 'Registrar comunidad', register: 'COM', login: 'comunidad', name: 'comunidad' },
  { label: 'Participar como ONG', register: 'ONG', login: 'aporte', name: 'ONG' },
  { label: 'Unirme como brigada', register: 'BRI', login: 'traslado', name: 'brigada' },
];

const FAQS = [
  {
    question: '¿Qué puedo ver con mi código?',
    answer:
      'El código ALV identifica una solicitud y el ENV, un envío. Puedes consultar las etapas registradas y las diferencias que se informaron al recibir la ayuda. No se muestra una ubicación GPS en vivo.',
  },
  {
    question: '¿Qué pasa si llega menos de lo acordado?',
    answer:
      'El seguimiento público muestra las cantidades recibidas y con observaciones. El motivo detallado queda en el acta privada de la comunidad.',
  },
  {
    question: '¿Qué pasa si se va la señal?',
    answer:
      'Los formularios de trabajo guardan borradores en tu dispositivo. Para enviarlos o consultar el estado actualizado necesitas recuperar la conexión.',
  },
];

function DeliveryJourney() {
  const list = useRef<HTMLOListElement>(null);
  const [current, setCurrent] = useState<number | null>(null);

  useEffect(() => {
    const steps = list.current;
    if (!steps || !window.matchMedia) return;
    const mobile = window.matchMedia('(width < 45rem)');
    const desktop = window.matchMedia(
      '(min-width: 64rem) and (min-height: 28rem) and (prefers-reduced-motion: no-preference)',
    );
    const stages = steps.querySelectorAll('li');
    const markers = Array.from(steps.querySelectorAll('.lp-stop'));
    const paintLine = (target: HTMLElement, fraction: number) => {
      const fill = Math.min(1, Math.max(0, fraction)) * 100 + '%';
      if (target.style.getPropertyValue('--lp-fill') !== fill) {
        target.style.setProperty('--lp-fill', fill);
      }
    };
    const viewport = window.visualViewport;
    const panel = steps.closest<HTMLElement>('.lp-journey')!;
    const stage = panel.closest('main')!;
    const track = stage.parentElement!;
    const alignStage = () => {
      if (!desktop.matches) {
        stage.style.removeProperty('--lp-pin');
        stage.style.removeProperty('--lp-rest');
        return;
      }
      const box = panel.getBoundingClientRect();
      const rest = Math.max(0, (window.innerHeight - box.height) / 2);
      const panelOffset = box.top - stage.getBoundingClientRect().top;
      const origin = track.getBoundingClientRect().top + window.scrollY;
      // Snap once to an integer scroll position, including at fractional display scales.
      const pin = origin - Math.ceil(origin + panelOffset - rest);
      stage.style.setProperty('--lp-pin', `${pin}px`);
      stage.style.setProperty('--lp-rest', `${pin + panelOffset}px`);
    };
    const updateDesktop = () => {
      const bounds = track.getBoundingClientRect();
      const distance = bounds.height - stage.getBoundingClientRect().height;
      const pinTop = parseFloat(getComputedStyle(stage).top);
      if (distance <= 0 || !Number.isFinite(pinTop)) return setCurrent(null);

      // Start only once the whole example is pinned. Keep half a step for reading the result.
      const offset = Math.round(pinTop - bounds.top);
      const progress = (offset / distance) * (markers.length - 1 + 0.5);
      stages.forEach((item, i) => {
        if (i < stages.length - 1) paintLine(item, progress - i);
      });
      setCurrent(Math.min(stages.length - 1, Math.max(-1, Math.floor(progress))));
    };
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!mobile.matches) {
        if (desktop.matches) updateDesktop();
        else setCurrent(null);
        return;
      }
      // The marker itself crosses the reading line; its caption can wrap independently.
      const height = viewport?.height ?? window.innerHeight;
      const readingLine = (viewport?.offsetTop ?? 0) + height * 0.55;
      const centers = markers.map((marker) => {
        const rect = marker.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });
      let active = -1;
      paintLine(steps, 1 + (readingLine - centers[0]) / (height * 0.36));
      centers.forEach((center, i) => {
        if (center <= readingLine) active = i;
        if (i + 1 < centers.length) {
          paintLine(stages[i], (readingLine - center) / Math.max(1, centers[i + 1] - center));
        }
      });
      setCurrent(active);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const syncViewport = () => {
      alignStage();
      if (mobile.matches || desktop.matches)
        window.addEventListener('scroll', schedule, { passive: true });
      else window.removeEventListener('scroll', schedule);
      schedule();
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncViewport);
    resize?.observe(panel);
    resize?.observe(stage);
    syncViewport();
    // A direct anchor can arrive before React mounts and the heading font settles.
    if (desktop.matches && window.location.hash === '#como-funciona') {
      void document.fonts.ready.then(() => {
        if (!panel.isConnected || window.scrollY !== 0 || !desktop.matches) return;
        alignStage();
        panel.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    }
    desktop.addEventListener?.('change', syncViewport);
    window.addEventListener('resize', syncViewport);
    viewport?.addEventListener('resize', schedule);
    return () => {
      resize?.disconnect();
      window.removeEventListener('scroll', schedule);
      desktop.removeEventListener?.('change', syncViewport);
      window.removeEventListener('resize', syncViewport);
      viewport?.removeEventListener('resize', schedule);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <section
      id="como-funciona"
      className="lp-container lp-journey lp-section"
      aria-labelledby="lp-journey-title"
    >
      <p className="lp-caption">Ejemplo ilustrativo</p>
      <h2 id="lp-journey-title">¿Llegó toda el agua?</h2>
      <ol ref={list} className={current === null ? 'lp-steps' : 'lp-steps lp-follow'}>
        {STEPS.map(({ title, detail }, index) => (
          <li
            key={title}
            className={current !== null && index < current ? 'lp-past' : undefined}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className="lp-stop" aria-hidden="true">
              0{index + 1}
            </span>
            <h3>{title}</h3>
            <p>{detail}</p>
          </li>
        ))}
      </ol>
      <div className="lp-outcome">
        <strong>Faltaron 10 botellas.</strong>
        <p>
          La comunidad deja constancia de la diferencia. La organización ve en el mismo registro que
          la entrega fue parcial.
        </p>
      </div>
    </section>
  );
}

function TrackingForm() {
  function handleTrackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '')
      .trim()
      .toUpperCase();
    navigate(code ? `/rastrear/${encodeURIComponent(code)}` : '/rastrear');
  }

  return (
    <form
      id="transparencia"
      className="lp-track"
      onSubmit={handleTrackSubmit}
      aria-label="Rastrear ayuda"
    >
      <div className="lp-track-label">
        <label htmlFor="lp-track-code">Código de seguimiento</label>
        <span id="lp-track-hint">Sin cuenta</span>
      </div>
      <div className="lp-track-controls">
        <input
          id="lp-track-code"
          name="code"
          type="text"
          placeholder="ALV-… o ENV-…"
          aria-describedby="lp-track-hint"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
        />
        <button type="submit">
          <Search size={18} aria-hidden="true" />
          Rastrear ayuda
        </button>
      </div>
      <Link to="/rastrear" className="lp-link lp-lookup">
        Ver solicitudes sin código <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </form>
  );
}

export default function LandingPage() {
  useEffect(() => {
    document.title = 'Alivía · La ayuda encuentra su camino';
  }, []);

  return (
    <div className="lp-page">
      <a href="#main" className="skip-link">
        Ir al contenido
      </a>
      <header className="lp-header">
        <div className="lp-container lp-topbar">
          <Link to="/" className="lp-brand" aria-label="Alivía · Inicio">
            <Wordmark />
          </Link>
          <nav aria-label="Secciones">
            <a href="#como-funciona">Conoce Alivía</a>
            <a href="#para-quien">Participar</a>
            <a href="#nosotros">Quiénes somos</a>
          </nav>
          <Link to="/login" className="lp-login lp-link">
            Iniciar sesión <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </header>

      <div className="lp-read-window">
        <main id="main" tabIndex={-1}>
          <section id="que-es" className="lp-hero" aria-labelledby="lp-hero-title">
            <div className="lp-container lp-intro">
              <h1 id="lp-hero-title">
                La ayuda <br className="lp-wide-break" />
                encuentra{' '}
                <span>
                  su camino
                  <svg aria-hidden="true" viewBox="0 0 350 24" preserveAspectRatio="none">
                    <path d="M 4 18 Q 140 -5 346 10" pathLength="1" />
                  </svg>
                </span>
              </h1>
              <div className="lp-hero-side">
                <p>
                  Alivía conecta a comunidades, organizaciones y brigadas en Piura para que se sepa
                  qué ayuda salió y qué recibió la comunidad.
                </p>
                <TrackingForm />
              </div>
            </div>
            <img
              className="lp-panorama"
              src="/brand/alivia-landing-hero.webp"
              srcSet="/brand/alivia-landing-hero-640.webp 640w, /brand/alivia-landing-hero-960.webp 960w, /brand/alivia-landing-hero.webp 1440w"
              sizes="(max-width: 1440px) 100vw, 1440px"
              width={1440}
              height={720}
              fetchPriority="high"
              decoding="async"
              alt="Ilustración: una brigada lleva agua del almacén hasta una comunidad en Piura."
            />
            <a className="lp-mobile-more lp-link" href="#como-funciona">
              Conoce Alivía <ArrowDown size={16} aria-hidden="true" />
            </a>
          </section>

          <DeliveryJourney />

          <section
            id="para-quien"
            className="lp-participate lp-section"
            aria-labelledby="lp-roles-title"
          >
            <div className="lp-container lp-split">
              <div>
                <h2 id="lp-roles-title">¿Quieres participar?</h2>
                <p>
                  Elige tu rol para solicitar acceso. Una invitación o la aprobación del equipo de
                  Alivía activa el espacio de tu organización.
                </p>
              </div>
              <ul className="lp-roles">
                {ROLES.map(({ label, register, login, name }) => (
                  <li key={register}>
                    <Link to={`/registro?tipo=${register}`} className="lp-link">
                      {label} <ArrowRight size={17} aria-hidden="true" />
                    </Link>
                    <Link to={`/login?acceso=${login}`} aria-label={`Ingresar como ${name}`}>
                      Ingresar
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section
            id="nosotros"
            className="lp-container lp-section"
            aria-labelledby="lp-about-title"
          >
            <div className="lp-split">
              <div className="lp-about">
                <h2 id="lp-about-title">Hecha en Piura</h2>
                <p>
                  Alivía nació en el hackatón Piura Innova para que quienes envían y reciben ayuda
                  puedan seguir una misma entrega.
                </p>
                <p>
                  No somos una ONG ni una campaña de donaciones. No recibimos ni repartimos ayuda.
                  Registrar una solicitud no garantiza una entrega.
                </p>
              </div>
              <div className="lp-faq">
                {FAQS.map(({ question, answer }) => (
                  <details key={question} name="lp-questions">
                    <summary>
                      {question}
                      <ChevronDown size={19} aria-hidden="true" />
                    </summary>
                    <p>{answer}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        </main>
      </div>
      <footer className="lp-footer">
        <div className="lp-container">
          <Wordmark />
          <nav aria-label="Pie de página">
            <Link to="/registro">Solicitar acceso</Link>
            <Link to="/movimientos">Registro de movimientos</Link>
            <a href="mailto:contacto@alivia-peru.com">contacto@alivia-peru.com</a>
            <PrivacyNotice compact closeLabel="Cerrar" />
          </nav>
        </div>
      </footer>
    </div>
  );
}
