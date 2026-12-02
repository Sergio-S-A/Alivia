import DownloadButton from './DownloadButton';
import { Panel } from './ui';

export default function ReceiptExports({ dispatchId }: { dispatchId: string }) {
  const base = `/api/receipts/${encodeURIComponent(dispatchId)}`;
  return (
    <Panel title="Documentos de esta recepción">
      <div className="document-links" tabIndex={-1} aria-label="Documentos de esta recepción">
        <DownloadButton url={`${base}/manifest.xlsx`} format="xlsx">
          Manifiesto Excel
        </DownloadButton>
        <DownloadButton url={`${base}/acta.pdf`} format="pdf">
          Acta de entrega PDF
        </DownloadButton>
      </div>
    </Panel>
  );
}
