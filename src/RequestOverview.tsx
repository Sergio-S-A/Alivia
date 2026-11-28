import './request-detail.css';
import { useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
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
      <div><h2>{step.title}</h2><p>{step.detail}</p></div>
      {step.deliveryAction && deliveryTo && <Link className={`btn ${step.tone === 'action' ? 'primary' : 'secondary'}`} to={deliveryTo}>{step.deliveryAction}</Link>}
    </section>
    <div className="request-detail-grid community-request-detail">
      <section className="request-card request-products" aria-label="Productos solicitados">
        <div className="request-products-heading"><h2>Productos solicitados</h2><span>Cantidad</span></div>
        <ul id={productsId}>{request.balance.map(line => <RequestProduct key={line.productId} data={data} line={line} tracking={tracking}/>)}</ul>
        <button type="button" className="request-tracking-toggle" aria-expanded={tracking} aria-controls={productsId} onClick={() => setTracking(!tracking)}><ChevronDown size={16} aria-hidden="true"/>{tracking ? 'Ocultar desglose' : 'Ver desglose por producto'}</button>
      </section>
      <details className="request-card request-information">
        <summary>Lugar de entrega y registro</summary>
        {request.destination ? <DeliveryDestination data={data} operation={request} compact/> : <p>Sin destino declarado en esta solicitud.</p>}
        <dl className="request-record"><div><dt>Personas afectadas</dt><dd>{request.population ?? 'Por confirmar'}</dd></div>{request.emergencyId && <div><dt>Emergencia</dt><dd>{data.emergencies.find(e => e.id === request.emergencyId)?.name}</dd></div>}</dl>
        <div className="request-authorship">{request.submittedBy && <span>Enviada por {request.submittedBy.name}</span>}<time dateTime={request.createdAt}>{date(request.createdAt)}</time></div>
      </details>
    </div>
    {incident && <details className="request-incident" open={dispatch?.state === 'INTERRUMPIDO'}><summary>Incidencia registrada</summary><p>{incident.reason}</p><small>{incident.location}</small></details>}
  </div>;
}

function RequestProduct({ data, line, tracking }: { data: Data; line: Balance; tracking: boolean }) {
  const received = line.received === line.requested && line.unsatisfied === 0;
  const counts: [string, number][] = [['Confirmado', line.approved], ['Recibido', line.received], ['Por recibir', line.unsatisfied]];
  if (tracking) counts.push(['Retirado', line.withdrawn], ['Sin aporte', line.unassigned]);
  return <li>
    <div className="request-product-title"><h3>{productName(data, line.productId)}</h3><p className="request-quantity"><strong>{line.requested}</strong><span>{unit(data, line.productId)}</span></p></div>
    {received && <p className="request-product-status complete"><Check size={14} aria-hidden="true"/>Entrega completa</p>}
    <dl className="request-product-counts">{counts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </li>;
}
