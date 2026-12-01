"use client";

/**
 * Form laporan radiologi — mendukung unggah lampiran gambar/PDF/DICOM nyata
 * ke MinIO/S3 (`POST /diagnostic/radiology-files/upload`) lalu pengiriman
 * `POST /diagnostic/radiology-results` dengan `{ objectKey, sha256Hash }`.
 */

import { useEffect, useState } from "react";
import { Download, Lock, Paperclip, Send, Trash2, Upload } from "lucide-react";
import { Button } from "@/shared/components/design-system/button";
import { Card } from "@/shared/components/design-system/card";
import {
  diagnosticService,
  type BackendRadiologyResult,
  type UploadedRadiologyAttachment,
} from "@/lib/services/diagnostic.service";
import { formatDateTime } from "@/lib/format";

export interface RadiologyOrderDetail {
  id: string;
  encounter_id?: string | null;
  modality: string;
  body_part: string;
  status: string;
  ordered_at: string;
  ordered_by?: string | null;
  encounter?: {
    id?: string;
    patient?: { id?: string; full_name?: string; medical_record_no?: string };
  } | null;
  result?: BackendRadiologyResult | null;
  radiology_result?: BackendRadiologyResult | null;
}

const draftKey = (orderId: string) => `kodein_radiology_draft__${orderId}`;

