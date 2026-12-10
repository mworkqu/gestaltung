"use client";

// "Download PDF": the browser's own print dialog (Save as PDF), with the quote
// page's print stylesheet keeping only the quote sheet on A4. No PDF library.

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="g-btn-secondary" data-testid="quote-print">
      {label}
    </button>
  );
}
