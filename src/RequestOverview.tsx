import './request-detail.css';
import { useId, useState } from 'react';
import { Check, ChevronDown, Clock3, MapPin } from 'lucide-react';
import type { Balance, Data, Dispatch, Request } from './types';
import { date, productName, unit, Link } from './ui';
import DeliveryDestination from './DeliveryDestination';
import { communityRequestStep } from './request-progress';

export default function RequestOverview({ data, request, dispatch, deliveryTo }: { data: Data; request: Request; dispatch?: Dispatch; deliveryTo?: string }) {
  const step = communityRequestStep(data, request, dispatch);
  const incident = dispatch?.incidents?.at(-1);
  const [tracking, setTracking] = useState(false);
  const productsId = useId();
  const needsAttention = step.tone === 'action' || step.tone === 'warning';
  return <div className="request-detail">
    <section className={`request-step ${needsAttention ? step.tone : 'quiet'}`} aria-label="Siguiente paso">
      {needsAttention ? <div><h2>{step.title}</h2><p>{step.detail}</p></div> : <p><Clock3 size={16} aria-hidden="true"/>{step.detail}</p>}
      {step.deliveryAction && deliveryTo && <Link className={`btn ${step.tone === 'action' ? 'primary' : 'secondary'}`} to={deliveryTo}>{step.deliveryAction}</Link>}
    </section>
    <div className="request-detail-grid">
      <section className="request-card request-products" aria-label="Productos solicitados">
        <div className="request-products-heading"><h2>Productos solicitados</h2><span>Cantidad</span></div>
        <ul id={productsId}>{request.balance.map(line => <RequestProduct key={line.productId} data={data} line={line} tracking={tracking}/>)}</ul>
        <button type="button" className="request-tracking-toggle" aria-expanded={tracking} aria-controls={productsId} onClick={() => setTracking(!tracking)}><ChevronDown size={16} aria-hidden="true"/>{tracking ? 'Ocultar seguimiento' : 'Ver seguimiento por producto'}</button>
      </section>
      <section className="request-card request-information" aria-label="Destino y registro">
        <h2><MapPin size={18} aria-hidden="true"/>Entrega</h2>
        {request.destination ? <DeliveryDestination data={data} operation={request} compact/> : <p>Sin destino declarado en esta solicitud.</p>}
        <dl className="request-record"><div><dt>Personas afectadas</dt><dd>{request.population ?? 'Por confirmar'}</dd></div>{request.emergencyId && <div><dt>Emergencia</dt><dd>{data.emergencies.find(e => e.id === request.emergencyId)?.name}</dd></div>}</dl>
        <div className="request-authorship">{request.submittedBy && <span>Enviada por {request.submittedBy.name}</span>}<time dateTime={request.createdAt}>{date(request.createdAt)}</time></div>
        {incident && <details className="request-incident" open={dispatch?.state === 'INTERRUMPIDO'}><summary>Incidencia registrada</summary><p>{incident.reason}</p><small>{incident.location}</small></details>}
      </section>
    </div>
  </div>;
}

function RequestProduct({ data, line, tracking }: { data: Data; line: Balance; tracking: boolean }) {
  const received = line.received === line.requested && line.unsatisfied === 0;
  let status = '', counts: [string, number][] = [];
  if (tracking) counts = [['Confirmado', line.approved], ['Retirado', line.withdrawn], ['Recibido conforme', line.received], ['Pendiente', line.unsatisfied]];
  else if (received) status = 'Recibido conforme';
  else if (line.received > 0) counts = [['Recibido conforme', line.received], ['Pendiente', line.unsatisfied]];
  else if (line.withdrawn === line.requested) status = 'Retiro completo';
  else if (line.withdrawn > 0) counts = [['Retirado', line.withdrawn]];
  else if (line.approved === line.requested) status = 'Aporte confirmado';
  else if (line.approved > 0) counts = [['Confirmado', line.approved], ['Sin aporte', line.unassigned]];
  return <li>
    <div className="request-product-title"><h3>{productName(data, line.productId)}</h3><p className="request-quantity"><strong>{line.requested}</strong><span>{unit(data, line.productId)}</span></p></div>
    {status && <p className={`request-product-status${received ? ' complete' : ''}`}>{received && <Check size={14} aria-hidden="true"/>}{status}</p>}
    {counts.length > 0 && <dl className={`request-product-counts${tracking ? ' expanded' : ''}`}>{counts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {tracking && <p className="request-unassigned">Sin aporte confirmado: <strong>{line.unassigned}</strong></p>}
  </li>;
}
