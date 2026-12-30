export const PUBLIC_EXPORT_LIMIT: number;
export const PUBLIC_PDF_MOVEMENTS_LIMIT: number;
export const PUBLIC_PDF_TRACK_LOG_LIMIT: number;

export interface PublicMovementsExportFilters {
  category?: string;
  department?: string;
  departmentName?: string;
  q?: string;
  sort?: 'recent' | 'oldest' | string;
  from?: string;
  to?: string;
}

export interface PublicLedgerRow {
  id: string;
  at: string | null;
  category: string;
  categoryLabel: string;
  type: string;
  actionLabel: string;
  code: string | null;
  trackCode: string | null;
  communityName?: string | null;
  communeName?: string | null;
  provinceName?: string | null;
  departmentName?: string | null;
  productName?: string | null;
  productUnit?: string | null;
  quantity?: number;
  expectedQuantity?: number | null;
  observations?: number;
  releasedQuantity?: number;
  summary: string;
  units: number;
  hasDifference?: boolean;
}

export interface PublicTrackingExportData {
  code: string;
  focusedDispatchCode: string | null;
  communityName: string | null;
  communeName: string;
  provinceName: string | null;
  departmentName: string | null;
  zone: string;
  stageLabel: string;
  progressPercent: number;
  createdAt: string | null;
  updatedAt: string | null;
  unitsRequested: number;
  unitsDelivered: number;
  items: Array<{
    productId: string;
    name: string;
    unit: string;
    requested: number;
    committed: number;
    withdrawn: number;
    confirmed: number;
    differences: number;
  }>;
  commitments?: Array<{
    id: string;
    state: string;
    committedAt: string | null;
    preparedAt: string | null;
    lines: Array<{ productId: string; name: string; unit: string; quantity: number }>;
  }>;
  dispatches: Array<{
    code: string;
    state: string;
    stateLabel: string;
    committedAt?: string | null;
    preparedAt?: string | null;
    acceptedAt: string | null;
    withdrawnAt: string | null;
    arrivedAt: string | null;
    confirmedAt: string | null;
    receiptState: string | null;
    incidentKind?: string | null;
    lines: Array<{
      productId: string;
      name: string;
      unit: string;
      quantity: number;
      confirmed?: number;
      differences?: number;
    }>;
  }>;
}

export function safeCell(value: unknown): unknown;

export function formatLimaDateTime(
  value: Date | string | null | undefined,
  emptyFallback?: string,
): string;

export function formatLimaYmd(date?: Date): string;

export function formatLimaIsoStamp(value: Date | string | null | undefined): string;

export function toExcelLimaDate(value: Date | string | null | undefined): Date | '';

export function formatPlaceText(raw: string | null | undefined): string;

export function codeKindLabel(code: string | null | undefined): string;

export function isReceiptLedgerEvent(type: string | null | undefined): boolean;

export function formatLedgerActionSummary(row: Partial<PublicLedgerRow>): string;

export function publicTrackExportFilename(
  code: string,
  format: 'pdf' | 'xlsx',
  exportedAt?: Date,
): string;

export function publicMovementsExportFilename(
  filters: PublicMovementsExportFilters | undefined,
  format: 'pdf' | 'xlsx' | 'csv',
  exportedAt?: Date,
): string;

export function buildPublicTrackUrl(origin: string, code: string): string;

export function buildPublicMovementsUrl(
  origin: string,
  filters?: PublicMovementsExportFilters,
): string;

export function buildPublicTrackPdf(
  tracking: PublicTrackingExportData,
  movements: { items: PublicLedgerRow[]; total: number },
  options: { origin: string; sort?: 'oldest' | 'recent'; exportedAt?: Date },
): Promise<Buffer>;

export function buildPublicTrackExcel(
  tracking: PublicTrackingExportData,
  movements: { items: PublicLedgerRow[]; total: number },
  options: { origin: string; sort?: 'oldest' | 'recent'; exportedAt?: Date },
): Promise<Buffer>;

export function buildPublicMovementsExcel(
  rows: PublicLedgerRow[],
  options: { origin: string; filters?: PublicMovementsExportFilters; exportedAt?: Date },
): Promise<Buffer>;

export function buildPublicMovementsPdf(
  rows: PublicLedgerRow[],
  options: { origin: string; filters?: PublicMovementsExportFilters; exportedAt?: Date },
): Promise<Buffer>;
