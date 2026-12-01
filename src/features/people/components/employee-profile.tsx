"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Phone,
  Building2,
  FileText,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  Stethoscope,
  Upload,
  Download,
} from "lucide-react";
import { usePerson } from "../hooks/use-person";
import { Can, useCan } from "@/components/can";
import { can as hasPermission } from "@/lib/rbac";
import { useDemoMode } from "@/lib/demo-role";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, ConsentStatusBadge, EmploymentStatusBadge } from "@/components/ui/badge";
import { patientService } from "@/lib/services/patient.service";
import {
  encounterService,
  type BackendOutsideTreatment,
} from "@/lib/services/encounter.service";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConsentTimeline } from "./consent-timeline";
import { HealthTimeline } from "./health-timeline";
import { EmailPreview } from "./email-preview";
import { maskIdentifier, maskEmail, maskPhone } from "@/shared/utils/masking";
import { formatDate, formatDateTime } from "@/shared/utils/date";

type Tab = "overview" | "identity" | "health" | "outside" | "consent" | "documents" | "activity";

export function EmployeeProfile({ patientId }: { patientId: string }) {
  const { data: person, loading, error, refetch } = usePerson(patientId);
  const can = useCan();
  const { role: effectiveRole } = useDemoMode();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [outsideRecords, setOutsideRecords] = useState<BackendOutsideTreatment[]>([]);
  const [outsideLoading, setOutsideLoading] = useState(false);
  const [outsideError, setOutsideError] = useState<string | null>(null);

  const canViewOutsideTreatments = Boolean(
    effectiveRole && hasPermission(effectiveRole, "view-clinical-notes")
  );

  useEffect(() => {
    if (activeTab !== "outside" || !canViewOutsideTreatments) return;
    let alive = true;
    const timer = setTimeout(() => {
      setOutsideLoading(true);
      setOutsideError(null);
      void encounterService
        .listOutsideTreatmentsByPatient(patientId)
        .then((rows) => {
          if (alive) setOutsideRecords(rows);
        })
        .catch((e) => {
          if (alive) {
            setOutsideError(
              e instanceof Error ? e.message : "Gagal memuat riwayat berobat luar."
            );
          }
        })
        .finally(() => {
          if (alive) setOutsideLoading(false);
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [activeTab, canViewOutsideTreatments, patientId]);

  const [resend, setResend] = useState<{ loading: boolean; error: string; link: string }>({
    loading: false,
    error: "",
    link: "",
  });

  const [docType, setDocType] = useState("KTP");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docUploading, setDocUploading] = useState(false);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);
  const [docUploadMsg, setDocUploadMsg] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  const handleUploadPatientDoc = async () => {
    if (!docFile) {
      setDocUploadError("Pilih berkas PDF/JPG/PNG terlebih dahulu.");
      return;
    }
    setDocUploading(true);
    setDocUploadError(null);
    setDocUploadMsg(null);
    try {
      await patientService.uploadDocument(patientId, docFile, docType);
      setDocFile(null);
      setDocUploadMsg("Dokumen pendukung berhasil diunggah ke penyimpanan aman (MinIO/S3).");
      await refetch();
    } catch (e) {
      setDocUploadError(e instanceof Error ? e.message : "Gagal mengunggah dokumen.");
    } finally {
      setDocUploading(false);
    }
  };

  const handleDownloadPatientDoc = async (docId: string) => {
    setDownloadingDocId(docId);
    setDocUploadError(null);
    try {
      const res = await patientService.getDocumentDownloadUrl(patientId, docId);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      }
    } catch (e) {
      setDocUploadError(e instanceof Error ? e.message : "Gagal membuat tautan unduh.");
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleResendConsent = async () => {
    setResend({ loading: true, error: "", link: "" });
    const result = await patientService.sendConsent(patientId, "DATA_PROCESSING");
    if (result.success) {
      setResend({ loading: false, error: "", link: result.consentLink ?? "" });
      setShowEmailPreview(true);
      await refetch();
    } else {
      setResend({
        loading: false,
        error: result.deliveryError ?? "Permintaan consent gagal dikirim.",
        link: "",
      });
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !person) {
    return <ErrorState onRetry={refetch} />;
  }

  // EI-05 — riwayat MCU, kunjungan, status kerja, dan sertifikat. Tab hanya
  // tampil bila peran punya setidaknya satu sumber riwayat tersebut.
  const canViewHealthTimeline = Boolean(
    effectiveRole &&
      (hasPermission(effectiveRole, "view-health-status") ||
        hasPermission(effectiveRole, "view-mcu") ||
        hasPermission(effectiveRole, "view-visits") ||
        hasPermission(effectiveRole, "issue-certificate"))
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "identity", label: "Identity & Employment" },
    ...(canViewHealthTimeline ? [{ id: "health" as Tab, label: "Riwayat Kesehatan" }] : []),
    ...(canViewOutsideTreatments ? [{ id: "outside" as Tab, label: "Berobat Luar" }] : []),
    { id: "consent", label: "Consent" },
    { id: "documents", label: "Documents" },
    ...(can("people.edit") ? [{ id: "activity" as Tab, label: "Activity" }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href="/people">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">People</span>
          </Button>
        </Link>
      </div>

      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={person.fullName} size="lg" />
            <div>
              <h1 className="text-xl font-semibold text-foreground">{person.fullName}</h1>
              <p className="text-sm text-muted-foreground">
                {person.mrn} · {person.employeeNo} · {person.siteName}
              </p>
              <div className="mt-1 flex items-center gap-2">
                {person.consent ? (
                  <ConsentStatusBadge status={person.consent.status} />
                ) : (
                  <Badge variant="outline">Consent belum dikirim</Badge>
                )}
                <EmploymentStatusBadge status={person.employmentStatus} />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Can action="people.send-consent">
              <Button variant="outline" size="sm" loading={resend.loading} onClick={handleResendConsent}>
                <RefreshCw className="size-3.5" />
                Resend consent
              </Button>
            </Can>
          </div>
        </div>
        {resend.error && (
          <p className="mt-3 rounded-xl bg-danger-50 p-3 text-sm text-danger-700" role="alert">
            {resend.error}
          </p>
        )}
      </Card>

      <div className="border-b border-border">
        <nav className="flex gap-1 overflow-x-auto" aria-label="Tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? "border-primary-600 text-primary-600"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-text-secondary"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {activeTab === "overview" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="size-4 text-muted-foreground" />
                Employment
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p><span className="text-muted-foreground">Organisasi:</span> {person.organizationName}</p>
              <p><span className="text-muted-foreground">Unit:</span> {person.orgUnitName}</p>
              <p><span className="text-muted-foreground">Site:</span> {person.siteName}</p>
              <p><span className="text-muted-foreground">Job Task:</span> {person.jobTaskName ?? "—"}</p>
              <p><span className="text-muted-foreground">Join Date:</span> {formatDate(person.joinDate)}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Phone className="size-4 text-muted-foreground" />
                Kontak
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p><span className="text-muted-foreground">Email:</span> {maskEmail(person.email)}</p>
              <p><span className="text-muted-foreground">Telepon:</span> {maskPhone(person.phone)}</p>
              <p><span className="text-muted-foreground">Kontak Darurat:</span> {person.emergencyContact.name}</p>
              <p><span className="text-muted-foreground">Hubungan:</span> {person.emergencyContact.relationship}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-muted-foreground" />
                Consent Status
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {person.consent ? (
                <>
                  <div className="flex items-center gap-3">
                    <ConsentStatusBadge status={person.consent.status} />
                    <span className="text-sm text-muted-foreground">{person.consent.type}</span>
                  </div>
                  {person.consent.sentAt && (
                    <p className="text-xs text-muted-foreground">
                      Dikirim: {formatDateTime(person.consent.sentAt)}
                    </p>
                  )}
                  {person.consent.decidedAt && (
                    <p className="text-xs text-muted-foreground">
                      Disetujui: {formatDateTime(person.consent.decidedAt)}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Belum ada permintaan consent yang tercatat di backend.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="size-4 text-muted-foreground" />
                Dokumen
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-text-secondary">{person.documents.length} dokumen terunggah</p>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "health" && <HealthTimeline patientId={patientId} />}

      {activeTab === "outside" && canViewOutsideTreatments && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Stethoscope className="size-4 text-primary-600" />
              Riwayat Berobat Luar Klinik
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {outsideLoading && <Skeleton className="h-24 w-full" />}
            {!outsideLoading && outsideError && (
              <p className="rounded-xl bg-danger-50 p-3 text-sm text-danger-700" role="alert">
                {outsideError}
              </p>
            )}
            {!outsideLoading && !outsideError && outsideRecords.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Belum ada catatan berobat luar klinik untuk pekerja ini.
              </p>
            )}
            {!outsideLoading && !outsideError && outsideRecords.length > 0 && (
              <div className="space-y-2">
                {outsideRecords.map((item) => (
                  <div key={item.id} className="rounded-xl border border-border p-3 text-sm space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {item.provider_name ?? "Faskes Eksternal"}
                      </span>
                      <div className="flex items-center gap-2">
                        {item.sick_letter_no && (
                          <Badge variant="info">SKD: {item.sick_letter_no}</Badge>
                        )}
                        {item.cost_idr != null && (
                          <Badge variant="outline">
                            Rp {Number(item.cost_idr).toLocaleString("id-ID")}
                          </Badge>
                        )}
                      </div>
                    </div>
                    {item.diagnosis && (
                      <p className="text-xs text-text-secondary">Diagnosis: {item.diagnosis}</p>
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
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "identity" && (
        <Card>
          <CardHeader>
            <CardTitle>Identity & Employment Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Nama Lengkap</dt>
                <dd className="mt-1 text-sm text-foreground">{person.fullName}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">MRN</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">{person.mrn}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Employee ID</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">{person.employeeNo}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Identifier</dt>
                <dd className="mt-1 font-mono text-sm text-foreground">
                  {maskIdentifier(person.identifierValue, person.identifierType)}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Tanggal Lahir</dt>
                <dd className="mt-1 text-sm text-foreground">{formatDate(person.birthDate)}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Jenis Kelamin</dt>
                <dd className="mt-1 text-sm text-foreground">{person.sex === "MALE" ? "Laki-laki" : "Perempuan"}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Status Employment</dt>
                <dd className="mt-1"><EmploymentStatusBadge status={person.employmentStatus} /></dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-muted-foreground">Join Date</dt>
                <dd className="mt-1 text-sm text-foreground">{formatDate(person.joinDate)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      )}

      {activeTab === "consent" && (
        <div className="space-y-4">
          {person.consent ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Consent Details</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Tipe</dt>
                      <dd className="mt-1 text-sm text-foreground">{person.consent.type}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Versi</dt>
                      <dd className="mt-1 text-sm text-foreground">{person.consent.version}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Status</dt>
                      <dd className="mt-1"><ConsentStatusBadge status={person.consent.status} /></dd>
                    </div>
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Dibuat</dt>
                      <dd className="mt-1 text-sm text-foreground">{formatDateTime(person.consent.createdAt)}</dd>
                    </div>
                    {person.consent.sentAt && (
                      <div>
                        <dt className="text-sm font-medium text-muted-foreground">Dikirim</dt>
                        <dd className="mt-1 text-sm text-foreground">{formatDateTime(person.consent.sentAt)}</dd>
                      </div>
                    )}
                    {person.consent.decidedAt && (
                      <div>
                        <dt className="text-sm font-medium text-muted-foreground">Diputuskan</dt>
                        <dd className="mt-1 text-sm text-foreground">{formatDateTime(person.consent.decidedAt)}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-sm font-medium text-muted-foreground">Kedaluwarsa</dt>
                      <dd className="mt-1 text-sm text-foreground">{formatDateTime(person.consent.expiresAt)}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Consent Timeline</CardTitle>
                </CardHeader>
                <CardContent>
                  <ConsentTimeline events={person.consent?.events ?? []} />
                </CardContent>
              </Card>
            </>
          ) : (
            <Card className="p-8 text-center">
              <ShieldCheck className="mx-auto mb-3 size-8 text-muted-foreground" />
              <p className="text-sm text-text-secondary">
                Belum ada permintaan consent yang tercatat untuk pekerja ini.
              </p>
              <Can action="people.send-consent">
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  loading={resend.loading}
                  onClick={handleResendConsent}
                >
                  <RefreshCw className="size-3.5" />
                  Kirim consent
                </Button>
              </Can>
              {resend.error && <p className="mt-3 text-sm text-danger-600">{resend.error}</p>}
            </Card>
          )}
        </div>
      )}

      {activeTab === "documents" && (
        <Card>
          <CardHeader>
            <CardTitle>Dokumen Pekerja</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Can action="people.upload-document">
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
              <p className="text-sm font-medium text-foreground">
                Unggah Dokumen Pendukung (PDF / JPG / PNG / WEBP, maks. 10 MB)
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="w-full sm:w-48">
                  <label
                    htmlFor="patient-doc-type"
                    className="mb-1 block text-xs font-medium text-muted-foreground"
                  >
                    Jenis Dokumen
                  </label>
                  <select
                    id="patient-doc-type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground"
                    disabled={docUploading}
                  >
                    <option value="KTP">KTP / Identitas</option>
                    <option value="PASSPORT">Paspor / KITAS</option>
                    {canViewOutsideTreatments && (
                      <option value="MCU_EXTERNAL">Hasil MCU Eksternal</option>
                    )}
                    <option value="CERTIFICATE">Sertifikat Pendukung</option>
                    <option value="SUPPORTING_DOCUMENT">Dokumen Lainnya</option>
                  </select>
                </div>
                <div className="flex-1">
                  <label
                    htmlFor="patient-doc-file"
                    className="mb-1 block text-xs font-medium text-muted-foreground"
                  >
                    Berkas
                  </label>
                  <input
                    id="patient-doc-file"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => {
                      setDocFile(e.target.files?.[0] ?? null);
                      setDocUploadError(null);
                    }}
                    disabled={docUploading}
                    data-testid="patient-doc-file-input"
                    className="block w-full text-xs text-muted-foreground file:mr-2 file:rounded-lg file:border file:border-border file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  loading={docUploading}
                  disabled={docUploading || !docFile}
                  onClick={() => void handleUploadPatientDoc()}
                  data-testid="patient-doc-upload-btn"
                >
                  <Upload className="size-3.5" />
                  Unggah
                </Button>
              </div>
              {docUploadError && (
                <p className="rounded-lg bg-danger-50 p-2 text-xs text-danger-700" role="alert">
                  {docUploadError}
                </p>
              )}
              {docUploadMsg && (
                <p className="rounded-lg bg-success-50 p-2 text-xs text-success-700" role="status">
                  {docUploadMsg}
                </p>
              )}
            </div>
            </Can>

            {person.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada dokumen.</p>
            ) : (
              <div className="space-y-2">
                {person.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3"
                  >
                    <FileText className="size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{doc.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {doc.type}
                        {doc.uploadedAt ? ` · ${formatDateTime(doc.uploadedAt)}` : ""}
                      </p>
                    </div>
                    <Badge variant={doc.tamperCheck === "PASSED" ? "success" : "warning"}>
                      {doc.tamperCheck}
                    </Badge>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={downloadingDocId === doc.id}
                      onClick={() => void handleDownloadPatientDoc(doc.id)}
                    >
                      <Download className="size-3.5" />
                      Unduh
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "activity" && can("people.edit") && (
        <Card>
          <CardHeader>
            <CardTitle>Activity Log</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-xl border border-border p-3">
                <CheckCircle2 className="size-5 text-success-600" />
                <div>
                  <p className="text-sm font-medium text-foreground">Pekerja didaftarkan</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(person.createdAt)}</p>
                </div>
              </div>
              {person.consent && (
                <div className="flex items-center gap-3 rounded-xl border border-border p-3">
                  <ShieldCheck className="size-5 text-primary-600" />
                  <div>
                    <p className="text-sm font-medium text-foreground">Consent dibuat</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(person.consent.createdAt)}</p>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tautan consent hanya dari respons backend setelah permintaan dikirim. */}
      <EmailPreview
        open={showEmailPreview}
        onClose={() => setShowEmailPreview(false)}
        recipientName={person.fullName}
        recipientEmail={maskEmail(person.email)}
        consentLink={resend.link}
      />
    </div>
  );
}
