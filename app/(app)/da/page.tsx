"use client";

import { Can } from "@/components/can";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import { Avatar } from "@/shared/components/design-system/avatar";
import { Modal } from "@/shared/components/design-system/modal";
import { EmptyState } from "@/shared/components/design-system/empty-state";
import { ErrorState } from "@/shared/components/design-system/error-state";
import { Skeleton } from "@/shared/components/design-system/skeleton";
import { formatDate, formatDateTime } from "@/lib/format";
import { useStore } from "@/lib/store";
import { useDemoMode } from "@/lib/demo-role";
import { syncPatients, useSyncedModules } from "@/lib/remote-sync";
import {
  daService,
  type BackendCustodyEntry,
  type BackendCustodyVerification,
  type BackendDaTest,
  type DaTestType,
} from "@/lib/services/da.service";
import { latestDaResult } from "@/features/dna/results";
import {
  FlaskConical,
  Plus,
  CheckCircle,
  Clock,
  AlertTriangle,
  ShieldCheck,
  Search,
  Eye,
  TestTube,
} from "lucide-react";

const STATUS_VARIANT: Record<string, "success" | "danger" | "warning" | "default" | "info"> = {
  REGISTERED: "warning",
  SAMPLE_COLLECTED: "info",
  SCREENING_COMPLETED: "info",
  CONFIRMATION_PENDING: "warning",
  FINALIZED: "success",
};

const TEST_TYPE_OPTIONS: Array<{ value: DaTestType; label: string }> = [
  { value: "PRE_EMPLOYMENT", label: "Pre-Employment" },
  { value: "RANDOM_INSPECTION", label: "Random Inspection" },
  { value: "POST_INCIDENT", label: "Post-Incident" },
  { value: "FOR_CAUSE", label: "For Cause" },
];

const CUSTODY_ACTION_LABEL: Record<string, string> = {
  SAMPLE_COLLECTED_AND_SEALED: "Sampel dikumpulkan & disegel",
  HANDED_TO_COURIER: "Diserahkan ke kurir",
  RECEIVED_BY_LAB: "Diterima oleh laboratorium",
  ANALYSIS_STARTED: "Analisis dimulai",
  ANALYSIS_COMPLETED: "Analisis selesai",
  RESULTS_REPORTED: "Hasil dilaporkan",
  STORED: "Disimpan",
  DISPOSED: "Dibuang",
};

