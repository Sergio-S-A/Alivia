import './styles.css';
import './workspace.css';
import './community.css';
import './admin.css';
import { PageBoundary, PageLoadError, PageRecovery } from './PageRecovery';
import { deferredPage } from './deferred-page';
import PublicRoute from './PublicRoute';
import { isPublicTransparencyPath } from './public-route';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { matchPath, useLocation } from 'react-router';
import { clearOperationalAccount, flushOperationalStorage } from './operational-storage';
import {
  Activity,
  Boxes,
  Building2,
  ClipboardList,
  HandHeart,
  LayoutDashboard,
  Loader2,
  LogOut,
  Map,
  Menu,
  PackageCheck,
  Plus,
  Truck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import type { CommandResult, Data, PageProps, Role, User } from './types';
import {
  canRetryCommand,
  commandStorage,
  readPending,
  prepareCommand,
  clearPending,
  completePending,
  recoveredDestination,
  type CommandContext,
  type PendingCommand,
} from './command-recovery';
import { api, ApiError, post } from './api';
import { Alert, Empty, ErrorBox, Link, navigate, prefixes, WorkspaceRefreshContext } from './ui';
import {
  readWorkspace,
  peekWorkspace,
  clearReadCache,
  invalidateWorkspace,
} from './workspace-query';
import { useWorkspaceUpdates } from './useWorkspaceUpdates';
import { WorkspacePagination } from './WorkspaceControls';
const Missing = deferredPage('Missing', () => import('./Missing').then((m) => m.default));
const LandingPage = deferredPage('LandingPage', () =>
  import('./landing/LandingPage').then((m) => m.default),
);
const Login = deferredPage('Login', () => import('./landing/Login').then((m) => m.default));
const PublicAccess = deferredPage('PublicAccess', () =>
  import('./PublicAccess').then((m) => m.default),
);
import { isLoginRoute, sessionMatchesGuidedAccess } from './landing/guided-access';
import { homePathFor, SESSION_NOTICE_KEY } from './landing/home-path';
import { LocationProvider } from './LocationContext';
import AliviaLogo from './AliviaLogo';
import EnvironmentNotice, { EnvironmentProvider } from './EnvironmentNotice';
import SessionIdentity, { sessionRole } from './SessionIdentity';
import { workspaceContexts } from './workspace-contexts';
const OperationCase = deferredPage('OperationCase', () =>
  import('./OperationCase').then((m) => m.default),
);
const RequestsPage = deferredPage('RequestsPage', () =>
  import('./ComunaPages').then((m) => m.RequestsPage),
);
const NewRequest = deferredPage('NewRequest', () => import('./NewRequest').then((m) => m.default));
const RequestDetail = deferredPage('RequestDetail', () =>
  import('./ComunaPages').then((m) => m.RequestDetail),
);
const ReceiptsPage = deferredPage('ReceiptsPage', () =>
  import('./ComunaPages').then((m) => m.ReceiptsPage),
);
const ReceiptDetail = deferredPage('ReceiptDetail', () =>
  import('./ComunaPages').then((m) => m.ReceiptDetail),
);
const OngDashboard = deferredPage('OngDashboard', () =>
  import('./OngPages').then((m) => m.OngDashboard),
);
const NgoRequestsPage = deferredPage('NgoRequestsPage', () =>
  import('./OngPages').then((m) => m.NgoRequestsPage),
);
const AvailablePickups = deferredPage('AvailablePickups', () =>
  import('./AvailablePickups').then((m) => m.default),
);
const AssignmentsPage = deferredPage('AssignmentsPage', () =>
  import('./OngPages').then((m) => m.AssignmentsPage),
);
const AssignmentDetail = deferredPage('AssignmentDetail', () =>
  import('./OngPages').then((m) => m.AssignmentDetail),
);
const DispatchesPage = deferredPage('DispatchesPage', () =>
  import('./OngPages').then((m) => m.DispatchesPage),
);
const OngDispatchDetail = deferredPage('OngDispatchDetail', () =>
  import('./OngPages').then((m) => m.OngDispatchDetail),
);
const InventoryPage = deferredPage('InventoryPage', () =>
  import('./OngPages').then((m) => m.InventoryPage),
);
const StockEntry = deferredPage('StockEntry', () => import('./OngPages').then((m) => m.StockEntry));
const ProductDetail = deferredPage('ProductDetail', () =>
  import('./OngPages').then((m) => m.ProductDetail),
);
const BrigadaDashboard = deferredPage('BrigadaDashboard', () =>
  import('./BrigadaPages').then((m) => m.BrigadaDashboard),
);
const BrigadeDispatches = deferredPage('BrigadeDispatches', () =>
  import('./BrigadaPages').then((m) => m.BrigadeDispatches),
);
const BrigadeDispatchDetail = deferredPage('BrigadeDispatchDetail', () =>
  import('./BrigadaPages').then((m) => m.BrigadeDispatchDetail),
);
const AccountDashboard = deferredPage('AccountDashboard', () =>
  import('./CommunityPages').then((m) => m.AccountDashboard),
);
const CommunityProfile = deferredPage('CommunityProfile', () =>
  import('./CommunityPages').then((m) => m.CommunityProfile),
);
const CentersPage = deferredPage('CentersPage', () =>
  import('./CommunityPages').then((m) => m.CentersPage),
);
const TeamPage = deferredPage('TeamPage', () => import('./CommunityPages').then((m) => m.TeamPage));
const AdminCommunities = deferredPage('AdminCommunities', () =>
  import('./AdminPages').then((m) => m.AdminCommunities),
);
const NgoAdmissionPage = deferredPage('NgoAdmissionPage', () =>
  import('./NgoPages').then((m) => m.NgoAdmissionPage),
);
const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then((m) => m.NgoProfile));
const NgoTeam = deferredPage('NgoTeam', () => import('./NgoPages').then((m) => m.NgoTeam));
const NgoWarehouses = deferredPage('NgoWarehouses', () =>
  import('./NgoPages').then((m) => m.NgoWarehouses),
);
const AdminBrigades = deferredPage('AdminBrigades', () =>
  import('./BrigadePages').then((m) => m.AdminBrigades),
);
const BrigadeAdmissionPage = deferredPage('BrigadeAdmissionPage', () =>
  import('./BrigadePages').then((m) => m.BrigadeAdmissionPage),
);
const BrigadeProfile = deferredPage('BrigadeProfile', () =>
  import('./BrigadePages').then((m) => m.BrigadeProfile),
);
const BrigadeTeam = deferredPage('BrigadeTeam', () =>
  import('./BrigadePages').then((m) => m.BrigadeTeam),
);
const AdminAccounts = deferredPage('AdminAccounts', () =>
  import('./IdentityPages').then((m) => m.AdminAccounts),
);
const AdminActivityPage = deferredPage('AdminActivityPage', () =>
  import('./AdminActivityPage').then((m) => m.default),
);
const AdminNgos = deferredPage('AdminNgos', () => import('./NgoPages').then((m) => m.AdminNgos));
const InvitationAcceptance = deferredPage('InvitationAcceptance', () =>
  import('./CommunityPages').then((m) => m.InvitationAcceptance),
);
const publicAccessPaths = ['/registro', '/invitacion', '/configuracion'];
const isHomePath = (p: string) => p === '/';
const ProfilePage = deferredPage('ProfilePage', () =>
  import('./ProfilePage').then((m) => m.default),
);
const PageLoading = () => (
  <div className="page-loading" role="status">
    <Loader2 className="spin" size={20} />
    Cargando tu espacio…
  </div>
);

