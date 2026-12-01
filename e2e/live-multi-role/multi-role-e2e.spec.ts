import { test, expect, type Page } from "@playwright/test";
import crypto from "crypto";

const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD ?? "AdminLNG2026!";
const E2E_API_URL = process.env.E2E_API_URL ?? "http://localhost:8787/api/v1";

/** Minimal RFC 6238 TOTP generator matching backend TotpUtil (Base32, SHA-1, 30s, 6 digits). */
function base32Decode(encoded: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = encoded.replace(/=+$/g, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(secretBase32: string, timestampMs = Date.now()): string {
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const key = base32Decode(secretBase32);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, "0");
}

async function resetSession(page: Page) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload();
}

async function loginAs(
  page: Page,
  username: string,
  password = SEED_PASSWORD,
  knownSecret?: string
): Promise<{ enrolledSecret?: string; usedSetupWizard: boolean }> {
  await resetSession(page);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /^Masuk$/i }).click();

  const outcome = await Promise.race([
    page
      .waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 })
      .then(() => "LOGGED_IN" as const),
    page
      .getByText("Two-Factor Authentication")
      .waitFor({ state: "visible", timeout: 20_000 })
      .then(() => "MFA" as const),
  ]);

  if (outcome === "LOGGED_IN") {
    return { usedSetupWizard: false };
  }

  let enrolledSecret: string | undefined;
  let usedSetupWizard = false;
  const secretEl = page.getByTestId("mfa-setup-secret");
  // Wait briefly in case setupMfa async fetch is loading
  await secretEl.waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
  const isSetupWizard = await secretEl.isVisible().catch(() => false);

  let code = "123456";
  if (isSetupWizard) {
    usedSetupWizard = true;
    await expect(page.getByTestId("mfa-setup-qr")).toBeVisible();
    enrolledSecret = (await secretEl.innerText()).trim();
    expect(enrolledSecret.length).toBeGreaterThanOrEqual(16);
    code = generateTotp(enrolledSecret);
  } else if (knownSecret) {
    code = generateTotp(knownSecret);
  }

  await page.getByLabel("Kode MFA").fill(code);
  const submitBtn = isSetupWizard
    ? page.getByRole("button", { name: /Aktifkan MFA & Masuk/i })
    : page.getByRole("button", { name: /^Verifikasi$/i });
  await submitBtn.click();

  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
  return { enrolledSecret, usedSetupWizard };
}

