"use client";

/**
 * Pemeriksaan Kedaluwarsa MCU — endpoint backend Domain 4:
 *   POST /api/v1/mcu/cron/check-expirations   (DOCTOR_OH, SYSTEM_ADMIN, HR_ADMIN)
 *
 * Backend menjalankan pemeriksaan berkala H-30/H-14/H-7/overdue. Tombol ini
 * memicu pemeriksaan yang sama secara manual.
 *
 * Catatan kontrak: role yang diizinkan backend (dokter OH, admin sistem, HR)
 * tidak punya satu permission frontend yang persis mencakup ketiganya, sehingga
 * panel memakai permission `escalation.run` (manage-hse) sebagai gerbang UI dan
 * tetap bergantung pada otorisasi backend sebagai kebenaran terakhir — role
 * tanpa izin melihat tombol non-aktif beserta alasannya, bukan aksi yang pasti
 * ditolak 403.
 */

import { useState } from "react";
import { Card, CardContent } from "@/shared/components/design-system/card";
import { Button } from "@/shared/components/design-system/button";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { mcuService, type McuExpiryCheckReport } from "@/lib/services/mcu.service";
import { useDemoMode } from "@/lib/demo-role";

/** Peran yang diizinkan backend pada POST /mcu/cron/check-expirations. */
const EXPIRY_CHECK_ROLES = new Set(["dokter-oh", "hr", "admin"]);

export default function McuExpiryCheckPanel() {
  const { role } = useDemoMode();
  const canRunExpiryCheck = Boolean(role && EXPIRY_CHECK_ROLES.has(role));
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [report, setReport] = useState<McuExpiryCheckReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const disabledReason = "Hanya tersedia untuk Dokter OH, HR Admin, atau System Administrator.";

  const handleRun = async () => {
    setRunning(true);
    setMessage(null);
    setReport(null);
    setError(null);
    try {
      const res = await mcuService.triggerExpiryCheck();
      setReport(res);
      setMessage(
        res?.message ??
          "Pemeriksaan kedaluwarsa MCU selesai dijalankan."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menjalankan pemeriksaan kedaluwarsa.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card data-testid="expiry-check-panel">
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-foreground">Pemeriksaan Kedaluwarsa MCU</h2>
          <p className="text-xs text-muted-foreground">
            Menjalankan pemeriksaan manual untuk MCU yang mendekati atau sudah melewati masa
            berlaku (H-30, H-14, H-7, overdue). Backend yang menentukan notifikasi yang terkirim.
          </p>
        </div>
        {canRunExpiryCheck ? (
          <Button variant="outline" onClick={handleRun} disabled={running}>
            {running ? (
              <RefreshCw className="size-4 animate-spin" />
            ) : (
              <AlertTriangle className="size-4" />
            )}
            {running ? "Menjalankan..." : "Jalankan pemeriksaan"}
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" disabled title={disabledReason}>
              <RefreshCw className="size-4" />
              Jalankan pemeriksaan
            </Button>
            <span className="text-xs text-muted-foreground">{disabledReason}</span>
          </div>
        )}
      </CardContent>
      {message && <p className="px-4 pb-2 text-sm text-success-600">{message}</p>}
      {report && (
        <div className="grid grid-cols-2 gap-2 px-4 pb-4 text-xs sm:grid-cols-6">
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">H-30:</span>{" "}
            <strong>{report.h30Count ?? 0}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">H-14:</span>{" "}
            <strong>{report.h14Count ?? 0}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">H-7:</span>{" "}
            <strong>{report.h7Count ?? 0}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">H-0:</span>{" "}
            <strong>{report.h0Count ?? 0}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">Overdue:</span>{" "}
            <strong>{report.overdueCount ?? 0}</strong>
          </div>
          <div className="rounded-lg bg-muted p-2">
            <span className="text-muted-foreground">Notifikasi:</span>{" "}
            <strong>{report.notificationsDispatched ?? 0}</strong>
          </div>
        </div>
      )}
      {error && <p className="px-4 pb-3 text-sm text-danger-600">{error}</p>}
    </Card>
  );
}
