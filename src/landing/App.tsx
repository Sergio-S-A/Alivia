import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  HandHeart,
  PackageOpen,
  Search,
  ShieldCheck,
  Truck,
  UserPlus,
} from 'lucide-react';
import Wordmark from './Wordmark';
import PublicBottomNav from '../PublicBottomNav';
import { Link, navigate } from '../ui';
import { community, contribute, transport } from './guided-access';
import './styles.css';

interface LandingSummary {
  totals: {
    emergenciesActive: number;
    requestsTotal: number;
    requestsOpen: number;
    deliveriesConfirmed: number;
    unitsRequested: number;
    unitsCommitted: number;
    unitsDelivered: number;
    communitiesReached: number;
    transactionsTotal: number;
  };
  emergencies: { id: string; name: string; state: string }[];
}

export function App({ search }: { search: string }) {
  const selected = new URLSearchParams(search).get('opcion');
  const intent = selected === 'ayudar' ? 'ayudar' : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(intent);
  const [summary, setSummary] = useState<LandingSummary | null>(null);

  useEffect(() => {
    if (previous.current !== intent) heading.current?.focus();
    previous.current = intent;
  }, [intent]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/public/summary', { signal: controller.signal })
      .then(res => (res.ok ? res.json() : null))
      .then((data: LandingSummary | null) => {
        if (!controller.signal.aborted && data) setSummary(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const activeEmergency = summary?.emergencies.find(em => em.state === 'ACTIVA');
  const liveLabel = activeEmergency ? activeEmergency.name : 'Operación activa · Piura';

  return (
    <div className="help-entry">
      <div className="help-topbar-wrap">
        <header className="help-topbar">
          <div className="help-topbar-left">
            <Link className="help-brand-link" to="/" aria-label="Inicio de Alivía">
              <Wordmark />
            </Link>
            <Link className="help-live-pill" to="/transacciones" title="Ver actividad operativa en vivo">
              <span className="help-live-dot" aria-hidden="true" />
              <span className="help-live-text">{activeEmergency ? 'Operación activa' : 'En vivo · Piura'}</span>
            </Link>
          </div>
          <nav className="help-topbar-nav" aria-label="Consultas públicas">
            <Link className="help-top-link" to="/rastrear">
              <Search size={15} aria-hidden="true" />
              Rastrear envío
            </Link>
            <Link className="help-top-link" to="/transacciones">
              <ClipboardList size={15} aria-hidden="true" />
              Transacciones
            </Link>
          </nav>
        </header>
      </div>

      <main id="main" className={`help-entry-main${intent === 'ayudar' ? ' is-narrow' : ''}`} tabIndex={-1}>
        {intent === null ? (
          <>
            <div className="help-hero-grid">
              <section className="help-hero-primary" aria-labelledby="landing-heading">
                <span className="help-eyebrow">Coordinación humanitaria · Piura</span>
                <h1 id="landing-heading" ref={heading} tabIndex={-1}>
                  ¿Qué necesitas hacer?
                </h1>
                <p className="help-subtitle">
                  Pide apoyo para tu comunidad, aporta donaciones o sigue cada entrega en vivo sin crear cuenta.
                </p>

                <div className="help-entry-actions">
                  <button
                    type="button"
                    className="help-entry-action is-urgent"
                    onClick={() => navigate(`/login?acceso=${community.code}`)}
                  >
                    <span className="help-action-icon" aria-hidden="true">
                      <PackageOpen size={28} />
                    </span>
                    <span className="help-action-copy">
                      <strong>Necesito ayuda</strong>
                      <small>Pedir apoyo para mi comunidad</small>
                    </span>
                    <ArrowRight className="help-action-arrow" size={22} aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    className="help-entry-action is-solid"
                    onClick={() => navigate('/?opcion=ayudar')}
                  >
                    <span className="help-action-icon" aria-hidden="true">
                      <HandHeart size={28} />
                    </span>
                    <span className="help-action-copy">
                      <strong>Quiero ayudar</strong>
                      <small>Aportar donaciones o trasladar ayuda</small>
                    </span>
                    <ArrowRight className="help-action-arrow" size={22} aria-hidden="true" />
                  </button>
                </div>
              </section>

              <aside className="help-pulse-card" aria-label="Actividad verificada en vivo">
                <div className="help-pulse-head">
                  <span className="help-pulse-tag">
                    <ShieldCheck size={15} aria-hidden="true" />
                    Transparencia en vivo
                  </span>
                  <span className="help-pulse-em">{liveLabel}</span>
                </div>
                <p className="help-pulse-desc">
                  Resumen público actualizado al instante. Cualquier ciudadano o donante puede auditar envíos sin cuenta.
                </p>

                {summary ? (
                  <div className="help-pulse-metrics">
                    <div className="help-pulse-metric">
                      <strong>{summary.totals.requestsTotal.toLocaleString('es-PE')}</strong>
                      <span>Solicitudes</span>
                      <small>{summary.totals.requestsOpen.toLocaleString('es-PE')} en curso</small>
                    </div>
                    <div className="help-pulse-metric">
                      <strong>{summary.totals.unitsCommitted.toLocaleString('es-PE')}</strong>
                      <span>Ayuda aportada</span>
                      <small>de {summary.totals.unitsRequested.toLocaleString('es-PE')} u.</small>
                    </div>
                    <div className="help-pulse-metric">
                      <strong>{summary.totals.transactionsTotal.toLocaleString('es-PE')}</strong>
                      <span>Movimientos</span>
                      <small>
                        {summary.totals.deliveriesConfirmed > 0
                          ? `${summary.totals.deliveriesConfirmed} confirmadas`
                          : `${summary.totals.communitiesReached} comunidades`}
                      </small>
                    </div>
                  </div>
                ) : (
                  <p className="help-pulse-loading">
                    Consulta el recorrido verificable de cada envío y el registro abierto de movimientos.
                  </p>
                )}

                <nav className="help-pulse-links" aria-label="Accesos directos de transparencia">
                  <Link className="help-pulse-btn is-teal" to="/rastrear">
                    <Search size={17} aria-hidden="true" />
                    <span>
                      <strong>Rastrear envío</strong>
                      <small>Buscar código</small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                  <Link className="help-pulse-btn" to="/transacciones">
                    <ClipboardList size={17} aria-hidden="true" />
                    <span>
                      <strong>Transacciones</strong>
                      <small>Registro abierto</small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </nav>
              </aside>
            </div>

            <section className="help-how-card" aria-labelledby="how-title">
              <div className="help-how-head">
                <h2 id="how-title">Cómo funciona Alivía en 3 pasos</h2>
                <p>Pensado para que cualquier persona entienda dónde está la ayuda sin llamadas ni papeles perdidos.</p>
              </div>
              <ol className="help-steps">
                <li className="help-step">
                  <span className="help-step-num is-urgent" aria-hidden="true">1</span>
                  <div>
                    <strong>La comunidad pide apoyo</strong>
                    <p>Un representante verificado indica qué insumos faltan y confirma el punto de entrega.</p>
                  </div>
                </li>
                <li className="help-step">
                  <span className="help-step-num is-teal" aria-hidden="true">2</span>
                  <div>
                    <strong>ONG aporta y brigada traslada</strong>
                    <p>Se compromete ayuda real disponible y una brigada registra retiro y llegada paso a paso.</p>
                  </div>
                </li>
                <li className="help-step">
                  <span className="help-step-num is-green" aria-hidden="true">3</span>
                  <div>
                    <strong>La comunidad confirma la entrega</strong>
                    <p>Cada avance se consulta en vivo con un código público verificable, sin exponer datos privados.</p>
                  </div>
                </li>
              </ol>
            </section>

            <section className="help-onboard-bar" aria-label="Registro para nuevas organizaciones o comunidades">
              <div className="help-onboard-copy">
                <UserPlus size={18} aria-hidden="true" />
                <span>¿Representas a una comunidad, ONG o brigada nueva?</span>
              </div>
              <Link className="help-onboard-link" to="/registro">
                Solicitar acceso verificado
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </section>
          </>
        ) : (
          <section className="help-ayudar-panel" aria-labelledby="ayudar-heading">
            <Link className="help-entry-back" to="/">
              <ArrowLeft size={17} aria-hidden="true" />
              Volver al inicio
            </Link>
            <span className="help-eyebrow is-teal">Colaboración verificada</span>
            <h1 id="ayudar-heading" ref={heading} tabIndex={-1}>
              ¿Cómo deseas ayudar?
            </h1>
            <p className="help-subtitle">
              Elige el perfil de tu organización o equipo para coordinar entregas con seguimiento público.
            </p>

            <div className="help-entry-routes" aria-label="Opciones para colaborar">
              <Link className="help-entry-route" to={`/login?acceso=${contribute.code}`}>
                <span className="help-route-icon is-teal" aria-hidden="true">
                  <HandHeart size={24} />
                </span>
                <span>
                  <strong>{contribute.label}</strong>
                  <small>ONG o centro de acopio: ver necesidades de comunidades y enviar ayuda.</small>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>

              <Link className="help-entry-route" to={`/login?acceso=${transport.code}`}>
                <span className="help-route-icon is-blue" aria-hidden="true">
                  <Truck size={24} />
                </span>
                <span>
                  <strong>{transport.label}</strong>
                  <small>Brigada o transporte: elegir cargas listas y registrar entregas en campo.</small>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>

            <div className="help-onboard-inline">
              <CheckCircle2 size={17} aria-hidden="true" />
              <span>¿Tu organización o brigada aún no tiene cuenta?</span>
              <Link to="/registro">Solicitar acceso</Link>
            </div>
          </section>
        )}
      </main>

      <PublicBottomNav active="home" />
    </div>
  );
}
