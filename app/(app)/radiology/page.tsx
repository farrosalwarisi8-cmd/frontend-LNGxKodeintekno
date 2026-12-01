"use client";

/**
 * Halaman Radiologi — Fase A2 (Tugas 7 & 8).
 *
 * Route & menu terpisah dari alur analis lab, dilindungi tiga lapis:
 *  - menu: item "Radiologi" (permission `write-radiology-report`, di balik
 *    flag `NEXT_PUBLIC_FEATURE_LAB`);
 *  - route: RouteGuard `/radiology` → `write-radiology-report`;
 *  - aksi: tombol kirim laporan hanya setelah order dipilih & role berizin.
 *
 * Pemisahan analis vs radiolog di sisi klien HANYA bisa memakai data role
 * backend yang diberikan sesi; bila tidak tersedia, keduanya berbagi role
 * `lab` dan pemisahan sejarnya tetap milik backend (lihat BLOCKER BACKEND
 * di LAPORAN_A2_LAB_RADIOLOGI.md). UI tidak memalsukan pemisahan.
 *
 * Saat flag MATI: route menampilkan status nonaktif (menu pun tidak tampil),
 * sehingga perilaku aplikasi identik dengan main.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ScanLine, Plus } from "lucide-react";
import { Card } from "@/shared/components/design-system/card";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { NativeSelect } from "@/components/ui/native-select";
import { isLabRadiologyEnabled } from "@/lib/feature-flags";
import { diagnosticService, type BackendRadiologyOrder } from "@/lib/services/diagnostic.service";
import { encounterService, type BackendEncounter } from "@/lib/services/encounter.service";
import { formatDateTime } from "@/lib/format";
import { useRadiologyOrders } from "@/features/lab/api";
import { LabStatusBadge } from "@/features/lab/components/lab-status-badge";
import { radiologyOrderStatusInfo } from "@/features/lab/status-map";
import {
  RadiologyReportForm,
  type RadiologyOrderDetail,
} from "@/features/radiology/report-form";

async function fetchDetail(id: string): Promise<RadiologyOrderDetail> {
  const order = await diagnosticService.getRadiologyOrder(id);
  return order as RadiologyOrderDetail;
}

function RadiologyWorkspace() {
  const state = useRadiologyOrders();
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<RadiologyOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [encounters, setEncounters] = useState<BackendEncounter[]>([]);
  const [newEncounterId, setNewEncounterId] = useState("");
  const [newModality, setNewModality] = useState("X_RAY");
  const [newBodyPart, setNewBodyPart] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const openCreateModal = async () => {
    setCreateError(null);
    setShowCreateModal(true);
    const res = await encounterService
      .listEncounters({ page: 1, limit: 50 })
      .catch(() => ({ data: [] as BackendEncounter[] }));
    setEncounters(res.data);
  };

  const handleCreateOrder = async () => {
    if (!newEncounterId || !newModality.trim() || !newBodyPart.trim()) {
      setCreateError("Encounter, modalitas, dan bagian tubuh wajib diisi.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await diagnosticService.createRadiologyOrder({
        encounterId: newEncounterId,
        modality: newModality.trim(),
        bodyPart: newBodyPart.trim(),
      });
      setShowCreateModal(false);
      setNewEncounterId("");
      setNewBodyPart("");
      state.reload();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Gagal membuat order radiologi.");
    } finally {
      setCreating(false);
    }
  };

  const orders = state.data?.orders ?? [];
  const sourceError = state.data?.error ?? null;

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const d = await fetchDetail(selectedId);
        if (!cancelled) {
          setDetail(d);
          setDetailLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setDetailError(e instanceof Error ? e.message : "Gagal memuat order radiologi.");
          setDetail(null);
          setDetailLoading(false);
        }
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedId, reloadKey]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Radiologi</h1>
          <p className="text-sm text-muted-foreground">
            Daftar order radiologi dan penyusunan laporan radiolog — terpisah dari alur analis lab
          </p>
        </div>
        <Button type="button" onClick={() => void openCreateModal()}>
          <Plus className="size-4" aria-hidden="true" /> Buat Order Radiologi
        </Button>
      </div>

      {state.error && (
        <ErrorState
          title={state.offline ? "Anda sedang offline" : "Gagal memuat order radiologi"}
          message={state.error}
          onRetry={state.reload}
        />
      )}

      {state.loading && !state.error && (
        <div className="space-y-2" aria-busy="true" aria-label="Memuat order radiologi">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {!state.loading && !state.error && (
        <>
          <Card className="space-y-4 p-4">
            <NativeSelect
              label="Pilih order radiologi"
              value={selectedId}
              onChange={(v) => setSelectedId(v)}
              placeholder="— Pilih order —"
              options={orders.map((o: BackendRadiologyOrder) => ({
                value: o.id,
                label: `${o.modality} · ${o.body_part} · ${formatDateTime(o.ordered_at)} · ${radiologyOrderStatusInfo(o.status).label}`,
              }))}
            />

            {orders.length > 0 && (
              <ul className="divide-y divide-border">
                {orders.map((o) => (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-foreground">{o.id}</span>
                      <span className="ml-2 text-text-secondary">
                        {o.modality} · {o.body_part} · {formatDateTime(o.ordered_at)}
                      </span>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {o.encounter?.patient?.full_name
                          ? `${o.encounter.patient.full_name} (${o.encounter.patient.medical_record_no ?? "—"}) · `
                          : ""}
                        Kunjungan {o.encounter_id ?? "—"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <LabStatusBadge info={radiologyOrderStatusInfo(o.status)} />
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedId === o.id ? "default" : "outline"}
                        onClick={() => setSelectedId(o.id)}
                        aria-pressed={selectedId === o.id}
                      >
                        {selectedId === o.id ? "Dipilih" : "Buka laporan"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* 403 per-role (mis. LAB_ANALYST pada endpoint radiologi) tampil
                terpisah & tidak mengosongkan halaman. */}
            {sourceError && (
              <div
                className="rounded-xl border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700"
                role="status"
              >
                Data radiologi tidak tersedia untuk akun Anda pada scope ini: {sourceError}
              </div>
            )}

            {orders.length === 0 && !sourceError && (
              <EmptyState
                icon={ScanLine}
                title="Belum ada order radiologi"
                description="Order radiologi dibuat dari klinik/MCU pada scope Anda."
              />
            )}
          </Card>

          {detailLoading && <Skeleton className="h-64 w-full" />}
          {detailError && (
            <ErrorState
              title="Gagal memuat detail order"
              message={detailError}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          )}
          {detail && detail.id === selectedId && !detailLoading && (
            <RadiologyReportForm
              key={detail.id}
              order={detail}
              onSubmitted={() => {
                state.reload();
                setReloadKey((k) => k + 1);
              }}
            />
          )}
        </>
      )}

      {showCreateModal && (
        <Modal open onClose={() => setShowCreateModal(false)} title="Buat Order Radiologi">
          <div className="space-y-3">
            <Select
              label="Encounter Klinik *"
              placeholder="— Pilih encounter —"
              value={newEncounterId}
              onChange={(e) => setNewEncounterId(e.target.value)}
              options={encounters.map((enc) => ({
                value: enc.id,
                label: `${enc.patient?.full_name ?? "Pasien"} · ${enc.id.slice(0, 8)}`,
              }))}
            />
            <Select
              label="Modalitas *"
              value={newModality}
              onChange={(e) => setNewModality(e.target.value)}
              options={[
                { value: "X_RAY", label: "X-Ray (Rontgen)" },
                { value: "USG", label: "USG" },
                { value: "CT_SCAN", label: "CT Scan" },
                { value: "MRI", label: "MRI" },
                { value: "ECG", label: "ECG / EKG" },
              ]}
            />
            <Input
              label="Bagian Tubuh (Body Part) *"
              value={newBodyPart}
              onChange={(e) => setNewBodyPart(e.target.value)}
              placeholder="Thorax PA / Abdomen"
            />
            {createError && <p className="text-xs text-danger-600">{createError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setShowCreateModal(false)}>
                Batal
              </Button>
              <Button onClick={handleCreateOrder} loading={creating}>
                Buat Order
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function FeatureInactive() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-foreground">Radiologi</h1>
      <Card className="space-y-3 p-6 text-sm text-text-secondary">
        <p className="flex items-center gap-2 font-medium text-foreground">
          Fitur Radiologi belum aktif pada environment ini.
        </p>
        <p>
          Aktifkan feature flag <code>NEXT_PUBLIC_FEATURE_LAB</code> pada build environment untuk
          membuka menu dan halaman Radiologi. Selama flag mati, menu tidak tampil dan perilaku
          aplikasi tidak berubah.
        </p>
        <Link href="/dashboard">
          <Button type="button" variant="outline">
            <ArrowLeft className="size-4" aria-hidden="true" /> Kembali ke dashboard
          </Button>
        </Link>
      </Card>
    </div>
  );
}

export default function RadiologyPage() {
  if (!isLabRadiologyEnabled()) {
    return <FeatureInactive />;
  }
  return <RadiologyWorkspace />;
}
