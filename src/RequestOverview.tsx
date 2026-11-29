import './request-detail.css';
import { useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { Balance, Data, Dispatch, Request } from './types';
import { productName, unit, Link } from './ui';
import { communityRequestStages, communityRequestStep } from './request-progress';

export default function RequestOverview({ data, request, dispatch, deliveryTo }: { data: Data; request: Request; dispatch?: Dispatch; deliveryTo?: string }) {
  const step = communityRequestStep(data, request, dispatch);
  const stages = communityRequestStages(data, request, dispatch);
  const incident = dispatch?.incidents?.at(-1);
  const [tracking, setTracking] = useState(false);
  const productsId = useId();
  const needsAttention = step.tone === 'action' || step.tone === 'warning';
  return <div className="request-detail">
    <ol className="request-stages" aria-label="Avance de la solicitud">
      {stages.map((stage, index) => (
        <li key={stage.key} className={`is-${stage.status}`} aria-current={stage.status === 'current' ? 'step' : undefined}>
          <span className="request-stage-node" aria-hidden="true">
            {stage.status === 'done' ? <Check size={13} strokeWidth={2.8}/> : index + 1}
          </span>
          <span className="request-stage-label">{stage.label}</span>
        </li>
      ))}
    </ol>
    <section className={`request-step ${needsAttention ? step.tone : 'quiet'}`} aria-label="Siguiente paso">
      <div><h2>{step.title}</h2><p>{step.detail}</p></div>
      {step.deliveryAction && deliveryTo && <Link className={`btn ${step.tone === 'action' ? 'primary' : 'secondary'}`} to={deliveryTo}>{step.deliveryAction}</Link>}
    </section>
    <div className="request-detail-grid community-request-detail">
      <section className="request-card request-products" aria-label="Productos solicitados">
        <div className="request-products-heading"><h2>Productos solicitados</h2><span>Cantidad</span></div>
        <ul id={productsId}>{request.balance.map(line => <RequestProduct key={line.productId} data={data} line={line} tracking={tracking}/>)}</ul>
        <button type="button" className="request-tracking-toggle" aria-expanded={tracking} aria-controls={productsId} onClick={() => setTracking(!tracking)}><ChevronDown size={16} aria-hidden="true"/>{tracking ? 'Ocultar desglose' : 'Ver desglose'}</button>
      </section>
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
