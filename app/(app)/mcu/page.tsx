"use client";

import { Can } from "@/components/can";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { syncMcu, syncPatients, useSyncedModules } from "@/lib/remote-sync";
import { MCU_STATUS, MCU_TYPES } from "@/lib/constants";
import { McuReminderBadge } from "@/features/mcu/components/mcu-reminder";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { mcuService, type BackendMcuCycle } from "@/lib/services/mcu.service";
import { formatDate } from "@/lib/format";
import { Search, Plus, Activity, ChevronRight, Eye } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import McuBulkImportPanel from "./bulk-import-panel";
import McuExpiryCheckPanel from "./expiry-check-panel";
import { useI18n } from "@/lib/i18n";

export default function MCUPage() {
  const { t: translate } = useI18n();
  const mcus = useStore((s) => s.mcus);
  const employees = useStore((s) => s.employees);

  // Modul 4 — sinkron siklus MCU dari backend (GET /mcu/cycles)
  const { loading, error, refetch } = useSyncedModules(async () => {
    await syncPatients(1, 100);
    await syncMcu(1, 100);
  });

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailCycle, setDetailCycle] = useState<BackendMcuCycle | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const openCycleDetail = async (cycleId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailCycle(null);
    setDetailError(null);
    setStatusMsg(null);
    try {
      const cycle = await mcuService.get(cycleId);
      setDetailCycle(cycle);
      setNextStatus(cycle.status ?? "DRAFT");
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal memuat detail siklus MCU.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleUpdateStatus = async () => {
    if (!detailCycle || !nextStatus) return;
    setUpdatingStatus(true);
    setDetailError(null);
    setStatusMsg(null);
    try {
      const updated = await mcuService.updateStatus(detailCycle.id, nextStatus);
      setDetailCycle((prev) => (prev ? { ...prev, status: updated.status } : prev));
      setStatusMsg(`Status siklus diperbarui menjadi ${updated.status}.`);
      await refetch();
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal mengubah status siklus MCU.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filtered = mcus.filter((m) => {
    const emp = employees.find((e) => e.id === m.employeeId);
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      m.mcuNumber.toLowerCase().includes(q) ||
      emp?.fullName.toLowerCase().includes(q) ||
      emp?.employeeId.toLowerCase().includes(q);
    const matchStatus = !statusFilter || m.status === statusFilter;
    const matchType = !typeFilter || m.type === typeFilter;
    return matchSearch && matchStatus && matchType;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{translate("page.mcu.title")}</h1>
          <p className="text-sm text-muted-foreground">{translate("page.mcu.subtitle")}</p>
        </div>
        <Can action="mcu.create">
          <Link href="/mcu/new">
            <Button>
              <Plus className="size-4" />
              Buat MCU
            </Button>
          </Link>
        </Can>
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex-1">
            <Input
              placeholder="Cari nomor MCU, nama pekerja..."
              aria-label="Cari MCU"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search />}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
            <Select
              label="Status"
              placeholder="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={Object.entries(MCU_STATUS).map(([value, { label }]) => ({ value, label }))}
            />
            <Select
              label="Tipe"
              placeholder="Tipe"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              options={MCU_TYPES.map((t) => ({ value: t, label: t }))}
            />
          </div>
        </div>
      </Card>

      <p className="text-sm text-muted-foreground">{filtered.length} MCU ditemukan</p>

      {error && <ErrorState title="Gagal memuat data MCU" message={error} onRetry={refetch} />}

      {loading && !error && (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {!loading && !error && filtered.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="Tidak ada MCU ditemukan"
          description="Coba ubah kata kunci pencarian atau filter Anda."
        />
      ) : !loading && !error ? (
        <>
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-card lg:block">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">MCU</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Pekerja</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Tipe</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Tanggal</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">Keputusan</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((mcu) => {
                  const emp = employees.find((e) => e.id === mcu.employeeId);
                  const statusMeta = MCU_STATUS[mcu.status];
                  return (
                    <tr key={mcu.id} className="transition-colors hover:bg-muted">
                      <td className="px-4 py-3">
                        <div className="font-mono text-sm font-medium text-foreground">{mcu.mcuNumber}</div>
                        <McuReminderBadge validUntil={mcu.validUntil} className="mt-1" />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={emp?.fullName ?? "?"} size="sm" />
                          <div>
                            <div className="text-sm font-medium text-foreground">{emp?.fullName}</div>
                            <div className="text-xs text-muted-foreground">{emp?.employeeId}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-text-secondary">{mcu.type}</td>
                      <td className="px-4 py-3 text-sm text-text-secondary">{formatDate(mcu.examDate)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge meta={statusMeta} />
                      </td>
                      <td className="px-4 py-3 text-sm text-text-secondary">{mcu.decision ?? "—"}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void openCycleDetail(mcu.id)}
                        >
                          <Eye className="size-3.5" />
                          Detail
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 lg:hidden">
            {filtered.map((mcu) => {
              const emp = employees.find((e) => e.id === mcu.employeeId);
              const statusMeta = MCU_STATUS[mcu.status];
              return (
                <Card key={mcu.id} className="p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={emp?.fullName ?? "?"} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-foreground">{emp?.fullName}</div>
                      <div className="text-xs text-muted-foreground">
                        {mcu.mcuNumber} · {mcu.type}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <StatusBadge meta={statusMeta} />
                        <McuReminderBadge validUntil={mcu.validUntil} />
                        {mcu.decision && (
                          <span className="text-xs text-muted-foreground">{mcu.decision}</span>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      ) : null}

      {/* Impor massal siklus MCU — POST /mcu/cycles/bulk-import */}
      <McuBulkImportPanel />

      {/* Pemeriksaan kedaluwarsa MCU — POST /mcu/cron/check-expirations */}
      <McuExpiryCheckPanel />

      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Detail Siklus MCU"
        size="lg"
      >
        <div className="space-y-4 text-sm">
          {detailLoading && <Skeleton className="h-32 w-full" />}
          {!detailLoading && detailError && (
            <div className="rounded-xl bg-danger-50 p-3 text-danger-700">{detailError}</div>
          )}
          {!detailLoading && statusMsg && (
            <div className="rounded-xl bg-success-50 p-3 text-success-700">{statusMsg}</div>
          )}
          {!detailLoading && detailCycle && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted p-3">
                <div>
                  <p className="font-semibold text-foreground">
                    {detailCycle.patient?.full_name ?? "Pekerja"} (
                    {detailCycle.patient?.medical_record_no ?? "—"})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {detailCycle.mcu_type} · Tgl Periksa {formatDate(detailCycle.examination_date)}
                    {detailCycle.valid_until ? ` · Berlaku s/d ${formatDate(detailCycle.valid_until)}` : ""}
                  </p>
                </div>
                <Badge variant={detailCycle.status === "LOCKED" ? "success" : "info"}>
                  {detailCycle.status ?? "DRAFT"}
                </Badge>
              </div>

              {detailCycle.ftw_assessment && (
                <div className="rounded-xl border border-border p-3 space-y-1">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Kesimpulan FTW
                  </p>
                  <p className="font-medium text-foreground">
                    {detailCycle.ftw_assessment.ftw_status}
                  </p>
                  {detailCycle.ftw_assessment.summary && (
                    <p className="text-xs text-muted-foreground">
                      {detailCycle.ftw_assessment.summary}
                    </p>
                  )}
                </div>
              )}

              {detailCycle.exam_results && detailCycle.exam_results.length > 0 && (
                <div className="rounded-xl border border-border p-3 space-y-2">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Hasil Pemeriksaan Penunjang ({detailCycle.exam_results.length})
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {detailCycle.exam_results.map((ex) => (
                      <li
                        key={ex.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-2.5 py-1.5"
                      >
                        <span className="font-medium text-foreground">
                          {ex.exam_type?.name ?? ex.exam_type?.code ?? "Pemeriksaan"}:{" "}
                          {ex.normalized_value ?? JSON.stringify(ex.raw_value)}
                        </span>
                        {ex.abnormal_flag && <Badge variant="warning">Abnormal</Badge>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detailCycle.status !== "LOCKED" && detailCycle.status !== "VOID" && (
                <Can action="mcu.review">
                  <div className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <Select
                        label="Ubah Status Siklus (PUT /mcu/cycles/:id/status)"
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value)}
                        options={[
                          { value: "DRAFT", label: "DRAFT" },
                          { value: "FINAL", label: "FINAL" },
                          { value: "LOCKED", label: "LOCKED" },
                          { value: "AMENDED", label: "AMENDED" },
                          { value: "VOID", label: "VOID" },
                        ]}
                      />
                    </div>
                    <Button onClick={handleUpdateStatus} loading={updatingStatus}>
                      Simpan Status
                    </Button>
                  </div>
                </Can>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
