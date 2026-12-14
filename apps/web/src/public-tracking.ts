import { useEffect, useState } from 'react';
import type { PaginationInfo } from './PublicPagination';

export interface PublicCase {
  code: string;
  communityName?: string | null;
  communeName: string;
  zone: string;
  state: string;
  stageLabel: string;
  stageBucket?: string;
  provinceName?: string | null;
  departmentName?: string | null;
  createdAt?: string | null;
  receiptConfirmedAt?: string | null;
  updatedAt: string | null;
  itemsSummary: string;
}

export interface Directory {
  items: PublicCase[];
  pagination: PaginationInfo;
}

export interface Product {
  productId: string;
  name: string;
  unit: string;
  requested: number;
  committed: number;
  withdrawn: number;
  confirmed: number;
  differences: number;
}

export interface Shipment {
  code: string;
  state: string;
  stateLabel: string;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  arrivedAt: string | null;
  confirmedAt: string | null;
  receiptState: string | null;
  lines: { productId: string; name: string; unit: string; quantity: number }[];
}

export interface TrackingStep {
  key: string;
  title?: string;
  detail?: string;
  at: string | null;
  status: 'done' | 'current' | 'pending' | 'alert';
}

export interface Tracking extends Omit<PublicCase, 'itemsSummary'> {
  queriedCode: string;
  focusedDispatchCode: string | null;
  items: Product[];
  timeline?: { type: string; code: string | null; at: string | null }[];
  steps: TrackingStep[];
  dispatches: Shipment[];
}

export interface MovementItem {
  id: string;
  at: string | null;
  actionLabel: string;
  code: string | null;
  summary: string | null;
  hasDifference?: boolean;
}

export interface MovementPage {
  requestCode: string;
  dispatchCode: string | null;
  items: MovementItem[];
  pagination: PaginationInfo;
}

export const stages = {
  all: 'Todas',
  open: 'Abiertas',
  transit: 'En curso',
  delivered: 'Con recepción',
};

// Accept both public short codes and the longer ALV codes still in circulation.
export const validCode = (value: string) =>
  /^(?:ALV-[A-F0-9]{32}|(?:ALV|ENV)-[A-HJ-NP-Z2-9]{6})$/.test(value);

export function directoryFilters(search: string) {
  const params = new URLSearchParams(search);
  const stage = params.get('stage') ?? '';
  const size = Number(params.get('pageSize'));
  return {
    stage: Object.hasOwn(stages, stage) ? stage : 'all',
    q: (params.get('q') ?? '').trim().slice(0, 60),
    page: Math.max(1, parseInt(params.get('page') || '1', 10) || 1),
    pageSize: [12, 24, 48].includes(size) ? size : 12,
  };
}

export function suffix({ stage, q, page, pageSize }: ReturnType<typeof directoryFilters>) {
  const params = new URLSearchParams();
  if (stage !== 'all') params.set('stage', stage);
  if (q) params.set('q', q);
  if (page > 1) params.set('page', String(page));
  if (pageSize !== 12) params.set('pageSize', String(pageSize));
  return params.size ? '?' + params : '';
}

const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
const stamp = (v: string | null) => v === null || (text(v) && Number.isFinite(Date.parse(v)));
const validPaging = (paging?: PaginationInfo) =>
  Boolean(
    paging &&
    [paging.total, paging.totalPages, paging.from, paging.to, paging.page, paging.pageSize].every(
      count,
    ) &&
    paging.page > 0 &&
    paging.pageSize > 0 &&
    paging.totalPages > 0,
  );
const hasCase = (value: Omit<PublicCase, 'itemsSummary'>) =>
  value &&
  validCode(value.code) &&
  text(value.communeName) &&
  text(value.zone) &&
  text(value.state) &&
  text(value.stageLabel) &&
  stamp(value.updatedAt);

export function validDirectory(value: Directory) {
  return (
    validPaging(value?.pagination) &&
    Array.isArray(value.items) &&
    value.items.every(
      (item) =>
        hasCase(item) &&
        typeof item.itemsSummary === 'string' &&
        (item.communityName == null || text(item.communityName)) &&
        (item.createdAt === undefined || stamp(item.createdAt)) &&
        (item.provinceName == null || text(item.provinceName)) &&
        (item.departmentName == null || text(item.departmentName)) &&
        (item.receiptConfirmedAt === undefined || stamp(item.receiptConfirmedAt)),
    )
  );
}

const steps = ['requested', 'committed', 'prepared', 'transit', 'confirmed'];

