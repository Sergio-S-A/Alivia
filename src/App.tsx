import { PageBoundary, PageLoadError, PageRecovery } from './PageRecovery';
import { deferredPage } from './deferred-page';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Boxes, Building2, ClipboardList, FileText, HandHeart, LayoutDashboard, Loader2, LogOut, Map, Menu, PackageCheck, Plus, Truck, Users, X, AlertCircle } from 'lucide-react';
import type { CommandResult, Data, PageProps, Role, User } from './types';
import { canRetryCommand, commandStorage, readPending, prepareCommand, clearPending, completePending, recoveredDestination, type CommandContext, type PendingCommand } from './command-recovery';
import { api, ApiError, post } from './api';
import { Alert, Empty, ErrorBox, Link, navigate, prefixes, WorkspaceRefreshContext } from './ui';
import { cachedRead, clearReadCache, invalidateWorkspace } from './read-cache';
import { useWorkspaceUpdates } from './useWorkspaceUpdates';
import { WorkspacePagination } from './WorkspaceControls';
import Missing from './Missing';
import Login from './landing/Login';
import { sessionMatchesGuidedAccess } from './landing/guided-access';
import { LocationProvider } from './LocationContext';
import AliviaLogo from './AliviaLogo';
import EmergencyContext from './EmergencyContext';
import EnvironmentNotice, { EnvironmentProvider } from './EnvironmentNotice';
import SessionIdentity, { OrganizationDetailsContext, sessionRole } from './SessionIdentity';
import { emergencyContextLabel, hasEmergencyPicker } from './emergency-context';
import { defensaNavigationLink } from './defensa-overview';
const EmergenciesPage = deferredPage('EmergenciesPage', () => import('./EmergencyPages').then(m => m.EmergenciesPage));
const NewEmergency = deferredPage('NewEmergency', () => import('./EmergencyPages').then(m => m.NewEmergency));
const EmergencyDetail = deferredPage('EmergencyDetail', () => import('./EmergencyPages').then(m => m.EmergencyDetail));
const OperationCase = deferredPage('OperationCase', () => import('./OperationCase').then(m => m.default));
const RequestsPage = deferredPage('RequestsPage', () => import('./ComunaPages').then(m => m.RequestsPage));
const NewRequest = deferredPage('NewRequest', () => import('./NewRequest').then(m => m.default));
const RequestDetail = deferredPage('RequestDetail', () => import('./ComunaPages').then(m => m.RequestDetail));
const ReceiptsPage = deferredPage('ReceiptsPage', () => import('./ComunaPages').then(m => m.ReceiptsPage));
const ReceiptDetail = deferredPage('ReceiptDetail', () => import('./ComunaPages').then(m => m.ReceiptDetail));
const OngDashboard = deferredPage('OngDashboard', () => import('./OngPages').then(m => m.OngDashboard));
const NgoRequestsPage = deferredPage('NgoRequestsPage', () => import('./OngPages').then(m => m.NgoRequestsPage));
const AvailablePickups = deferredPage('AvailablePickups', () => import('./AvailablePickups').then(m => m.default));
const ProposalsPage = deferredPage('ProposalsPage', () => import('./OngPages').then(m => m.ProposalsPage));
const ProposalDetail = deferredPage('ProposalDetail', () => import('./OngPages').then(m => m.ProposalDetail));
const AssignmentsPage = deferredPage('AssignmentsPage', () => import('./OngPages').then(m => m.AssignmentsPage));
const AssignmentDetail = deferredPage('AssignmentDetail', () => import('./OngPages').then(m => m.AssignmentDetail));
const DispatchesPage = deferredPage('DispatchesPage', () => import('./OngPages').then(m => m.DispatchesPage));
const OngDispatchDetail = deferredPage('OngDispatchDetail', () => import('./OngPages').then(m => m.OngDispatchDetail));
const InventoryPage = deferredPage('InventoryPage', () => import('./OngPages').then(m => m.InventoryPage));
const StockEntry = deferredPage('StockEntry', () => import('./OngPages').then(m => m.StockEntry));
const ProductDetail = deferredPage('ProductDetail', () => import('./OngPages').then(m => m.ProductDetail));
const BrigadaDashboard = deferredPage('BrigadaDashboard', () => import('./BrigadaPages').then(m => m.BrigadaDashboard));
const BrigadeDispatches = deferredPage('BrigadeDispatches', () => import('./BrigadaPages').then(m => m.BrigadeDispatches));
const BrigadeDispatchDetail = deferredPage('BrigadeDispatchDetail', () => import('./BrigadaPages').then(m => m.BrigadeDispatchDetail));
const DefensaDashboard = deferredPage('DefensaDashboard', () => import('./DefensaHome').then(m => m.default));
const DeliveredAid = deferredPage('DeliveredAid', () => import('./DefensaPages').then(m => m.DeliveredAid));
const GapsPage = deferredPage('GapsPage', () => import('./DefensaPages').then(m => m.GapsPage));
const ReportDetail = deferredPage('ReportDetail', () => import('./DefensaPages').then(m => m.ReportDetail));
const ReportsPage = deferredPage('ReportsPage', () => import('./DefensaReports').then(m => m.ReportsPage));
const Landing = deferredPage('App', () => import('./landing/App').then(m => m.App));
const PublicAccess = deferredPage('PublicAccess', () => import('./PublicAccess').then(m => m.default));
const PublicTracking = deferredPage('PublicTracking', () => import('./PublicTracking').then(m => m.default));
const PublicTransactions = deferredPage('PublicTransactions', () => import('./PublicTransactions').then(m => m.default));
const AccountDashboard = deferredPage('AccountDashboard', () => import('./CommunityPages').then(m => m.AccountDashboard));
const CommunityProfile = deferredPage('CommunityProfile', () => import('./CommunityPages').then(m => m.CommunityProfile));
const CentersPage = deferredPage('CentersPage', () => import('./CommunityPages').then(m => m.CentersPage));
const TeamPage = deferredPage('TeamPage', () => import('./CommunityPages').then(m => m.TeamPage));
const AdminCommunities = deferredPage('AdminCommunities', () => import('./AdminPages').then(m => m.AdminCommunities));
const NgoAdmissionPage = deferredPage('NgoAdmissionPage', () => import('./NgoPages').then(m => m.NgoAdmissionPage));
const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then(m => m.NgoProfile));
const NgoTeam = deferredPage('NgoTeam', () => import('./NgoPages').then(m => m.NgoTeam));
const NgoWarehouses = deferredPage('NgoWarehouses', () => import('./NgoPages').then(m => m.NgoWarehouses));
const AdminBrigades = deferredPage('AdminBrigades', () => import('./BrigadePages').then(m => m.AdminBrigades));
const BrigadeAdmissionPage = deferredPage('BrigadeAdmissionPage', () => import('./BrigadePages').then(m => m.BrigadeAdmissionPage));
const BrigadeProfile = deferredPage('BrigadeProfile', () => import('./BrigadePages').then(m => m.BrigadeProfile));
const BrigadeTeam = deferredPage('BrigadeTeam', () => import('./BrigadePages').then(m => m.BrigadeTeam));
const AdminAccounts = deferredPage('AdminAccounts', () => import('./IdentityPages').then(m => m.AdminAccounts));
const AdminNgos = deferredPage('AdminNgos', () => import('./NgoPages').then(m => m.AdminNgos));
const InvitationAcceptance = deferredPage('InvitationAcceptance', () => import('./CommunityPages').then(m => m.InvitationAcceptance));
const publicAccessPaths = ['/registro', '/invitacion', '/configuracion'];
const trackingCodeFor = (p: string) => {
  if (p === '/rastrear') return '';
  const match = p.match(/^\/rastrear\/([^/]+)$/);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
};
const isPublicTransparencyPath = (p: string) => p === '/transacciones' || trackingCodeFor(p) !== null;
const OrganizationDetails = deferredPage('OrganizationDetails', () => import('./OrganizationDetails').then(m => m.default));
const PageLoading = () => <div className="page-loading" role="status"><Loader2 className="spin" size={20}/>Cargando tu espacio…</div>;

