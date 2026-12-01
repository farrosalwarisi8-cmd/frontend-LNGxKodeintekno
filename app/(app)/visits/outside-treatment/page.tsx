"use client";

import { useCallback, useEffect, useState } from "react";
import {
  encounterService,
  type BackendEncounter,
  type BackendOutsideTreatment,
} from "@/lib/services/encounter.service";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  Search,
  Stethoscope,
  ReceiptText,
  FileText,
  Plus,
  Pencil,
  Trash2,
  Eye,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

const rupiahFormatter = new Intl.NumberFormat("id-ID");

function parseRupiah(value: string): number {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

function formatRupiahInput(value: string): string {
  const amount = parseRupiah(value);
  return amount === 0 ? "" : rupiahFormatter.format(amount);
}

function formatRupiah(amount?: number | string | null): string {
  if (amount === undefined || amount === null || amount === "") return "—";
  const num = Number(amount);
  return Number.isFinite(num) ? `Rp ${rupiahFormatter.format(num)}` : "—";
}

export default function OutsideTreatmentPage() {
  const { t: translate } = useI18n();

  const [records, setRecords] = useState<BackendOutsideTreatment[]>([]);
  const [encounters, setEncounters] = useState<BackendEncounter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [providerFilter, setProviderFilter] = useState("");
  const [sickLetterFilter, setSickLetterFilter] = useState<"" | "true" | "false">("");

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [encounterId, setEncounterId] = useState("");
  const [providerName, setProviderName] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [therapy, setTherapy] = useState("");
  const [sickLetterNo, setSickLetterNo] = useState("");
  const [costInput, setCostInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [detailRecord, setDetailRecord] = useState<BackendOutsideTreatment | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await encounterService.listAllOutsideTreatments({
        providerName: providerFilter.trim() || undefined,
        hasSickLetter:
          sickLetterFilter === "" ? undefined : sickLetterFilter === "true",
        page,
        limit: 20,
      });
      setRecords(res.data);
      setTotal(res.meta?.total ?? res.data.length);
      setTotalPages(Math.max(1, res.meta?.totalPages ?? 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data berobat luar.");
    } finally {
      setLoading(false);
    }
  }, [providerFilter, sickLetterFilter, page]);

  useEffect(() => {
    const timer = setTimeout(() => void loadRecords(), 0);
    return () => clearTimeout(timer);
  }, [loadRecords]);

  useEffect(() => {
    void encounterService
      .listEncounters({ page: 1, limit: 50 })
      .then((res) => setEncounters(res.data))
      .catch(() => setEncounters([]));
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setEncounterId("");
    setProviderName("");
    setDiagnosis("");
    setTherapy("");
    setSickLetterNo("");
    setCostInput("");
    setFormError(null);
  };

  const openCreate = () => {
    resetForm();
    setShowFormModal(true);
  };

  const openEdit = (item: BackendOutsideTreatment) => {
    setEditingId(item.id);
    setEncounterId(item.encounter_id ?? "");
    setProviderName(item.provider_name ?? "");
    setDiagnosis(item.diagnosis ?? "");
    setTherapy(item.therapy ?? "");
    setSickLetterNo(item.sick_letter_no ?? "");
    setCostInput(item.cost_idr ? formatRupiahInput(String(item.cost_idr)) : "");
    setFormError(null);
    setShowFormModal(true);
  };

  const openDetail = async (id: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailRecord(null);
    try {
      setDetailRecord(await encounterService.getOutsideTreatment(id));
    } catch {
      setDetailRecord(records.find((r) => r.id === id) ?? null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId && !encounterId) {
      setFormError(
        "Encounter klinik wajib dipilih (backend mensyaratkan encounterId pada pencatatan berobat luar)."
      );
      return;
    }
    if (!providerName.trim()) {
      setFormError("Nama fasilitas kesehatan eksternal wajib diisi.");
      return;
    }
    const costIdr = parseRupiah(costInput);
    setSaving(true);
    setFormError(null);
    setActionMsg(null);
    try {
      const payload = {
        providerName: providerName.trim(),
        diagnosis: diagnosis.trim() || undefined,
        therapy: therapy.trim() || undefined,
        sickLetterNo: sickLetterNo.trim() || undefined,
        costIdr: costInput ? costIdr : undefined,
      };
      if (editingId) {
        await encounterService.updateOutsideTreatment(editingId, payload);
        setActionMsg("Catatan berobat luar berhasil diperbarui.");
      } else {
        await encounterService.createOutsideTreatment({
          ...payload,
          encounterId: encounterId || undefined,
        });
        setActionMsg("Catatan berobat luar baru tersimpan.");
      }
      setShowFormModal(false);
      resetForm();
      await loadRecords();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal menyimpan berobat luar.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setActionMsg(null);
    try {
      await encounterService.deleteOutsideTreatment(id);
      setActionMsg("Catatan berobat luar dihapus.");
      await loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus catatan.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {translate("page.outsideTreatment.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {translate("page.outsideTreatment.subtitle")}
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" />
          Catat Berobat Luar
        </Button>
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <Input
              placeholder="Cari nama rumah sakit / klinik eksternal..."
              value={providerFilter}
              onChange={(e) => {
                setProviderFilter(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search />}
            />
          </div>
          <Select
            placeholder="Filter Surat Sakit"
            value={sickLetterFilter}
            onChange={(e) => {
              setSickLetterFilter(e.target.value as "" | "true" | "false");
              setPage(1);
            }}
            options={[
              { value: "", label: "Semua Catatan" },
              { value: "true", label: "Ada Surat Sakit (SKD)" },
              { value: "false", label: "Tanpa Surat Sakit" },
            ]}
          />
        </div>
      </Card>

      {actionMsg && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700">{actionMsg}</div>
      )}
      {error && <ErrorState title="Gagal memuat berobat luar" message={error} onRetry={loadRecords} />}

      {loading && !error && (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      {!loading && !error && records.length === 0 && (
        <EmptyState
          icon={Stethoscope}
          title="Belum ada catatan berobat luar"
          description="Catat rujukan luar, biaya medis eksternal, atau surat keterangan sakit (SKD)."
        />
      )}

      {!loading && !error && records.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            {total} catatan (halaman {page}/{totalPages})
          </p>
          <div className="space-y-3">
            {records.map((item) => (
              <Card key={item.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">
                        {item.provider_name ?? "Faskes Eksternal"}
                      </p>
                      {item.sick_letter_no && (
                        <Badge variant="info">
                          <FileText className="mr-1 size-3" />
                          SKD: {item.sick_letter_no}
                        </Badge>
                      )}
                      {item.cost_idr !== null && item.cost_idr !== undefined && (
                        <Badge variant="outline">
                          <ReceiptText className="mr-1 size-3" />
                          {formatRupiah(item.cost_idr)}
                        </Badge>
                      )}
                    </div>
                    {item.encounter?.patient && (
                      <p className="text-xs text-muted-foreground">
                        Pasien: {item.encounter.patient.full_name} (
                        {item.encounter.patient.medical_record_no})
                      </p>
                    )}
                    {item.diagnosis && (
                      <p className="text-sm text-text-secondary">Diagnosis: {item.diagnosis}</p>
                    )}
                    {item.therapy && (
                      <p className="text-xs text-muted-foreground">Terapi: {item.therapy}</p>
                    )}
                    {item.created_at && (
                      <p className="text-xs text-muted-foreground">
                        Dicatat {formatDate(item.created_at)}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => void openDetail(item.id)}>
                      <Eye className="size-3.5" />
                      Detail
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => openEdit(item)}>
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDelete(item.id)}
                    >
                      <Trash2 className="size-3.5" />
                      Hapus
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-2">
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
        </>
      )}

      {showFormModal && (
        <Modal
          open
          onClose={() => setShowFormModal(false)}
          title={editingId ? "Ubah Catatan Berobat Luar" : "Catat Berobat Luar Baru"}
        >
          <form onSubmit={handleSubmit} className="space-y-3">
            {!editingId && (
              <Select
                label="Encounter Klinik *"
                placeholder={
                  encounters.length === 0
                    ? "Belum ada encounter klinik — buka encounter terlebih dahulu"
                    : "Pilih encounter klinik..."
                }
                value={encounterId}
                onChange={(e) => setEncounterId(e.target.value)}
                options={encounters.map((enc) => ({
                  value: enc.id,
                  label: `${enc.patient?.full_name ?? "Pasien"} · ${enc.id.slice(0, 8)} (${enc.status})`,
                }))}
              />
            )}
            <Input
              label="Nama RS / Klinik Eksternal *"
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              placeholder="RS Pertamina Balikpapan"
            />
            <Input
              label="Diagnosis Faskes Luar"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              placeholder="Gastroenteritis Akut"
            />
            <Input
              label="Terapi / Obat yang Diberikan"
              value={therapy}
              onChange={(e) => setTherapy(e.target.value)}
              placeholder="Oralit, Ciprofloxacin 500mg"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="No. Surat Sakit (SKD)"
                value={sickLetterNo}
                onChange={(e) => setSickLetterNo(e.target.value)}
                placeholder="SKD/2026/X/0842"
              />
              <Input
                label="Biaya Medis (IDR)"
                value={costInput}
                onChange={(e) => setCostInput(formatRupiahInput(e.target.value))}
                placeholder="850.000"
              />
            </div>
            {formError && <p className="text-xs text-danger-600">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setShowFormModal(false)}>
                Batal
              </Button>
              <Button type="submit" loading={saving}>
                {editingId ? "Simpan Perubahan" : "Simpan"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {detailOpen && (
        <Modal open onClose={() => setDetailOpen(false)} title="Detail Berobat Luar">
          {detailLoading && <Skeleton className="h-32 w-full" />}
          {!detailLoading && detailRecord && (
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Fasilitas Kesehatan</dt>
                <dd className="font-medium text-foreground">{detailRecord.provider_name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Diagnosis</dt>
                <dd className="text-foreground">{detailRecord.diagnosis ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Terapi</dt>
                <dd className="text-foreground">{detailRecord.therapy ?? "—"}</dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-muted-foreground">No. Surat Sakit</dt>
                  <dd className="font-mono text-foreground">{detailRecord.sick_letter_no ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Biaya (IDR)</dt>
                  <dd className="font-medium text-foreground">
                    {formatRupiah(detailRecord.cost_idr)}
                  </dd>
                </div>
              </div>
              {detailRecord.created_at && (
                <div>
                  <dt className="text-xs text-muted-foreground">Dicatat pada</dt>
                  <dd className="text-foreground">{formatDateTime(detailRecord.created_at)}</dd>
                </div>
              )}
            </dl>
          )}
        </Modal>
      )}
    </div>
  );
}