test.describe("Live Multi-Role Browser E2E (Bagian B — All 10+ Roles)", () => {
  test("1. SYSTEM_ADMIN (admin): User CRUD, First-Login MFA Setup Wizard on new DOCTOR_OH, Bulk MCU CSV Import, Document Revoke + Public QR REVOKED", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await loginAs(page, "admin");
    await expect(page.locator("body")).toContainText(/Dasbor|Halo, admin/i);

    // 1A. User CRUD on /users — create a new DOCTOR_OH user (so MFA setup wizard is tested fresh every run!)
    await page.goto("/users");
    await expect(page.getByTestId("btn-add-user")).toBeVisible();
    await page.getByTestId("btn-add-user").click();

    const suffix = Date.now().toString(36);
    const newDoctorUser = `e2e.spok.${suffix}`;
    await page.getByLabel("Username *").fill(newDoctorUser);
    await page.getByLabel("Email *").fill(`${newDoctorUser}@layargas.co.id`);
    await page.getByLabel(/Password Awal/i).fill("SpokE2E2026!");
    await page.getByLabel(/Role RBAC/i).selectOption("DOCTOR_OH");
    await page.getByRole("button", { name: /Simpan User/i }).click();

    await expect(page.getByText(`Akun @${newDoctorUser} berhasil dibuat.`)).toBeVisible();
    await expect(page.getByText(`@${newDoctorUser}`).first()).toBeVisible();

    // 1B. Create another user & test Deactivate (PATCH /iam/users/:id)
    await page.getByTestId("btn-add-user").click();
    const newNurseUser = `e2e.nurse.${suffix}`;
    await page.getByLabel("Username *").fill(newNurseUser);
    await page.getByLabel("Email *").fill(`${newNurseUser}@layargas.co.id`);
    await page.getByLabel(/Password Awal/i).fill("NurseE2E2026!");
    await page.getByRole("button", { name: /Simpan User/i }).click();
    await expect(page.getByText(`Akun @${newNurseUser} berhasil dibuat.`)).toBeVisible();

    await page.getByPlaceholder("Cari nama, username...").fill(newNurseUser);
    await expect(page.getByText("1 user")).toBeVisible();
    await page.getByRole("button", { name: /Nonaktifkan/i }).click();
    await expect(page.getByText(`Akun @${newNurseUser} berhasil dinonaktifkan.`)).toBeVisible();

    // 1C. Production-ready First-Login MFA Setup Wizard on the brand-new DOCTOR_OH user!
    const mfaRes = await loginAs(page, newDoctorUser, "SpokE2E2026!");
    expect(mfaRes.usedSetupWizard).toBe(true);
    expect(mfaRes.enrolledSecret).toBeTruthy();
    await expect(page.locator("body")).toContainText(/Dasbor|Halo/i);

    // Log in a second time with the newly enrolled RFC 6238 TOTP secret (standard MFA verify flow)
    const secondLogin = await loginAs(page, newDoctorUser, "SpokE2E2026!", mfaRes.enrolledSecret);
    expect(secondLogin.usedSetupWizard).toBe(false);
    await expect(page.locator("body")).toContainText(/Dasbor|Halo/i);

    // 1D. Real CSV Bulk Import MCU on /mcu (as DOCTOR_OH)
    await page.goto("/mcu");
    const csvContent = [
      "employeeNo,mcuType,examinationDate",
      "LNG-2026-004,ANNUAL_PERIODIC,2026-12-01",
    ].join("\n");
    const bulkImportResPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/mcu/cycles/bulk-import") &&
        res.request().method() === "POST"
    );
    await page.getByTestId("mcu-bulk-import-file").setInputFiles({
      name: "e2e-mcu-import.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csvContent, "utf8"),
    });
    await page.getByTestId("mcu-bulk-import-submit").click();
    const bulkImportRes = await bulkImportResPromise;
    expect(bulkImportRes.status()).toBe(201);
    const bulkImportJson = await bulkImportRes.json();
    const importedCycleId: string | undefined =
      bulkImportJson?.data?.createdCycleIds?.[0] ??
      bulkImportJson?.createdCycleIds?.[0];
    expect(importedCycleId).toBeTruthy();
    await expect(page.getByText("COMPLETED")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Berhasil disimpan")).toBeVisible();

    // Assess the freshly imported MCU cycle as FIT so every E2E run has a brand-new FINAL cycle to render & revoke!
    const doctorToken = await page.evaluate(() => localStorage.getItem("kodein_token"));
    expect(doctorToken).toBeTruthy();
    const ftwAssessRes = await page.request.post(
      `${E2E_API_URL}/mcu/cycles/${importedCycleId}/ftw-assessment`,
      {
        headers: { Authorization: `Bearer ${doctorToken}` },
        data: {
          ftwStatus: "FIT",
          summary: "Laik kerja berdasarkan hasil pemeriksaan E2E",
        },
      }
    );
    expect([200, 201]).toContain(ftwAssessRes.status());

    // 1E. Render fresh FTW Certificate for the newly assessed cycle + Revoke + Public QR REVOKED check (as DOCTOR_OH)
    await page.goto("/documents");
    await page.waitForLoadState("networkidle").catch(() => undefined);

    await page.getByRole("button", { name: /Render PDF/i }).click();
    const mcuSelect = page.getByLabel(/Referensi Siklus MCU/i);
    await expect(mcuSelect).toBeVisible();
    await mcuSelect.selectOption(importedCycleId!);
    await page.getByRole("dialog").getByRole("button", { name: /Render PDF/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });

    const revokeBtn = page.getByTestId("btn-revoke-doc").first();
    await expect(revokeBtn).toBeVisible({ timeout: 20_000 });
    const verifyHref = await page
      .locator('a[href^="/verify/"]')
      .first()
      .getAttribute("href");
    expect(verifyHref).toBeTruthy();

    await revokeBtn.click();
    await page.locator("#doc-revoke-reason").fill("Pencabutan uji E2E koreksi FTW");
    await page.getByTestId("confirm-revoke-doc").click();
    await expect(page.getByText(/Dicabut \(VOID\)/i).first()).toBeVisible();

    await page.goto(verifyHref!);
    await expect(page.getByText(/Sertifikat dicabut|REVOKED/i).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("2. DOCTOR_CLINIC (dr.klinik): Referrals POST/PATCH & Lab Order with LabTestTypes catalog", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await loginAs(page, "dr.klinik");

    // 2A. Clinic Referrals write + status update
    await page.goto("/visits/referrals");
    const firstEncounterBtn = page.locator("main button[aria-pressed]").first();
    await expect(firstEncounterBtn).toBeVisible();
    await firstEncounterBtn.click();

    const dest = `RS Siloam E2E ${Date.now().toString(36)}`;
    await page.locator("main form input").first().fill(dest);
    await page.locator("#referral-reason").fill("Evaluasi lanjutan uji E2E otomatis");
    await page.getByTestId("referral-submit-btn").click();

    await expect(page.getByText("Surat rujukan berhasil disimpan ke backend.")).toBeVisible();
    await expect(page.getByText(dest)).toBeVisible();

    const markSentBtn = page.getByRole("button", { name: /Tandai Terkirim/i }).first();
    await markSentBtn.click();
    await expect(page.getByText(/Status rujukan berhasil diperbarui menjadi SENT/i)).toBeVisible();

    // 2B. Switch to LAB_ANALYST (lab.analis) for /lab Order with real GET /diagnostic/lab-test-types catalog
    await loginAs(page, "lab.analis");
    await page.goto("/lab");
    await page.getByTestId("btn-create-lab-order").click();
    await expect(page.getByText("CBC-HB")).toBeVisible();
    await page.getByLabel(/CBC-HB/i).check();

    const encSelect = page.getByLabel(/Encounter Klinik/i);
    const encValue = await encSelect.locator("option").evaluateAll((opts) => {
      const m = opts.find((o) => (o as HTMLOptionElement).value.length > 0);
      return m ? (m as HTMLOptionElement).value : "";
    });
    expect(encValue).toBeTruthy();
    await encSelect.selectOption(encValue);
    await page.getByRole("dialog").getByRole("button", { name: /Buat Order/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test("3. HR_ADMIN (hr.pic) & NURSE (perawat): Patient supporting document multipart upload to MinIO/S3 & RBAC guard", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // Nurse: verify clinic queue access & RBAC denial on /people
    await loginAs(page, "perawat");
    await page.goto("/visits/queue");
    await expect(page.locator("h1").first()).toBeVisible();
    await page.goto("/people");
    await expect(page.getByRole("heading", { name: /Akses Ditolak/i })).toBeVisible();

    // HR Admin: access /people, open Budi Santoso profile, upload supporting PDF to MinIO/S3
    await loginAs(page, "hr.pic");
    await page.goto("/people");
    await expect(page.getByText("Budi Santoso").first()).toBeVisible();
    await page.getByRole("link", { name: /Budi Santoso/i }).first().click();

    await page.waitForURL(/\/people\/.+/);
    await page.getByRole("button", { name: "Documents" }).click();

    const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");
    await page.getByTestId("patient-doc-file-input").setInputFiles({
      name: `e2e-ktp-${Date.now().toString(36)}.pdf`,
      mimeType: "application/pdf",
      buffer: fakePdf,
    });
    await page.getByTestId("patient-doc-upload-btn").click();
    await expect(
      page.getByText(/Dokumen pendukung berhasil diunggah/i)
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: /Unduh/i }).first()).toBeVisible();

    // Verify pre-signed MinIO download URL actually returns 200 OK with PDF bytes
    const downloadApiPromise = page.waitForResponse(
      (res) => res.url().includes("/documents/") && res.url().endsWith("/download")
    );
    await page.getByRole("button", { name: /Unduh/i }).first().click();
    const downloadApiRes = await downloadApiPromise;
    expect(downloadApiRes.status()).toBe(200);
    const downloadJson = await downloadApiRes.json();
    const presignedUrl: string | undefined = downloadJson?.data?.url ?? downloadJson?.url;
    expect(presignedUrl).toBeTruthy();
    const minioRes = await page.request.get(presignedUrl!);
    expect(minioRes.status()).toBe(200);
    const minioBytes = await minioRes.body();
    expect(minioBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    expect(pageErrors).toEqual([]);
  });

  test("4. PHARMACIST (apoteker): Receive stock batch + persistent Stock Movements ledger", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await loginAs(page, "apoteker");
    await page.goto("/medicine");
    await expect(page.getByTestId("btn-receive-stock")).toBeVisible();
    await page.getByTestId("btn-receive-stock").click();

    const batchNo = `E2E-BATCH-${Date.now().toString(36).toUpperCase()}`;
    await page.getByLabel(/Nomor Batch/i).fill(batchNo);
    await page.getByLabel(/Jumlah Diterima/i).fill("25");
    await page.getByRole("button", { name: /Simpan Penerimaan/i }).click();

    await expect(page.getByRole("status").filter({ hasText: batchNo })).toBeVisible();

    await page.getByTestId("tab-stock-movements").click();
    await expect(page.locator("table").getByText(batchNo, { exact: true })).toBeVisible();
    await expect(page.locator("table").getByText("RECEIPT", { exact: true }).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("5. RADIOLOGIST (radiolog): Upload radiology attachment to MinIO/S3 & submit report", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await loginAs(page, "radiolog");
    await page.goto("/radiology");

    await page.getByRole("button", { name: /Buat Order Radiologi/i }).click();
    const encSelect = page.getByLabel(/Encounter Klinik/i);
    const encVal = await encSelect.locator("option").evaluateAll((opts) => {
      const m = opts.find((o) => (o as HTMLOptionElement).value.length > 0);
      return m ? (m as HTMLOptionElement).value : "";
    });
    expect(encVal).toBeTruthy();
    await encSelect.selectOption(encVal);
    await page.getByLabel(/Bagian Tubuh/i).fill(`Thorax E2E ${Date.now().toString(36)}`);
    await page.getByRole("dialog").getByRole("button", { name: /Buat Order/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.getByRole("button", { name: /Buka laporan/i }).first().click();
    await expect(page.locator("#rad-findings")).toBeVisible();

    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    await page.getByTestId("radiology-file-input").setInputFiles({
      name: "thorax-e2e.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });
    await expect(page.getByText(/thorax-e2e\.png/i)).toBeVisible({ timeout: 20_000 });

    await page.locator("#rad-findings").fill("Cor dan pulmo dalam batas normal (E2E).");
    await page.locator("#rad-impression").fill("Normal Chest X-Ray.");
    await page.getByRole("button", { name: /Kirim laporan/i }).click();

    await expect(page.getByText("Laporan tersimpan")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: /Unduh/i }).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("6. Remaining Roles (dr.hendra, lab.analis, hse.officer, hse.manager, manajemen): Login & role-scoped workspace verification", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // DOCTOR_OH
    await loginAs(page, "dr.hendra");
    await page.goto("/oh-review");
    await expect(page.locator("h1").first()).toBeVisible();

    // LAB_ANALYST
    await loginAs(page, "lab.analis");
    await page.goto("/lab");
    await expect(page.getByRole("heading", { name: /Laboratorium/i })).toBeVisible();

    // HSE_OFFICER (non-medical)
    await loginAs(page, "hse.officer");
    await page.goto("/health-status");
    await expect(page.locator("h1").first()).toBeVisible();
    await page.goto("/waiver");
    await expect(page.locator("h1").first()).toBeVisible();

    // HSE_MANAGER (non-medical)
    await loginAs(page, "hse.manager");
    await page.goto("/health-status");
    await expect(page.locator("h1").first()).toBeVisible();

    // MANAGEMENT (executive non-medical)
    await loginAs(page, "manajemen");
    await page.goto("/reports");
    await expect(page.locator("h1").first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
