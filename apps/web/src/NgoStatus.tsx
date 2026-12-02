import { Badge } from './ui';

const labels: Record<string, string> = {
  PREPARADA: 'Disponible para brigadas',
  PENDIENTE: 'Sin responder',
  APROBADA: 'Aporte confirmado',
  AJUSTADA_Y_APROBADA: 'Aporte confirmado',
  RESERVADA: 'Por preparar',
  SALIDA_AUTORIZADA: 'Por retirar',
  AUTORIZADO: 'Por retirar',
  EN_TRANSITO: 'En camino',
  EN_ENTREGA: 'En camino',
  LLEGADA_REGISTRADA: 'Por confirmar recepción',
  RECEPCION_PARCIAL: 'Recepción en curso',
  EXPIRADA: 'Plazo vencido',
  RECHAZADA: 'Sin aporte',
};

export default function NgoStatus({ state }: { state: string }) {
  return labels[state] ? (
    <span className="ngo-status">{labels[state]}</span>
  ) : (
    <Badge state={state} />
  );
}
