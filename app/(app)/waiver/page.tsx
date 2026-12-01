"use client";

import VisitorWaiverPanel from "./visitor-waiver-panel";

/**
 * Halaman Dispensasi / Visitor Waiver — sumber tunggal berbasis
 * `/api/v1/mcu/visitor-waivers` (menggantikan endpoint `/waivers/*` lama yang 404).
 */
export default function WaiverPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Dispensasi &amp; Visitor Waiver</h1>
        <p className="text-sm text-muted-foreground">
          Pengelolaan surat pernyataan kesehatan &amp; dispensasi pengunjung (offshore / plant)
        </p>
      </div>
      <VisitorWaiverPanel />
    </div>
  );
}
