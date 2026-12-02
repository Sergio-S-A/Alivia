import type { SimulationSummary } from './simulation-activity';
export type Role = 'COM' | 'ONG' | 'BRI' | 'DC' | 'ADMIN' | 'PENDING';
export type AccessType = Exclude<Role, 'PENDING'>;
export type AdminLevel = 'ROOT' | 'OPERATOR';
export interface LoginAccess {
  accessType: AccessType;
  username: string;
}
export type Point = [number, number];
export interface MapContext {
  position: Point;
  name: string;
}
export type CommunityPermission = 'requests' | 'receipts' | 'centers' | 'members';
export type BrigadePermission = 'transfers' | 'members';
export interface Brigade {
  id: string;
  name: string;
  zone?: string;
  contact?: string;
  administrativeArea?: AdministrativeArea;
  active?: boolean;
  version?: number;
  responsibleId?: string;
}
export interface BrigadeMembership {
  id: string;
  userId: string;
  brigadeId: string;
  role: 'RESPONSIBLE' | 'MEMBER';
  permissions: BrigadePermission[];
  active: boolean;
  version: number;
  brigadeName?: string;
  person?: User;
}
export interface BrigadeAdmission {
  id: string;
  applicantId: string;
  applicant: User;
  state: 'PENDING' | 'INVITED' | 'APPROVED' | 'REJECTED';
  profile?: Pick<Brigade, 'name' | 'zone' | 'contact' | 'administrativeArea'>;
  createdAt: string;
  reason?: string;
  brigadeId?: string;
}
export interface ResponderInvitation {
  id: string;
  kind: 'BRIGADE' | 'BRIGADE_MEMBER' | 'BRIGADE_RESPONSIBLE';
  email?: string;
  username?: string;
  brigadeId?: string | null;
  permissions: BrigadePermission[];
  createdBy?: string;
  shareToken?: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
}
export interface AdminOperatorInvitation {
  id: string;
  kind: 'ADMIN_OPERATOR';
  username: string;
  accessType: 'ADMIN';
  createdBy?: string;
  shareToken?: string;
  createdAt?: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
}
export interface AdminActivityItem {
  id: string;
  occurredAt: string;
  scope: 'access' | 'operation';
  tone: 'green' | 'amber' | 'red' | 'teal' | 'neutral';
  actionLabel: string;
  summary: string;
  detail?: string;
  actorName: string;
  actorRoleLabel: string;
  organizationName?: string;
}
export interface AdminActorSummary {
  id: string;
  name: string;
  username: string;
  adminLevel: AdminLevel;
  state: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  approvals: number;
  rejections: number;
  invitations: number;
  otherActions: number;
  total: number;
  lastActivityAt: string | null;
}
export interface AdminActivityPage {
  scope: 'access' | 'operation';
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: AdminActivityItem[];
  actorSummaries: AdminActorSummary[];
}
export interface SupervisionAccess {
  id: string;
  userId: string;
  active: boolean;
  version: number;
  person?: User;
  reason?: string;
  createdAt: string;
}
export type NgoPermission = 'inventory' | 'contributions' | 'deliveries' | 'members';
export interface User {
  id: string;
  name: string;
  role: Role;
  adminLevel?: AdminLevel | null;
  entityId: string | null;
  email?: string | null;
  active: boolean;
  username?: string;
  accessType?: AccessType;
  identityType?: AccessType;
  primaryRole?: AccessType;
  accountState?: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  accountVersion?: number;
  accountReason?: string;
  accountChangedAt?: string;
  deletedAt?: string;
  communityRole?: 'REPRESENTATIVE' | 'COLLABORATOR';
  permissions?: CommunityPermission[];
  membershipId?: string;
  ngoRole?: 'RESPONSIBLE' | 'MEMBER';
  ngoPermissions?: NgoPermission[];
  ngoMembershipId?: string;
  brigadeRole?: 'RESPONSIBLE' | 'MEMBER';
  brigadePermissions?: BrigadePermission[];
  brigadeMembershipId?: string;
}
export interface NgoMembership {
  id: string;
  userId: string;
  ngoId: string;
  role: 'RESPONSIBLE' | 'MEMBER';
  permissions: NgoPermission[];
  active: boolean;
  version: number;
  ngoName?: string;
  person?: User;
}
export interface NgoAdmission {
  id: string;
  applicantId: string;
  applicant: User;
  state: 'PENDING' | 'INVITED' | 'APPROVED' | 'REJECTED';
  profile?: Pick<NGO, 'name' | 'zone' | 'contact' | 'administrativeArea'>;
  createdAt: string;
  reason?: string;
  ngoId?: string;
}
export interface NgoInvitation {
  id: string;
  kind: 'NGO' | 'NGO_MEMBER';
  email?: string;
  username?: string;
  accessType?: AccessType;
  targetUserId?: string | null;
  permissions: NgoPermission[];
  shareToken?: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
}
export interface Membership {
  id: string;
  userId: string;
  communeId: string;
  role: 'REPRESENTATIVE' | 'COLLABORATOR';
  permissions: CommunityPermission[];
  active: boolean;
  version: number;
  communeName?: string;
  person?: User;
}
export interface CommunityCenter {
  id: string;
  communeId: string;
  name: string;
  function: string;
  administrativeArea?: AdministrativeArea;
  position: Point;
  geography: GeographicReference;
  active: boolean;
  version: number;
}
export interface Admission {
  id: string;
  applicantId: string;
  applicant: User;
  state: 'PENDING' | 'INVITED' | 'APPROVED' | 'REJECTED';
  profile?: Commune;
  createdAt: string;
  reason?: string;
  communeId?: string;
}
export interface Invitation {
  id: string;
  kind: 'COMMUNITY' | 'MEMBER' | 'REPRESENTATIVE';
  email?: string;
  username?: string;
  accessType?: AccessType;
  targetUserId?: string | null;
  permissions: CommunityPermission[];
  shareToken?: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
}
export interface Destination {
  administrativeArea?: AdministrativeArea;
  kind: 'CENTER' | 'COMMUNITY';
  name: string;
  position: Point;
  reference: string;
  source: string;
  centerId?: string;
  confirmedBy?: string;
}
export interface Product {
  id: string;
  name: string;
  unit: string;
  category: string;
  expires: boolean;
}
export interface GeographicReference {
  position: Point;
  reference: string;
  source: string;
  address?: string;
  coordinateKind?: string;
  documentedAt?: string;
  documentedUse?: string;
  operationalSource?: string;
  note?: string;
  currentStatus?: string;
}
export interface CollectionSite extends GeographicReference {
  id: string;
  name: string;
  csvId: string | null;
  simulatedAssociation: true;
}
export interface RiskAssessment {
  level: string;
  score?: number;
  hazard?: number;
  vulnerability?: number;
  reasons: string[];
  simulated: boolean;
}
export interface PriorityAssessment {
  level: string;
  reasons: string[];
  simulated: boolean;
  hasRequests: boolean;
  factors: {
    population: number | null;
    displacedPeople: number | null;
    vulnerablePeople: number | null;
    access: string;
  };
}
export interface AssessmentMethod {
  riskSource: string;
  prioritySource: string;
  riskRule: string;
  priorityRule: string;
  limitation: string;
}
export interface MapConfig {
  routingEnabled?: boolean;
  bounds?: [number, number, number, number];
  tileUrl: string;
  attribution: string;
}
export interface Boundary {
  communeId: string;
  name: string;
  source: string;
  kind: 'district';
  affectedPerimeterVerified: false;
}
export interface Locality {
  id: string;
  name: string;
  district: string;
  province: string;
  position: Point | null;
  source: string;
  status: 'VERIFICADA_INEI_2017' | 'REFERENCIA_CSV';
  ineiCode: string | null;
  csvReference: { position: Point; source: string; date: string; confidence: string };
  googleReview?: {
    queryUrl: string;
    observedName: string | null;
    note: string;
    ambiguousIdentity: boolean;
  };
  note: string;
  boundary: null;
  operational: false;
}
export interface ReferenceFacility {
  id: string;
  name: string;
  kind: string;
  district: string;
  province: string;
  position: Point;
  source: string;
  date: string;
  status: string;
  note: string;
  operational: false;
}
export interface LogisticReference {
  id: string;
  name: string;
  kind: string;
  district: string;
  province: string;
  position: null;
  referenceId: string | null;
  operator: string;
  date: string;
  status: string;
  source: string;
  note: string;
  operational: false;
}
export interface FloodMetadata {
  source: string;
  publisher: string;
  year: number;
  capturedAt: string;
  featureCount: number;
  extent: [number, number, number, number];
  metricsMethod: string;
  limitation: string;
  visibleCount?: number;
  needsZoom?: boolean;
  overview?: { url: string; width: number; height: number; projection: string; note: string };
}
export interface TerritoryCatalog {
  capturedAt: string;
  definition: string;
  localities: Locality[];
  facilities: ReferenceFacility[];
  logistics: LogisticReference[];
  collectionSites: CollectionSite[];
  quality: {
    localityCount: number;
    officialMatches: number;
    unmappedLocalities: number;
    facilities: number;
    unlocatedLogistics: number;
    unlocatedShelters: number;
  };
  flood: FloodMetadata;
}
export interface AdministrativeArea {
  countryCode: string;
  departmentCode: string;
  provinceCode: string;
  districtCode: string;
  catalogVersion: string;
  departmentName?: string;
  provinceName?: string;
  districtName?: string;
  referenceEdition?: string;
  bounds?: [number, number, number, number];
  pointWithinReference?: boolean;
}
export interface Commune {
  id: string;
  name: string;
  zone: string;
  locality?: string;
  administrativeArea?: AdministrativeArea;
  position: Point;
  risk: string;
  priority: string;
  population: number | null;
  active?: boolean;
  version?: number;
  representativeId?: string;
  geography?: GeographicReference;
  boundary?: Boundary | null;
  riskAssessment?: RiskAssessment;
  priorityAssessment?: PriorityAssessment;
}
export interface NGO {
  id: string;
  name: string;
  short: string;
  zone?: string;
  administrativeArea?: AdministrativeArea;
  contact?: string;
  active?: boolean;
  version?: number;
  responsibleId?: string;
  geography?: GeographicReference;
}
export interface Warehouse {
  id: string;
  ngoId: string;
  name: string;
  position: Point | null;
  geography?: GeographicReference;
  simulated?: boolean;
  active?: boolean;
  version?: number;
}
export type ScopeLevel = 'COUNTRY' | 'DEPARTMENT' | 'PROVINCE' | 'DISTRICT';
export interface EmergencyScope {
  level: ScopeLevel;
  countryCode: string;
  departmentCode?: string;
  provinceCode?: string;
  districtCode?: string;
  catalogVersion?: string;
  label?: string;
  departmentName?: string;
  provinceName?: string;
  districtName?: string;
  bounds?: [number, number, number, number];
}
export interface EmergencyHistory {
  id: string;
  at: string;
  actor: { id: string; name: string; role: string };
  action: string;
  reason: string;
  previous?: unknown;
}
export interface CoordinationAccess {
  id: string;
  userId: string;
  active: boolean;
  scope: EmergencyScope;
  version: number;
  reason: string;
  changedAt: string;
  person?: Pick<User, 'id' | 'name' | 'active'>;
  history: EmergencyHistory[];
  openEmergencyIds?: string[];
}
export interface Emergency {
  progress?: {
    selectedCommunityId?: string;
    communities: (Pick<Commune, 'id' | 'name' | 'position'> & { summary: SimulationSummary })[];
    operations: {
      id: string;
      code: string;
      communeId: string;
      state: string;
      unassigned: boolean;
      preparing: number;
      pickup: number;
      transit: number;
      receiptPending: number;
      incidents: number;
      pendingOperations: number;
    }[];
  };
  simulation?: boolean;
  canManageSimulation?: boolean;
  id: string;
  name: string;
  state: string;
  startAt: string;
  closedAt?: string;
  description: string;
  registrationVersion?: number;
  districts?: EmergencyScope[];
  version?: number;
  hazardType?: string;
  informationStatus?: string;
  registeredAt?: string;
  registeredBy?: { id: string; name: string };
  updatedAt?: string;
  scope?: EmergencyScope;
  location?: { reference: string; position: Point | null };
  source?: { reference: string; observedAt: string | null };
  communityIds?: string[];
  coordinator?: { userId: string; name: string; assignedAt: string; assignedBy: string };
  canCoordinate?: boolean;
  history?: EmergencyHistory[];
  summary?: {
    requests: number;
    reservations: number;
    pendingDispatches: number;
    unsatisfiedRequests: number;
    reportId: string | null;
  };
}
export interface Line {
  effectiveQuantity?: number;
  released?: number;
  directQuantity?: number;
  productId: string;
  quantity: number;
}
export interface Balance extends Line {
  requested: number;
  approved: number;
  withdrawn: number;
  received: number;
  approvedNotReceived: number;
  unassigned: number;
  unsatisfied: number;
}
export interface Request {
  version?: number;
  revisions?: { version: number; reason: string }[];
  id: string;
  code: string;
  communeId: string;
  emergencyId: string | null;
  submittedBy?: { id: string; name: string };
  destination?: Destination;
  population: number | null;
  situation: string;
  justification: string;
  priority: string;
  priorityAtCreation?: string;
  priorityAssessment?: PriorityAssessment;
  prioritySimulated: boolean;
  createdAt: string;
  lines: Line[];
  balance: Balance[];
  state: string;
}
export interface Proposal {
  expiresAt?: string;
  recoverable?: boolean;
  reconsideredAt?: string;
  id: string;
  code: string;
  ngoId: string;
  requestId: string;
  warehouseId: string;
  lines: Line[];
  state: string;
  reason: string;
  decisionReason?: string;
  createdAt: string;
  decidedAt?: string;
  inventoryRevision: number;
  requestVersion: number;
  assignmentId?: string;
}
export interface Assignment {
  version?: number;
  preparedAt?: string;
  preparedBy?: string;
  preparationVersion?: number;
  issues?: { lotId: string; quantity: number }[];
  id: string;
  code: string;
  proposalId: string;
  requestId: string;
  ngoId: string;
  warehouseId: string;
  state: string;
  createdAt: string;
  lines: Line[];
  dispatchId?: string;
}
export interface RoadPath {
  available: boolean;
  points: Point[];
  nodeIds: string[];
  source: string;
  distance?: number;
  duration?: number;
  reason?: string;
  origin?: Point;
  destination?: Point;
  steps?: { name: string; distance: number; duration: number; type: string; modifier: string }[];
  edgeIds?: string[];
  capturedAt?: string;
  kind?: 'normal' | 'alternative';
  roadNames?: string[];
}
export interface RoadClosure {
  id: string;
  name: string;
  points: Point[];
  reason: string;
  evidence: 'SIMULADO' | 'DOCUMENTADO';
  source: string | null;
  eventDate: string | null;
  note: string;
}
export interface RouteScenario {
  normal: RoadPath | null;
  alternative: RoadPath | null;
  affected: boolean;
  closures: RoadClosure[];
  simulated: boolean;
  limitation: string;
}
export interface Route extends RoadPath {
  scenario?: RouteScenario;
  resource?: string;
}
export interface GeographicScenario {
  id: string;
  label: string;
  origin: GeographicReference;
  destinationId: string;
  route: Route;
}
export interface Dispatch {
  version?: number;
  preparationPending?: boolean;
  acceptedAt?: string;
  acceptedBy?: string;
  routeVerificationRequired?: boolean;
  routeVerificationExpiresAt?: string;
  destination?: Destination;
  originAtWithdrawal?: GeographicReference & { name: string };
  withdrawal?: { at: string; reason: string; location: string; partial: boolean; lines: Line[] };
  routeVerification?: { available: boolean; at: string; source: string; location?: string };
  routeVerificationAtWithdrawal?: { available: boolean; at: string; source: string } | null;
  authorizedLines?: Line[];
  custody?: { holder: string | null; location: string | null; lines: Line[] };
  pendingHandoff?: { brigadeId: string };
  pendingReturn?: { lines: Line[] };
  incidents?: { id: string; kind: string; reason: string; location: string; at?: string }[];
  returns?: { lines: Line[] }[];
  losses?: { lines: Line[] }[];
  id: string;
  code: string;
  assignmentId: string;
  requestId: string;
  communeId: string;
  ngoId: string;
  warehouseId: string;
  brigadeId: string;
  state: string;
  createdAt: string;
  lines: Line[];
  withdrawnAt?: string;
  arrivedAt?: string;
  routeAtWithdrawal?: Route;
  route?: Route;
  routeOrigin?: GeographicReference;
}
export interface ReceiptLine {
  excludedBeforeReceipt?: number;
  replacement?: { damaged: number; wrong: number; missing: number };
  productId: string;
  conforming: number;
  damaged: number;
  missing: number;
  wrong: number;
  reason: string;
}
export interface Evidence {
  name: string;
  data: string;
}
export interface Receipt {
  final?: boolean;
  version?: number;
  events?: { id: string; at: string }[];
  id: string;
  dispatchId: string;
  requestId: string;
  communeId: string;
  state: string;
  confirmedAt: string;
  confirmedBy: string;
  observation: string;
  lines: ReceiptLine[];
  evidence?: Evidence;
  evidenceName?: string;
  evidenceUrl?: string;
}
export interface Lot {
  id: string;
  ngoId: string;
  productId: string;
  warehouseId: string;
  batch: string;
  expiry: string | null;
  condition: string;
  physical: number;
  reserved: number;
  version?: number;
  createdAt: string;
}
export interface Stock {
  unusableReserved?: number;
  unusablePhysical?: number;
  productId: string;
  physical: number;
  reserved: number;
  available: number;
  cap: number | null;
}
export interface Audit {
  id: string;
  at: string;
  userId: string;
  actor: string;
  role: string;
  type: string;
  objectId: string;
  detail:
    | {
        productId?: string;
        quantity?: number;
        before?: number;
        after?: number;
        reason?: string;
        lines?: (Line & Partial<ReceiptLine>)[];
      }
    | string;
}
export interface Graph {
  nodes: { id: string; name?: string; position: Point }[];
  edges: {
    id: string;
    from: string;
    to: string;
    blocked: boolean;
    points?: Point[];
    directed?: boolean;
  }[];
  source?: string;
  capturedAt?: string;
}
export interface Report {
  summaryOnly?: boolean;
  requestsCount?: number;
  receiptsCount?: number;
  catalogs?: Pick<Data, 'products' | 'communes' | 'ngos' | 'brigades'>;
  id: string;
  code: string;
  emergency: Emergency;
  publishedAt: string;
  requests: Request[];
  dispatches: Dispatch[];
  receipts: Receipt[];
  proposals: Proposal[];
  assignments: Assignment[];
  audit: Audit[];
}
export interface PreparedPickup {
  id: string;
  requestId: string;
  communeId: string;
  ngoId: string;
  warehouseId: string;
  destination?: Destination;
  version: number;
  preparedAt: string | null;
  interrupted?: boolean;
  usable: boolean;
  lines: Line[];
}
export interface Data {
  availablePickups?: PreparedPickup[];
  trainingWorkspace?: boolean;
  emergencyAccessVersion?: number;
  emergencyContext?: string;
  hazardTypes?: Record<string, string>;
  coordinationAccesses?: CoordinationAccess[];
  coordinatorCandidates?: { userId: string; name: string; scope: EmergencyScope }[];
  responderAccessVersion?: number;
  brigadeMemberships?: BrigadeMembership[];
  brigadeTeam?: BrigadeMembership[];
  brigadeAdmissions?: BrigadeAdmission[];
  responderInvitations?: ResponderInvitation[];
  supervisionAccesses?: SupervisionAccess[];
  eligibleBrigadeIds?: string[];
  operationId?: string;
  identityAccessVersion?: number;
  administrativeAccessVersion?: number;
  loginAccesses?: LoginAccess[];
  accounts?: (User & { accesses: LoginAccess[] })[];
  adminInvitations?: AdminOperatorInvitation[];
  ngoAccessVersion?: number;
  ngoMemberships?: NgoMembership[];
  ngoAdmissions?: NgoAdmission[];
  ngoInvitations?: NgoInvitation[];
  ngoTeam?: NgoMembership[];
  centerFunctions?: string[];
  communityAccessVersion?: number;
  memberships?: Membership[];
  team?: Membership[];
  admissions?: Admission[];
  invitations?: Invitation[];
  centers?: CommunityCenter[];
  workspace: Workspace;
  user: User;
  map: MapConfig;
  demoMode: boolean;
  presentationYear?: number;
  presentationNow?: string;
  simulatedOperations: boolean;
  assessmentMethod: AssessmentMethod;
  geographicScenarios: GeographicScenario[];
  products: Product[];
  emergencies: Emergency[];
  activeEmergencyId: string | null;
  communes: Commune[];
  ngos: NGO[];
  brigades: Brigade[];
  warehouses: Warehouse[];
  requests: Request[];
  proposals: Proposal[];
  assignments: Assignment[];
  dispatches: Dispatch[];
  receipts: Receipt[];
  lots: Lot[];
  stock: Stock[];
  warehouseStock: (Stock & { warehouseId: string })[];
  movements: Audit[];
  reports: Report[];
  graph: Graph | null;
}
export interface CommandResult {
  invitationToken?: string;
  id?: string;
  message: string;
}
export interface PageProps {
  refreshError?: unknown;
  refreshing?: boolean;
  data: Data;
  command: (
    type: string,
    payload: unknown,
    options?: { draftKeys?: string[]; emergencyContext?: string; feedback?: 'local' },
  ) => Promise<CommandResult>;
  busy: boolean;
}

