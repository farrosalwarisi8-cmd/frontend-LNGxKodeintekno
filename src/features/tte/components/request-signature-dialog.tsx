"use client";

import { useState } from "react";
import { AlertTriangle, KeyRound, ShieldCheck } from "lucide-react";
import { Modal } from "@/shared/components/design-system/modal";
import { Button } from "@/shared/components/design-system/button";
import { Input } from "@/shared/components/design-system/input";
import { Select } from "@/shared/components/design-system/select";
import {
  BACKEND_SIGNATURE_TYPES,
  SIGNATURE_TYPE_LABEL,
  type BackendSignatureType,
} from "@/features/tte/validation";
import type { SignatureStepUpOptions } from "@/lib/services/document.service";

export interface SignatureDocumentMeta {
  /** ID baris dokumen di UI (untuk memperbarui state setelah request). */
  recordId: string;
  /** ID dokumen backend yang dikirim ke POST /signatures/request. */
  id: string;
  title: string;
  documentType: string;
  createdAt?: string;
  status?: string;
  objectKey?: string;
  sizeBytes?: number | null;
  signerName?: string | null;
  signerEmail?: string | null;
  providerCode?: string | null;
  /** True bila dokumen sudah punya signature CERTIFIED_PSRE (SIGNED/PROCESSING) — larang downgrade. */
  hasCertifiedPsre?: boolean;
  /** True bila dokumen sudah ditandatangani dengan INTERNAL_PIN — mendukung upgrade satu arah ke PSrE. */
  hasInternalSigned?: boolean;
}

/**
 * Konfirmasi eksplisit sebelum POST /signatures/request.
 *
 * Mendukung dua mode resmi backend:
 *  - `CERTIFIED_PSRE` — tanda tangan elektronik tersertifikasi melalui PSrE
 *  - `INTERNAL_PIN`   — tanda tangan elektronik internal sementara (Non-PSrE, UU ITE & PP 71/2019)
 *                       dengan re-autentikasi step-up (password akun dan/atau TOTP MFA).
 *
 * Menjaga aturan upgrade satu arah: dokumen yang sudah `CERTIFIED_PSRE` tidak dapat
 * diturunkan ke `INTERNAL_PIN`.
 */
