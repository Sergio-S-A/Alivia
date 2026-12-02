import { ImportError, archiveData } from './source.mjs';
import { addDirectory } from './directory.mjs';
import { addLogistics } from './logistics.mjs';

// Foreign keys are checked in this order. A catalog is present after schema migrations.
const tables = [
  'identity.users',
  'identity.credentials',
  'identity.login_aliases',
  'org.organizations',
  'org.memberships',
  'org.admissions',
  'org.places',
  'logistics.products',
  'logistics.requests',
  'logistics.request_lines',
  'logistics.request_revisions',
  'logistics.request_revision_lines',
  'logistics.lots',
  'logistics.caps',
  'logistics.assignments',
  'logistics.assignment_lines',
  'logistics.allocations',
  'logistics.dispatches',
  'logistics.dispatch_lines',
  'logistics.handoffs',
  'logistics.returns',
  'logistics.return_lines',
  'logistics.receipts',
  'logistics.receipt_lines',
  'logistics.replacements',
  'logistics.replacement_allocations',
  'logistics.evidence_files',
  'audit.events',
  'migration.sqlite_archive',
];

export function planImport(snapshot) {
  const rows = new Map(tables.map((table) => [table, []]));
  const archiveCounts = {};
  const evidence = [];
  const balances = [];
  const custody = [];
  const add = (table, row) => rows.get(table).push(row);
  const archive = (collection, legacy_id, data) => {
    add('migration.sqlite_archive', { collection, legacy_id, data: archiveData(data) });
    archiveCounts[collection] = (archiveCounts[collection] ?? 0) + 1;
  };
  const directory = addDirectory(snapshot, { add, archive });
  addLogistics(snapshot, directory, { add, archive, evidence, balances, custody });
  const source = snapshot.state;
  for (const name of [
    'emergencies',
    'proposals',
    'reports',
    'supervisionAccesses',
    'coordinationAccesses',
  ]) {
    for (const row of source[name]) archive(name, row.id, row);
  }
  const counts = Object.fromEntries([...rows].map(([table, data]) => [table, data.length]));
  for (const [table, count] of [
    ['logistics.requests', source.requests.length],
    ['logistics.lots', source.lots.length],
    ['logistics.assignments', source.assignments.length],
    ['logistics.dispatches', source.dispatches.length],
    ['logistics.receipts', source.receipts.length],
    ['audit.events', source.audit.length],
  ]) {
    if (counts[table] !== count) throw new ImportError('Mapeo incompleto para ' + table + '.');
  }
  return {
    rows,
    evidence,
    balances,
    custody,
    installationId:
      typeof source.operationId === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(source.operationId)
        ? source.operationId
        : undefined,
    summary: {
      snapshotSha256: snapshot.sha256,
      counts,
      archiveCounts,
      evidenceBytes: evidence.reduce((total, file) => total + file.size_bytes, 0),
      inventory: source.lots.reduce(
        (total, lot) => ({
          physical: total.physical + lot.physical,
          reserved: total.reserved + lot.reserved,
          available: total.available + lot.physical - lot.reserved,
        }),
        { physical: 0, reserved: 0, available: 0 },
      ),
      requestLines: balances.length,
      quantities: balances.reduce(
        (total, line) => ({
          requested: total.requested + line.requested,
          committed: total.committed + line.committed,
          withdrawn: total.withdrawn + line.withdrawn,
          received: total.received + line.received,
          pending: total.pending + line.pending,
        }),
        { requested: 0, committed: 0, withdrawn: 0, received: 0, pending: 0 },
      ),
      custodyLines: custody.length,
    },
  };
}