function Brand({ light = false, vertical = false }: { light?: boolean; vertical?: boolean }) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''} ${vertical ? 'brand-vertical' : ''}`}>
      <AliviaLogo variant={vertical ? 'vertical' : 'horizontal'} />
      <span>Coordinación humanitaria</span>
    </div>
  );
}
function routeRole(path: string) {
  return path.match(/^\/(comuna|ong|brigada|admin|cuenta)(\/|$)/)?.[1];
}
function guidedLoginPathFor(_path: string) {
  return '/login';
}
const nav: Record<Role, { path: string; label: string; icon: typeof Truck }[]> = {
  ADMIN: [
    { path: '/admin/usuarios', label: 'Usuarios', icon: Users },
    { path: '/admin/comunidades', label: 'Comunidades', icon: Building2 },
    { path: '/admin/ong', label: 'ONG', icon: HandHeart },
    { path: '/admin/brigadas', label: 'Brigadas', icon: Truck },
    { path: '/admin/actividad', label: 'Actividad', icon: Activity },
  ],
  PENDING: [{ path: '/cuenta/dashboard', label: 'Mi cuenta', icon: Building2 }],
  COM: [
    { path: '/comuna/dashboard', label: 'Inicio', icon: LayoutDashboard },
    { path: '/comuna/solicitudes', label: 'Solicitudes', icon: ClipboardList },
    { path: '/comuna/recepciones', label: 'Recepciones', icon: PackageCheck },
    { path: '/comuna/centros', label: 'Puntos de ayuda', icon: Map },
    { path: '/comuna/equipo', label: 'Equipo', icon: Users },
    { path: '/comuna/perfil', label: 'Perfil', icon: UserCircle },
  ],
  ONG: [
    { path: '/ong/dashboard', label: 'Inicio', icon: LayoutDashboard },
    { path: '/ong/solicitudes', label: 'Atender', icon: HandHeart },
    { path: '/ong/despachos', label: 'Entregas', icon: Truck },
    { path: '/ong/inventario', label: 'Inventario', icon: Boxes },
    { path: '/ong/equipo', label: 'Equipo', icon: Users },
    { path: '/ong/perfil', label: 'Perfil', icon: UserCircle },
  ],
  BRI: [
    { path: '/brigada/dashboard', label: 'Inicio', icon: LayoutDashboard },
    { path: '/brigada/despachos', label: 'Traslados', icon: Truck },
    { path: '/brigada/equipo', label: 'Equipo', icon: Users },
    { path: '/brigada/perfil', label: 'Perfil', icon: UserCircle },
  ],
  DC: [],
};
function Sidebar({
  data,
  path,
  open,
  close,
  logout,
  command,
  busy,
}: {
  data: Data;
  path: string;
  open: boolean;
  close: () => void;
  logout: () => void;
  command: PageProps['command'];
  busy: boolean;
}) {
  const user = data.user;
  const [contextError, setContextError] = useState<unknown>();
  const contexts = workspaceContexts(data);
  const isOperator = user.role === 'ADMIN' && user.adminLevel === 'OPERATOR';
  const entries = nav[user.role].filter(
    (item) =>
      (!isOperator || !['/admin/usuarios', '/admin/actividad'].includes(item.path)) &&
      (data.responderAccessVersion ||
        ![
          '/admin/brigadas',
          '/brigada/organizacion',
          '/brigada/perfil',
          '/brigada/equipo',
        ].includes(item.path)) &&
      (item.path !== '/brigada/equipo' || user.brigadePermissions?.includes('members')) &&
      (item.path !== '/admin/usuarios' || data.identityAccessVersion) &&
      (data.communityAccessVersion ||
        ![
          '/admin/comunidades',
          '/comuna/comunidad',
          '/comuna/perfil',
          '/comuna/centros',
          '/comuna/equipo',
        ].includes(item.path)) &&
      (item.path !== '/comuna/equipo' ||
        !data.communityAccessVersion ||
        user.permissions?.includes('members')) &&
      (data.ngoAccessVersion ||
        ![
          '/admin/ong',
          '/ong/organizacion',
          '/ong/perfil',
          '/ong/almacenes',
          '/ong/equipo',
        ].includes(item.path)) &&
      (item.path !== '/ong/equipo' ||
        !data.ngoAccessVersion ||
        user.ngoPermissions?.includes('members')),
  );
  return (
    <>
      <div className={`sidebar-scrim ${open ? 'visible' : ''}`} onClick={close} />
      <aside
        id="navigation-panel"
        className={`sidebar ${open ? 'open' : ''}`}
        aria-label="Navegación principal"
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
      >
        <div className="sidebar-brand">
          <AliviaLogo />
          <button className="icon-btn mobile-close" onClick={close} aria-label="Cerrar menú">
            <X size={20} />
          </button>
        </div>
        {open && (
          <div className="sidebar-session-mobile">
            <SessionIdentity data={data} />
          </div>
        )}
        {(contexts.length > 1 || (contexts.length > 0 && user.role === 'PENDING')) && (
          <div className="workspace-context">
            <ErrorBox error={contextError} />
            <label>
              Cambiar rol o espacio
              <select
                value={`${user.role}:${user.entityId}`}
                disabled={busy}
                onChange={(event) => {
                  const next = contexts.find((c) => c.value === event.target.value);
                  if (next)
                    void command(next.type, next.payload).then(close).catch(setContextError);
                }}
              >
                {user.role === 'PENDING' && (
                  <option value="PENDING:null" disabled>
                    Elige tu organización
                  </option>
                )}
                {contexts.map((c) => (
                  <option value={c.value} key={c.value}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <nav aria-label="Secciones">
          {entries.map((item) => {
            const count =
              item.path === '/comuna/recepciones' ? data.workspace.summary.pendingReceipts : 0;
            const to = item.path;
            const nested = !item.path.endsWith('/dashboard') && path.startsWith(`${item.path}/`);
            const accountSection = item.path === '/admin/usuarios' && path === '/admin/dashboard';
            const supportSection =
              item.path === '/ong/solicitudes' && /^\/ong\/(?:asignaciones)(?:\/|$)/.test(path);
            const active = path === item.path || nested || accountSection || supportSection;
            return (
              <Link
                key={item.path}
                to={to}
                className={`nav-item${active ? ' active' : ''}`}
                aria-current={active ? (path === item.path ? 'page' : 'location') : undefined}
                onClick={close}
              >
                <item.icon size={19} aria-hidden="true" />
                <span>{item.label}</span>
                {count > 0 && <b aria-label={`${count} pendientes`}>{count}</b>}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <button className="logout" onClick={logout}>
            <LogOut size={16} />
            Cerrar sesión
          </button>
        </div>
      </aside>
    </>
  );
}
function MobileBottomNav({ data, path }: { data: Data; path: string }) {
  // Hide bottom nav on focused task screens (forms and operation details) to maximize mobile space.
  const focusedTask =
    /\/(?:nueva|nuevo)$/.test(path) ||
    /\/(?:solicitudes|recepciones|despachos|asignaciones|productos)\/[^/]+$/.test(path);
  if (focusedTask) return null;
  const role = data.user.role;
  const canRequest =
    role === 'COM' &&
    (data.communityAccessVersion ? Boolean(data.user.permissions?.includes('requests')) : true);
  const items: {
    path: string;
    label: string;
    icon: typeof Truck;
    count?: number;
    match?: (p: string) => boolean;
  }[] =
    role === 'COM'
      ? [
          {
            path: '/comuna/dashboard',
            label: 'Inicio',
            icon: LayoutDashboard,
            match: (p) =>
              p === '/comuna/dashboard' ||
              (p.startsWith('/comuna/solicitudes') && p !== '/comuna/solicitudes/nueva'),
          },
          ...(canRequest
            ? [{ path: '/comuna/solicitudes/nueva', label: 'Pedir', icon: Plus }]
            : [{ path: '/comuna/solicitudes', label: 'Solicitudes', icon: ClipboardList }]),
          {
            path: '/comuna/recepciones',
            label: 'Recepciones',
            icon: PackageCheck,
            count: data.workspace.summary.pendingReceipts,
          },
          ...(data.communityAccessVersion
            ? [{ path: '/comuna/centros', label: 'Puntos', icon: Map }]
            : []),
        ]
      : role === 'ONG'
        ? [
            { path: '/ong/dashboard', label: 'Inicio', icon: LayoutDashboard },
            {
              path: '/ong/solicitudes',
              label: 'Atender',
              icon: HandHeart,
              match: (p) => /^\/ong\/(?:solicitudes|asignaciones)(?:\/|$)/.test(p),
            },
            { path: '/ong/despachos', label: 'Entregas', icon: Truck },
            {
              path: '/ong/inventario',
              label: 'Inventario',
              icon: Boxes,
              match: (p) => p.startsWith('/ong/inventario') || p === '/ong/almacenes',
            },
          ]
        : role === 'BRI'
          ? [
              { path: '/brigada/dashboard', label: 'Inicio', icon: LayoutDashboard },
              { path: '/brigada/despachos', label: 'Traslados', icon: Truck },
              ...(data.responderAccessVersion
                ? [{ path: '/brigada/perfil', label: 'Perfil', icon: UserCircle }]
                : []),
            ]
          : role === 'ADMIN'
            ? [
                ...(data.identityAccessVersion && data.user.adminLevel !== 'OPERATOR'
                  ? [
                      {
                        path: '/admin/usuarios',
                        label: 'Usuarios',
                        icon: Users,
                        match: (p: string) => p === '/admin/usuarios' || p === '/admin/dashboard',
                      },
                    ]
                  : []),
                ...(data.communityAccessVersion
                  ? [{ path: '/admin/comunidades', label: 'Comunidades', icon: Building2 }]
                  : []),
                ...(data.ngoAccessVersion
                  ? [{ path: '/admin/ong', label: 'ONG', icon: HandHeart }]
                  : []),
                ...(data.responderAccessVersion
                  ? [{ path: '/admin/brigadas', label: 'Brigadas', icon: Truck }]
                  : []),
                ...(data.user.adminLevel !== 'OPERATOR'
                  ? [{ path: '/admin/actividad', label: 'Actividad', icon: Activity }]
                  : []),
              ]
            : [];
  if (items.length < 2) return null;
  return (
    <nav className="mobile-bottom-nav" aria-label="Accesos rápidos">
      {items.map((item) => {
        const to = item.path;
        const active = item.match
          ? item.match(path)
          : path === item.path ||
            (!item.path.endsWith('/dashboard') && path.startsWith(`${item.path}/`));
        return (
          <Link
            key={item.path}
            to={to}
            className={`mobile-bottom-item${active ? ' active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <span className="mobile-bottom-icon">
              <item.icon size={20} aria-hidden="true" />
              {Boolean(item.count) && <b aria-label={`${item.count} pendientes`}>{item.count}</b>}
            </span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
const screenPages: Record<string, ReturnType<typeof deferredPage<PageProps>>> = {
  '/admin/dashboard': AdminAccounts,
  '/admin/comunidades': AdminCommunities,
  '/admin/ong': AdminNgos,
  '/admin/usuarios': AdminAccounts,
  '/admin/brigadas': AdminBrigades,
  '/admin/actividad': AdminActivityPage,
  '/brigada/alta': BrigadeAdmissionPage,
  '/comuna/brigada-alta': BrigadeAdmissionPage,
  '/ong/brigada-alta': BrigadeAdmissionPage,
  '/brigada/comunidad-alta': AccountDashboard,
  '/brigada/ong-alta': NgoAdmissionPage,
  '/brigada/organizacion': BrigadeProfile,
  '/brigada/perfil': ProfilePage,
  '/brigada/equipo': BrigadeTeam,
  '/cuenta/dashboard': AccountDashboard,
  '/comuna/alta': AccountDashboard,
  '/comuna/ong-alta': NgoAdmissionPage,
  '/comuna/centros': CentersPage,
  '/comuna/equipo': TeamPage,
  '/comuna/perfil': ProfilePage,
  '/comuna/dashboard': CommunityProfile,
  '/comuna/solicitudes': RequestsPage,
  '/comuna/solicitudes/nueva': NewRequest,
  '/comuna/recepciones': ReceiptsPage,
  '/ong/dashboard': OngDashboard,
  '/ong/alta': NgoAdmissionPage,
  '/ong/comunidad-alta': AccountDashboard,
  '/ong/organizacion': NgoProfile,
  '/ong/perfil': ProfilePage,
  '/ong/equipo': NgoTeam,
  '/ong/almacenes': NgoWarehouses,
  '/ong/solicitudes': NgoRequestsPage,
  '/brigada/disponibles': AvailablePickups,
  '/ong/asignaciones': AssignmentsPage,
  '/ong/despachos': DispatchesPage,
  '/ong/inventario': InventoryPage,
  '/ong/inventario/ingresos/nuevo': StockEntry,
  '/brigada/dashboard': BrigadaDashboard,
  '/brigada/despachos': BrigadeDispatches,
};
async function preloadScreen(path: string) {
  if (screenPages[path]) {
    await screenPages[path].preload();
    return;
  }
  if (/^\/ong\/inventario\/productos\/[^/]+$/.test(path)) {
    await ProductDetail.preload();
    return;
  }
  if (/\/(solicitudes|asignaciones|despachos|recepciones)\/[^/]+$/.test(path)) {
    const role = routeRole(path);
    const actions =
      role === 'ong'
        ? [AssignmentDetail.preload(), OngDispatchDetail.preload()]
        : role === 'comuna'
          ? [RequestDetail.preload(), ReceiptDetail.preload()]
          : [BrigadeDispatchDetail.preload()];
    await Promise.all([OperationCase.preload(), ...actions]);
  }
}
function renderPage(path: string, p: PageProps) {
  const Page = screenPages[path];
  const communityScreen = path === '/comuna/dashboard' || path === '/comuna/solicitudes/nueva';
  const communityKey = communityScreen
    ? `${p.data.user.id}:${p.data.user.entityId}:${p.data.communityAccessVersion ? '' : p.data.activeEmergencyId}`
    : undefined;
  if (Page) return <Page key={communityKey} {...p} />;
  const dynamic: [string, (id: string) => React.ReactNode][] = [
    ['/comuna/solicitudes/:id', (id) => <OperationCase {...p} id={id} kind="solicitudes" />],
    ['/comuna/recepciones/:id', (id) => <OperationCase {...p} id={id} kind="recepciones" />],
    ['/ong/solicitudes/:id', (id) => <OperationCase {...p} id={id} kind="solicitudes" />],
    ['/ong/asignaciones/:id', (id) => <OperationCase {...p} id={id} kind="asignaciones" />],
    ['/ong/despachos/:id', (id) => <OperationCase {...p} id={id} kind="despachos" />],
    ['/ong/inventario/productos/:id', (id) => <ProductDetail {...p} id={id} />],
    ['/brigada/despachos/:id', (id) => <OperationCase {...p} id={id} kind="despachos" />],
  ];
  for (const [route, component] of dynamic) {
    const match = matchPath(route, path);
    if (match?.params.id) return component(match.params.id);
  }
  if (path === '/acceso-denegado')
    return (
      <>
        <div className="page-heading">
          <div className="eyebrow">Acceso restringido</div>
          <h1>Este espacio pertenece a otro rol</h1>
        </div>
        <Empty
          title="Tu cuenta tiene un espacio propio"
          action={
            <Link className="btn primary" to={homePathFor(p.data.user)}>
              Volver al inicio
            </Link>
          }
        >
          Solo puedes acceder a las operaciones y registros autorizados para tu entidad.
        </Empty>
      </>
    );
  return <Missing />;
}
export default function App() {
  const { pathname: path, search } = useLocation();
  const previousPath = useRef(path);
  const [data, setData] = useState<Data | null>(null),
    [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [toast, setToast] = useState(''),
    [menu, setMenu] = useState(false);
  useEffect(() => {
    if (isHomePath(path)) {
      document.title = 'Alivía · La ayuda encuentra su camino';
      return;
    }
    document.title = data ? `${sessionRole(data.user)} · Alivía` : 'Alivía';
  }, [data?.user.role, data?.user.adminLevel, path]);
  const inFlight = useRef(false),
    refreshVersion = useRef(0),
    pendingCommand = useRef<{ owner: string; command: PendingCommand } | null>(null);
  const recoveryCheck = useRef<symbol | null>(null);
  const sessionOwner = useRef<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const resultNotice = useRef<HTMLDivElement>(null),
    resultPath = useRef(''),
    resultVersion = useRef(0);
  const [recovery, setRecovery] = useState<PendingCommand | null>(null);
  const [recoveryState, setRecoveryState] = useState<'waiting' | 'checking' | 'missing'>('waiting');
  const [recoveryLink, setRecoveryLink] = useState<string>();
  const [online, setOnline] = useState(navigator.onLine);
  const [sessionNotice, setSessionNotice] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const [slowRefresh, setSlowRefresh] = useState(false);
  const [toastPaused, setToastPaused] = useState(false);
  const liveSnapshot = useRef<{
    userId: string;
    pendingReceipts: number;
    memberships: number;
  } | null>(null);
  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 4000);
    return () => window.clearTimeout(timer);
  }, [loading]);
  useEffect(() => {
    if (!refreshing || loading || !online || !data) {
      setSlowRefresh(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowRefresh(true), 5000);
    return () => window.clearTimeout(timer);
  }, [refreshing, loading, online, data]);
  useEffect(() => {
    if (!toast || recoveryLink || toastPaused) return;
    const timer = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(timer);
  }, [toast, recoveryLink, toastPaused]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    setMenu(false);
    if (previousPath.current !== path) {
      previousPath.current = path;
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
    }
  }, [path, search]);
  useEffect(() => {
    if (!menu) return;
    const previous = document.activeElement as HTMLElement | null,
      overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const sidebar = document.querySelector<HTMLElement>('.sidebar');
    sidebar?.querySelector<HTMLButtonElement>('.mobile-close')?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(
        sidebar?.querySelectorAll<HTMLElement>(
          'a[href],button:not(:disabled),select:not(:disabled)',
        ) ?? [],
      ).filter((el) => el.getClientRects().length);
      const first = items[0],
        last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', keydown);
      previous?.focus({ preventScroll: true });
    };
  }, [menu]);
  const runRefresh = useCallback(async (options?: { background?: boolean }) => {
    const current = window.location.pathname;
    if (current === '/comuna/comunidad') {
      navigate(`/comuna/perfil${window.location.search}${window.location.hash}`, true);
      return;
    }
    if (
      publicAccessPaths.includes(current) ||
      isPublicTransparencyPath(current) ||
      isHomePath(current)
    ) {
      setLoading(false);
      return;
    }
    const version = ++refreshVersion.current;
    setRefreshing(true);
    try {
      if (!navigator.onLine)
        throw new ApiError('Sin conexión. Vuelve a conectar para consultar esta pantalla.', 0);
      if (isLoginRoute(current)) {
        const session = await api<{ user: User }>('/session');
        if (version !== refreshVersion.current) return;
        if (sessionMatchesGuidedAccess(session.user, window.location.search, current)) {
          setLoading(true);
          refreshVersion.current++;
          navigate(homePathFor(session.user), true);
          return;
        }
        setData(null);
        setError(null);
        return;
      }
      const screen = current + window.location.search;
      const endpoint = `/api/workspace?screen=${encodeURIComponent(screen)}`;
      const cached = options?.background ? undefined : peekWorkspace<Data>(endpoint);
      if (cached) {
        setData((prev) => (prev && prev.user.id !== cached.user.id ? prev : cached));
        setLoading(false);
      }
      const [result] = await Promise.all([
        readWorkspace<Data>(endpoint, options),
        preloadScreen(current),
      ]);
      if (
        version === refreshVersion.current &&
        screen === window.location.pathname + window.location.search
      ) {
        const nextMemberships =
          (result.memberships?.length ?? 0) +
          (result.ngoMemberships?.length ?? 0) +
          (result.brigadeMemberships?.length ?? 0);
        const nextPendingReceipts = result.workspace.summary.pendingReceipts ?? 0;
        const previous = liveSnapshot.current;
        if (previous && previous.userId === result.user.id) {
          if (nextMemberships > previous.memberships) {
            resultVersion.current++;
            setToast('Tu nuevo acceso fue aprobado.');
          } else if (result.user.role === 'COM' && nextPendingReceipts > previous.pendingReceipts) {
            resultVersion.current++;
            setToast('Llegó una entrega lista para confirmar.');
          }
        }
        liveSnapshot.current = {
          userId: result.user.id,
          pendingReceipts: nextPendingReceipts,
          memberships: nextMemberships,
        };
        setData(result);
        setCheckedAt(new Date());
        setError(null);
      }
    } catch (e) {
      if (version !== refreshVersion.current) return;
      if (e instanceof ApiError && e.status === 401) {
        try {
          sessionStorage.removeItem('alivia:invitation');
        } catch {
          /* Optional storage cleanup. */
        }
        clearReadCache();
        setData(null);
        setError(null);
        const current = window.location.pathname;
        if (routeRole(current) || current === '/acceso-denegado') {
          setSessionNotice(true);
          try {
            sessionStorage.setItem(SESSION_NOTICE_KEY, '1');
          } catch {
            /* Optional session notice flag. */
          }
          navigate(guidedLoginPathFor(current), true);
        }
      } else if (e instanceof ApiError && e.status === 403) {
        try {
          const session = await api<{ user: User }>('/session');
          if (version !== refreshVersion.current) return;
          if (
            current.startsWith('/cuenta/') ||
            session.user.role === 'PENDING' ||
            (session.user.role === 'ADMIN' &&
              session.user.adminLevel === 'OPERATOR' &&
              current === '/admin/dashboard')
          ) {
            setLoading(true);
            refreshVersion.current++;
            navigate(homePathFor(session.user), true);
          } else navigate('/acceso-denegado', true);
        } catch (sessionError) {
          if (version !== refreshVersion.current) return;
          if (sessionError instanceof ApiError && sessionError.status === 401) {
            clearReadCache();
            setData(null);
            setSessionNotice(true);
            try {
              sessionStorage.setItem(SESSION_NOTICE_KEY, '1');
            } catch {
              /* Optional session notice flag. */
            }
            navigate(guidedLoginPathFor(current), true);
          } else setError(sessionError);
        }
      } else setError(e);
    } finally {
      if (version === refreshVersion.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);
  const refresh = useCallback(() => runRefresh(), [runRefresh]);
  const backgroundRefresh = useCallback(() => runRefresh({ background: true }), [runRefresh]);
  useEffect(() => {
    void refresh();
  }, [refresh, path, search, online]);
  const userId = data?.user.id,
    operationId = data?.operationId;
  const owner = userId ? `${userId}:${operationId ?? ''}` : null;
  sessionOwner.current = owner;
  const workspace = data ? `${data.user.role}:${data.user.entityId}` : '';
  const currentScreen = path + search;
  const currentEvent = data?.workspace.emergencyContext;
  function contextFor(emergency = currentEvent): CommandContext {
    return {
      workspace,
      screen: window.location.pathname + window.location.search,
      emergency:
        emergency && !['open', 'all', 'active'].includes(emergency) ? emergency : undefined,
    };
  }
  useWorkspaceUpdates(
    data?.workspace.screen === currentScreen ? currentScreen : null,
    userId ? `${owner}:${workspace}` : undefined,
    backgroundRefresh,
    () => !inFlight.current && !refreshing,
  );
  useEffect(() => {
    if (
      !loading &&
      data &&
      isLoginRoute(path) &&
      sessionMatchesGuidedAccess(data.user, search, path)
    )
      navigate(homePathFor(data.user), true);
  }, [data, path, search, loading]);
  useEffect(() => {
    if (
      !loading &&
      data &&
      data.user.role === 'ADMIN' &&
      data.user.adminLevel === 'OPERATOR' &&
      path === '/admin/dashboard'
    )
      navigate('/admin/comunidades', true);
  }, [data, path, loading]);
  function storedPending() {
    if (!userId) return null;
    const saved = readPending(commandStorage(), userId, operationId);
    const inTab = pendingCommand.current?.owner === owner ? pendingCommand.current?.command : null;
    return saved && saved.key !== inTab?.key ? saved : (inTab ?? saved);
  }
  async function checkRecovery(pending: PendingCommand) {
    if (
      !userId ||
      !owner ||
      !data ||
      !navigator.onLine ||
      inFlight.current ||
      recoveryCheck.current
    )
      return;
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
      const sameScreen =
        !pending.context ||
        (pending.context.workspace === workspace && pending.context.screen === screen);
      resultPath.current = sameScreen && destination ? destination : window.location.pathname;
      resultVersion.current++;
      setRecoveryLink(!sameScreen ? destination : undefined);
      setToast(`Envío comprobado: ${saved.result.message}`);
      invalidateWorkspace();
      if (sameScreen && destination && screen !== destination) navigate(destination);
      else await refresh();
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
    if (!userId) {
      setRecovery(null);
      setRecoveryLink(undefined);
      return;
    }
    if (!online) {
      setRecoveryState('waiting');
      return;
    }
    try {
      const pending = storedPending();
      setRecovery(pending);
      if (pending) void checkRecovery(pending);
    } catch (e) {
      setError(e);
    }
    return () => {
      recoveryCheck.current = null;
    };
  }, [userId, operationId, online]);
  async function command(
    type: string,
    payload: unknown,
    options?: { draftKeys?: string[]; emergencyContext?: string; feedback?: 'local' },
  ) {
    if (!userId || !owner || !data) throw new ApiError('Inicia sesión para enviar.', 401);
    const canQueue = type === 'CREATE_REQUEST' || type === 'AMEND_REQUEST';
    if (!navigator.onLine && !canQueue)
      throw new ApiError('Sin conexión. Puedes conservar la edición y enviar al volver la red.', 0);
    if (
      data.emergencyAccessVersion &&
      data.workspace.screen !== window.location.pathname + window.location.search
    )
      throw new ApiError('La selección está actualizándose. Espera antes de enviar.', 409);
    if (inFlight.current || recoveryCheck.current)
      throw new ApiError('Espera a que termine el envío o su comprobación.', 409);
    const previous = storedPending();
    if (previous && recoveryState !== 'missing')
      throw new ApiError('Comprueba el envío pendiente antes de volver a enviarlo.', 409);
    const context = contextFor(options?.emergencyContext);
    const storage = commandStorage();
    let pending: PendingCommand | undefined;
    inFlight.current = true;
    setBusy(true);
    try {
      const input = payload as { id?: string; productId?: string; version?: number };
      const prefix = `alivia:draft:${userId}:`;
      const draftKeys = [
        ...(options?.draftKeys ?? [
          `${prefix}${type}:${input.id ?? input.productId ?? ''}:${input.version ?? ''}`,
        ]),
      ];
      if (type === 'CREATE_REQUEST' && !options?.draftKeys)
        draftKeys.push(`${prefix}request:${data.activeEmergencyId}`);
      if (type === 'ADD_STOCK')
        draftKeys.push(
          `${prefix}stock-entry${data.ngoAccessVersion ? ':' + data.user.entityId : ''}`,
        );
      if (type === 'RECEIVE') draftKeys.push(`${prefix}receipt:${input.id}:${input.version ?? 0}`);
      try {
        pending = await prepareCommand(
          storage,
          userId,
          type,
          payload,
          draftKeys,
          operationId,
          context,
          previous,
          canQueue,
        );
      } catch (e) {
        throw new ApiError(e instanceof Error ? e.message : 'No se pudo preparar el envío.', 409);
      }
      pendingCommand.current = { owner, command: pending };
      setRecovery(pending);
      setRecoveryState('waiting');
      setRecoveryLink(undefined);
      await flushOperationalStorage();
      if (!navigator.onLine)
        throw new ApiError(
          'La solicitud quedó pendiente. Comprueba el envío al recuperar conexión.',
          0,
        );
      const originalContext = pending.context!;
      const result = await post<CommandResult>(
        '/action',
        { type, payload },
        {
          'X-Request-ID': pending.key,
          'X-Workspace': originalContext.workspace,
          ...(operationId ? { 'X-Operation': operationId } : {}),
        },
      );
      completePending(storage, userId, pending, operationId);
      await flushOperationalStorage();
      pendingCommand.current = null;
      setRecovery(null);
      resultPath.current =
        type === 'RECEIVE'
          ? window.location.pathname
          : (recoveredDestination(type, result, data.user.role) ?? window.location.pathname);
      resultVersion.current++;
      setToast(options?.feedback === 'local' ? '' : result.message);
      const nextContext: Record<string, string> = {
        SWITCH_NGO: '/ong/dashboard',
        SWITCH_COMMUNITY: '/comuna/dashboard',
        SWITCH_BRIGADE: '/brigada/dashboard',
      };
      if (nextContext[type]) navigate(nextContext[type], true);
      invalidateWorkspace();
      await refresh();
      return result;
    } catch (e) {
      if (pending && e instanceof ApiError && [400, 403, 404, 409, 410, 422].includes(e.status)) {
        clearPending(storage, userId, operationId, pending.key);
        pendingCommand.current = null;
        setRecovery(null);
      }
      if (pending && (!(e instanceof ApiError) || e.status !== 0)) {
        invalidateWorkspace();
        await refresh();
      }
      throw e;
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  async function resendRecovery(pending: PendingCommand) {
    const result = await command(pending.type, pending.payload, {
      emergencyContext: pending.context?.emergency,
    });
    const destination = data && recoveredDestination(pending.type, result, data.user.role);
    if (
      destination &&
      pending.context?.screen === window.location.pathname + window.location.search &&
      window.location.pathname + window.location.search !== destination
    )
      navigate(destination);
  }
  async function discardRecovery(pending: PendingCommand) {
    if (!userId || inFlight.current) return;
    clearPending(commandStorage(), userId, operationId, pending.key);
    await flushOperationalStorage();
    pendingCommand.current = null;
    setRecovery(null);
    setRecoveryState('waiting');
    setError(null);
  }
  const retryContext =
    recovery?.context?.workspace === workspace && recovery.context.screen === currentScreen;
  const canReplay = Boolean(
    recovery?.payload !== undefined && retryContext && recovery && canRetryCommand(recovery),
  );
  const unavailable =
    !online || (error instanceof ApiError && (error.status === 0 || error.status >= 500));
  let invited = false;
  try {
    invited = Boolean(sessionStorage.getItem('alivia:invitation'));
  } catch {
    /* Optional invitation context. */
  }
  if (isHomePath(path))
    return (
      <PageBoundary path={path}>
        <Suspense fallback={<PageLoading />}>
          <LandingPage />
        </Suspense>
      </PageBoundary>
    );
  if (isPublicTransparencyPath(path)) return <PublicRoute path={path} search={search} />;
  if (publicAccessPaths.includes(path))
    return (
      <PageBoundary path={path}>
        <Suspense fallback={<PageLoading />}>
          <PublicAccess
            path={path}
            complete={async () => {
              clearReadCache();
              setData(null);
              setLoading(true);
              await refresh();
            }}
          />
        </Suspense>
      </PageBoundary>
    );
  const onProtectedRoute = Boolean(routeRole(path) || path === '/acceso-denegado');
  if (loading || (!data && !error && onProtectedRoute))
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <Brand vertical />
        <Loader2 className="spin" />
        <p>Preparando tu espacio…</p>
        {slowLoading && (
          <p className="loading-slow-hint">
            La conexión está lenta. Seguimos intentando sin cerrar tu sesión.
          </p>
        )}
      </div>
    );
  if (!data && error instanceof PageLoadError)
    return (
      <main className="public-missing">
        <Brand />
        <PageRecovery />
      </main>
    );
  if (!data || (isLoginRoute(path) && !sessionMatchesGuidedAccess(data.user, search, path)))
    return (
      <>
        {sessionNotice && (
          <div className="connection-error" role="status">
            Tu sesión terminó. Inicia sesión para recuperar tus borradores y comprobar envíos.
          </div>
        )}
        {error && (
          <div className="connection-error">
            <ErrorBox error={error} />
            <button className="btn secondary" onClick={refresh} disabled={!online}>
              Reintentar conexión
            </button>
          </div>
        )}
        {isLoginRoute(path) ? (
          <PageBoundary path={path}>
            <Suspense fallback={<PageLoading />}>
              <Login
                search={search}
                onLogin={async (user) => {
                  clearReadCache();
                  setSessionNotice(false);
                  setError(null);
                  setLoading(true);
                  if (user) {
                    refreshVersion.current++;
                    navigate(homePathFor(user), true);
                    return;
                  }
                  await refresh();
                }}
              />
            </Suspense>
          </PageBoundary>
        ) : onProtectedRoute ? null : (
          <main className="public-missing">
            <Brand />
            <Suspense fallback={<PageLoading />}>
              <Missing />
            </Suspense>
          </main>
        )}
      </>
    );
  const allowed = !routeRole(path) || routeRole(path) === prefixes[data.user.role].slice(1);
  const loadedPath = data.workspace.screen.split('?')[0];
  const switching = allowed && loadedPath !== path && path !== '/acceso-denegado' && refreshing;
  const activePath = switching ? loadedPath : path;
  const renderReady = allowed && (loadedPath === path || path === '/acceso-denegado' || switching);
  return (
    <EnvironmentProvider training={Boolean(data.trainingWorkspace)}>
      <WorkspaceRefreshContext.Provider value={{ refresh, refreshing, checkedAt, unavailable }}>
        <LocationProvider key={data.user.id} enabled={data.user.role !== 'COM'}>
          <div
            className={`app-shell${data.user.role === 'ADMIN' ? ' admin-workspace' : data.user.role === 'ONG' ? ' ngo-workspace' : ''}`}
          >
            <a href="#main" className="skip-link">
              Ir al contenido
            </a>
            <Sidebar
              data={data}
              command={command}
              busy={busy}
              path={path}
              open={menu}
              close={() => setMenu(false)}
              logout={async () => {
                if (inFlight.current) return;
                try {
                  await post('/logout', {});
                  await clearOperationalAccount(data.user.id).catch(() => {});
                  try {
                    sessionStorage.removeItem('alivia:invitation');
                  } catch {
                    /* Optional cleanup. */
                  }
                  refreshVersion.current++;
                  setRefreshing(false);
                  clearReadCache();
                  setData(null);
                  setToast('');
                  pendingCommand.current = null;
                  navigate('/');
                } catch (e) {
                  setError(e);
                }
              }}
            />
            <header
              className={`mobile-bar${data.trainingWorkspace ? ' practice-session' : ''}`}
              aria-label="Cuenta y navegación"
              inert={menu || undefined}
            >
              <AliviaLogo />
              <SessionIdentity data={data} />
              <button
                type="button"
                className="mobile-menu btn secondary"
                onClick={() => setMenu(true)}
                aria-label="Abrir menú"
                title="Abrir menú"
                aria-expanded={menu}
                aria-controls="navigation-panel"
              >
                <Menu size={19} aria-hidden="true" />
              </button>
              <EnvironmentNotice />
            </header>
            <main inert={menu || undefined} id="main" tabIndex={-1} className="main-content">
              {toast && (
                <div className="live-toast-layer" aria-live="polite" aria-atomic="true">
                  <div
                    ref={resultNotice}
                    className="operation-result"
                    role="status"
                    data-result-version={resultVersion.current}
                    onMouseEnter={() => setToastPaused(true)}
                    onMouseLeave={() => setToastPaused(false)}
                  >
                    <PackageCheck size={19} aria-hidden="true" />
                    <div>
                      <p>{toast}</p>
                      {recoveryLink && <Link to={recoveryLink}>Consultar registro</Link>}
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Cerrar aviso"
                      onClick={() => setToast('')}
                    >
                      <X size={17} />
                    </button>
                  </div>
                </div>
              )}
              <ErrorBox
                error={error instanceof PageLoadError || !online ? null : error}
                reveal={false}
              />
              {unavailable && (
                <div className="continuity-notice" role="status">
                  {!online
                    ? 'Sin conexión. Puedes guardar borradores y enviar al reconectar.'
                    : 'Sin respuesta del servidor. Los datos pueden estar desactualizados.'}
                  {checkedAt && (
                    <>
                      {' '}
                      (
                      {checkedAt.toLocaleTimeString('es-PE', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      )
                    </>
                  )}
                </div>
              )}
              {!unavailable && slowRefresh && (
                <div className="continuity-notice continuity-notice-inline" role="status">
                  <span>
                    La conexión está lenta. Mostramos la última información mientras actualizamos…
                  </span>
                  <button type="button" className="btn text" onClick={refresh}>
                    Reintentar
                  </button>
                </div>
              )}
              {invited && data.user.role !== 'PENDING' && (
                <Suspense fallback={null}>
                  <InvitationAcceptance data={data} command={command} busy={busy} />
                </Suspense>
              )}
              {recovery && !busy && (
                <Alert tone="warning">
                  <strong>
                    {recoveryState === 'missing'
                      ? 'Sin confirmación del servidor'
                      : 'Envío pendiente de comprobar'}
                  </strong>
                  <p>
                    {recoveryState !== 'missing'
                      ? 'Comprueba el resultado antes de volver a enviar.'
                      : canReplay
                        ? 'El envío no figura en el servidor. Puedes reintentarlo.'
                        : recovery.context && canRetryCommand(recovery)
                          ? 'El envío no figura en el servidor. Puedes volver al formulario o descartar este envío pendiente.'
                          : 'Envío en revisión o vencido. Puedes descartarlo para continuar.'}
                    {!recovery.stored && ' No cierres esta pestaña.'}
                  </p>
                  <button
                    className="btn secondary"
                    disabled={!online || recoveryState === 'checking'}
                    onClick={() => void checkRecovery(recovery)}
                  >
                    {recoveryState === 'checking' ? 'Comprobando…' : 'Comprobar resultado'}
                  </button>
                  {recoveryState === 'missing' &&
                    (canReplay ? (
                      <button
                        className="btn secondary"
                        disabled={!online}
                        onClick={() => void resendRecovery(recovery).catch(setError)}
                      >
                        Reintentar envío
                      </button>
                    ) : (
                      recovery.context?.workspace === workspace &&
                      recovery.context.screen?.startsWith('/') &&
                      !recovery.context.screen.startsWith('//') &&
                      !retryContext && (
                        <Link className="btn secondary" to={recovery.context.screen}>
                          Volver al formulario
                        </Link>
                      )
                    ))}
                  {(recoveryState === 'missing' || !canRetryCommand(recovery)) && (
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => void discardRecovery(recovery)}
                    >
                      Descartar envío pendiente
                    </button>
                  )}
                </Alert>
              )}
              <div
                key={`${activePath}:${data.user.id}:${data.user.role}:${data.user.entityId}`}
                className={`workspace-stage${switching ? ' route-switching' : ''}`}
                aria-busy={refreshing}
              >
                <PageBoundary path={activePath}>
                  <Suspense fallback={<PageLoading />}>
                    {error instanceof PageLoadError ? (
                      <PageRecovery />
                    ) : renderReady ? (
                      <>
                        {renderPage(activePath, {
                          data,
                          command,
                          busy,
                          refreshError: error,
                          refreshing,
                        })}
                        <WorkspacePagination data={data} />
                      </>
                    ) : error instanceof ApiError && error.status === 404 ? (
                      <Missing />
                    ) : unavailable ? (
                      <Empty
                        title="Pantalla no disponible"
                        action={
                          <button className="btn secondary" onClick={refresh} disabled={!online}>
                            Reintentar
                          </button>
                        }
                      >
                        <Link to={data.workspace.screen}>Volver</Link>
                      </Empty>
                    ) : (
                      <PageLoading />
                    )}
                  </Suspense>
                </PageBoundary>
              </div>
            </main>
            <MobileBottomNav data={data} path={path} />
          </div>
        </LocationProvider>
      </WorkspaceRefreshContext.Provider>
    </EnvironmentProvider>
  );
}