export function RequestSignatureDialog({
  document,
  open,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  document: SignatureDocumentMeta;
  open: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (
    signatureType: BackendSignatureType,
    stepUp?: SignatureStepUpOptions
  ) => void;
}) {
  const defaultType: BackendSignatureType =
    document.hasCertifiedPsre || document.hasInternalSigned
      ? "CERTIFIED_PSRE"
      : "INTERNAL_PIN";

  const [signatureType, setSignatureType] =
    useState<BackendSignatureType>(defaultType);
  const [signerPassword, setSignerPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const isInternal = signatureType === "INTERNAL_PIN";

  const availableTypes = document.hasCertifiedPsre
    ? BACKEND_SIGNATURE_TYPES.filter((t) => t === "CERTIFIED_PSRE")
    : BACKEND_SIGNATURE_TYPES;

  const size =
    typeof document.sizeBytes === "number"
      ? `${(document.sizeBytes / 1024 / 1024).toFixed(2)} MB`
      : "Tidak tersedia dari backend";

  const handleConfirm = () => {
    setLocalError(null);
    if (isInternal) {
      if (!signerPassword.trim() && !totpCode.trim()) {
        setLocalError(
          "Verifikasi ulang wajib: masukkan kata sandi akun dan/atau kode TOTP 6 digit."
        );
        return;
      }
      if (totpCode.trim() && !/^\d{6}$/.test(totpCode.trim())) {
        setLocalError("Kode TOTP harus tepat 6 digit angka.");
        return;
      }
      onConfirm(signatureType, {
        signerPassword: signerPassword.trim() || undefined,
        totpCode: totpCode.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      return;
    }
    onConfirm(signatureType);
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={
        document.hasInternalSigned
          ? "Upgrade ke TTE PSrE Tersertifikasi"
          : "Konfirmasi Permintaan Tanda Tangan"
      }
      description="Periksa ringkasan dokumen sebelum mengirim permintaan ke backend."
      size="md"
    >
      <div className="space-y-4">
        <dl className="space-y-2 rounded-xl border border-border p-3 text-sm">
          <Row label="Judul dokumen" value={document.title} />
          <Row label="Jenis dokumen" value={document.documentType} />
          <Row label="Ukuran file" value={size} />
          <Row label="Status dokumen" value={document.status ?? "Tidak diketahui"} />
          <Row
            label="Penanda tangan"
            value={
              document.signerName || document.signerEmail
                ? [document.signerName, document.signerEmail].filter(Boolean).join(" · ")
                : "Akun sesi aktif (diverifikasi backend)"
            }
          />
          <Row
            label="Provider"
            value={
              isInternal
                ? "INTERNAL (TTE Internal Sementara — Non-PSrE)"
                : (document.providerCode ?? "Ditentukan backend (PSrE)")
            }
          />
        </dl>

        {document.hasInternalSigned && !document.hasCertifiedPsre && (
          <div className="rounded-xl border border-info-200 bg-info-50 p-3 text-xs text-info-800">
            Dokumen ini sudah memiliki TTE Internal Sementara (Non-PSrE). Anda dapat
            meningkatkannya (upgrade satu arah) menjadi{" "}
            <strong>PSrE Tersertifikasi</strong> tanpa tabrakan versi.
          </div>
        )}

        {document.hasCertifiedPsre && (
          <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-800">
            Dokumen sudah memiliki TTE PSrE Tersertifikasi (SIGNED/PROCESSING) sehingga
            tidak dapat diturunkan ke TTE Internal.
          </div>
        )}

        <Select
          label="Jenis Tanda Tangan"
          value={signatureType}
          onChange={(e) => {
            setSignatureType(e.target.value as BackendSignatureType);
            setLocalError(null);
          }}
          options={availableTypes.map((type) => ({
            value: type,
            label:
              type === "INTERNAL_PIN"
                ? `${SIGNATURE_TYPE_LABEL[type]} (Non-PSrE / Sementara)`
                : SIGNATURE_TYPE_LABEL[type],
          }))}
          helper="Pilih CERTIFIED_PSRE untuk tanda tangan tersertifikasi atau INTERNAL_PIN untuk jembatan internal sementara."
          disabled={busy}
        />

        {isInternal ? (
          <div className="space-y-3 rounded-xl border border-warning-200 bg-warning-50/70 p-3">
            <div className="flex gap-2 text-xs text-warning-800">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Pemberitahuan Hukum (UU ITE &amp; PP No. 71/2019):</strong>{" "}
                Tanda Tangan Elektronik Internal (<code>INTERNAL_PIN</code>) berstatus{" "}
                <strong>TTE Tidak Tersertifikasi (Non-PSrE / Sementara)</strong> —
                belum tersertifikasi PSrE Kominfo/Komdigi. Setiap penandatanganan dicatat
                dalam audit log SHA-256 dan memerlukan re-autentikasi step-up.
              </p>
            </div>

            <div className="space-y-3 rounded-lg bg-card p-3 border border-border">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <KeyRound className="size-3.5 text-primary-600" />
                Re-autentikasi Penanda Tangan (Step-Up Auth)
              </p>
              <Input
                label="Kata Sandi Akun Penanda Tangan"
                type="password"
                autoComplete="current-password"
                value={signerPassword}
                onChange={(e) => setSignerPassword(e.target.value)}
                placeholder="Masukkan kata sandi akun Anda"
                disabled={busy}
              />
              <Input
                label="Kode TOTP MFA (6 digit — wajib jika MFA aktif)"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) =>
                  setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="123456"
                disabled={busy}
              />
              <Input
                label="Alasan / Catatan Penandatanganan (opsional)"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Pengesahan internal operasional sementara sebelum integrasi PSrE"
                disabled={busy}
              />
            </div>
          </div>
        ) : (
          <div className="flex gap-2 rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Dokumen ini akan dikirim ke provider TTE PSrE <strong>melalui backend</strong>.
              Browser tidak mengirim data langsung ke provider dan tidak menyimpan secret.
              Backend memvalidasi PDF maksimal 15 MB dan integritas SHA-256.
            </p>
          </div>
        )}

        {(localError || error) && (
          <p
            className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
            role="alert"
          >
            {localError ?? error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={busy} className="min-h-11">
            Batal
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={busy}
            loading={busy}
            className="min-h-11"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
            {busy
              ? "Memproses..."
              : isInternal
                ? "Tanda Tangani (TTE Internal)"
                : "Kirim Permintaan PSrE"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          Satu klik mengirim satu permintaan. Tombol dinonaktifkan saat permintaan sedang
          diproses.
        </p>
      </div>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground break-words">
        {value || "—"}
      </dd>
    </div>
  );
}
