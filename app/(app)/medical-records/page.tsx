"use client";

import { Can } from "@/components/can";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import {
  syncMasterData,
  syncPatients,
  syncQueues,
  syncWorkHealthStatus,
  useSyncedModules,
} from "@/lib/remote-sync";
import { encounterService, type BackendEncounter } from "@/lib/services/encounter.service";
import { integrationService, type SatuSehatFhirBundle } from "@/lib/services/integration.service";
import { patientService } from "@/lib/services/patient.service";
import type { ClinicVisit } from "@/lib/types";
import { Card } from "@/shared/components/design-system/card";
import { Badge } from "@/shared/components/design-system/badge";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Avatar } from "@/shared/components/design-system/avatar";
import { Modal } from "@/shared/components/design-system/modal";
import { Icd10Search } from "@/features/medical-records/components/icd10-search";
import {
  isSoapDraftEmpty,
  parseSoapDraft,
  serializeSoapDraft,
  soapDraftKey,
  soapDraftLabel,
} from "@/features/medical-records/soap-draft";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { Search, FileText, Lock, History, CheckCircle, Eye, Send } from "lucide-react";

const LOCKED_STATUSES = new Set(["LOCKED", "FINAL", "AMENDED", "VOID"]);

export default function MedicalRecordsPage() {
  const { t: translate } = useI18n();
  const visits = useStore((s) => s.visits);
  const employees = useStore((s) => s.employees);
  const diagnoses = useStore((s) => s.diagnoses);
  const workHealthStatus = useStore((s) => s.workHealthStatus);
  const updateVisit = useStore((s) => s.updateVisit);

  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  // Fase 3 — status transaksi SOAP/finalize di lapisan form (di dalam modal)
  const [saving, setSaving] = useState(false);
  const [locking, setLocking] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Addendum — koreksi formal untuk record yang sudah LOCKED.
  const [addendumReason, setAddendumReason] = useState("");
  const [addendumNote, setAddendumNote] = useState("");
  const [savingAddendum, setSavingAddendum] = useState(false);
  const [addendumError, setAddendumError] = useState<string | null>(null);
  const [addendumMsg, setAddendumMsg] = useState<string | null>(null);

  // Rekam medis — data pasien, kunjungan, dan katalog ICD-10 dari backend
  const { loading, error, refetch } = useSyncedModules(async () => {
    await syncPatients(1, 100);
    await syncQueues();
    await syncMasterData();
    await syncWorkHealthStatus(1, 100);
  });

  // Status autosave draft SOAP (per kunjungan).
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const [search, setSearch] = useState("");
  const [selectedVisit, setSelectedVisit] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [soapData, setSoapData] = useState({ subjective: "", objective: "", assessment: "", plan: "" });
  const [selectedDiagnoses, setSelectedDiagnoses] = useState<string[]>([]);
  const [diagnosisNote, setDiagnosisNote] = useState("");
  const [treatment, setTreatment] = useState("");
  const [doctorNote, setDoctorNote] = useState("");
  const [discoveredIcd10, setDiscoveredIcd10] = useState<Record<string, { id: string; code: string; description: string }>>({});

  // Detail Encounter + SATUSEHAT FHIR R4 Preview & Submit
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailEncounter, setDetailEncounter] = useState<BackendEncounter | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [fhirBundle, setFhirBundle] = useState<SatuSehatFhirBundle | null>(null);
  const [fhirLoading, setFhirLoading] = useState(false);
  const [fhirSubmitMsg, setFhirSubmitMsg] = useState<string | null>(null);
  const [fhirError, setFhirError] = useState<string | null>(null);

  const filtered = visits.filter((v) => {
    const emp = employees.find((e) => e.id === v.employeeId);
    const q = search.toLowerCase();
    return !q || v.visitNumber.toLowerCase().includes(q) || emp?.fullName.toLowerCase().includes(q);
  });

  const visit = visits.find((v) => v.id === selectedVisit);
  const visitEmployee = visit ? employees.find((e) => e.id === visit.employeeId) : null;

  const openSOAP = async (visitId: string) => {
    const v = visits.find((vis) => vis.id === visitId);
    if (!v) return;
    // Muat jejak encounter backend (id + status LOCKED) sebelum form dibuka,
    // supaya record terkunci langsung tampil read-only.
    try {
      await resolveEncounter(v, false);
    } catch {
      /* tidak fatal — form tetap dibuka dengan state lokal */
    }
    setSelectedVisit(visitId);
    setSoapData({
      subjective: v.chiefComplaint || "",
      objective: v.initialExam || "",
      assessment: v.diagnosisNote || "",
      plan: v.treatment || "",
    });
    setSelectedDiagnoses(v.diagnosisIds || []);
    setDiagnosisNote(v.diagnosisNote || "");
    setTreatment(v.treatment || "");
    setDoctorNote(v.doctorNote || "");
    setFormError(null);
    setAddendumReason("");
    setAddendumNote("");
    setAddendumError(null);
    setAddendumMsg(null);

    // Pulihkan draft lokal bila dokter sebelumnya mengetik tanpa menyimpan.
    const restored = loadSoapDraft(visitId);
    if (restored && !isSoapDraftEmpty(restored)) {
      setSoapData({
        subjective: restored.subjective,
        objective: restored.objective,
        assessment: restored.assessment,
        plan: restored.plan,
      });
      setSelectedDiagnoses(restored.diagnosisIds);
      setDiagnosisNote(restored.assessment);
      setTreatment(restored.plan);
      setDraftSavedAt(restored.savedAt);
      setDraftRestored(true);
    } else {
      setDraftSavedAt(null);
      setDraftRestored(false);
    }

    setShowModal(true);
  };

  /** Baca draft SOAP tersimpan untuk satu kunjungan. */
  const loadSoapDraft = (visitId: string) => {
    if (typeof window === "undefined") return null;
    return parseSoapDraft(window.localStorage.getItem(soapDraftKey(visitId)));
  };

  const clearSoapDraft = (visitId: string) => {
    if (typeof window !== "undefined") window.localStorage.removeItem(soapDraftKey(visitId));
    setDraftSavedAt(null);
    setDraftRestored(false);
  };

  const selectedVisitRecord = visits.find((v) => v.id === selectedVisit);
  const isLocked = selectedVisitRecord?.recordStatus === "LOCKED";

  // Autosave draft SOAP (debounce 800 ms) selama modal terbuka dan record belum
  // terkunci. Draft lokal tidak pernah dianggap tersimpan di backend.
  useEffect(() => {
    if (!showModal || isLocked || !selectedVisit) return;
    const payload = {
      visitId: selectedVisit,
      subjective: soapData.subjective,
      objective: soapData.objective,
      assessment: diagnosisNote,
      plan: treatment,
      diagnosisIds: selectedDiagnoses,
    };
    if (isSoapDraftEmpty(payload)) return;

    const visitId = selectedVisit;
    const timer = setTimeout(() => {
      const savedAt = new Date().toISOString();
      if (typeof window !== "undefined") {
        window.localStorage.setItem(soapDraftKey(visitId), serializeSoapDraft({ ...payload, savedAt }));
      }
      setDraftSavedAt(savedAt);
    }, 800);
    return () => clearTimeout(timer);
  }, [showModal, isLocked, selectedVisit, soapData, diagnosisNote, treatment, selectedDiagnoses]);

  // Riwayat ringkas pasien: kunjungan sebelumnya + status FTW terkini.
  const historyVisits = visitEmployee
    ? visits.filter((v) => v.employeeId === visitEmployee.id && v.id !== visit?.id).slice(0, 3)
    : [];
  const patientFtw = visitEmployee
    ? workHealthStatus.find((w) => w.employeeId === visitEmployee.id)
    : undefined;

  const applyEncounter = (
    visitId: string,
    enc: { id: string; status?: string; locked_at?: string | null }
  ) => {
    const isEncLocked = LOCKED_STATUSES.has(String(enc.status ?? "").toUpperCase());
    updateVisit(visitId, {
      encounterId: enc.id,
      recordStatus: isEncLocked ? "LOCKED" : "DRAFT",
      lockedAt: enc.locked_at ?? undefined,
    });
  };

  /**
   * Fase 3 — Queue → Visit: kunjungan dari antrean hanya punya ticket id,
   * bukan encounter id. Encounter yang SUDAH ADA untuk appointment dipakai
   * ulang; baru dibuat bila benar-benar belum ada.
   *
   * Pencarian wajib karena backend memberlakukan unique constraint pada
   * `appointment_id` — create membabi-buta akan ditolak dan SOAP gagal tersimpan.
   * Jalur baca satu-satunya: GET /patients/:id/profile → clinical_encounters.
   */
  const resolveEncounter = async (v: ClinicVisit, create: boolean): Promise<string | null> => {
    if (v.encounterId) return v.encounterId;
    if (!v.employeeId) {
      if (!create) return null;
      throw new Error("Kunjungan tidak memiliki pasien terkait — encounter tidak dapat dibuka.");
    }

    if (v.appointmentId) {
      try {
        const existing = (await patientService.getClinicalEncounters(v.employeeId)).find(
          (e) => e.appointment_id === v.appointmentId
        );
        if (existing) {
          applyEncounter(v.id, existing);
          return existing.id;
        }
      } catch {
        /* bukan user medis / gagal baca — lanjut ke pembuatan */
      }
    }

    if (!create) return null;
    const enc = await encounterService.openEncounter(v.employeeId, v.appointmentId || undefined);
    applyEncounter(v.id, enc);
    return enc.id;
  };

  const resolveIcd10Code = (id: string): string | undefined =>
    diagnoses.find((d) => d.id === id)?.code ?? discoveredIcd10[id]?.code ?? (id.includes(".") || /^[A-Z]\d{2}/i.test(id) ? id : undefined);

  const soapPayload = () => {
    const codes = selectedDiagnoses
      .map(resolveIcd10Code)
      .filter((c): c is string => Boolean(c));
    return {
      subjective: soapData.subjective || undefined,
      objective: soapData.objective || undefined,
      assessment: diagnosisNote || undefined,
      plan: treatment || undefined,
      primaryIcd10: codes[0],
      secondaryIcd10Codes: codes.length > 1 ? codes.slice(1) : undefined,
    };
  };

  const openEncounterDetail = async (v: ClinicVisit) => {
    const encId = v.encounterId ?? (await resolveEncounter(v, false).catch(() => null));
    setDetailOpen(true);
    setDetailEncounter(null);
    setDetailError(null);
    setFhirBundle(null);
    setFhirSubmitMsg(null);
    setFhirError(null);
    if (!encId) {
      setDetailError("Kunjungan ini belum memiliki encounter klinis di backend.");
      return;
    }
    setDetailLoading(true);
    try {
      setDetailEncounter(await encounterService.getEncounter(encId));
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Gagal memuat detail encounter.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handlePreviewFhir = async (encounterId: string) => {
    setFhirLoading(true);
    setFhirError(null);
    setFhirSubmitMsg(null);
    try {
      setFhirBundle(await integrationService.getSatusehatFhirEncounter(encounterId));
    } catch (e) {
      setFhirError(e instanceof Error ? e.message : "Gagal memuat bundle FHIR R4.");
    } finally {
      setFhirLoading(false);
    }
  };

  const handleSubmitSatusehat = async (encounterId: string) => {
    setFhirLoading(true);
    setFhirError(null);
    setFhirSubmitMsg(null);
    try {
      const res = await integrationService.submitSatusehatEncounter(encounterId);
      setFhirSubmitMsg(
        res.message ?? `Encounter berhasil dikirim ke SATUSEHAT (${res.status ?? "SUBMITTED"}).`
      );
    } catch (e) {
      setFhirError(
        e instanceof Error
          ? e.message
          : "Gagal mengirim ke SATUSEHAT (pastikan kredensial Kemenkes terkonfigurasi)."
      );
    } finally {
      setFhirLoading(false);
    }
  };

  /** PUT /clinic/encounters/:id/soap — melempar bila backend menolak (mis. LOCKED). */
  const persistSoap = async (v: ClinicVisit): Promise<string> => {
    const encounterId = await resolveEncounter(v, true);
    if (!encounterId) {
      throw new Error("Encounter kunjungan tidak ditemukan — SOAP tidak dapat disimpan.");
    }
    await encounterService.saveSoap(encounterId, soapPayload());
    return encounterId;
  };

  const localSoapPatch = (): Partial<ClinicVisit> => ({
    chiefComplaint: soapData.subjective,
    initialExam: soapData.objective,
    diagnosisIds: selectedDiagnoses,
    diagnosisNote,
    treatment,
    doctorNote,
    status: "Completed",
  });

  const handleSaveSOAP = async () => {
    if (!selectedVisit) return;
    const v = visits.find((vis) => vis.id === selectedVisit);
    if (!v) return;

    // Guard lapisan UI: record terkunci tidak bisa disimpan ulang sembarangan.
    if (v.recordStatus === "LOCKED") {
      setFormError(
        "Rekam medis terkunci (LOCKED) — tidak dapat diedit. Koreksi formal hanya melalui Addendum."
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const encounterId = await persistSoap(v);
      updateVisit(v.id, localSoapPatch());
      // Data resmi sudah aman di backend → draft lokal tidak diperlukan lagi.
      clearSoapDraft(v.id);
      setSaveMsg(`SOAP tersimpan di backend — encounter ${encounterId}.`);
      setShowModal(false);
    } catch (e) {
      // Gagal = state lokal TIDAK diubah dan modal tetap terbuka (tanpa fake success).
      setFormError(e instanceof Error ? e.message : "SOAP tidak tersimpan di backend.");
    } finally {
      setSaving(false);
    }
  };

  /**
   * POST /clinic/encounters/:id/addendum — koreksi formal setelah record LOCKED.
   * Addendum tidak mengubah isi asli; backend menyimpannya sebagai entri
   * terpisah yang tertelusur (dan tercatat di audit log).
   */
  const handleAddendum = async () => {
    if (!selectedVisitRecord) return;
    const encounterId = selectedVisitRecord.encounterId;
    if (!encounterId) {
      setAddendumError(
        "Encounter backend untuk rekam medis ini tidak ditemukan — addendum tidak dapat dikirim."
      );
      return;
    }
    const reason = addendumReason.trim();
    const note = addendumNote.trim();
    if (!reason || !note) {
      setAddendumError("Alasan dan isi addendum wajib diisi.");
      return;
    }

    setSavingAddendum(true);
    setAddendumError(null);
    setAddendumMsg(null);
    try {
      const res = await encounterService.addendum(encounterId, reason, note);
      setAddendumMsg(
        `Addendum tercatat${res?.addendumId ? ` (ID ${res.addendumId.slice(0, 8)})` : ""} — koreksi tersimpan terpisah dan masuk audit log.`
      );
      setAddendumReason("");
      setAddendumNote("");
    } catch (e) {
      setAddendumError(
        e instanceof Error ? e.message : "Addendum gagal dikirim ke backend."
      );
    } finally {
      setSavingAddendum(false);
    }
  };

  /** Finalize → backend mengunci record (LOCKED). SOAP disimpan dulu. */
  const handleFinalize = async () => {
    if (!selectedVisit) return;
    const v = visits.find((vis) => vis.id === selectedVisit);
    if (!v || v.recordStatus === "LOCKED") return;

    setLocking(true);
    setFormError(null);
    try {
      const encounterId = await persistSoap(v);
      const locked = await encounterService.finalize(encounterId);
      const recordStatus: NonNullable<ClinicVisit["recordStatus"]> = LOCKED_STATUSES.has(
        String(locked?.status ?? "LOCKED").toUpperCase()
      )
        ? "LOCKED"
        : "DRAFT";
      updateVisit(v.id, {
        ...localSoapPatch(),
        recordStatus,
        lockedAt: locked?.locked_at ?? new Date().toISOString(),
      });
      setSaveMsg(
        recordStatus === "LOCKED"
          ? `Rekam medis dikunci permanen (LOCKED) — encounter ${encounterId}. Perubahan lanjutan wajib lewat Addendum.`
          : `Backend tidak mengunci rekam medis (status ${locked?.status ?? "unknown"}).`
      );
      if (recordStatus === "LOCKED") {
        clearSoapDraft(v.id);
        setShowModal(false);
      }
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Finalize gagal — record tidak dikunci.");
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{translate("page.medicalRecords.title")}</h1>
        <p className="text-sm text-muted-foreground">{translate("page.medicalRecords.subtitle")}</p>
      </div>

      {error && (
        <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">
          {translate("medicalRecords.loadError")}: {error}{" "}
          <button className="underline" onClick={refetch}>
            {translate("medicalRecords.retry")}
          </button>
        </div>
      )}
      {saveMsg && (
        <div className="rounded-xl bg-success-50 p-3 text-sm text-success-700">{saveMsg}</div>
      )}
      {loading && !error && (
        <div className="h-10 animate-pulse rounded-xl bg-muted" />
      )}

      <Card className="p-4">
        <div>
          <Input
            placeholder="Cari nomor kunjungan, nama pasien..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search />}
          />
        </div>
      </Card>

      <p className="text-sm text-muted-foreground">{filtered.length} rekam medis</p>

      <div className="space-y-3">
        {filtered.map((v) => {
          const emp = employees.find((e) => e.id === v.employeeId);
          const visitDiagnoses = diagnoses.filter((d) => v.diagnosisIds?.includes(d.id));
          return (
            <Card key={v.id} className="p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <Avatar name={emp?.fullName ?? "?"} />
                  <div>
                    <p className="font-medium text-foreground">{emp?.fullName}</p>
                    <p className="text-xs text-muted-foreground">
                      {v.visitNumber} · {formatDate(v.date)} · {v.time}
                    </p>
                    <p className="text-xs text-muted-foreground">Keluhan: {v.chiefComplaint}</p>
                    {visitDiagnoses.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {visitDiagnoses.map((d) => (
                          <Badge key={d.id} variant="info">{d.code}</Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {v.recordStatus === "LOCKED" ? (
                    <Badge variant="success">
                      <Lock className="size-3" />
                      Terkunci
                    </Badge>
                  ) : (
                    <Badge variant={v.status === "Completed" ? "success" : "warning"}>
                      {v.status}
                    </Badge>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => void openEncounterDetail(v)}>
                    <Eye className="size-3.5" />
                    Detail
                  </Button>
                  <Can action="visits.edit-soap">
                    <Button size="sm" variant="outline" onClick={() => openSOAP(v.id)}>
                      {v.recordStatus === "LOCKED" ? (
                        <>
                          <Lock className="size-3.5" />
                          Lihat
                        </>
                      ) : (
                        <>
                          <FileText className="size-3.5" />
                          SOAP
                        </>
                      )}
                    </Button>
                  </Can>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Rekam Medis SOAP"
        description={visit ? `${visit.visitNumber} — ${visitEmployee?.fullName}` : ""}
        size="lg"
      >
        <div className="space-y-4">
          {/* Ringkasan riwayat pasien — konteks cepat sebelum menulis SOAP. */}
          {visitEmployee && (
            <div className="rounded-xl border border-border bg-muted/60 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <History className="size-4 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">Riwayat {visitEmployee.fullName}</p>
                {patientFtw && (
                  <Badge
                    variant={
                      patientFtw.status === "Fit to Work"
                        ? "success"
                        : patientFtw.status === "Fit with Restriction"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {patientFtw.status}
                  </Badge>
                )}
              </div>
              {patientFtw?.restriction && (
                <p className="mb-2 text-xs text-warning-700">Restriction: {patientFtw.restriction}</p>
              )}
              {historyVisits.length === 0 ? (
                <p className="text-xs text-muted-foreground">{translate("medicalRecords.noPreviousVisits")}</p>
              ) : (
                <ul className="space-y-1">
                  {historyVisits.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                      <span className="font-medium">{formatDate(h.date)}</span>
                      <span>{h.visitNumber}</span>
                      {h.chiefComplaint && <span className="truncate">— {h.chiefComplaint}</span>}
                      {diagnoses
                        .filter((d) => h.diagnosisIds?.includes(d.id))
                        .map((d) => (
                          <Badge key={d.id} variant="info">
                            {d.code}
                          </Badge>
                        ))}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Indikator terkunci — record final hanya bisa dibaca. */}
          {isLocked && (
            <div className="flex items-start gap-2 rounded-xl bg-muted p-3 text-sm text-text-secondary">
              <Lock className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium text-foreground">Rekam medis terkunci (LOCKED)</p>
                <p className="text-xs">
                  Record final tidak dapat diedit. Koreksi hanya melalui Addendum formal.
                </p>
              </div>
            </div>
          )}

          {/* Addendum formal — satu-satunya jalur koreksi untuk record LOCKED. */}
          {isLocked && (
            <Can action="visits.edit-soap">
              <div className="space-y-3 rounded-xl border border-border p-3">
                <div>
                  <h3 className="text-sm font-medium text-foreground">Addendum</h3>
                  <p className="text-xs text-muted-foreground">
                    Isi asli tidak diubah. Addendum disimpan sebagai entri terpisah,
                    tertelusur, dan tercatat di audit log.
                  </p>
                </div>
                <Input
                  label="Alasan koreksi"
                  value={addendumReason}
                  onChange={(e) => setAddendumReason(e.target.value)}
                  placeholder="cth. Koreksi diagnosis utama setelah konfirmasi lab"
                  disabled={savingAddendum}
                />
                <div>
                  <label
                    htmlFor="addendum-note"
                    className="mb-1 block text-sm font-medium text-text-secondary"
                  >
                    Isi addendum
                  </label>
                  <textarea
                    id="addendum-note"
                    className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted"
                    rows={4}
                    value={addendumNote}
                    onChange={(e) => setAddendumNote(e.target.value)}
                    placeholder="Tuliskan koreksi/tambahan yang diperlukan..."
                    disabled={savingAddendum}
                  />
                </div>
                {!selectedVisitRecord?.encounterId && (
                  <p className="text-xs text-warning-700" role="status">
                    Encounter backend belum tersedia untuk rekam medis ini — addendum
                    tidak dapat dikirim.
                  </p>
                )}
                {addendumError && (
                  <p className="text-sm text-danger-700" role="alert">
                    {addendumError}
                  </p>
                )}
                {addendumMsg && (
                  <p className="text-sm text-success-700" role="status">
                    {addendumMsg}
                  </p>
                )}
                <div className="flex justify-end">
                  <Button
                    onClick={() => void handleAddendum()}
                    loading={savingAddendum}
                    disabled={
                      savingAddendum ||
                      !selectedVisitRecord?.encounterId ||
                      !addendumReason.trim() ||
                      !addendumNote.trim()
                    }
                  >
                    <FileText className="size-4" />
                    Kirim Addendum
                  </Button>
                </div>
              </div>
            </Can>
          )}
          <div>
            <h3 className="mb-2 text-sm font-medium text-text-secondary">S — Subjective</h3>
            <Input
              value={soapData.subjective}
              onChange={(e) => setSoapData((s) => ({ ...s, subjective: e.target.value }))}
              placeholder="Keluhan utama..."
              disabled={isLocked}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium text-text-secondary">O — Objective</h3>
            <Input
              value={soapData.objective}
              onChange={(e) => setSoapData((s) => ({ ...s, objective: e.target.value }))}
              placeholder="Hasil pemeriksaan fisik..."
              disabled={isLocked}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium text-text-secondary">A — Assessment</h3>
            <div className="space-y-2">
              {/* Pencarian ICD-10 cepat (kode maupun nama) — bukan daftar gulir. */}
              <Icd10Search
                options={diagnoses.map((d) => ({ id: d.id, code: d.code, description: d.description }))}
                onSelect={(id, opt) => {
                  if (opt) {
                    setDiscoveredIcd10((prev) => ({ ...prev, [id]: opt }));
                  }
                  setSelectedDiagnoses((prev) => (prev.includes(id) ? prev : [...prev, id]));
                }}
                disabled={isLocked}
              />
              {selectedDiagnoses.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {selectedDiagnoses.map((id, idx) => {
                    const d = diagnoses.find((diag) => diag.id === id) ?? discoveredIcd10[id];
                    const codeLabel = d?.code ?? id;
                    return (
                      <Badge
                        key={id}
                        variant={idx === 0 ? "info" : "outline"}
                        className={
                          isLocked
                            ? ""
                            : "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        }
                        role={isLocked ? undefined : "button"}
                        tabIndex={isLocked ? undefined : 0}
                        aria-label={isLocked ? undefined : `Hapus diagnosis ${codeLabel}`}
                        onClick={
                          isLocked
                            ? undefined
                            : () => setSelectedDiagnoses((prev) => prev.filter((x) => x !== id))
                        }
                        onKeyDown={
                          isLocked
                            ? undefined
                            : (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setSelectedDiagnoses((prev) => prev.filter((x) => x !== id));
                                }
                              }
                        }
                      >
                        {idx === 0 ? `Primer: ${codeLabel}` : `Sekunder: ${codeLabel}`}
                        {!isLocked && " ✕"}
                      </Badge>
                    );
                  })}
                </div>
              )}
              <Input
                value={diagnosisNote}
                onChange={(e) => setDiagnosisNote(e.target.value)}
                placeholder="Catatan diagnosis..."
                disabled={isLocked}
              />
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium text-text-secondary">P — Plan</h3>
            <Input
              value={treatment}
              onChange={(e) => setTreatment(e.target.value)}
              placeholder="Rencana pengobatan..."
              disabled={isLocked}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium text-text-secondary">Catatan Dokter</h3>
            <Input
              value={doctorNote}
              onChange={(e) => setDoctorNote(e.target.value)}
              placeholder="Catatan tambahan..."
              disabled={isLocked}
            />
          </div>

          {!isLocked && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <CheckCircle className="size-3.5 text-success-600" aria-hidden="true" />
              {draftRestored ? `${soapDraftLabel(draftSavedAt)} (draft dipulihkan)` : soapDraftLabel(draftSavedAt)}
            </p>
          )}

          {formError && (
            <div className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700">{formError}</div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowModal(false)} disabled={saving || locking}>
              {isLocked ? "Tutup" : "Batal"}
            </Button>
            {!isLocked && (
              <Can action="visits.edit-soap">
                <Button
                  variant="outline"
                  onClick={handleFinalize}
                  loading={locking}
                  disabled={saving || locking}
                >
                  <Lock className="size-4" />
                  Finalize & Kunci
                </Button>
              </Can>
            )}
            {!isLocked && (
              <Can action="visits.edit-soap">
                <Button onClick={handleSaveSOAP} loading={saving} disabled={saving || locking}>
                  Simpan SOAP
                </Button>
              </Can>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Detail Encounter & SATUSEHAT FHIR R4"
        size="lg"
      >
        <div className="space-y-4 text-sm">
          {detailLoading && <p className="text-muted-foreground">Memuat detail encounter...</p>}
          {!detailLoading && detailError && (
            <div className="rounded-xl bg-danger-50 p-3 text-danger-700">{detailError}</div>
          )}
          {!detailLoading && detailEncounter && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted p-3">
                <div>
                  <p className="font-semibold text-foreground">
                    {detailEncounter.patient?.full_name ?? "Pasien"} (
                    {detailEncounter.patient?.medical_record_no ?? "—"})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    ID: {detailEncounter.id} · Tipe: {detailEncounter.encounter_type ?? "OUTPATIENT"}
                  </p>
                </div>
                <Badge
                  variant={
                    LOCKED_STATUSES.has(String(detailEncounter.status).toUpperCase())
                      ? "success"
                      : "warning"
                  }
                >
                  {detailEncounter.status}
                </Badge>
              </div>

              {detailEncounter.vital_sign && (
                <div className="rounded-xl border border-border p-3">
                  <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                    Tanda-Tanda Vital
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div>
                      TD: {detailEncounter.vital_sign.systolic_bp ?? "—"}/
                      {detailEncounter.vital_sign.diastolic_bp ?? "—"} mmHg
                    </div>
                    <div>Nadi: {detailEncounter.vital_sign.pulse ?? "—"} bpm</div>
                    <div>Suhu: {detailEncounter.vital_sign.temperature ?? "—"} °C</div>
                    <div>SpO2: {detailEncounter.vital_sign.spo2 ?? "—"} %</div>
                    <div>TB: {detailEncounter.vital_sign.height_cm ?? "—"} cm</div>
                    <div>BB: {detailEncounter.vital_sign.weight_kg ?? "—"} kg</div>
                    <div>BMI: {detailEncounter.vital_sign.bmi ?? "—"}</div>
                  </div>
                </div>
              )}

              {detailEncounter.soap_note && (
                <div className="rounded-xl border border-border p-3 space-y-1 text-xs">
                  <p className="font-semibold uppercase text-muted-foreground">Catatan SOAP</p>
                  <p><strong>S:</strong> {detailEncounter.soap_note.subjective ?? "—"}</p>
                  <p><strong>O:</strong> {detailEncounter.soap_note.objective ?? "—"}</p>
                  <p><strong>A:</strong> {detailEncounter.soap_note.assessment ?? "—"}</p>
                  <p><strong>P:</strong> {detailEncounter.soap_note.plan ?? "—"}</p>
                </div>
              )}

              {detailEncounter.diagnoses && detailEncounter.diagnoses.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detailEncounter.diagnoses.map((d) => (
                    <Badge key={d.id} variant={d.diagnosis_type === "PRIMARY" ? "info" : "outline"}>
                      {d.icd10?.code ?? "ICD"} — {d.icd10?.description ?? d.icd10?.name ?? ""}
                    </Badge>
                  ))}
                </div>
              )}

              {LOCKED_STATUSES.has(String(detailEncounter.status).toUpperCase()) && (
                <div className="space-y-3 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Interoperabilitas SATUSEHAT (HL7 FHIR R4)
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        loading={fhirLoading}
                        onClick={() => void handlePreviewFhir(detailEncounter.id)}
                      >
                        <FileText className="size-3.5" />
                        Preview Bundle FHIR R4
                      </Button>
                      <Button
                        size="sm"
                        loading={fhirLoading}
                        onClick={() => void handleSubmitSatusehat(detailEncounter.id)}
                      >
                        <Send className="size-3.5" />
                        Kirim ke SATUSEHAT
                      </Button>
                    </div>
                  </div>
                  {fhirSubmitMsg && (
                    <div className="rounded-lg bg-success-50 p-2 text-xs text-success-700">
                      {fhirSubmitMsg}
                    </div>
                  )}
                  {fhirError && (
                    <div className="rounded-lg bg-danger-50 p-2 text-xs text-danger-700">
                      {fhirError}
                    </div>
                  )}
                  {fhirBundle && (
                    <pre className="max-h-64 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] text-muted-foreground">
                      {JSON.stringify(fhirBundle, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
