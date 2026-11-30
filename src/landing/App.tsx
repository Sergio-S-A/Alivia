import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  HandHeart,
  PackageOpen,
  Search,
  Truck,
  UserPlus,
} from 'lucide-react';
import Wordmark from './Wordmark';
import { api } from '../api';
import { sessionRole } from '../SessionIdentity';
import type { User } from '../types';
import { Link, navigate, prefixes } from '../ui';
import { community, contribute, transport } from './guided-access';
import './styles.css';

export function App({ search }: { search: string }) {
  const selected = new URLSearchParams(search).get('opcion');
  const intent = selected === 'ayudar' ? 'ayudar' : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(intent);
  const [sessionUser, setSessionUser] = useState<User | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ user: User }>('/session', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted && result?.user) setSessionUser(result.user); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (previous.current !== intent) heading.current?.focus();
    previous.current = intent;
  }, [intent]);

  const communityTarget = sessionUser?.role === 'COM' ? '/comuna/dashboard' : `/login?acceso=${community.code}`;
  const contributeTarget = sessionUser?.role === 'ONG' ? '/ong/dashboard' : `/login?acceso=${contribute.code}`;
  const transportTarget = sessionUser?.role === 'BRI' ? '/brigada/dashboard' : `/login?acceso=${transport.code}`;

  return (
    <div className="help-entry">
      <header className="help-entry-brand">
        <Link className="help-entry-logo" to="/" aria-label="Inicio de Alivía">
          <Wordmark />
        </Link>
      </header>

      <main id="main" className="help-entry-content" tabIndex={-1}>
        {sessionUser && (
          <div className="help-entry-session" role="status">
            <span className="help-entry-session-info">
              <span className="help-entry-session-dot" aria-hidden="true" />
              <span>
                <strong>{sessionUser.name}</strong>
                <small>Sesión activa · {sessionRole(sessionUser)}</small>
              </span>
            </span>
            <Link className="help-entry-session-go" to={`${prefixes[sessionUser.role]}/dashboard`}>
              Ir a mi espacio
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        )}

        {intent && (
          <Link className="help-entry-back" to="/">
            <ArrowLeft size={18} aria-hidden="true" />
            Volver
          </Link>
        )}
        <h1 ref={heading} tabIndex={-1}>
          {intent === 'ayudar' ? 'Quiero ayudar' : '¿Qué necesitas hacer?'}
        </h1>

        {intent === null && (
          <>
            <div className="help-entry-actions">
              <button
                type="button"
                className="help-entry-action is-urgent"
                onClick={() => navigate(communityTarget)}
              >
                <PackageOpen size={38} aria-hidden="true" />
                <span>
                  <strong>Necesito ayuda</strong>
                  <small>Pedir ayuda para mi comunidad</small>
                </span>
                <ArrowRight size={24} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="help-entry-action is-solid"
                onClick={() => navigate('/?opcion=ayudar')}
              >
                <HandHeart size={38} aria-hidden="true" />
                <span>
                  <strong>Quiero ayudar</strong>
                  <small>Aportar o trasladar ayuda</small>
                </span>
                <ArrowRight size={24} aria-hidden="true" />
              </button>
            </div>

            <nav className="help-entry-trust" aria-label="Transparencia y seguimiento público">
              <Link className="help-entry-trust-link" to="/rastrear">
                <Search size={18} aria-hidden="true" />
                <span>
                  <strong>Rastrear ayuda</strong>
                  <small>Seguir un envío</small>
                </span>
              </Link>
              <Link className="help-entry-trust-link" to="/transacciones">
                <ClipboardList size={18} aria-hidden="true" />
                <span>
                  <strong>Transacciones</strong>
                  <small>Registro abierto</small>
                </span>
              </Link>
            </nav>

            <div className="help-entry-onboard">
              <div className="help-entry-onboard-copy">
                <UserPlus size={17} aria-hidden="true" />
                <span>¿Representas a una comunidad, ONG o brigada nueva?</span>
              </div>
              <Link className="help-entry-onboard-link" to="/registro">
                Solicitar acceso
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            <details className="help-entry-about">
              <summary>¿Cómo funciona Alivía?</summary>
              <ol className="help-entry-steps">
                <li><strong>1. La comunidad pide apoyo:</strong> un representante verificado indica qué necesita y dónde recibirlo.</li>
                <li><strong>2. ONG aporta y brigada traslada:</strong> se reservan insumos disponibles y se registra retiro y llegada.</li>
                <li><strong>3. La comunidad confirma:</strong> cualquiera puede seguir el avance en vivo con código público sin exponer datos privados.</li>
              </ol>
            </details>
          </>
        )}

        {intent === 'ayudar' && (
          <div className="help-entry-routes" aria-label="Opciones para colaborar">
            <Link className="help-entry-route" to={contributeTarget}>
              <span className="help-route-icon is-teal" aria-hidden="true">
                <HandHeart size={23} />
              </span>
              <span>
                <strong>{contribute.label}</strong>
                <small>ONG o centro de acopio: ver necesidades y enviar ayuda.</small>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link className="help-entry-route" to={transportTarget}>
              <span className="help-route-icon is-blue" aria-hidden="true">
                <Truck size={23} />
              </span>
              <span>
                <strong>{transport.label}</strong>
                <small>Brigada o transporte: elegir cargas listas y registrar traslados.</small>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
