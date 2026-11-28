import type { Data } from './types';
import './emergency.css';
import { emergencyContextDefault, emergencyContextLabel } from './emergency-context';
import { setWorkspaceFilters } from './WorkspaceControls';

export default function EmergencyContext({ data, readOnly = false }: { data: Data; readOnly?: boolean }) {
  const context = data.workspace.emergencyContext ?? emergencyContextDefault();
  const value = context === 'open' ? 'all' : context;
  if (readOnly) return ['ONG', 'BRI'].includes(data.user.role) ? null : <p className="emergency-detail-context">Emergencia: <strong>{emergencyContextLabel(data)}</strong></p>;
  return <label className="ngo-emergency-filter operational-emergency-filter">Emergencia<select value={value} onChange={event => setWorkspaceFilters({ emergency: event.target.value })}>
    <option value="all">Todas</option><option value="active">En curso</option><option value="none">Sin emergencia asociada</option>
    {data.emergencies.map(e => <option key={e.id} value={e.id}>{e.name}{e.state === 'FINALIZADA' ? ' · Finalizada' : e.state === 'CONCILIACION' ? ' · En cierre' : ''}</option>)}
  </select></label>;
}
