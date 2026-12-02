// Undefined is the legacy context. New workspaces explicitly select all, active,
// unlinked (none), or a concrete event, without writing a global selection.
export function requestInEmergencyContext(d, request) {
  const context = d.emergencyContext;
  if (context === 'all' || context === 'open') return true;
  if (context === 'none') return request.emergencyId == null;
  if (context === 'active')
    return d.emergencies.some((e) => e.id === request.emergencyId && e.state === 'ACTIVA');
  if (context === undefined && d.emergencyAccessVersion)
    return (
      request.emergencyId == null ||
      d.emergencies.some((e) => e.id === request.emergencyId && e.state !== 'FINALIZADA')
    );
  if (context !== undefined) return request.emergencyId === context;
  return request.emergencyId == null || request.emergencyId === d.activeEmergencyId;
}
