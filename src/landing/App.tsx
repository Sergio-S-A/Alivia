import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, HandHeart, PackageOpen, Truck } from 'lucide-react';
import Wordmark from './Wordmark';
import { Link, navigate } from '../ui';
import { community, contribute, transport } from './guided-access';
import './styles.css';

export function App({ search }: { search: string }) {
  const selected = new URLSearchParams(search).get('opcion');
  const intent = selected === 'ayudar' ? 'ayudar' : null;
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
      <h1 ref={heading} tabIndex={-1}>{intent === 'ayudar' ? 'Quiero ayudar' : '¿Qué necesitas hacer?'}</h1>
      {intent === null && <>
        <div className="help-entry-actions">
          <button type="button" className="help-entry-action is-solid" onClick={() => navigate('/?opcion=ayudar')}>
            <HandHeart size={40} aria-hidden="true"/><span><strong>Quiero ayudar</strong><small>Aportar o trasladar ayuda</small></span><ArrowRight size={24} aria-hidden="true"/>
          </button>
          <button type="button" className="help-entry-action" onClick={() => navigate(`/login?acceso=${community.code}`)}>
            <PackageOpen size={40} aria-hidden="true"/><span><strong>Necesito ayuda</strong><small>Pedir ayuda para mi comunidad</small></span><ArrowRight size={24} aria-hidden="true"/>
          </button>
        </div>
        <details className="help-entry-about">
          <summary>¿Qué es Alivía?</summary>
          <p>Alivía conecta comunidades en emergencia con organizaciones y brigadas para coordinar y confirmar la entrega real de ayuda.</p>
        </details>
      </>}
      {intent === 'ayudar' && <div className="help-entry-routes" aria-label="Opciones para colaborar">
        <Link className="help-entry-route" to={`/login?acceso=${contribute.code}`}>
          <HandHeart size={23} aria-hidden="true"/>
          <span><strong>{contribute.label}</strong><small>Ver necesidades y seguir aportes.</small></span>
          <ArrowRight size={18} aria-hidden="true"/>
        </Link>
        <Link className="help-entry-route" to={`/login?acceso=${transport.code}`}>
          <Truck size={23} aria-hidden="true"/>
          <span><strong>{transport.label}</strong><small>Ver y registrar traslados.</small></span>
          <ArrowRight size={18} aria-hidden="true"/>
        </Link>
      </div>}
    </main>
  </div>;
}