export interface PageInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface Workspace {
  requestWarnings?: (Pick<Request, 'id' | 'code' | 'communeId' | 'emergencyId' | 'createdAt'> & {
    balance: Pick<Balance, 'productId' | 'unsatisfied'>[];
  })[];
  receiptGroups?: { pending: number; expected: number; completed: number };
  receiptSection?: 'pending' | 'expected' | 'completed';
  tasks?: { requests: string[]; proposals: string[]; assignments: string[]; dispatches: string[] };
  emergencyContext?: string;
  lotOptions: Pick<
    Lot,
    'id' | 'batch' | 'warehouseId' | 'expiry' | 'physical' | 'reserved' | 'version'
  >[];
  screen: string;
  revision: string;
  generatedAt: string;
  totals: Record<string, number>;
  territories: {
    communeId: string;
    requests: number;
    fulfilled: number;
    unassigned: number;
    incidents?: number;
    totals: Balance[];
  }[];
  pagination: Record<string, PageInfo>;
  summary: {
    preparedPickups?: number;
    availablePickups?: number;
    recoverableProposals?: number;
    requests: number;
    fulfilled: number;
    unassigned: number;
    pendingProposals: number;
    pendingAuthorization: number;
    pendingReceipts: number;
    receipts: number;
    pendingWithdrawal: number;
    inTransit: number;
    interrupted: number;
    incidents: number;
    affectedReservations: number;
    highRisk: number;
    communities: number;
    arrived: number;
    lots: number;
    totals: (Balance & { authorized: number; inTransit: number; arrived: number })[];
  };
}
