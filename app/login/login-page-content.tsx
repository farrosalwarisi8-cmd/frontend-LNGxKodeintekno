"use client";

import { useState, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/store";
import { resolveLoginRedirect } from "@/lib/navigation";
import { ROLES } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { environmentLabel, getDemoPassword, isDemoModeEnabled } from "@/lib/env";
import { authService, type MfaSetupResponse } from "@/lib/services/auth.service";
import { ShieldCheck, KeyRound, AlertTriangle, Loader2, Copy, Check } from "lucide-react";

/**
 * Akun uji seed backend (deployment demo/development).
 *
 * GAP F1-C: password demo TIDAK lagi ditulis di source. Daftar ini hanya
 * ditampilkan bila demo mode diminta eksplisit (`NEXT_PUBLIC_ENABLE_DEMO=true`)
 * DAN `NEXT_PUBLIC_DEMO_PASSWORD` tersedia, sehingga build production normal
 * tidak memuat kredensial apa pun.
 */
const DEMO_ACCOUNTS: ReadonlyArray<{ username: string; label: string; role: string }> = [
  { username: "admin", label: "Admin Sistem", role: "admin" },
  { username: "dr.hendra", label: "Dokter Sp.Oh", role: "dokter-oh" },
  { username: "dr.klinik", label: "Dokter Klinik", role: "dokter-klinik" },
  { username: "perawat", label: "Perawat", role: "perawat" },
  { username: "apoteker", label: "Apoteker", role: "apoteker" },
  { username: "lab.analis", label: "Analis Lab", role: "lab" },
  { username: "radiolog", label: "Radiolog", role: "lab" },
  { username: "hr.pic", label: "HR/PIC", role: "hr" },
  { username: "hse.officer", label: "HSE Officer", role: "hse" },
  { username: "hse.manager", label: "HSE Manager", role: "hse" },
  { username: "manajemen", label: "Manajemen", role: "manajemen" },
];

const DEMO_MODE_ENABLED = isDemoModeEnabled();
const DEMO_PASSWORD = DEMO_MODE_ENABLED ? getDemoPassword() : "";
const DEMO_ACCOUNTS_READY = DEMO_MODE_ENABLED && DEMO_PASSWORD.length > 0;

const MAX_ATTEMPTS = 5;

/**
 * Kepala merek bersama untuk halaman login (form + MFA).
 *
 * Lambang berdampingan dengan nama sistem sehingga alt dekoratif ("").
 * Urutan Tab tidak berubah: tidak ada elemen fokus di sini.
 */
function BrandHeader() {
  return (
    <div className="mb-8 flex flex-col items-center gap-3 text-center">
      <Logo size="lg" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Kodein Klinik</h1>
        <p className="mt-1 text-sm text-muted-foreground">PT Layar Nusantara Gas</p>
      </div>
      <Badge variant="outline" data-testid="environment-label">
        {environmentLabel()}
      </Badge>
    </div>
  );
}

export default function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const login = useStore((s) => s.login);
  const verifyMfa = useStore((s) => s.verifyMfa);
  const completeMfaSetup = useStore((s) => s.completeMfaSetup);
  const users = useStore((s) => s.users);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [mfaUserId, setMfaUserId] = useState<string | null>(null);
  const [mfaSetupRequired, setMfaSetupRequired] = useState(false);
  const [mfaSetupToken, setMfaSetupToken] = useState<string | null>(null);
  const [mfaSetupData, setMfaSetupData] = useState<MfaSetupResponse | null>(null);
  const [mfaSetupLoading, setMfaSetupLoading] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [isLocked, setIsLocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutTimer, setLockoutTimer] = useState(0);

  const attemptsRef = useRef(0);
  const lockoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleLockout = useCallback(() => {
    setIsLocked(true);
    setLockoutTimer(MAX_ATTEMPTS);
    setError(`Terlalu banyak percobaan. Coba lagi dalam ${MAX_ATTEMPTS} detik.`);

    if (lockoutRef.current) clearTimeout(lockoutRef.current);

    let remaining = MAX_ATTEMPTS;
    const interval = setInterval(() => {
      remaining -= 1;
      setLockoutTimer(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        setIsLocked(false);
        attemptsRef.current = 0;
        setError("");
      }
    }, 1000);

    lockoutRef.current = interval;
  }, []);

  const loadMfaSetupChallenge = useCallback(async (setupToken: string) => {
    setMfaSetupLoading(true);
    setError("");
    try {
      const setup = await authService.setupMfa(setupToken);
      setMfaSetupData(setup);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Gagal menyiapkan QR/secret MFA dari server."
      );
    } finally {
      setMfaSetupLoading(false);
    }
  }, []);

  const doLogin = async (u: string, p: string) => {
    if (isLocked) {
      setError(`Akun terkunci. Coba lagi dalam ${lockoutTimer} detik.`);
      return;
    }

    if (!u.trim() || !p.trim()) {
      setError("Username dan password wajib diisi.");
      return;
    }

    setIsSubmitting(true);
    const result = await login(u, p);
    setIsSubmitting(false);

    if (result.ok) {
      const from = searchParams.get("from");
      router.push(resolveLoginRedirect(from));
    } else if (result.mfaRequired && result.userId) {
      setMfaUserId(result.userId);
      const needsSetup = result.mfaSetupRequired === true;
      setMfaSetupRequired(needsSetup);
      setMfaSetupToken(result.mfaSetupToken ?? null);
      setMfaSetupData(null);
      setError("");
      if (needsSetup && result.mfaSetupToken) {
        await loadMfaSetupChallenge(result.mfaSetupToken);
      }
    } else {
      const msg = result.error ?? "Username atau password salah.";
      const isServerLockout = /terkunci|locked|too many|terlalu banyak|429/i.test(msg);
      if (isServerLockout) {
        setError(msg);
      } else {
        attemptsRef.current += 1;
        const remaining = MAX_ATTEMPTS - attemptsRef.current;
        if (remaining <= 0) {
          handleLockout();
        } else {
          setError(`${msg} Sisa percobaan: ${remaining}`);
        }
      }
    }
  };

  const doVerifyMfa = async () => {
    if (!/^\d{6}$/.test(mfaCode)) {
      setError("Kode MFA harus 6 digit angka.");
      return;
    }

    if (!mfaUserId) return;
    if (mfaSetupRequired && (!mfaSetupToken || !mfaSetupData?.secret)) {
      setError("Parameter setup MFA belum siap. Muat ulang QR MFA terlebih dahulu.");
      return;
    }
    setIsSubmitting(true);
    setError("");
    try {
      const result =
        mfaSetupRequired && mfaSetupToken && mfaSetupData?.secret
          ? await completeMfaSetup(mfaSetupData.secret, mfaCode, mfaSetupToken)
          : await verifyMfa(mfaUserId, mfaCode);
      if (result.ok) {
        const from = searchParams.get("from");
        router.push(resolveLoginRedirect(from));
      } else {
        setError(result.error ?? "Kode MFA salah.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopySecret = async () => {
    if (!mfaSetupData?.secret) return;
    try {
      await navigator.clipboard.writeText(mfaSetupData.secret);
      setSecretCopied(true);
      setTimeout(() => setSecretCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  if (mfaUserId) {
    const mfaUser =
      users.find((u) => u.id === mfaUserId) ?? users.find((u) => u.username === username);
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-muted p-6">
        <main className="w-full max-w-sm">
          <BrandHeader />
          <Card>
            <CardHeader className="text-center">
              <span className="mx-auto mb-2 flex size-12 items-center justify-center rounded-xl bg-primary-soft">
                <KeyRound className="size-6 text-primary" aria-hidden="true" />
              </span>
              <CardTitle>Two-Factor Authentication</CardTitle>
              <CardDescription>
                Akun: {mfaUser?.name ?? username} ({mfaUser?.username ?? username})
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mfaSetupRequired && (
                <div className="space-y-3 rounded-xl border border-warning-200 bg-warning-50 p-3 text-sm text-warning-700">
                  <p>
                    Kebijakan keamanan mewajibkan MFA untuk peran Anda. Pindai QR code atau
                    masukkan kunci rahasia ke Google/Microsoft Authenticator, lalu masukkan
                    kode 6 digit untuk mengaktifkan MFA dan masuk.
                    {DEMO_MODE_ENABLED && (
                      <>
                        {" "}Pada environment demo, backend juga mengizinkan kode OTP demo{" "}
                        <strong>123456</strong>.
                      </>
                    )}
                  </p>
                  {mfaSetupLoading && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" />
                      Menyiapkan QR Code &amp; secret TOTP...
                    </div>
                  )}
                  {!mfaSetupLoading && !mfaSetupData && mfaSetupToken && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadMfaSetupChallenge(mfaSetupToken)}
                    >
                      Muat Ulang QR MFA
                    </Button>
                  )}
                  {mfaSetupData && (
                    <div className="space-y-2 rounded-xl bg-card p-3 text-center">
                      {mfaSetupData.qrCodeDataUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={mfaSetupData.qrCodeDataUrl}
                          alt="QR Code Setup Authenticator"
                          className="mx-auto size-44 rounded-lg border border-border"
                          data-testid="mfa-setup-qr"
                        />
                      )}
                      <div className="text-left text-xs">
                        <p className="text-muted-foreground">Kunci manual (Base32):</p>
                        <div className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-muted px-2.5 py-1.5">
                          <code
                            className="break-all font-mono text-xs text-foreground"
                            data-testid="mfa-setup-secret"
                          >
                            {mfaSetupData.secret}
                          </code>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleCopySecret()}
                            aria-label="Salin kunci MFA"
                          >
                            {secretCopied ? (
                              <Check className="size-3.5 text-success-600" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <Input
                label="Kode MFA"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => e.key === "Enter" && void doVerifyMfa()}
                placeholder="123456"
                maxLength={6}
                className="text-center text-2xl tracking-widest"
                autoFocus
              />
              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl bg-danger-50 p-3 text-sm text-danger-700"
                >
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  {error}
                </div>
              )}
              <Button className="w-full" onClick={() => void doVerifyMfa()} disabled={isSubmitting}>
                <ShieldCheck className="size-4" />{" "}
                {mfaSetupRequired && mfaSetupData ? "Aktifkan MFA & Masuk" : "Verifikasi"}
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setMfaUserId(null);
                  setMfaSetupRequired(false);
                  setMfaSetupToken(null);
                  setMfaSetupData(null);
                  setMfaCode("");
                  setError("");
                }}
              >
                Kembali
              </Button>
            </CardContent>
          </Card>
        </main>
        {/* Pengalih tema: di DOM setelah main agar urutan Tab formulir tetap. */}
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-muted p-6">
      <main className="w-full max-w-md">
        <BrandHeader />

        <Card>
          <CardHeader>
            <CardTitle>Masuk</CardTitle>
            <CardDescription>
              {DEMO_ACCOUNTS_READY
                ? "Gunakan akun demo di bawah atau isi manual."
                : "Masukkan username dan password akun Anda."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {searchParams.get("reason") === "timeout" && (
              <div role="status" className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700">
                Sesi berakhir karena tidak ada aktivitas. Silakan masuk kembali.
              </div>
            )}
            <Input
              label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="mis. dokter"
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && doLogin(username, password)}
              placeholder="••••••"
            />
            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl bg-danger-50 p-3 text-sm text-danger-700"
              >
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                {error}
              </div>
            )}
            <Button
              className="w-full"
              onClick={() => doLogin(username, password)}
              disabled={isLocked || isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Memeriksa...
                </>
              ) : (
                <>
                  <ShieldCheck className="size-4" aria-hidden="true" /> Masuk
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {DEMO_ACCOUNTS_READY && (
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>Akun Demo</CardTitle>
              <CardDescription>
                Akun seed backend pada environment demo. Klik untuk login cepat.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2" data-testid="demo-accounts">
              {DEMO_ACCOUNTS.map((acc) => {
                const roleMeta = ROLES[acc.role as keyof typeof ROLES];
                return (
                  <button
                    key={acc.username}
                    onClick={() => doLogin(acc.username, DEMO_PASSWORD)}
                    disabled={isLocked || isSubmitting}
                    className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <div className="flex flex-col">
                      <span className="font-medium">{acc.label}</span>
                      <span className="text-xs text-muted-foreground">@{acc.username}</span>
                    </div>
                    <Badge variant="outline" className={roleMeta.color}>
                      {roleMeta.label}
                    </Badge>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        )}

        {DEMO_MODE_ENABLED && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Seluruh data pada demo ini bersifat fiktif dan tidak menggunakan data pasien sebenarnya.
          </p>
        )}
      </main>
      {/* Pengalih tema: di DOM setelah main agar urutan Tab formulir tetap. */}
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
    </div>
  );
}
