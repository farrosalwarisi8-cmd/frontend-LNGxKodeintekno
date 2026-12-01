"use client";

import { Can } from "@/components/can";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { formatDate, formatDateTime } from "@/lib/format";
import { syncService, type SyncConflict } from "@/lib/services/sync.service";
import {
  systemService,
  type HealthLivenessResult,
  type HealthReadinessResult,
} from "@/lib/services/system.service";
import {
  AlertTriangle,
  ArrowLeft,
  RefreshCw,
  Server,
  Activity,
  CheckCircle,
} from "lucide-react";

export default function EmergencyDetailPage() {
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [loadingConflicts, setLoadingConflicts] = useState(true);
  const [conflictError, setConflictError] = useState<string | null>(null);

  const [liveness, setLiveness] = useState<HealthLivenessResult | null>(null);
  const [readiness, setReadiness] = useState<HealthReadinessResult | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  const loadConflicts = useCallback(async () => {
    setLoadingConflicts(true);
    setConflictError(null);
    try {
      const rows = await syncService.listConflicts();
      setConflicts(rows);
    } catch (e) {
      setConflictError(
        e instanceof Error ? e.message : "Gagal memuat konflik sinkronisasi."
      );
    } finally {
      setLoadingConflicts(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    const [liveRes, readyRes] = await Promise.allSettled([
      systemService.getLiveness(),
      systemService.getReadiness(),
    ]);
    if (liveRes.status === "fulfilled") setLiveness(liveRes.value);
    if (readyRes.status === "fulfilled") setReadiness(readyRes.value);
    if (liveRes.status === "rejected" && readyRes.status === "rejected") {
      setHealthError("Health probe backend tidak dapat dijangkau.");
    }
    setLoadingHealth(false);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadConflicts();
      void loadHealth();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadConflicts, loadHealth]);

  const openConflicts = conflicts.filter(
    (c) => (c.status ?? "CONFLICT").toUpperCase() === "CONFLICT"
  );

  const dbStatus =
    readiness?.info?.database?.status ??
    readiness?.details?.database?.status ??
    readiness?.error?.database?.status ??
    "—";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/emergency">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="size-4" />
              Mode Darurat
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-semibold text-foreground">
              Pemantau Mode Darurat
            </h1>
            <p className="text-sm text-muted-foreground">
              Kesehatan jalur sinkronisasi offline: konflik, liveness API, dan kesiapan database
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            void loadConflicts();
            void loadHealth();
          }}
          disabled={loadingConflicts || loadingHealth}
        >
          <RefreshCw
            className={`size-4 ${loadingConflicts || loadingHealth ? "animate-spin" : ""}`}
          />
          Muat Ulang
        </Button>
      </div>

      {/* Ringkasan */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div
              className={`flex size-10 items-center justify-center rounded-xl ${
                openConflicts.length > 0
                  ? "bg-warning-100 text-warning-600"
                  : "bg-success-100 text-success-600"
              }`}
            >
              {openConflicts.length > 0 ? (
                <AlertTriangle className="size-5" />
              ) : (
                <CheckCircle className="size-5" />
              )}
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">{openConflicts.length}</p>
              <p className="text-xs text-muted-foreground">Konflik Terbuka</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-600">
              <Activity className="size-5" />
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">
                {liveness?.status ?? "—"}
              </p>
              <p className="text-xs text-muted-foreground">Status API Server</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div
              className={`flex size-10 items-center justify-center rounded-xl ${
                dbStatus === "up"
                  ? "bg-success-100 text-success-600"
                  : "bg-danger-100 text-danger-600"
              }`}
            >
              <Server className="size-5" />
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">
                {String(dbStatus).toUpperCase()}
              </p>
              <p className="text-xs text-muted-foreground">Readiness Database</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Konflik sinkronisasi */}
      <h2 className="text-sm font-semibold text-foreground">Konflik Sinkronisasi</h2>
      {loadingConflicts && <Skeleton className="h-20 w-full" />}
      {!loadingConflicts && conflictError && (
        <ErrorState
          title="Gagal memuat konflik"
          message={conflictError}
          onRetry={loadConflicts}
        />
      )}
      {!loadingConflicts && !conflictError && openConflicts.length === 0 && (
        <EmptyState
          title="Tidak ada konflik"
          description="Semua record darurat sudah selaras dengan server."
          icon={CheckCircle}
        />
      )}
      {!loadingConflicts && !conflictError && openConflicts.length > 0 && (
        <div className="space-y-2">
          {openConflicts.map((c) => (
            <Card key={c.id} className="p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="warning">{c.conflict_code ?? "Konflik"}</Badge>
                    <span className="text-sm font-medium text-foreground">
                      {c.offline_queue?.entity_type ?? "Entitas tidak dikenal"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Record lokal {c.offline_queue?.local_record_id ?? c.id} · tercatat{" "}
                    {formatDate(c.synced_at ?? "")}
                  </p>
                </div>
                <Can action="mcu.review">
                  <Link href="/offline-sync">
                    <Button variant="outline" size="sm">
                      Selesaikan
                    </Button>
                  </Link>
                </Can>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Health probes detail */}
      <Card className="p-4">
        <div className="flex items-center gap-2">
          <Server className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">Detail Kesehatan Server</h3>
        </div>
        {loadingHealth && <Skeleton className="mt-3 h-20 w-full" />}
        {!loadingHealth && healthError && !liveness && !readiness && (
          <p className="mt-3 text-sm text-danger-600">{healthError}</p>
        )}
        {!loadingHealth && (liveness || readiness) && (
          <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
            <div className="flex justify-between rounded-lg bg-muted px-3 py-2">
              <dt className="text-muted-foreground">Liveness</dt>
              <dd className="font-medium text-foreground">{liveness?.status ?? "—"}</dd>
            </div>
            <div className="flex justify-between rounded-lg bg-muted px-3 py-2">
              <dt className="text-muted-foreground">Uptime</dt>
              <dd className="font-medium text-foreground">
                {liveness ? `${Math.floor(liveness.uptime)} dtk` : "—"}
              </dd>
            </div>
            <div className="flex justify-between rounded-lg bg-muted px-3 py-2">
              <dt className="text-muted-foreground">Database</dt>
              <dd className="font-medium text-foreground">{String(dbStatus).toUpperCase()}</dd>
            </div>
            <div className="flex justify-between rounded-lg bg-muted px-3 py-2">
              <dt className="text-muted-foreground">Timestamp</dt>
              <dd className="font-mono text-foreground">
                {liveness?.timestamp ? formatDateTime(liveness.timestamp) : "—"}
              </dd>
            </div>
          </dl>
        )}
      </Card>

      <Card className="p-4">
        <p className="text-xs text-muted-foreground">
          Halaman ini memantau jalur sinkronisasi. Untuk mencatat data saat jaringan terputus,
          gunakan{" "}
          <Link href="/emergency" className="text-primary-600 underline">
            Mode Darurat
          </Link>
          ; untuk menyelesaikan konflik, gunakan{" "}
          <Link href="/offline-sync" className="text-primary-600 underline">
            Sinkronisasi Offline
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}