function CustodyTimeline({ entries }: { entries: BackendCustodyEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="text-xs text-muted-foreground italic">Belum ada chain of custody tercatat.</p>
    );
  }
  return (
    <div className="space-y-0">
      {entries.map((entry, i) => (
        <div key={entry.id} className="flex gap-3">
          <div className="flex flex-col items-center">
            <div
              className={`mt-1 size-3 rounded-full border-2 ${
                i === 0 ? "border-success-500 bg-success-100" : "border-border bg-muted"
              }`}
            />
            {i < entries.length - 1 && (
              <div className="w-px flex-1 border-l border-border" />
            )}
          </div>
          <div className="pb-3">
            <p className="text-xs font-medium text-text-secondary">
              {CUSTODY_ACTION_LABEL[entry.action] ?? entry.action}
            </p>
            <p className="text-xs text-muted-foreground">
              {entry.from_party} → {entry.to_party}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDateTime(entry.event_at)} ·{" "}
              <span className="font-mono text-[10px]">
                #{entry.signature_hash.slice(0, 12)}…
              </span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function DAPage() {
  const { role } = useDemoMode();
  const canIssueCertificate = role === "dokter-oh" || role === "admin";
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const employees = useStore((s) => s.employees);
  const [tests, setTests] = useState<BackendDaTest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useSyncedModules(() => syncPatients(1, 100));

  // Create Test + Sample Modal
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState<{
    employeeId: string;
    testType: DaTestType;
    registerSampleNow: boolean;
    sampleNo: string;
    specimenType: string;
  }>({
    employeeId: "",
    testType: "RANDOM_INSPECTION",
    registerSampleNow: true,
    sampleNo: "",
    specimenType: "URINE",
  });

  // Register Sample on Existing REGISTERED Test Modal
  const [sampleModalTest, setSampleModalTest] = useState<BackendDaTest | null>(null);
  const [sampleForm, setSampleForm] = useState({ sampleNo: "", specimenType: "URINE" });
  const [sampleError, setSampleError] = useState<string | null>(null);

  // Chain of Custody Modal
  const [showCustodyModal, setShowCustodyModal] = useState(false);
  const [selectedTest, setSelectedTest] = useState<BackendDaTest | null>(null);
  const [custodyForm, setCustodyForm] = useState({
    fromParty: "",
    toParty: "",
    action: "",
  });
  const [custodyBusy, setCustodyBusy] = useState(false);
  const [custodyError, setCustodyError] = useState<string | null>(null);

  // Submit Result Modal (Screening & Confirmation)
  const [resultModalTest, setResultModalTest] = useState<BackendDaTest | null>(null);
  const [resultForm, setResultForm] = useState({
    screeningResult: "NEGATIVE",
    confirmationResult: "",
    confirmed: false,
  });
  const [resultError, setResultError] = useState<string | null>(null);

  // Verify Custody Integrity Modal
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<BackendCustodyVerification | null>(null);

  // Detail Modal (GET /da/tests/:id)
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTest, setDetailTest] = useState<BackendDaTest | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: { page?: number; limit?: number; status?: string } = {
        page: 1,
        limit: 100,
      };
      if (statusFilter) params.status = statusFilter;
      const res = await daService.getTests(params);
      setTests(res.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data tes D&A.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleSubmit = async () => {
    if (!formData.employeeId) {
      setMsg("Pilih pekerja terlebih dahulu.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const daTest = await daService.createTest(formData.employeeId, formData.testType);
      if (formData.registerSampleNow) {
        const barcode =
          formData.sampleNo.trim() ||
          `SMP-${new Date().getFullYear()}-LNG-${String(Date.now()).slice(-6)}`;
        await daService.createSample(
          daTest.id,
          barcode,
          (formData.specimenType || "URINE").toUpperCase()
        );
      }
      setShowModal(false);
      setFormData({
        employeeId: "",
        testType: "RANDOM_INSPECTION",
        registerSampleNow: true,
        sampleNo: "",
        specimenType: "URINE",
      });
      setMsg("Tes D&A berhasil didaftarkan di backend.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Gagal mendaftarkan tes ke backend.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSample = async () => {
    if (!sampleModalTest) return;
    const barcode =
      sampleForm.sampleNo.trim() ||
      `SMP-${new Date().getFullYear()}-LNG-${String(Date.now()).slice(-6)}`;
    setBusy(true);
    setSampleError(null);
    try {
      await daService.createSample(
        sampleModalTest.id,
        barcode,
        sampleForm.specimenType.toUpperCase()
      );
      setSampleModalTest(null);
      setSampleForm({ sampleNo: "", specimenType: "URINE" });
      setMsg(`Sampel ${barcode} berhasil didaftarkan dan genesis Chain of Custody tercatat.`);
      await load();
    } catch (e) {
      setSampleError(e instanceof Error ? e.message : "Gagal mendaftarkan sampel.");
    } finally {
      setBusy(false);
    }
  };

  const openResultModal = (test: BackendDaTest) => {
    const latest = latestDaResult(test);
    setResultModalTest(test);
    setResultForm({
      screeningResult: latest?.screening_result ?? "NEGATIVE",
      confirmationResult: latest?.confirmation_result ?? "",
      confirmed: test.status === "CONFIRMATION_PENDING" ? true : Boolean(latest?.confirmed),
    });
    setResultError(null);
  };

  const handleSaveResult = async () => {
    if (!resultModalTest) return;
    if (!resultForm.screeningResult.trim()) {
      setResultError("Hasil screening wajib diisi.");
      return;
    }
    setBusy(true);
    setResultError(null);
    try {
      await daService.submitResults(
        resultModalTest.id,
        resultForm.screeningResult.trim(),
        resultForm.confirmationResult.trim() || undefined,
        resultForm.confirmed
      );
      setResultModalTest(null);
      setMsg("Hasil uji D&A tersimpan di backend.");
      await load();
    } catch (e) {
      setResultError(e instanceof Error ? e.message : "Gagal menyimpan hasil uji.");
    } finally {
      setBusy(false);
    }
  };

  const handleCertify = async (testId: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await daService.issueCertificate(testId);
      setMsg("Sertifikat D&A diterbitkan oleh backend.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Gagal menerbitkan sertifikat.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustody = async () => {
    if (!selectedTest) return;
    const sample = selectedTest.samples?.[0];
    if (!sample) {
      setCustodyError("Tidak ada sampel pada tes ini.");
      return;
    }
    if (!custodyForm.fromParty || !custodyForm.toParty || !custodyForm.action) {
      setCustodyError("Semua field wajib diisi.");
      return;
    }
    setCustodyBusy(true);
    setCustodyError(null);
    try {
      await daService.addCustody(
        sample.id,
        custodyForm.fromParty.trim(),
        custodyForm.toParty.trim(),
        custodyForm.action
      );
      setShowCustodyModal(false);
      setCustodyForm({ fromParty: "", toParty: "", action: "" });
      setMsg("Chain of custody ditambahkan.");
      await load();
    } catch (e) {
      setCustodyError(e instanceof Error ? e.message : "Gagal menambahkan custody.");
    } finally {
      setCustodyBusy(false);
    }
  };

  const handleVerifyCustody = async (sampleId: string) => {
    setVerifyModalOpen(true);
    setVerifyLoading(true);
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const res = await daService.verifyCustody(sampleId);
      setVerifyResult(res);
    } catch (e) {
      setVerifyError(e instanceof Error ? e.message : "Gagal memverifikasi chain of custody.");
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleOpenDetail = async (testId: string) => {
    setDetailModalOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailTest(null);
    try {
      const data = await daService.getTest(testId);
      setDetailTest(data);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal memuat detail tes D&A.");
    } finally {
      setDetailLoading(false);
    }
  };

  const filtered = tests.filter((t) => {
    if (!search) return true;
    const q = search.toLowerCase();
    const patientName = t.patient?.full_name ?? "";
    const mrn = t.patient?.medical_record_no ?? "";
    const sampleNos = (t.samples ?? []).map((s) => s.sample_no ?? "").join(" ");
    return (
      patientName.toLowerCase().includes(q) ||
      mrn.toLowerCase().includes(q) ||
      t.id.toLowerCase().includes(q) ||
      (t.test_type ?? "").toLowerCase().includes(q) ||
      sampleNos.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Drug &amp; Alcohol Test</h1>
          <p className="text-sm text-muted-foreground">
            Kelola tes D&amp;A dengan chain of custody kriptografis HMAC-SHA256
          </p>
        </div>
        <Can action="da.manage">
          <Button onClick={() => setShowModal(true)}>
            <Plus className="size-4" />
            Tes Baru
          </Button>
        </Can>
      </div>

      {msg && (
        <div className="rounded-xl bg-muted p-3 text-sm text-text-secondary">{msg}</div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="w-full sm:max-w-xs">
          <Input
            placeholder="Cari pekerja / MRN / barcode / ID tes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search />}
          />
        </div>
        <Select
          aria-label="Filter status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: "", label: "Semua Status" },
            { value: "REGISTERED", label: "Registered" },
            { value: "SAMPLE_COLLECTED", label: "Sample Collected" },
            { value: "SCREENING_COMPLETED", label: "Screening Completed" },
            { value: "CONFIRMATION_PENDING", label: "Confirmation Pending" },
            { value: "FINALIZED", label: "Finalized" },
          ]}
        />
      </div>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex size-10 items-center justify-center rounded-xl bg-warning-100 text-warning-600">
              <Clock className="size-5" />
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">
                {tests.filter((t) => t.status !== "FINALIZED").length}
              </p>
              <p className="text-xs text-muted-foreground">Dalam Proses</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex size-10 items-center justify-center rounded-xl bg-info-100 text-info-600">
              <CheckCircle className="size-5" />
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">
                {tests.filter((t) => t.status === "FINALIZED").length}
              </p>
              <p className="text-xs text-muted-foreground">Finalized</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex size-10 items-center justify-center rounded-xl bg-success-100 text-success-600">
              <FlaskConical className="size-5" />
            </div>
            <div>
              <p className="text-xl font-semibold text-foreground">
                {tests.filter((t) => t.certificate).length}
              </p>
              <p className="text-xs text-muted-foreground">Certified</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {loading && (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      {!loading && error && (
        <ErrorState title="Gagal memuat data" message={error} onRetry={load} />
      )}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          title="Belum ada tes D&A"
          description="Daftar tes D&A akan muncul setelah didaftarkan."
          icon={FlaskConical}
        />
      )}

      {!loading && !error && (
        <div className="space-y-3">
          {filtered.map((test) => {
            const emp = employees.find((e) => e.id === test.patient_id);
            const sample = test.samples?.[0];
            const custodyEntries = sample?.custody_chain ?? [];
            const hasCustody = custodyEntries.length > 0;
            const isFinalized = test.status === "FINALIZED";
            const hasCertificate = !!test.certificate;
            const latestResult = latestDaResult(test);
            const screeningResult = latestResult?.screening_result;
            const confirmationResult = latestResult?.confirmation_result;
            const canSubmitResults =
              test.status === "SAMPLE_COLLECTED" ||
              test.status === "SCREENING_COMPLETED" ||
              test.status === "CONFIRMATION_PENDING";

            return (
              <Card key={test.id} className="p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex items-start gap-3">
                    <Avatar name={emp?.fullName ?? test.patient?.full_name ?? "?"} />
                    <div className="space-y-1">
                      <p className="font-medium text-foreground">
                        {emp?.fullName ?? test.patient?.full_name ?? "Unknown"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {test.patient?.medical_record_no ?? test.patient_id ?? "—"} ·{" "}
                        {formatDate(test.created_at ?? "")}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={STATUS_VARIANT[test.status ?? ""] ?? "default"}>
                          {test.status}
                        </Badge>
                        {test.test_type && <Badge variant="info">{test.test_type}</Badge>}
                        {sample?.sample_no && (
                          <Badge variant="default">
                            <ShieldCheck className="mr-1 size-3" />
                            {sample.sample_no}
                          </Badge>
                        )}
                        {(screeningResult || confirmationResult) && !revealedIds[test.id] && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({ ...prev, [test.id]: true }))
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground hover:bg-muted/80"
                          >
                            <Eye className="size-3" />
                            Tampilkan Hasil
                          </button>
                        )}
                        {revealedIds[test.id] && screeningResult && (
                          <Badge
                            variant={
                              screeningResult === "NON_NEGATIVE" ? "danger" : "success"
                            }
                          >
                            Screening: {screeningResult}
                          </Badge>
                        )}
                        {revealedIds[test.id] && confirmationResult && (
                          <Badge
                            variant={
                              confirmationResult === "NEGATIVE" ? "success" : "danger"
                            }
                          >
                            Konfirmasi: {confirmationResult}
                          </Badge>
                        )}
                        {hasCertificate && (
                          <Badge variant="success">
                            <CheckCircle className="mr-1 size-3" />
                            Sertifikat
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleOpenDetail(test.id)}
                    >
                      <Eye className="size-3.5" />
                      Detail
                    </Button>
                    <Can action="da.manage">
                      {!sample && !isFinalized && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSampleModalTest(test);
                            setSampleForm({ sampleNo: "", specimenType: "URINE" });
                            setSampleError(null);
                          }}
                        >
                          <TestTube className="size-3.5" />
                          Daftar Sampel
                        </Button>
                      )}
                    </Can>
                    {sample && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleVerifyCustody(sample.id)}
                      >
                        <ShieldCheck className="size-3.5" />
                        Verifikasi Custody
                      </Button>
                    )}
                    <Can action="da.manage">
                      {sample && !isFinalized && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedTest(test);
                            setShowCustodyModal(true);
                            setCustodyError(null);
                          }}
                        >
                          <Plus className="size-3.5" />
                          Custody
                        </Button>
                      )}
                    </Can>
                    <Can action="da.manage">
                      {canSubmitResults && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openResultModal(test)}
                          disabled={busy}
                        >
                          <CheckCircle className="size-3.5" />
                          {test.status === "CONFIRMATION_PENDING"
                            ? "Input Konfirmasi"
                            : "Input Hasil"}
                        </Button>
                      )}
                    </Can>
                    {canIssueCertificate && isFinalized && !hasCertificate && (
                      <Button
                        size="sm"
                        onClick={() => handleCertify(test.id)}
                        disabled={busy}
                      >
                        <CheckCircle className="size-3.5" />
                        Terbitkan Sertifikat
                      </Button>
                    )}
                  </div>
                </div>

                {hasCustody && (
                  <div className="mt-4 rounded-xl border border-border p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <ShieldCheck className="size-4 text-muted-foreground" />
                      <h3 className="text-xs font-semibold text-text-secondary">
                        Chain of Custody ({custodyEntries.length} event)
                      </h3>
                    </div>
                    <CustodyTimeline entries={custodyEntries} />
                  </div>
                )}

                {test.status === "CONFIRMATION_PENDING" && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-sm text-danger-700">
                    <AlertTriangle className="size-4 shrink-0" />
                    <span>
                      Hasil screening non-negatif — menunggu confirmation test dari lab
                      terakreditasi sebelum finalisasi.
                    </span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Test Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Tes D&A Baru"
        size="md"
      >
        <div className="space-y-4">
          <Select
            label="Pekerja"
            value={formData.employeeId}
            onChange={(e) => setFormData((f) => ({ ...f, employeeId: e.target.value }))}
            placeholder="Pilih pekerja"
            options={employees.map((e) => ({
              value: e.id,
              label: `${e.fullName} (${e.employeeId})`,
            }))}
          />
          <Select
            label="Jenis Tes D&A"
            value={formData.testType}
            onChange={(e) =>
              setFormData((f) => ({ ...f, testType: e.target.value as DaTestType }))
            }
            options={TEST_TYPE_OPTIONS}
          />
          <label className="flex items-center gap-2 text-sm text-text-secondary">
            <input
              type="checkbox"
              checked={formData.registerSampleNow}
              onChange={(e) =>
                setFormData((f) => ({ ...f, registerSampleNow: e.target.checked }))
              }
              className="size-4 rounded border-input"
            />
            Sekaligus daftarkan tabung spesimen (segel + genesis Chain of Custody)
          </label>
          {formData.registerSampleNow && (
            <>
              <Input
                label="Nomor Barcode Sampel (opsional — auto-generate jika kosong)"
                value={formData.sampleNo}
                onChange={(e) => setFormData((f) => ({ ...f, sampleNo: e.target.value }))}
                placeholder="Contoh: SMP-2026-LNG-0001"
              />
              <Select
                label="Jenis Spesimen"
                value={formData.specimenType}
                onChange={(e) =>
                  setFormData((f) => ({ ...f, specimenType: e.target.value }))
                }
                options={[
                  { value: "URINE", label: "Urine" },
                  { value: "BLOOD", label: "Blood" },
                  { value: "HAIR", label: "Hair" },
                  { value: "SALIVA", label: "Saliva" },
                ]}
              />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowModal(false)}>
              Batal
            </Button>
            <Can action="da.manage">
              <Button onClick={handleSubmit} loading={busy} disabled={busy}>
                Simpan
              </Button>
            </Can>
          </div>
        </div>
      </Modal>

      {/* Register Sample Modal */}
      <Modal
        open={Boolean(sampleModalTest)}
        onClose={() => setSampleModalTest(null)}
        title="Daftarkan Sampel Spesimen"
        description={
          sampleModalTest
            ? `Pekerja: ${sampleModalTest.patient?.full_name ?? sampleModalTest.patient_id}`
            : ""
        }
      >
        <div className="space-y-4">
          <Input
            label="Barcode Sampel (kosongkan untuk auto-generate)"
            value={sampleForm.sampleNo}
            onChange={(e) => setSampleForm((f) => ({ ...f, sampleNo: e.target.value }))}
            placeholder="SMP-2026-LNG-XXXX"
          />
          <Select
            label="Jenis Spesimen"
            value={sampleForm.specimenType}
            onChange={(e) => setSampleForm((f) => ({ ...f, specimenType: e.target.value }))}
            options={[
              { value: "URINE", label: "Urine" },
              { value: "BLOOD", label: "Blood" },
              { value: "HAIR", label: "Hair" },
              { value: "SALIVA", label: "Saliva" },
            ]}
          />
          {sampleError && <p className="text-xs text-danger-600">{sampleError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSampleModalTest(null)}>
              Batal
            </Button>
            <Button onClick={handleRegisterSample} loading={busy}>
              Simpan Sampel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Submit Results Modal */}
      <Modal
        open={Boolean(resultModalTest)}
        onClose={() => setResultModalTest(null)}
        title="Input Hasil Uji D&A"
        description={
          resultModalTest
            ? `${resultModalTest.patient?.full_name ?? "Pekerja"} · Status saat ini: ${resultModalTest.status}`
            : ""
        }
      >
        <div className="space-y-4">
          <Select
            label="Hasil Screening"
            value={resultForm.screeningResult}
            onChange={(e) =>
              setResultForm((f) => ({ ...f, screeningResult: e.target.value }))
            }
            options={[
              { value: "NEGATIVE", label: "NEGATIVE" },
              { value: "NON_NEGATIVE", label: "NON_NEGATIVE (Perlu Konfirmasi)" },
            ]}
          />
          <Input
            label="Hasil Konfirmasi Lab Terakreditasi (opsional)"
            value={resultForm.confirmationResult}
            onChange={(e) =>
              setResultForm((f) => ({ ...f, confirmationResult: e.target.value }))
            }
            placeholder="Contoh: NEGATIVE / POSITIVE_AMP / POSITIVE_THC"
          />
          <label className="flex items-center gap-2 text-sm text-text-secondary">
            <input
              type="checkbox"
              checked={resultForm.confirmed}
              onChange={(e) =>
                setResultForm((f) => ({ ...f, confirmed: e.target.checked }))
              }
              className="size-4 rounded border-input"
            />
            Tandai sebagai sudah terkonfirmasi (memfinalisasi tes ke status FINALIZED)
          </label>
          {resultError && <p className="text-xs text-danger-600">{resultError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setResultModalTest(null)}>
              Batal
            </Button>
            <Button onClick={handleSaveResult} loading={busy}>
              Simpan Hasil
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Custody Modal */}
      <Modal
        open={showCustodyModal}
        onClose={() => setShowCustodyModal(false)}
        title="Tambah Chain of Custody"
        description={
          selectedTest ? `Sample: ${selectedTest.samples?.[0]?.sample_no ?? "?"}` : ""
        }
      >
        <div className="space-y-4">
          <Input
            label="Dari (From Party)"
            value={custodyForm.fromParty}
            onChange={(e) => setCustodyForm((f) => ({ ...f, fromParty: e.target.value }))}
            placeholder="Contoh: Officer Rudi (Collector)"
          />
          <Input
            label="Ke (To Party)"
            value={custodyForm.toParty}
            onChange={(e) => setCustodyForm((f) => ({ ...f, toParty: e.target.value }))}
            placeholder="Contoh: Courier JNE Express Secure"
          />
          <Select
            label="Aksi"
            value={custodyForm.action}
            onChange={(e) => setCustodyForm((f) => ({ ...f, action: e.target.value }))}
            options={[
              { value: "", label: "-- Pilih aksi --" },
              { value: "HANDED_TO_COURIER", label: "Handed to Courier" },
              { value: "RECEIVED_BY_LAB", label: "Received by Lab" },
              { value: "ANALYSIS_STARTED", label: "Analysis Started" },
              { value: "ANALYSIS_COMPLETED", label: "Analysis Completed" },
              { value: "RESULTS_REPORTED", label: "Results Reported" },
              { value: "STORED", label: "Stored" },
              { value: "DISPOSED", label: "Disposed" },
            ]}
          />
          {custodyError && <p className="text-xs text-danger-600">{custodyError}</p>}
          <div className="flex items-start gap-2 rounded-lg bg-info-50 p-3 text-xs text-info-700">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            <p>
              Setiap event dicatat dengan HMAC-SHA256 signature chain yang terhubung
              dengan event sebelumnya. Data tidak dapat diubah setelah tercatat.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowCustodyModal(false)}>
              Batal
            </Button>
            <Button onClick={handleAddCustody} disabled={custodyBusy}>
              {custodyBusy ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Verify Custody Integrity Modal */}
      <Modal
        open={verifyModalOpen}
        onClose={() => setVerifyModalOpen(false)}
        title="Verifikasi Integritas Chain of Custody"
        size="lg"
      >
        <div className="space-y-4">
          {verifyLoading && <Skeleton className="h-24 w-full" />}
          {verifyError && (
            <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">
              {verifyError}
            </div>
          )}
          {!verifyLoading && verifyResult && (
            <>
              <div
                className={`rounded-xl border p-4 text-sm ${
                  (verifyResult.isValid ?? verifyResult.valid)
                    ? "border-success-200 bg-success-50 text-success-800"
                    : "border-danger-200 bg-danger-50 text-danger-800"
                }`}
              >
                <p className="font-semibold">
                  {(verifyResult.isValid ?? verifyResult.valid)
                    ? "Rantai HMAC-SHA256 Valid & Tidak Dimodifikasi"
                    : "PERINGATAN: Integritas Chain of Custody Tidak Valid"}
                </p>
                <p className="mt-1 text-xs">
                  Sampel: {verifyResult.sampleNo ?? verifyResult.sampleId ?? "—"} · Total
                  Event: {verifyResult.totalEvents ?? 0}
                  {verifyResult.brokenAtStep != null
                    ? ` · Putus pada langkah #${verifyResult.brokenAtStep}`
                    : ""}
                </p>
                {verifyResult.message && (
                  <p className="mt-1 text-xs">{verifyResult.message}</p>
                )}
              </div>

              {verifyResult.auditTrail && verifyResult.auditTrail.length > 0 && (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {verifyResult.auditTrail.map((step) => (
                    <div
                      key={step.eventId}
                      className="rounded-lg border border-border p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          #{step.step} · {CUSTODY_ACTION_LABEL[step.action] ?? step.action}
                        </span>
                        <Badge variant={step.isValid ? "success" : "danger"}>
                          {step.isValid ? "VALID" : "INVALID"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {step.fromParty} → {step.toParty} · {formatDateTime(step.eventAt)}
                      </p>
                      <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">
                        {step.signatureHash}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="flex justify-end">
            <Button variant="ghost" onClick={() => setVerifyModalOpen(false)}>
              Tutup
            </Button>
          </div>
        </div>
      </Modal>

      {/* Detail Test Modal (GET /da/tests/:id) */}
      <Modal
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title="Detail Tes D&A"
        size="lg"
      >
        <div className="space-y-4">
          {detailLoading && <Skeleton className="h-32 w-full" />}
          {detailError && (
            <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">
              {detailError}
            </div>
          )}
          {!detailLoading && detailTest && (
            <div className="space-y-4 text-sm">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">ID Tes</dt>
                  <dd className="font-mono text-xs">{detailTest.id}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Status</dt>
                  <dd>
                    <Badge variant={STATUS_VARIANT[detailTest.status ?? ""] ?? "default"}>
                      {detailTest.status}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Pekerja</dt>
                  <dd className="font-medium">
                    {detailTest.patient?.full_name ?? "—"} (
                    {detailTest.patient?.medical_record_no ?? "—"})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Jenis Tes</dt>
                  <dd>{detailTest.test_type ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Waktu Pengambilan</dt>
                  <dd>{formatDateTime(detailTest.collected_at ?? "")}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Sertifikat</dt>
                  <dd>
                    {detailTest.certificate
                      ? `Terbit (${formatDateTime(detailTest.certificate.issued_at ?? "")}) · Doc: ${detailTest.certificate.document_id ?? "—"}`
                      : "Belum diterbitkan"}
                  </dd>
                </div>
              </dl>

              {detailTest.results && detailTest.results.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Riwayat Hasil Uji ({detailTest.results.length})
                  </p>
                  {detailTest.results.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg border border-border p-3 text-xs"
                    >
                      <p>
                        Screening: <strong>{r.screening_result ?? "—"}</strong> ·
                        Konfirmasi: <strong>{r.confirmation_result ?? "—"}</strong> ·{" "}
                        {r.confirmed ? "Terkonfirmasi" : "Belum Dikonfirmasi"}
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        Diverifikasi: {formatDateTime(r.verified_at ?? "")}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end">
            <Button variant="ghost" onClick={() => setDetailModalOpen(false)}>
              Tutup
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
