"use client";

/**
 * Panel impor massal siklus MCU — endpoint backend nyata:
 *   POST /api/v1/mcu/cycles/bulk-import               (multipart .csv / .xlsx)
 *   GET  /api/v1/mcu/cycles/bulk-import/:jobId/status (status hasil job)
 */

import { useCan } from "@/components/can";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDate } from "@/lib/format";
import { syncMcu } from "@/lib/remote-sync";
import { mcuService, type BulkImportJobStatus } from "@/lib/services/mcu.service";
import { Download, FileUp, Loader2, RefreshCw } from "lucide-react";

const TERMINAL_STATUSES = new Set(["COMPLETED", "FAILED", "ERROR"]);
const POLL_TIMEOUT_MS = 120_000;
const POLL_INTERVAL_MS = 3000;

export default function McuBulkImportPanel() {
  const can = useCan();
  const canBulkImport =
    can("mcu.create") || can("mcu.review") || can("people.create") || can("users.manage");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<BulkImportJobStatus | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const downloadTemplate = () => {
    const csv = [
      "employeeNo,mcuType,examinationDate",
      "LNG-2026-001,ANNUAL_PERIODIC,2026-12-01",
      "LNG-2026-002,SPECIAL_HAZARD,2026-12-01",
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-bulk-import-mcu.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const startImport = useCallback(async () => {
    if (!selectedFile) {
      setError("Pilih berkas CSV (.csv) atau Excel (.xlsx) terlebih dahulu.");
      return;
    }
    setStarting(true);
    setError(null);
    setMessage(null);
    setJob(null);
    try {
      const res = await mcuService.startBulkImport(selectedFile);
      setJobId(res.jobId);
      setMessage(res.message ?? "Impor massal MCU diproses.");
      if (TERMINAL_STATUSES.has((res.status ?? "").toUpperCase())) {
        setJob(res);
        if ((res.processed ?? 0) > 0) {
          await syncMcu(1, 100).catch(() => undefined);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memproses impor massal.");
    } finally {
      setStarting(false);
    }
  }, [selectedFile]);

  // Poll bila job belum terminal
  useEffect(() => {
    if (!jobId) return;
    if (job && TERMINAL_STATUSES.has((job.status ?? "").toUpperCase())) return;
    let cancelled = false;
    const startedAt = Date.now();

    const poll = async () => {
      try {
        const status = await mcuService.getBulkImportStatus(jobId);
        if (cancelled) return;
        setJob(status);
        if (TERMINAL_STATUSES.has((status.status ?? "").toUpperCase())) {
          if ((status.processed ?? 0) > 0) {
            await syncMcu(1, 100).catch(() => undefined);
          }
          return;
        }
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Gagal membaca status impor.");
        return;
      }
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        if (!cancelled) setError("Waktu tunggu status impor habis. Coba lagi nanti.");
        return;
      }
      timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
    };

    let timer = setTimeout(() => void poll(), 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId, job]);

  const isRunning =
    job !== null && !TERMINAL_STATUSES.has((job.status ?? "").toUpperCase());

  return (
    <Card className="p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-foreground">Impor Massal MCU</h2>
          <p className="text-xs text-muted-foreground">
            Unggah berkas CSV (.csv) atau Excel (.xlsx) berisi kolom{" "}
            <code className="font-mono">employeeNo,mcuType,examinationDate</code> untuk membuat
            siklus MCU secara massal ke database.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate}>
            <Download className="size-4" />
            Template CSV
          </Button>
          {canBulkImport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  setSelectedFile(e.target.files?.[0] ?? null);
                  setError(null);
                }}
                aria-label="Pilih berkas CSV atau Excel impor MCU"
                data-testid="mcu-bulk-import-file"
                className="text-xs text-muted-foreground file:mr-2 file:rounded-lg file:border file:border-border file:bg-card file:px-2.5 file:py-1.5 file:text-xs file:font-medium"
              />
              <Button
                variant="outline"
                onClick={() => void startImport()}
                disabled={starting || isRunning || !selectedFile}
                data-testid="mcu-bulk-import-submit"
              >
                {starting || isRunning ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileUp className="size-4" />
                )}
                {starting ? "Memproses..." : "Mulai Impor"}
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div
          className="mt-3 rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
          role="alert"
        >
          {error}
        </div>
      )}

      {message && !job && (
        <div className="mt-3 rounded-xl bg-muted p-3 text-sm text-muted-foreground">{message}</div>
      )}

      {isRunning && (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-12 w-full" />
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <RefreshCw className="size-3 animate-spin" />
            Memantau job {jobId}…
          </p>
        </div>
      )}

      {job && !isRunning && (
        <CardContent className="mt-3 space-y-2 p-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                (job.status ?? "").toUpperCase() === "COMPLETED" ? "success" : "danger"
              }
            >
              {job.status ?? "—"}
            </Badge>
            <span className="text-xs text-muted-foreground">Job: {job.jobId}</span>
          </div>
          <dl className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
            <div>
              <dt className="font-medium text-foreground">Total baris</dt>
              <dd>{job.totalRows ?? 0}</dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">Berhasil disimpan</dt>
              <dd>{job.processed ?? 0}</dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">Gagal</dt>
              <dd>{job.failed ?? 0}</dd>
            </div>
          </dl>
          {Array.isArray(job.errors) && job.errors.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-danger-600">
              {job.errors.map((err, i) => {
                const label =
                  typeof err === "object" && err !== null && "row" in err && "message" in err
                    ? `Baris ${(err as { row: number }).row}: ${(err as { message: string }).message}`
                    : typeof err === "string"
                      ? err
                      : JSON.stringify(err);
                return <li key={i}>{label}</li>;
              })}
            </ul>
          )}
        </CardContent>
      )}

      {job?.status && TERMINAL_STATUSES.has(job.status.toUpperCase()) && (
        <p className="mt-2 text-xs text-muted-foreground">
          Selesai {formatDate(new Date().toISOString())}
        </p>
      )}
    </Card>
  );
}