function readDraft(orderId: string): { findings: string; impression: string } | null {
  try {
    const raw = localStorage.getItem(draftKey(orderId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.findings !== "string" || typeof parsed?.impression !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function RadiologyReportForm({
  order,
  onSubmitted,
}: {
  order: RadiologyOrderDetail;
  onSubmitted: () => void;
}) {
  const existing = order.result ?? order.radiology_result ?? null;
  const [findings, setFindings] = useState(existing?.findings ?? "");
  const [impression, setImpression] = useState(existing?.impression ?? "");
  const [attachments, setAttachments] = useState<UploadedRadiologyAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (existing) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      const draft = readDraft(order.id);
      if (!draft) return;
      if (!draft.findings && !draft.impression) return;
      setFindings(draft.findings);
      setImpression(draft.impression);
      setDraftNotice(true);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [order.id, existing]);

  const persistDraft = (next: { findings: string; impression: string }) => {
    try {
      localStorage.setItem(draftKey(order.id), JSON.stringify(next));
    } catch {
      // storage diblokir
    }
  };

  const handleDownloadFile = async (fileId: string) => {
    setDownloadingId(fileId);
    setError(null);
    try {
      const res = await diagnosticService.getRadiologyFileDownloadUrl(fileId);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuka lampiran radiologi.");
    } finally {
      setDownloadingId(null);
    }
  };

  if (existing) {
    return (
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-foreground">Laporan tersimpan</h3>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-info-100 px-2.5 py-0.5 text-xs font-medium text-info-600">
            {existing.verified_at ? (
              <>
                <Lock className="size-3" aria-hidden="true" /> Terverifikasi
              </>
            ) : (
              "Laporan terkirim"
            )}
          </span>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Temuan</p>
          <p className="whitespace-pre-wrap text-sm text-foreground">{existing.findings || "—"}</p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Kesimpulan</p>
          <p className="whitespace-pre-wrap text-sm text-foreground">{existing.impression || "—"}</p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden="true" />
          Laporan tidak dapat diedit langsung — koreksi dilakukan melalui addendum.
        </p>
        {existing.files && existing.files.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Lampiran Gambar / Berkas ({existing.files.length})
            </p>
            <ul className="space-y-1.5">
              {existing.files.map((f) => (
                <li
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                >
                  <span className="font-mono text-foreground">
                    {f.object_key.split("/").pop() ?? f.object_key}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={downloadingId === f.id}
                    onClick={() => void handleDownloadFile(f.id)}
                  >
                    <Download className="size-3.5" />
                    Unduh
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <p className="text-sm text-danger-600" role="alert">
            {error}
          </p>
        )}
        {existing.verified_at && (
          <p className="text-xs text-muted-foreground">
            Diverifikasi {formatDateTime(existing.verified_at)}
            {existing.verified_by ? ` oleh ${existing.verified_by}` : ""}
          </p>
        )}
      </Card>
    );
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingFile(true);
    setError(null);
    try {
      const uploaded = await diagnosticService.uploadRadiologyFile(file);
      setAttachments((prev) => [...prev, uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengunggah lampiran radiologi.");
    } finally {
      setUploadingFile(false);
    }
  };

  const submit = async () => {
    if (!findings.trim() || !impression.trim()) {
      setError("Temuan dan kesimpulan wajib diisi.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await diagnosticService.submitRadiologyResult({
        radiologyOrderId: order.id,
        findings: findings.trim(),
        impression: impression.trim(),
        ...(attachments.length > 0
          ? {
              files: attachments.map((a) => ({
                objectKey: a.objectKey,
                sha256Hash: a.sha256Hash,
              })),
            }
          : {}),
      });
      try {
        localStorage.removeItem(draftKey(order.id));
      } catch {
        // abaikan
      }
      onSubmitted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan laporan radiologi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">Susun laporan radiologi</h3>
        <span className="text-xs text-muted-foreground">
          {order.modality} · {order.body_part} · <span className="font-mono">{order.id}</span>
        </span>
      </div>

      {draftNotice && (
        <p className="rounded-xl border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700">
          Draf tersimpan sebelumnya dipulihkan.
        </p>
      )}

      <div className="space-y-1.5">
        <label htmlFor="rad-findings" className="block text-sm font-medium text-text-secondary">
          Temuan (findings)
        </label>
        <textarea
          id="rad-findings"
          value={findings}
          onChange={(e) => {
            setFindings(e.target.value);
            persistDraft({ findings: e.target.value, impression });
          }}
          rows={5}
          disabled={saving}
          aria-required="true"
          aria-invalid={error && !findings.trim() ? true : undefined}
          aria-describedby={error && !findings.trim() ? "rad-report-error" : undefined}
          className="w-full rounded-xl border border-input bg-card px-3.5 py-2.5 text-sm text-foreground focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 disabled:bg-muted"
          placeholder="Deskripsi temuan radiologis..."
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="rad-impression" className="block text-sm font-medium text-text-secondary">
          Kesimpulan (impression)
        </label>
        <textarea
          id="rad-impression"
          value={impression}
          onChange={(e) => {
            setImpression(e.target.value);
            persistDraft({ findings, impression: e.target.value });
          }}
          rows={4}
          disabled={saving}
          aria-required="true"
          aria-invalid={error && !impression.trim() ? true : undefined}
          aria-describedby={error && !impression.trim() ? "rad-report-error" : undefined}
          className="w-full rounded-xl border border-input bg-card px-3.5 py-2.5 text-sm text-foreground focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 disabled:bg-muted"
          placeholder="Kesimpulan/impresi pemeriksaan..."
        />
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Paperclip className="size-3.5" aria-hidden="true" />
            Lampiran Gambar / PDF / DICOM (MinIO/S3, maks. 20 MB)
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
            <Upload className="size-3.5" aria-hidden="true" />
            {uploadingFile ? "Mengunggah..." : "Unggah Lampiran"}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf,.dcm"
              onChange={(e) => void handleFileChange(e)}
              disabled={uploadingFile || saving}
              data-testid="radiology-file-input"
              className="sr-only"
            />
          </label>
        </div>

        {attachments.length > 0 && (
          <ul className="space-y-1.5">
            {attachments.map((att) => (
              <li
                key={att.objectKey}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
              >
                <span className="truncate font-mono text-foreground">
                  {att.fileName} ({(att.sizeBytes / 1024).toFixed(1)} KB)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((item) => item.objectKey !== att.objectKey))
                  }
                  aria-label={`Hapus lampiran ${att.fileName}`}
                >
                  <Trash2 className="size-3.5 text-danger-600" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <p id="rad-report-error" className="text-sm text-danger-600" role="alert">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => persistDraft({ findings, impression })}
          disabled={saving}
        >
          Simpan draf
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={saving || uploadingFile}>
          <Send className="size-4" aria-hidden="true" /> {saving ? "Mengirim..." : "Kirim laporan"}
        </Button>
      </div>
    </Card>
  );
}
