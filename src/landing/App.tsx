import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, HandHeart, PackageOpen, Truck } from 'lucide-react';
import Wordmark from './Wordmark';
import { Link, navigate } from '../ui';
import { community, contribute, transport } from './guided-access';
import './styles.css';

export function App({ search }: { search: string }) {
  const selected = new URLSearchParams(search).get('opcion');
  const intent = selected === 'ayudar' || selected === 'necesito' ? selected : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(intent);

  useEffect(() => {
    if (previous.current !== intent) heading.current?.focus();
    previous.current = intent;
  }, [intent]);

  return <div className="help-entry">
    <header className="help-entry-brand"><Wordmark/></header>
    <main id="main" className="help-entry-content" tabIndex={-1}>
      {intent && <Link className="help-entry-back" to="/"><ArrowLeft size={18} aria-hidden="true"/>Volver</Link>}
      <h1 ref={heading} tabIndex={-1}>{intent === 'ayudar' ? 'Quiero ayudar' : intent === 'necesito' ? 'Necesito ayuda' : '¿Qué necesitas hacer?'}</h1>
      {intent === null && <>
        <div className="help-entry-actions">
          <button type="button" className="help-entry-action is-solid" onClick={() => navigate('/?opcion=ayudar')}>
            <HandHeart size={25} aria-hidden="true"/><strong>Quiero ayudar</strong><ArrowRight size={20} aria-hidden="true"/>
          </button>
          <button type="button" className="help-entry-action" onClick={() => navigate('/?opcion=necesito')}>
            <PackageOpen size={25} aria-hidden="true"/><strong>Necesito ayuda</strong><ArrowRight size={20} aria-hidden="true"/>
          </button>
        </div>
        <Link className="help-entry-signin" to="/login">Iniciar sesión</Link>
        <details className="help-entry-about">
          <summary>¿Qué es Alivía?</summary>
          <p>Alivía conecta las necesidades verificadas de las comunidades con organizaciones y brigadas que aportan y trasladan la ayuda. Cada entrega se sigue hasta que la comunidad confirma lo recibido.</p>
        </details>
      </>}
      {intent === 'ayudar' && <div className="help-entry-routes" aria-label="Opciones para colaborar">
        <Link className="help-entry-route" to={`/login?acceso=${contribute.code}`}>
          <HandHeart size={23} aria-hidden="true"/>
          <span><strong>{contribute.label}</strong><small>Consulta necesidades verificadas y sigue tus aportes.</small></span>
          <ArrowRight size={18} aria-hidden="true"/>
        </Link>
        <Link className="help-entry-route" to={`/login?acceso=${transport.code}`}>
          <Truck size={23} aria-hidden="true"/>
          <span><strong>{transport.label}</strong><small>Consulta y registra las entregas de tu brigada.</small></span>
          <ArrowRight size={18} aria-hidden="true"/>
        </Link>
      </div>}
      {intent === 'necesito' && <>
        <p className="help-entry-note">Los representantes comunitarios verificados pueden solicitar ayuda, seguir sus solicitudes y confirmar lo recibido.</p>
        <Link className="help-entry-action is-solid" to={`/login?acceso=${community.code}`}>
          <strong>{community.label}</strong><ArrowRight size={20} aria-hidden="true"/>
        </Link>
      </>}
    </main>
  </div>;
}
