import type { ReactNode } from 'react';
import './purchasing.css';

// Purchasing pages render fragments; this wrapper gives them the same
// page container as the other modules (max width + space-6 gutters) so
// content never touches the shell edges at 1440 or 1024.
export default function PurchasingLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: 'var(--space-6)', minWidth: 0, boxSizing: 'border-box' }}>
      {children}
    </div>
  );
}