export function validTracking(data: Tracking, endpoint: string) {
  return (
    hasCase(data) &&
    validCode(data.queriedCode) &&
    endpoint.endsWith('/' + data.queriedCode) &&
    Array.isArray(data.steps) &&
    data.steps.length === 5 &&
    data.steps.every(
      (step, index) =>
        step &&
        step.key === steps[index] &&
        stamp(step.at) &&
        ['done', 'current', 'pending', 'alert'].includes(step.status),
    ) &&
    Array.isArray(data.items) &&
    data.items.length > 0 &&
    data.items.every(
      (item) =>
        item &&
        text(item.productId) &&
        text(item.name) &&
        text(item.unit) &&
        [item.requested, item.committed, item.withdrawn, item.confirmed, item.differences].every(
          count,
        ),
    ) &&
    Array.isArray(data.dispatches) &&
    data.dispatches.every(
      (d) =>
        d &&
        validCode(d.code) &&
        text(d.stateLabel) &&
        text(d.state) &&
        [d.acceptedAt, d.withdrawnAt, d.arrivedAt, d.confirmedAt].every(stamp) &&
        Array.isArray(d.lines) &&
        d.lines.every(
          (line) =>
            line &&
            text(line.productId) &&
            text(line.name) &&
            text(line.unit) &&
            count(line.quantity),
        ),
    ) &&
    (data.queriedCode.startsWith('ENV-')
      ? data.focusedDispatchCode === data.queriedCode &&
        data.dispatches.some((d) => d.code === data.queriedCode)
      : data.code.startsWith('ALV-') && data.focusedDispatchCode === null)
  );
}

export function validMovements(value: MovementPage) {
  return (
    Boolean(value) &&
    validCode(value.requestCode) &&
    (value.dispatchCode === null || validCode(value.dispatchCode)) &&
    validPaging(value.pagination) &&
    Array.isArray(value.items) &&
    value.items.every(
      (row) =>
        row &&
        text(row.id) &&
        text(row.actionLabel) &&
        stamp(row.at) &&
        (row.code === null || text(row.code)) &&
        (row.summary === null || typeof row.summary === 'string'),
    )
  );
}

type Issue = 'invalid' | 'missing' | 'offline' | 'unavailable' | 'busy';
interface Snapshot<T> {
  data?: T;
  checked?: string;
  issue?: Issue;
  pending: boolean;
}

// The view is keyed by its public URL. Never retain one case under another code.
export function usePublicQuery<T>(
  url: string | null,
  validate: (data: T, endpoint: string) => boolean,
  interval = 0,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(
    url ? { pending: true } : { pending: false, issue: 'invalid' },
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const endpoint = url;
    let active: AbortController | undefined;
    let scheduled: number | undefined;
    let delay = interval;
    function schedule(ms: number) {
      clearTimeout(scheduled);
      if (ms > 0 && document.visibilityState === 'visible' && navigator.onLine) {
        scheduled = window.setTimeout(refresh, ms);
      }
    }
    const fail = (issue: Issue) => {
      setSnapshot((previous) => ({
        ...(issue === 'invalid' || issue === 'missing' ? {} : previous),
        pending: false,
        issue,
      }));
      if (issue === 'busy' || issue === 'unavailable') {
        schedule(delay);
        delay = Math.min(300_000, 2 * delay);
      }
    };
    const offline = () => {
      clearTimeout(scheduled);
      active?.abort();
      active = undefined;
      fail('offline');
    };
    async function refresh() {
      if (active || document.visibilityState !== 'visible') return;
      if (!navigator.onLine) return offline();
      const controller = new AbortController();
      active = controller;
      setSnapshot((previous) => ({ ...previous, pending: true }));
      const timer = window.setTimeout(() => {
        if (!controller.signal.aborted) {
          controller.abort();
          active = undefined;
          fail('unavailable');
        }
      }, 15000);
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-cache' });
        if (controller.signal.aborted) return;
        if (response.status === 429) return fail('busy');
        if (response.status === 404 && endpoint.includes('/track/')) return fail('missing');
        if (!response.ok) return fail('unavailable');
        const data: T = await response.json();
        if (controller.signal.aborted) return;
        if (!validate(data, endpoint)) return fail('unavailable');
        setSnapshot({ data, checked: new Date().toISOString(), pending: false });
        delay = interval;
        schedule(interval);
      } catch {
        if (!controller.signal.aborted) fail(navigator.onLine ? 'unavailable' : 'offline');
      } finally {
        clearTimeout(timer);
        if (active === controller) active = undefined;
      }
    }
    // Visibility and reconnection often fire together. Resume with a single request.
    const resume = () => schedule(250);
    void refresh();
    window.addEventListener('offline', offline);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(scheduled);
      active?.abort();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [url, attempt, validate, interval]);
  return { ...snapshot, retry: () => setAttempt((v) => v + 1) };
}