function Brand({ light = false }: { light?: boolean }) { return <div className={`brand ${light ? 'brand-light' : ''}`}><AliviaLogo/><span>Coordinación humanitaria</span></div>; }
function routeRole(path: string) { return path.match(/^\/(comuna|ong|brigada|defensa-civil|admin|cuenta)(\/|$)/)?.[1]; }
function guidedLoginPathFor(path: string) {
  const role = routeRole(path);
  return role === 'comuna' ? '/login?acceso=comunidad' : role === 'ong' ? '/login?acceso=aporte' : role === 'brigada' ? '/login?acceso=traslado' : '/login';
}
const nav: Record<Role, { path: string; label: string; icon: typeof Truck }[]> = {
  ADMIN: [{ path: '/admin/usuarios', label: 'Usuarios', icon: Users }, { path: '/admin/emergencias', label: 'Simulacros', icon: AlertCircle }],
  PENDING: [{ path: '/cuenta/dashboard', label: 'Mi cuenta', icon: Building2 }],
  COM: [{ path: '/comuna/dashboard', label: 'Mi comunidad', icon: Building2 }, { path: '/comuna/solicitudes', label: 'Solicitudes', icon: ClipboardList }, { path: '/comuna/recepciones', label: 'Recepciones', icon: PackageCheck }, { path: '/comuna/centros', label: 'Puntos de ayuda', icon: Map }, { path: '/comuna/equipo', label: 'Equipo', icon: Users }],
  ONG: [{ path: '/ong/dashboard', label: 'Inicio', icon: LayoutDashboard }, { path: '/ong/solicitudes', label: 'Solicitudes', icon: HandHeart }, { path: '/ong/despachos', label: 'Seguimiento', icon: Truck }, { path: '/ong/inventario', label: 'Inventario', icon: Boxes }, { path: '/ong/equipo', label: 'Equipo', icon: Users }],
  BRI: [{ path: '/brigada/dashboard', label: 'Inicio', icon: LayoutDashboard }, { path: '/brigada/despachos', label: 'Traslados', icon: Truck }, { path: '/brigada/equipo', label: 'Equipo', icon: Users }],
  DC: [{ path: '/defensa-civil/dashboard', label: 'Inicio', icon: LayoutDashboard }, { path: '/defensa-civil/informes', label: 'Reportes', icon: FileText }]
};
function Sidebar({ data, path, open, close, logout, command, busy }: { data: Data; path: string; open: boolean; close: () => void; logout: () => void; command: PageProps['command']; busy: boolean }) {
  const user = data.user;
  const [contextError, setContextError] = useState<unknown>();
  const contexts = [...(data.memberships ?? []).map(m => ({ value: `COM:${m.communeId}`, name: `Comunidad · ${m.communeName}`, type: 'SWITCH_COMMUNITY', payload: { communeId: m.communeId } })), ...(data.brigadeMemberships ?? []).map(m => ({ value: `BRI:${m.brigadeId}`, name: `Brigada · ${m.brigadeName}`, type: 'SWITCH_BRIGADE', payload: { brigadeId: m.brigadeId } })), ...(data.supervisionAccesses ?? []).filter(a => a.userId === user.id && a.active).map(() => ({ value: 'DC:null', name: 'Defensa Civil', type: 'SWITCH_SUPERVISION', payload: {} })), ...(data.ngoMemberships ?? []).map(m => ({ value: `ONG:${m.ngoId}`, name: `ONG · ${m.ngoName}`, type: 'SWITCH_NGO', payload: { ngoId: m.ngoId } }))];
  const entries = nav[user.role].filter(item => (data.emergencyAccessVersion || !item.path.endsWith('/emergencias')) && (data.responderAccessVersion || !['/admin/brigadas', '/brigada/organizacion', '/brigada/equipo'].includes(item.path)) && (item.path !== '/brigada/equipo' || user.brigadePermissions?.includes('members')) && (item.path !== '/admin/usuarios' || data.identityAccessVersion) && (data.communityAccessVersion || !['/comuna/comunidad', '/comuna/centros', '/comuna/equipo'].includes(item.path)) && (item.path !== '/comuna/equipo' || !data.communityAccessVersion || user.permissions?.includes('members')) && (data.ngoAccessVersion || !['/admin/ong', '/ong/organizacion', '/ong/almacenes', '/ong/equipo'].includes(item.path)) && (item.path !== '/ong/equipo' || !data.ngoAccessVersion || user.ngoPermissions?.includes('members')));
  return <><div className={`sidebar-scrim ${open ? 'visible' : ''}`} onClick={close}/>
    <aside id="navigation-panel" className={`sidebar ${open ? 'open' : ''}`} aria-label="Navegación principal" role={open ? 'dialog' : undefined} aria-modal={open || undefined}>
      <div className="sidebar-brand"><AliviaLogo/><button className="icon-btn mobile-close" onClick={close} aria-label="Cerrar menú"><X size={20}/></button></div>
      {open && <div className="sidebar-session-mobile"><SessionIdentity data={data}/></div>}
      {(contexts.length > 1 || contexts.length > 0 && user.role === 'PENDING') && <div className="workspace-context"><ErrorBox error={contextError}/><label>Espacio de trabajo<select value={`${user.role}:${user.entityId}`} disabled={busy} onChange={event => { const next = contexts.find(c => c.value === event.target.value); if (next) void command(next.type, next.payload).then(close).catch(setContextError); }}>{user.role === 'PENDING' && <option value="PENDING:null" disabled>Elige tu organización</option>}{contexts.map(c => <option value={c.value} key={c.value}>{c.name}</option>)}</select></label></div>}
      <nav aria-label="Secciones">{entries.map(item => {
        const count = item.path === '/comuna/recepciones' ? data.workspace.summary.pendingReceipts : 0;
        const to = user.role === 'DC' ? defensaNavigationLink(data, item.path.endsWith('/dashboard') ? 'home' : 'reports', window.location.search) : item.path;
        const nested = !item.path.endsWith('/dashboard') && path.startsWith(`${item.path}/`);
        const accountSection = item.path === '/admin/usuarios' && ['/admin/dashboard', '/admin/comunidades', '/admin/ong', '/admin/brigadas'].includes(path);
        const supportSection = item.path === '/ong/solicitudes' && /^\/ong\/(?:propuestas|asignaciones)(?:\/|$)/.test(path);
        const active = path === item.path || nested || accountSection || supportSection;
        return <Link key={item.path} to={to} className={`nav-item${active ? ' active' : ''}`}
          aria-current={active ? path === item.path ? 'page' : 'location' : undefined} onClick={close}>
          <item.icon size={19} aria-hidden="true"/><span>{item.label}</span>{count > 0 && <b aria-label={`${count} pendientes`}>{count}</b>}
        </Link>;
      })}</nav>
      <div className="sidebar-bottom">
        <button className="logout" onClick={logout}><LogOut size={16}/>Cerrar sesión</button>
      </div>
    </aside></>;
}
function MobileBottomNav({ data, path }: { data: Data; path: string }) {
  // Hide bottom nav on focused task screens (forms and operation details) to maximize mobile space.
  const focusedTask = /\/(?:nueva|nuevo)$/.test(path) || /\/(?:solicitudes|recepciones|despachos|asignaciones|propuestas|emergencias|informes|productos)\/[^/]+$/.test(path);
  if (focusedTask) return null;
  const role = data.user.role;
  const canRequest = role === 'COM' && (data.communityAccessVersion ? Boolean(data.user.permissions?.includes('requests')) : data.emergencies.some(e => e.id === data.activeEmergencyId && e.state === 'ACTIVA'));
  const items: { path: string; label: string; icon: typeof Truck; count?: number; match?: (p: string) => boolean }[] =
    role === 'COM' ? [
      { path: '/comuna/dashboard', label: 'Inicio', icon: Building2, match: p => p === '/comuna/dashboard' || (p.startsWith('/comuna/solicitudes') && p !== '/comuna/solicitudes/nueva') },
      ...(canRequest ? [{ path: '/comuna/solicitudes/nueva', label: 'Pedir', icon: Plus }] : [{ path: '/comuna/solicitudes', label: 'Solicitudes', icon: ClipboardList }]),
      { path: '/comuna/recepciones', label: 'Entregas', icon: PackageCheck, count: data.workspace.summary.pendingReceipts },
      ...(data.communityAccessVersion ? [{ path: '/comuna/centros', label: 'Puntos', icon: Map }] : []),
    ] : role === 'ONG' ? [
      { path: '/ong/dashboard', label: 'Inicio', icon: LayoutDashboard },
      { path: '/ong/solicitudes', label: 'Atender', icon: HandHeart, match: p => /^\/ong\/(?:solicitudes|propuestas|asignaciones)(?:\/|$)/.test(p) },
      { path: '/ong/despachos', label: 'Entregas', icon: Truck },
      { path: '/ong/inventario', label: 'Stock', icon: Boxes, match: p => p.startsWith('/ong/inventario') || p === '/ong/almacenes' },
    ] : role === 'BRI' ? [
      { path: '/brigada/dashboard', label: 'Inicio', icon: LayoutDashboard },
      { path: '/brigada/despachos', label: 'Traslados', icon: Truck },
    ] : role === 'DC' ? [
      { path: '/defensa-civil/dashboard', label: 'Inicio', icon: LayoutDashboard },
      { path: '/defensa-civil/informes', label: 'Reportes', icon: FileText },
    ] : role === 'ADMIN' ? [
      ...(data.identityAccessVersion ? [{ path: '/admin/usuarios', label: 'Usuarios', icon: Users, match: (p: string) => ['/admin/usuarios', '/admin/dashboard', '/admin/comunidades', '/admin/ong', '/admin/brigadas'].includes(p) }] : []),
      ...(data.emergencyAccessVersion ? [{ path: '/admin/emergencias', label: 'Simulacros', icon: AlertCircle }] : []),
    ] : [];
  if (items.length < 2) return null;
  return <nav className="mobile-bottom-nav" aria-label="Accesos rápidos">
    {items.map(item => {
      const to = role === 'DC' ? defensaNavigationLink(data, item.path.endsWith('/dashboard') ? 'home' : 'reports', window.location.search) : item.path;
      const active = item.match ? item.match(path) : path === item.path || (!item.path.endsWith('/dashboard') && path.startsWith(`${item.path}/`));
      return <Link key={item.path} to={to} className={`mobile-bottom-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
        <span className="mobile-bottom-icon"><item.icon size={20} aria-hidden="true"/>{Boolean(item.count) && <b aria-label={`${item.count} pendientes`}>{item.count}</b>}</span>
        <span>{item.label}</span>
      </Link>;
    })}
  </nav>;
}
const screenPages: Record<string, ReturnType<typeof deferredPage<PageProps>>> = {
  '/admin/emergencias': EmergenciesPage,
  '/defensa-civil/emergencias': EmergenciesPage,
  '/admin/emergencias/nueva': NewEmergency,
  '/defensa-civil/emergencias/nueva': NewEmergency,
  '/admin/dashboard': AdminAccounts,
  '/admin/comunidades': AdminCommunities,
  '/admin/ong': AdminNgos,
  '/admin/usuarios': AdminAccounts,
  '/admin/brigadas': AdminBrigades,
  '/brigada/alta': BrigadeAdmissionPage,
  '/comuna/brigada-alta': BrigadeAdmissionPage,
  '/ong/brigada-alta': BrigadeAdmissionPage,
  '/defensa-civil/brigada-alta': BrigadeAdmissionPage,
  '/brigada/comunidad-alta': AccountDashboard,
  '/defensa-civil/comunidad-alta': AccountDashboard,
  '/brigada/ong-alta': NgoAdmissionPage,
  '/defensa-civil/ong-alta': NgoAdmissionPage,
  '/brigada/organizacion': BrigadeProfile,
  '/brigada/equipo': BrigadeTeam,
  '/cuenta/dashboard': AccountDashboard,
  '/comuna/alta': AccountDashboard,
  '/comuna/ong-alta': NgoAdmissionPage,
  '/comuna/centros': CentersPage,
  '/comuna/equipo': TeamPage,
  '/comuna/dashboard': CommunityProfile,
  '/comuna/solicitudes': RequestsPage,
  '/comuna/solicitudes/nueva': NewRequest,
  '/comuna/recepciones': ReceiptsPage,
  '/ong/dashboard': OngDashboard,
  '/ong/alta': NgoAdmissionPage,
  '/ong/comunidad-alta': AccountDashboard,
  '/ong/organizacion': NgoProfile,
  '/ong/equipo': NgoTeam,
  '/ong/almacenes': NgoWarehouses,
  '/ong/propuestas': ProposalsPage,
  '/ong/solicitudes': NgoRequestsPage,
  '/brigada/disponibles': AvailablePickups,
  '/ong/asignaciones': AssignmentsPage,
  '/ong/despachos': DispatchesPage,
  '/ong/inventario': InventoryPage,
  '/ong/inventario/ingresos/nuevo': StockEntry,
  '/brigada/dashboard': BrigadaDashboard,
  '/brigada/despachos': BrigadeDispatches,
  '/defensa-civil/dashboard': DefensaDashboard,
  '/defensa-civil/mapa': DefensaDashboard,
  '/defensa-civil/entregas': DeliveredAid,
  '/defensa-civil/brechas': GapsPage,
  '/defensa-civil/informes': ReportsPage,
};
async function preloadScreen(path: string) {
  if (screenPages[path]) { await screenPages[path].preload(); return; }
  if (/^\/(admin|defensa-civil)\/emergencias\/[^/]+$/.test(path)) { await EmergencyDetail.preload(); return; }
  if (/^\/defensa-civil\/informes\/[^/]+$/.test(path)) { await ReportDetail.preload(); return; }
  if (/^\/ong\/inventario\/productos\/[^/]+$/.test(path)) { await ProductDetail.preload(); return; }
  if (/\/(solicitudes|propuestas|asignaciones|despachos|recepciones)\/[^/]+$/.test(path)) {
    const role = routeRole(path);
    const actions = role === 'ong' ? [ProposalDetail.preload(), AssignmentDetail.preload(), OngDispatchDetail.preload()] : role === 'comuna' ? [RequestDetail.preload(), ReceiptDetail.preload()] : [BrigadeDispatchDetail.preload()];
    await Promise.all([OperationCase.preload(), ...actions]);
  }
}
function renderPage(path: string, p: PageProps) {
  const Page = screenPages[path];
  const communityScreen = path === '/comuna/dashboard' || path === '/comuna/solicitudes/nueva';
  const communityKey = communityScreen ? `${p.data.user.id}:${p.data.user.entityId}:${p.data.communityAccessVersion ? '' : p.data.activeEmergencyId}` : undefined;
  if (Page) return <Page key={communityKey} {...p}/>;
  const dynamic: [RegExp, (id: string) => React.ReactNode][] = [
    [/^\/(?:admin|defensa-civil)\/emergencias\/([^/]+)$/, id => <EmergencyDetail {...p} id={id}/>],
    [/^\/comuna\/solicitudes\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="solicitudes"/>], [/^\/comuna\/recepciones\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="recepciones"/>],
    [/^\/ong\/solicitudes\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="solicitudes"/>], [/^\/ong\/propuestas\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="propuestas"/>], [/^\/ong\/asignaciones\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="asignaciones"/>], [/^\/ong\/despachos\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="despachos"/>], [/^\/ong\/inventario\/productos\/([^/]+)$/, id => <ProductDetail {...p} id={id}/>],
    [/^\/brigada\/despachos\/([^/]+)$/, id => <OperationCase {...p} id={id} kind="despachos"/>], [/^\/defensa-civil\/informes\/([^/]+)$/, id => <ReportDetail {...p} id={id}/>]
  ];
  for (const [regex, component] of dynamic) { const match = path.match(regex); if (match) return component(match[1]); }
  if (path === '/acceso-denegado') return <><div className="page-heading"><div className="eyebrow">Acceso restringido</div><h1>Este espacio pertenece a otro rol</h1></div><Empty title="Tu cuenta tiene un espacio propio" action={<Link className="btn primary" to={`${prefixes[p.data.user.role]}/dashboard`}>Volver al inicio</Link>}>Solo puedes acceder a las operaciones y registros autorizados para tu entidad.</Empty></>;
  return <Missing/>;
}
export default function App() {
  const [path, setPath] = useState(window.location.pathname), [data, setData] = useState<Data | null>(null), [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null), [toast, setToast] = useState(''), [menu, setMenu] = useState(false), [organizationOpen, setOrganizationOpen] = useState(false);
  useEffect(() => { document.title = data ? `${sessionRole(data.user)} · Alivía` : 'Alivía'; }, [data?.user.role]);
  useEffect(() => { setOrganizationOpen(false); }, [path, data?.user.id, data?.user.role, data?.user.entityId]);
  const inFlight = useRef(false), refreshVersion = useRef(0), pendingCommand = useRef<{ owner: string; command: PendingCommand } | null>(null);
  const recoveryCheck = useRef<symbol | null>(null);
  const sessionOwner = useRef<string | null>(null);
  const [search, setSearch] = useState(window.location.search), [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const resultNotice = useRef<HTMLDivElement>(null), resultPath = useRef(''), resultVersion = useRef(0);
  const [recovery, setRecovery] = useState<PendingCommand | null>(null);
  const [recoveryState, setRecoveryState] = useState<'waiting' | 'checking' | 'missing'>('waiting');
  const [recoveryLink, setRecoveryLink] = useState<string>();
  const [online, setOnline] = useState(navigator.onLine);
  const [sessionNotice, setSessionNotice] = useState(false);
  useEffect(() => {
    if (!toast || recoveryLink) return;
    const timer = setTimeout(() => setToast(''), 5500);
    return () => clearTimeout(timer);
  }, [toast, recoveryLink]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => { const change = () => { const changed = window.location.pathname !== path; if (window.location.pathname !== resultPath.current) setToast(''); setPath(window.location.pathname); setSearch(window.location.search); setMenu(false); if (changed) { window.scrollTo(0, 0); requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true })); } }; window.addEventListener('popstate', change); return () => window.removeEventListener('popstate', change); }, [path]);
  useEffect(() => {
    if (!menu) return;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const sidebar = document.querySelector<HTMLElement>('.sidebar'); sidebar?.querySelector<HTMLButtonElement>('.mobile-close')?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenu(false); return; }
      if (e.key !== 'Tab') return;
      const items = Array.from(sidebar?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),select:not(:disabled)') ?? []).filter(el => el.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keydown); previous?.focus({ preventScroll: true }); };
  }, [menu]);
  const refresh = useCallback(async () => {
    const current = window.location.pathname;
    if (current === '/defensa-civil/mapa') {
      const params = new URLSearchParams(window.location.search);
      params.set('map', '1');
      navigate(`/defensa-civil/dashboard?${params}${window.location.hash}`, true);
      return;
    }
    if (current === '/comuna/comunidad') { navigate(`/comuna/dashboard${window.location.search}${window.location.hash}`, true); return; }
    if (current === '/' || publicAccessPaths.includes(current) || isPublicTransparencyPath(current)) { setLoading(false); return; }
    const version = ++refreshVersion.current;
    setRefreshing(true);
    try {
      if (!navigator.onLine) throw new ApiError('Sin conexión. Vuelve a conectar para consultar esta pantalla.', 0);
      if (current === '/login') {
        const session = await api<{ user: User }>('/session');
        if (version !== refreshVersion.current) return;
        if (sessionMatchesGuidedAccess(session.user, window.location.search)) {
          setLoading(true);
          refreshVersion.current++;
          navigate(`${prefixes[session.user.role]}/dashboard`, true);
          return;
        }
        setData(null);
        setError(null);
        return;
      }
      const screen = current + window.location.search;
      const [result] = await Promise.all([cachedRead<Data>(`/api/workspace?screen=${encodeURIComponent(screen)}`), preloadScreen(current)]);
      if (version === refreshVersion.current && screen === window.location.pathname + window.location.search) { setData(result); setCheckedAt(new Date()); setError(null); }
    } catch (e) {
      if (version !== refreshVersion.current) return;
      if (e instanceof ApiError && e.status === 401) {
        clearReadCache(); setData(null); setError(null);
        const current = window.location.pathname;
        if (routeRole(current) || current === '/acceso-denegado') { setSessionNotice(true); navigate(guidedLoginPathFor(current), true); }
      } else if (e instanceof ApiError && e.status === 403) {
        try {
          const session = await api<{ user: User }>('/session');
          if (version !== refreshVersion.current) return;
          const ownPrefix = prefixes[session.user.role];
          if (current.startsWith('/cuenta/') || session.user.role === 'PENDING') {
            setLoading(true);
            refreshVersion.current++;
            navigate(`${ownPrefix}/dashboard`, true);
          }
          else navigate('/acceso-denegado', true);
        } catch (sessionError) {
          if (version !== refreshVersion.current) return;
          if (sessionError instanceof ApiError && sessionError.status === 401) {
            clearReadCache(); setData(null); setSessionNotice(true); navigate(guidedLoginPathFor(current), true);
          } else setError(sessionError);
        }
      }
      else setError(e);
    } finally {
      if (version === refreshVersion.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh, path, search, online]);
  const userId = data?.user.id, operationId = data?.operationId;
  const owner = userId ? `${userId}:${operationId ?? ''}` : null;
  sessionOwner.current = owner;
  const workspace = data ? `${data.user.role}:${data.user.entityId}` : '';
  const currentScreen = path + search;
  const currentEvent = data?.workspace.emergencyContext;
  function contextFor(emergency = currentEvent): CommandContext {
    return { workspace, screen: window.location.pathname + window.location.search,
      emergency: emergency && !['open', 'all', 'active'].includes(emergency) ? emergency : undefined };
  }
  useWorkspaceUpdates(data?.workspace.screen === currentScreen ? currentScreen : null,
    userId ? `${owner}:${workspace}` : undefined, refresh, () => !inFlight.current && !refreshing);
  useEffect(() => { if (!loading && data && path === '/login' && sessionMatchesGuidedAccess(data.user, search)) navigate(`${prefixes[data.user.role]}/dashboard`, true); }, [data, path, search, loading]);
  function storedPending() {
    if (!userId) return null;
    const saved = readPending(commandStorage(), userId, operationId);
    const inTab = pendingCommand.current?.owner === owner ? pendingCommand.current?.command : null;
    return saved && saved.key !== inTab?.key ? saved : inTab ?? saved;
  }
  async function checkRecovery(pending: PendingCommand) {
    if (!userId || !owner || !data || !navigator.onLine || inFlight.current || recoveryCheck.current) return;
    const check = Symbol();
    recoveryCheck.current = check;
    setRecoveryState('checking');
    try {
      const saved = await api<{ result: CommandResult }>(`/commands/${pending.key}`);
      if (sessionOwner.current !== owner || recoveryCheck.current !== check) return;
      completePending(commandStorage(), userId, pending, operationId);
      pendingCommand.current = null;
      setRecovery(null);
      const destination = recoveredDestination(pending.type, saved.result, data.user.role);
      const screen = window.location.pathname + window.location.search;
      const sameScreen = !pending.context || pending.context.workspace === workspace && pending.context.screen === screen;
      resultPath.current = sameScreen && destination ? destination : window.location.pathname;
      resultVersion.current++;
      setRecoveryLink(!sameScreen ? destination : undefined);
      setToast(`Envío comprobado: ${saved.result.message}`);
      invalidateWorkspace();
      if (sameScreen && destination && screen !== destination) navigate(destination);
      else await refresh();
      requestAnimationFrame(() => resultNotice.current?.focus());
    } catch (e) {
      if (sessionOwner.current !== owner || recoveryCheck.current !== check) return;
      setRecoveryState(e instanceof ApiError && e.status === 404 ? 'missing' : 'waiting');
      if (e instanceof ApiError && e.status === 401) void refresh();
      else if (!(e instanceof ApiError && e.status === 404)) setError(e);
    } finally {
      if (recoveryCheck.current === check) recoveryCheck.current = null;
    }
  }
  useEffect(() => {
    if (!userId) { setRecovery(null); setRecoveryLink(undefined); return; }
    if (!online) { setRecoveryState('waiting'); return; }
    try {
      const pending = storedPending();
      setRecovery(pending);
      if (pending) void checkRecovery(pending);
    } catch (e) { setError(e); }
    return () => { recoveryCheck.current = null; };
  }, [userId, operationId, online]);
  async function command(type: string, payload: unknown, options?: { draftKeys?: string[]; emergencyContext?: string; feedback?: 'local' }) {
    if (!userId || !owner || !data) throw new ApiError('Inicia sesión para enviar.', 401);
    if (!navigator.onLine) throw new ApiError('Sin conexión. Puedes conservar la edición y enviar al volver la red.', 0);
    if (data.emergencyAccessVersion && data.workspace.screen !== window.location.pathname + window.location.search)
      throw new ApiError('La selección está actualizándose. Espera antes de enviar.', 409);
    if (inFlight.current || recoveryCheck.current) throw new ApiError('Espera a que termine el envío o su comprobación.', 409);
    const previous = storedPending();
    if (previous && recoveryState !== 'missing') throw new ApiError('Comprueba el envío pendiente antes de volver a enviarlo.', 409);
    const context = contextFor(options?.emergencyContext);
    const storage = commandStorage();
    let pending: PendingCommand | undefined;
    inFlight.current = true;
    setBusy(true);
    try {
      const input = payload as { id?: string; productId?: string; version?: number };
      const prefix = `alivia:draft:${userId}:`;
      const draftKeys = [...(options?.draftKeys ?? [`${prefix}${type}:${input.id ?? input.productId ?? ''}:${input.version ?? ''}`])];
      if (type === 'CREATE_REQUEST' && !options?.draftKeys) draftKeys.push(`${prefix}request:${data.activeEmergencyId}`);
      if (type === 'ADD_STOCK') draftKeys.push(`${prefix}stock-entry${data.ngoAccessVersion ? ':' + data.user.entityId : ''}`);
      if (type === 'RECEIVE') draftKeys.push(`${prefix}receipt:${input.id}:${input.version ?? 0}`);
      try { pending = await prepareCommand(storage, userId, type, payload, draftKeys, operationId, context, previous); }
      catch (e) { throw new ApiError(e instanceof Error ? e.message : 'No se pudo preparar el envío.', 409); }
      pendingCommand.current = { owner, command: pending };
      setRecovery(pending);
      setRecoveryState('waiting');
      setRecoveryLink(undefined);
      const originalContext = pending.context!;
      const result = await post<CommandResult>('/action', { type, payload }, {
        'X-Request-ID': pending.key, 'X-Workspace': originalContext.workspace,
        ...(originalContext.emergency ? { 'X-Emergency': originalContext.emergency } : {}),
        ...(operationId ? { 'X-Operation': operationId } : {}),
      });
      completePending(storage, userId, pending, operationId);
      pendingCommand.current = null;
      setRecovery(null);
      resultPath.current = type === 'RECEIVE' ? window.location.pathname
        : recoveredDestination(type, result, data.user.role) ?? window.location.pathname;
      resultVersion.current++;
      setToast(options?.feedback === 'local' ? '' : result.message);
      const nextContext: Record<string, string> = { SWITCH_NGO: '/ong/dashboard', SWITCH_COMMUNITY: '/comuna/dashboard', SWITCH_BRIGADE: '/brigada/dashboard', SWITCH_SUPERVISION: '/defensa-civil/dashboard' };
      if (nextContext[type]) navigate(nextContext[type], true);
      invalidateWorkspace();
      await refresh();
      if (options?.feedback !== 'local') requestAnimationFrame(() => { resultNotice.current?.focus(); resultNotice.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
      return result;
    } catch (e) {
      if (pending && e instanceof ApiError && [400, 403, 404, 409, 410, 422].includes(e.status)) {
        clearPending(storage, userId, operationId, pending.key);
        pendingCommand.current = null;
        setRecovery(null);
      }
      if (pending && (!(e instanceof ApiError) || e.status !== 0)) {
        invalidateWorkspace(); await refresh();
      }
      throw e;
    } finally { setBusy(false); inFlight.current = false; }
  }
  async function resendRecovery(pending: PendingCommand) {
    const result = await command(pending.type, pending.payload, { emergencyContext: pending.context?.emergency });
    const destination = data && recoveredDestination(pending.type, result, data.user.role);
    if (destination && pending.context?.screen === window.location.pathname + window.location.search &&
        window.location.pathname + window.location.search !== destination) navigate(destination);
  }
  const retryContext = recovery?.context?.workspace === workspace && recovery.context.screen === currentScreen;
  const canReplay = Boolean(recovery?.payload !== undefined && retryContext && recovery && canRetryCommand(recovery));
  const unavailable = !online || error instanceof ApiError && (error.status === 0 || error.status >= 500);
  let invited = false;
  try { invited = Boolean(sessionStorage.getItem('alivia:invitation')); } catch { /* Optional invitation context. */ }
  if (path === '/') return <PageBoundary path={path}><Suspense fallback={<PageLoading/>}><Landing search={search}/></Suspense></PageBoundary>;
  if (path === '/transacciones') return <PageBoundary path={path}><Suspense fallback={<PageLoading/>}><PublicTransactions search={search}/></Suspense></PageBoundary>;
  const trackedCode = trackingCodeFor(path);
  if (trackedCode !== null) return <PageBoundary path={path}><Suspense fallback={<PageLoading/>}><PublicTracking code={trackedCode || undefined} search={search}/></Suspense></PageBoundary>;
  if (publicAccessPaths.includes(path)) return <PageBoundary path={path}><Suspense fallback={<PageLoading/>}><PublicAccess path={path} complete={async () => { clearReadCache(); setData(null); setLoading(true); await refresh(); }}/></Suspense></PageBoundary>;
  const onProtectedRoute = Boolean(routeRole(path) || path === '/acceso-denegado');
  if (loading || (!data && !error && onProtectedRoute)) return <div className="loading-screen"><Brand/><Loader2 className="spin"/><p>Preparando tu espacio…</p></div>;
  if (!data && error instanceof PageLoadError) return <main className="public-missing"><Brand/><PageRecovery/></main>;
  if (!data || (path === '/login' && !sessionMatchesGuidedAccess(data.user, search))) return <>{sessionNotice && <div className="connection-error" role="status">Tu sesión terminó. Inicia sesión para recuperar tus borradores y comprobar envíos.</div>}{error && <div className="connection-error"><ErrorBox error={error}/><button className="btn secondary" onClick={refresh} disabled={!online}>Reintentar conexión</button></div>}{path === '/login' ? <Login search={search} onLogin={async user => { clearReadCache(); setSessionNotice(false); setError(null); setLoading(true); if (user) { refreshVersion.current++; navigate(`${prefixes[user.role]}/dashboard`, true); return; } await refresh(); }}/> : onProtectedRoute ? null : <main className="public-missing"><Brand/><Suspense fallback={<PageLoading/>}><Missing/></Suspense></main>}</>;
  const allowed = !routeRole(path) || routeRole(path) === prefixes[data.user.role].slice(1);
  const loadedPath = data.workspace.screen.split('?')[0];
  const switching = allowed && loadedPath !== path && path !== '/acceso-denegado' && refreshing;
  const activePath = switching ? loadedPath : path;
  const renderReady = allowed && (loadedPath === path || path === '/acceso-denegado' || switching);
  return <EnvironmentProvider training={Boolean(data.trainingWorkspace)}><WorkspaceRefreshContext.Provider value={{ refresh, refreshing, checkedAt, unavailable, emergencyLabel: hasEmergencyPicker(data, path) ? emergencyContextLabel(data) : undefined, emergencyFilter: hasEmergencyPicker(data, path) ? <EmergencyContext data={data}/> : data.emergencyAccessVersion && data.user.role === "ONG" && /^\/ong\/(propuestas|asignaciones|despachos)\/[^/]+$/.test(path) ? <EmergencyContext data={data} readOnly/> : undefined }}><LocationProvider key={data.user.id} enabled={data.user.role !== 'COM'}><OrganizationDetailsContext.Provider value={{ expanded: organizationOpen, open: () => { setMenu(false); setOrganizationOpen(true); } }}><div className={`app-shell${data.user.role === 'ADMIN' ? ' admin-workspace' : data.user.role === 'ONG' ? ' ngo-workspace' : data.user.role === 'DC' ? ' dc-workspace' : ''}`}><a href="#main" className="skip-link">Ir al contenido</a><Sidebar data={data} command={command} busy={busy} path={path} open={menu} close={() => setMenu(false)} logout={async () => { if (inFlight.current) return; try { await post('/logout', {}); refreshVersion.current++; setRefreshing(false); clearReadCache(); setData(null); setToast(''); pendingCommand.current = null; navigate('/'); } catch (e) { setError(e); } }}/><header className={`mobile-bar${data.trainingWorkspace ? ' practice-session' : ''}`} aria-label="Cuenta y navegación" inert={menu || undefined}><AliviaLogo/><SessionIdentity data={data}/><button className="mobile-menu btn secondary" onClick={() => setMenu(true)} aria-expanded={menu} aria-controls="navigation-panel"><Menu size={17} aria-hidden="true"/>Menú</button><EnvironmentNotice/></header><main inert={menu || undefined} id="main" tabIndex={-1} className="main-content">{toast && <div ref={resultNotice} tabIndex={-1} className="operation-result" role="status" data-result-version={resultVersion.current}><PackageCheck size={20}/><div><p>{toast}</p>{recoveryLink && <Link to={recoveryLink}>Consultar registro</Link>}</div><button className="icon-btn" aria-label="Cerrar resultado" onClick={() => setToast('')}><X size={18}/></button></div>}<ErrorBox error={error instanceof PageLoadError || !online ? null : error} reveal={false}/>{unavailable && <div className="continuity-notice" role="status">{!online ? 'Sin conexión. Puedes guardar borradores y enviar al reconectar.' : 'Sin respuesta del servidor. Los datos pueden estar desactualizados.'}{checkedAt && <> ({checkedAt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })})</>}</div>}{invited && data.user.role !== "PENDING" && <Suspense fallback={null}><InvitationAcceptance data={data} command={command} busy={busy}/></Suspense>}{recovery && !busy && <Alert tone="warning"><strong>{recoveryState === 'missing' ? 'Sin confirmación del servidor' : 'Envío pendiente de comprobar'}</strong><p>{recoveryState !== 'missing' ? 'Comprueba el resultado antes de volver a enviar.' : canReplay ? 'El envío no figura en el servidor. Puedes reintentarlo.' : recovery.context && canRetryCommand(recovery) ? 'Vuelve al formulario y reenvía el borrador.' : 'Envío en revisión. Conserva la referencia.'}{!recovery.stored && ' No cierres esta pestaña.'}</p><button className="btn secondary" disabled={!online || recoveryState === 'checking'} onClick={() => void checkRecovery(recovery)}>{recoveryState === 'checking' ? 'Comprobando…' : 'Comprobar resultado'}</button>{recoveryState === 'missing' && (canReplay ? <button className="btn secondary" disabled={!online} onClick={() => void resendRecovery(recovery).catch(setError)}>Reintentar envío</button> : recovery.context?.workspace === workspace && recovery.context.screen?.startsWith('/') && !recovery.context.screen.startsWith('//') && !retryContext && <Link className="btn secondary" to={recovery.context.screen}>Volver al formulario</Link>)}</Alert>}<div key={`${activePath}:${data.user.id}:${data.user.role}:${data.user.entityId}`} className={`workspace-stage${switching ? ' route-switching' : ''}`} aria-busy={refreshing}><PageBoundary path={activePath}><Suspense fallback={<PageLoading/>}>{error instanceof PageLoadError ? <PageRecovery/> : renderReady ? <>{renderPage(activePath, { data, command, busy, refreshError: error, refreshing })}<WorkspacePagination data={data}/></> : error instanceof ApiError && error.status === 404 ? <Missing/> : unavailable ? <Empty title="Pantalla no disponible" action={<button className="btn secondary" onClick={refresh} disabled={!online}>Reintentar</button>}><Link to={data.workspace.screen}>Volver</Link></Empty> : <PageLoading/>}</Suspense></PageBoundary></div></main><MobileBottomNav data={data} path={path}/></div>{organizationOpen && <Suspense fallback={null}><OrganizationDetails key={`${data.user.id}:${data.user.role}:${data.user.entityId}`} data={data} command={command} busy={busy} close={() => { setOrganizationOpen(false); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.mobile-bar .session-organization')?.focus({ preventScroll: true })); }}/></Suspense>}</OrganizationDetailsContext.Provider></LocationProvider></WorkspaceRefreshContext.Provider></EnvironmentProvider>;
}
