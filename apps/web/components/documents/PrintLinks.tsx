import { Download, Printer } from 'lucide-react';

/** Print and PDF buttons for a document; both open the chrome-free print page. */
export default function PrintLinks({ slug, type, id, className = 'tx-btn ghost' }: { slug: string; type: 'invoice' | 'quote' | 'purchaseOrder'; id: string; className?: string }) {
  const href = `/print/${slug}/${type}/${id}`;
  return (
    <>
      <a className={className} href={href} target="_blank" rel="noopener"><Printer size={14} /> Print</a>
      <a className={className} href={`${href}?auto=1`} target="_blank" rel="noopener" title="Opens the print dialog; choose “Save as PDF”"><Download size={14} /> PDF</a>
    </>
  );
}
