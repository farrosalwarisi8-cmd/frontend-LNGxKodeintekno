"use client";

import { useCallback, useEffect, useState } from "react";
import {
  iamService,
  type AuditChainResult,
  type BackendAuditLogRow,
} from "@/lib/services/iam.service";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/shared/components/design-system/modal";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { Search, History, ShieldCheck, Eye, ChevronLeft, ChevronRight } from "lucide-react";
import { useDebounce } from "@/shared/utils/use-debounce";
import { useI18n } from "@/lib/i18n";

export default function AuditLogsPage() {
  const { t: translate } = useI18n();
  const [logs, setLogs] = useState<BackendAuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [actionFilter, setActionFilter] = useState("");
  const [resourceTypeFilter, setResourceTypeFilter] = useState("");
  const [actorUserIdFilter, setActorUserIdFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [chainResult, setChainResult] = useState<AuditChainResult | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [detailLog, setDetailLog] = useState<BackendAuditLogRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await iamService.listAuditLogs(page, 25, {
        action: actionFilter.trim() || undefined,
        resourceType: resourceTypeFilter.trim() || undefined,
        actorUserId: actorUserIdFilter.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setLogs(res.data);
      setTotal(res.meta?.total ?? res.data.length);
      setTotalPages(Math.max(1, res.meta?.totalPages ?? 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat audit log.");
    } finally {
      setLoading(false);
    }
  }, [page, actionFilter, resourceTypeFilter, actorUserIdFilter, startDate, endDate]);

  useEffect(() => {
    const timer = setTimeout(() => void loadLogs(), 0);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    setChainResult(null);
    setChainError(null);
    try {
      const res = await iamService.verifyChain();
      setChainResult(res);
    } catch (e) {
      setChainError(e instanceof Error ? e.message : "Verifikasi gagal.");
    } finally {
      setVerifying(false);
    }
  };

  const handleOpenDetail = async (id: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailLog(null);
    try {
      const row = await iamService.getAuditLog(id);
      setDetailLog(row);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal memuat detail audit log.");
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = logs.filter((l) => {
    const q = debouncedSearch.toLowerCase();
    if (!q) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      (l.actor?.username ?? "").toLowerCase().includes(q) ||
      l.resource_type.toLowerCase().includes(q) ||
      (l.resource_id ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{translate("page.auditLogs.title")}</h1>
        <p className="text-sm text-muted-foreground">{translate("page.auditLogs.subtitle")}</p>
      </div>

      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <Input
              placeholder="Filter lokal (action, user, resource)..."
              aria-label="Cari action, user, object..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search />}
            />
          </div>
          <Input
            placeholder="Action (server)"
            aria-label="Filter Action server"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
          />
          <Input
            placeholder="Resource Type"
            aria-label="Filter Resource Type"
            value={resourceTypeFilter}
            onChange={(e) => {
              setResourceTypeFilter(e.target.value);
              setPage(1);
            }}
          />
          <Input
            type="date"
            aria-label="Tanggal mulai"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
          <Input
            type="date"
            aria-label="Tanggal akhir"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-64">
            <Input
              placeholder="Actor User ID (opsional)"
              aria-label="Filter Actor User ID"
              value={actorUserIdFilter}
              onChange={(e) => {
                setActorUserIdFilter(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {(actionFilter || resourceTypeFilter || actorUserIdFilter || startDate || endDate) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setActionFilter("");
                setResourceTypeFilter("");
                setActorUserIdFilter("");
                setStartDate("");
                setEndDate("");
                setPage(1);
              }}
            >
              Reset Filter
            </Button>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Menampilkan {filtered.length} dari {total} log entries (halaman {page}/{totalPages})
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={handleVerifyChain}
          loading={verifying}
          aria-label="Verifikasi rantai hash SHA-256"
        >
          Verifikasi Rantai Hash
        </Button>
      </div>

      {chainError && (
        <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{chainError}</div>
      )}
      {chainResult && (
        <div
          className={`rounded-xl p-3 text-sm ${
            chainResult.isValid
              ? "bg-success-50 text-success-700"
              : "bg-danger-50 text-danger-700"
          }`}
        >
          <p className="font-medium">
            {chainResult.isValid
              ? "Rantai hash SHA-256 VALID — seluruh event audit tidak dimanipulasi."
              : `Rantai hash RUSAK pada index ${chainResult.brokenAtIndex ?? "-"} (event ${chainResult.brokenEntryId ?? "-"}).`}
          </p>
          <p className="mt-1 text-xs">
            Total event diperiksa: {chainResult.totalEventsChecked ?? "—"}
            {chainResult.reason ? ` · Alasan: ${chainResult.reason}` : ""}
          </p>
        </div>
      )}

      {error && <ErrorState title="Gagal memuat audit log" message={error} onRetry={loadLogs} />}

      {loading && !error && (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {!loading && !error && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="size-5 text-primary-600" />
              Riwayat Audit
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {filtered.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                      <ShieldCheck className="size-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{log.action}</p>
                      <p className="text-xs text-muted-foreground">
                        {log.actor?.username ?? log.actor_user_id ?? "SYSTEM"} ·{" "}
                        {log.resource_type} · {log.resource_id ?? "—"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleOpenDetail(log.id)}
                    >
                      <Eye className="size-3.5" />
                      Detail
                    </Button>
                  </div>
                </div>
              ))}
              {filtered.length === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Tidak ada log audit yang cocok dengan filter.
                </p>
              )}
            </div>

            {totalPages > 1 && (
              <div className="mt-4 flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" />
                  Sebelumnya
                </Button>
                <span className="text-xs text-muted-foreground">
                  {page} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Berikutnya
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {detailOpen && (
        <Modal
          open
          onClose={() => {
            setDetailOpen(false);
            setDetailLog(null);
            setDetailError(null);
          }}
          title="Detail Event Audit Log"
        >
          {detailLoading && <Skeleton className="h-36 w-full" />}
          {!detailLoading && detailError && (
            <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{detailError}</div>
          )}
          {!detailLoading && detailLog && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{detailLog.action}</Badge>
                <Badge variant="default">{detailLog.resource_type}</Badge>
                <span className="text-muted-foreground">
                  {formatDateTime(detailLog.created_at)}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">Actor</p>
                  <p className="font-medium text-foreground">
                    {detailLog.actor?.username ?? detailLog.actor_user_id ?? "SYSTEM"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Resource ID</p>
                  <p className="font-mono text-foreground break-all">
                    {detailLog.resource_id ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">IP Hash</p>
                  <p className="font-mono text-foreground break-all">{detailLog.ip_hash ?? "—"}</p>
                </div>
              </div>
              <div>
                <p className="text-muted-foreground">Previous Hash</p>
                <code className="mt-1 block rounded-lg bg-muted p-2 font-mono break-all">
                  {detailLog.prev_hash ?? "—"}
                </code>
              </div>
              <div>
                <p className="text-muted-foreground">Event Hash (SHA-256)</p>
                <code className="mt-1 block rounded-lg bg-muted p-2 font-mono break-all">
                  {detailLog.event_hash ?? "—"}
                </code>
              </div>
              <div>
                <p className="text-muted-foreground">Payload Snapshot</p>
                <pre className="mt-1 max-h-60 overflow-auto rounded-lg bg-muted p-2 font-mono">
                  {JSON.stringify(detailLog.payload_snapshot ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
