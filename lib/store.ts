"use client"

import { create } from "zustand"
import { persist, createJSONStorage } from "zustand/middleware"
import type {
  AppNotification,
  AuditLog,
  ClinicVisit,
  Company,
  Department,
  Dispensing,
  Employee,
  ExternalReferral,
  HealthCertificate,
  HealthStatus,
  MCU,
  MCUResult,
  Medicine,
  OrgScope,
  Role,
  SessionInfo,
  StockBatch,
  StockTransaction,
  User,
  WorkHealthStatus,
  WorkLocation,
} from "@/lib/types"
import {
  AUDIT_LOGS,
  CERTIFICATES,
  COMPANIES,
  DEPARTMENTS,
  DIAGNOSES,
  DISPENSINGS,
  EMPLOYEES,
  LOCATIONS,
  MCUS,
  MEDICINES,
  NOTIFICATIONS,
  REFERRALS,
  STOCK_BATCHES,
  STOCK_TRANSACTIONS,
  USERS,
  VISITS,
  WORK_HEALTH_STATUS,
} from "@/lib/demo-seed"
import { uid, today } from "@/lib/format"
import {
  authService,
  toSessionUser,
  ROLE_TITLES,
  type BackendUser,
  type SessionUser,
} from "@/lib/services/auth.service"
import type { OfflineAction, OfflineQueueEntry } from "@/lib/offline-queue"
import { isDemoModeEnabled } from "@/lib/env"
import {
  enqueueOfflineQueue,
  isAckOnly,
  removeOfflineQueue,
  clearOfflineQueue,
  MAX_OFFLINE_RETRIES,
} from "@/lib/offline-queue"

type Diagnosis = (typeof DIAGNOSES)[number]

/**
 * Data klinis & master hasil seed. HANYA dimuat pada mode demo eksplisit
 * (`NEXT_PUBLIC_ENABLE_DEMO=true`). Pada production/staging state awal selalu
 * kosong dan diisi murni dari backend, sehingga tidak ada data fiktif yang
 * tampil sebelum sinkronisasi. Lihat R-1 pada LAPORAN_KESIAPAN_INTEGRASI_FINAL.md.
 */
function createInitialClinicalData() {
  /**
   * Gerbang build-time: pada build production/staging (`NODE_ENV=production`)
   * seed klinis tidak pernah dimuat. Selain itu `next.config.ts` meng-alias
   * `@/lib/demo-seed` ke stub kosong pada build production, sehingga modul seed
   * tidak ikut ter-bundle sama sekali (lihat `lib/demo-seed.production.ts`).
   */
  if (process.env.NODE_ENV === "production") {
    return emptyClinicalData()
  }
  if (!isDemoModeEnabled()) {
    return emptyClinicalData()
  }
  return {
    users: USERS,
    companies: COMPANIES,
    departments: DEPARTMENTS,
    locations: LOCATIONS,
    employees: EMPLOYEES,
    diagnoses: DIAGNOSES,
    medicines: MEDICINES,
    stockBatches: STOCK_BATCHES,
    stockTransactions: STOCK_TRANSACTIONS,
    mcus: MCUS,
    workHealthStatus: WORK_HEALTH_STATUS,
    visits: VISITS,
    referrals: REFERRALS,
    dispensings: DISPENSINGS,
    certificates: CERTIFICATES,
    notifications: NOTIFICATIONS,
    auditLogs: AUDIT_LOGS,
  }
}

/** State awal klinis kosong — dipakai production/staging dan demo nonaktif. */
function emptyClinicalData() {
  return {
    users: [] as User[],
    companies: [] as Company[],
    departments: [] as Department[],
    locations: [] as WorkLocation[],
    employees: [] as Employee[],
    diagnoses: [] as Diagnosis[],
    medicines: [] as Medicine[],
    stockBatches: [] as StockBatch[],
    stockTransactions: [] as StockTransaction[],
    mcus: [] as MCU[],
    workHealthStatus: [] as WorkHealthStatus[],
    visits: [] as ClinicVisit[],
    referrals: [] as ExternalReferral[],
    dispensings: [] as Dispensing[],
    certificates: [] as HealthCertificate[],
    notifications: [] as AppNotification[],
    auditLogs: [] as AuditLog[],
  }
}

/**
 * Kunci data klinis/master yang TIDAK dipersist ke localStorage.
 * Data ini berasal dari backend dan hanya hidup di memori; penyimpanan
 * sementara untuk mode offline ditangani IndexedDB (`offline-db.ts`), bukan
 * localStorage mentah (R-5).
 */
const NON_PERSISTED_CLINICAL_KEYS = [
  "companies",
  "departments",
  "locations",
  "employees",
  "diagnoses",
  "medicines",
  "stockBatches",
  "stockTransactions",
  "mcus",
  "workHealthStatus",
  "visits",
  "referrals",
  "dispensings",
  "certificates",
  "notifications",
  "auditLogs",
] as const

export interface DispenseItem {
  medicineId: string
  batchId: string
  quantity: number
}

interface AppState {
  _hasHydrated: boolean
  setHasHydrated: (v: boolean) => void
  currentUserId: string | null
  session: SessionInfo | null
  orgScope: OrgScope
  isOnline: boolean
  offlineQueue: OfflineQueueEntry[]

  /**
   * Fase 4 — Scope site aktif di lapisan UI.
   *
   * Backend tetap menjadi sumber kebenaran authorization/scope (per token);
   * nilai ini hanya MENGGANGGU tampilan untuk user multi-site (GLOBAL):
   * data yang sudah tersinkron dari scope sebelumnya dihapus dan halaman
   * di-refetch ulang, sehingga data lama tidak boleh tetap tampil.
   */
  activeSiteId: string | null
  activeSiteName: string | null
  /** Dinaikkan setiap scope berubah — dipakai useSyncedModules sebagai trigger refetch. */
  scopeVersion: number

  users: User[]
  companies: Company[]
  departments: Department[]
  locations: WorkLocation[]
  employees: Employee[]
  diagnoses: Diagnosis[]
  medicines: Medicine[]
  stockBatches: StockBatch[]
  stockTransactions: StockTransaction[]
  mcus: MCU[]
  workHealthStatus: WorkHealthStatus[]
  visits: ClinicVisit[]
  referrals: ExternalReferral[]
  dispensings: Dispensing[]
  certificates: HealthCertificate[]
  notifications: AppNotification[]
  auditLogs: AuditLog[]

  login: (
    username: string,
    password: string
  ) => Promise<{
    ok: boolean;
    mfaRequired?: boolean;
    mfaSetupRequired?: boolean;
    mfaSetupToken?: string;
    userId?: string;
    mfaMethod?: string;
    error?: string;
  }>
  verifyMfa: (userId: string, code: string) => Promise<{ ok: boolean; error?: string }>
  completeMfaSetup: (
    secret: string,
    code: string,
    setupToken: string
  ) => Promise<{ ok: boolean; error?: string }>
  logout: () => void
  setOrgScope: (scope: OrgScope) => void
  /**
   * Fase 4 — ganti scope site aktif.
   *
   * Saat scope berubah, seluruh data yang sudah tersinkron dari backend dan
   * ter-scope per-site DIHAPUS lebih dahulu (bukan dibiarkan basi), lalu
   * `scopeVersion` dinaikkan agar setiap halaman memicu refetch — kriteria
   * "data scope sebelumnya tidak boleh tetap tampil".
   */
  setActiveSite: (siteId: string | null, siteName?: string | null) => void
  setOnline: (v: boolean) => void
  enqueueOfflineQueue: (action: OfflineAction, args: unknown[]) => void
  removeOfflineQueue: (id: string) => void
  clearOfflineQueue: () => void
  replayOfflineQueue: () => Promise<{ ok: number; failed: number }>
  updateLastActivity: () => void

  findDuplicates: (nationalId: string, fullName: string) => Employee[]
  addEmployee: (input: Omit<Employee, "id" | "employeeId" | "mrn" | "employmentHistory" | "consentGiven" | "consentDate" | "documents">) => string
  updateEmployee: (id: string, patch: Partial<Employee>) => void
  giveConsent: (employeeId: string) => void
  addEmployeeDocument: (employeeId: string, name: string, type: string) => void

  createMCU: (input: { employeeId: string; type: MCU["type"]; examDate: string; facility: string }) => string
  updateMCUResult: (id: string, result: MCUResult) => void
  addMCUDocument: (mcuId: string, name: string, type: string) => void
  submitMCU: (id: string) => boolean
  requestRevision: (id: string, note: string) => void
  resubmitMCU: (id: string) => void
  approveMCU: (id: string, decision: HealthStatus, note: string, extra: { validFrom: string; validUntil: string; restriction?: string; recommendation?: string; reviewDate?: string }) => void
  rejectMCU: (id: string, note: string) => void

  registerVisit: (input: { employeeId: string; locationId: string; chiefComplaint: string }) => string
  updateVisit: (id: string, patch: Partial<ClinicVisit>) => void
  referVisit: (id: string, facility: string, reason: string) => void
  addReferral: (input: {
    visitId: string
    destination: string
    reason: string
    referralDate: string
  }) => string

  receiveStock: (input: { medicineId: string; locationId: string; batchNumber: string; quantity: number; expiresAt: string }) => void
  dispense: (visitId: string, items: DispenseItem[]) => { ok: boolean; error?: string }

  issueCertificate: (mcuId: string) => string | null
  revokeCertificate: (id: string) => void

  markNotificationRead: (id: string) => void
  markAllNotificationsRead: () => void
}

/**
 * Middleware Next.js memvalidasi sesi lewat cookie `kodein-klinik-store`
 * berisi `{ state: { currentUserId } }` — cookie ini ditulis saat login berhasil
 * dan dihapus saat logout.
 */
function writeSessionCookie(userId: string | null) {
  if (typeof document === "undefined") return
  if (!userId) {
    document.cookie = "kodein-klinik-store=; path=/; max-age=0; SameSite=Lax"
    return
  }
  const value = JSON.stringify({ state: { currentUserId: userId } })
  document.cookie = `kodein-klinik-store=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 12}; SameSite=Lax`
}

function buildStoreUser(existing: User | undefined, su: SessionUser): User {
  return {
    id: su.id,
    username: su.username,
    password: existing?.password ?? "",
    name: existing?.name ?? su.username,
    role: su.role as Role,
    title: existing?.title ?? ROLE_TITLES[su.role] ?? su.role,
    locationId: existing?.locationId,
    employeeId: existing?.employeeId,
    mfaEnabled: false,
    preferredLanguage: existing?.preferredLanguage ?? "id",
  }
}

function resolveUser(state: { users: User[]; currentUserId: string | null }): User | null {
  return state.users.find((u) => u.id === state.currentUserId) ?? null
}

/**
 * Menetapkan sesi login hasil autentikasi backend ke dalam store:
 * user hasil mapping role backend, sesi, dan cookie untuk middleware.
 */
function commitSession(
  set: (updater: (s: AppState) => Partial<AppState>) => void,
  backendUser: BackendUser
) {
  const su = toSessionUser(backendUser)
  const now = new Date().toISOString()
  set((s) => {
    const existing =
      s.users.find((u) => u.id === su.id) ?? s.users.find((u) => u.username === su.username)
    const storeUser = buildStoreUser(existing, su)
    const users = [
      storeUser,
      ...s.users.filter((u) => u.id !== su.id && u.username !== su.username),
    ]
    return {
      currentUserId: su.id,
      session: { userId: su.id, loginAt: now, lastActivity: now, mfaVerified: true },
      users,
    }
  })
  writeSessionCookie(su.id)
}

function pushAudit(
  list: AuditLog[],
  userId: string,
  userName: string,
  action: string,
  objectType: string,
  objectId: string,
  opts: { before?: string; after?: string; reason?: string } = {}
): AuditLog[] {
  return [
    {
      id: uid("a"),
      userId,
      userName,
      action,
      objectType,
      objectId,
      before: opts.before,
      after: opts.after,
      reason: opts.reason,
      at: new Date().toISOString(),
    },
    ...list,
  ]
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      _hasHydrated: false,
      setHasHydrated: (v) => set({ _hasHydrated: v }),
      currentUserId: null,
      session: null,
      orgScope: { companyId: "", locationId: "" },
      isOnline: typeof navigator === "undefined" ? true : navigator.onLine !== false,
      offlineQueue: [],

      activeSiteId: null,
      activeSiteName: null,
      scopeVersion: 0,

      ...createInitialClinicalData(),

      // ---- Modul 1: Autentikasi (terhubung ke backend POST /api/v1/auth/*) ----
      login: async (username, password) => {
        try {
          const res = await authService.login(username, password)
          if (res.mfaRequired && res.userId) {
            return {
              ok: false,
              mfaRequired: true,
              mfaSetupRequired: res.mfaSetupRequired === true,
              mfaSetupToken: res.mfaSetupToken,
              userId: res.userId,
              mfaMethod: res.mfaMethod,
            }
          }
          if (res.accessToken && res.user) {
            commitSession(set, res.user)
            return { ok: true }
          }
          return { ok: false, error: res.message ?? "Login gagal. Periksa kembali kredensial Anda." }
        } catch (e) {
          return {
            ok: false,
            error: e instanceof Error ? e.message : "Login gagal. Periksa kembali kredensial Anda.",
          }
        }
      },

      verifyMfa: async (userId, code) => {
        try {
          const res = await authService.verifyMfa(userId, code)
          if (res.accessToken && res.user) {
            commitSession(set, res.user)
            return { ok: true }
          }
          return { ok: false, error: "Verifikasi MFA gagal." }
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : "Kode MFA salah." }
        }
      },

      completeMfaSetup: async (secret, code, setupToken) => {
        try {
          const res = await authService.enableMfa(secret, code, setupToken)
          if (res.accessToken && res.user) {
            commitSession(set, res.user)
            return { ok: true }
          }
          return { ok: false, error: res.message ?? "Aktivasi MFA gagal." }
        } catch (e) {
          return {
            ok: false,
            error: e instanceof Error ? e.message : "Kode TOTP tidak valid.",
          }
        }
      },

      logout: () => {
        authService.logout()
        writeSessionCookie(null)
        // Scope site juga di-reset agar tidak bocor ke sesi berikutnya.
        set({ currentUserId: null, session: null, activeSiteId: null, activeSiteName: null })
      },

      setOrgScope: (scope) => set({ orgScope: scope }),

      setActiveSite: (siteId, siteName) =>
        set((s) => {
          const next = siteId ?? null
          if (s.activeSiteId === next) return {}
          return {
            activeSiteId: next,
            activeSiteName: next ? (siteName ?? null) : null,
            scopeVersion: s.scopeVersion + 1,
            // Bersihkan data tersinkron dari scope sebelumnya SEBELUM refetch,
            // supaya baris lama tidak sempat tampil di scope baru.
            employees: [],
            companies: [],
            departments: [],
            locations: [],
            visits: [],
            mcus: [],
            medicines: [],
            stockBatches: [],
          }
        }),

      setOnline: (v) => set((s) => (s.isOnline === v ? {} : { isOnline: v })),

      enqueueOfflineQueue: (action, args) => {
        const entry = {
          action,
          args,
        }
        set((s) => ({
          offlineQueue: enqueueOfflineQueue(s.offlineQueue, entry),
        }))
      },

      removeOfflineQueue: (id) => {
        set((s) => ({ offlineQueue: removeOfflineQueue(s.offlineQueue, id) }))
      },

      clearOfflineQueue: () => {
        set({ offlineQueue: clearOfflineQueue() })
      },

      replayOfflineQueue: async () => {
        const queue = get().offlineQueue
        let ok = 0
        let failed = 0
        const remaining: OfflineQueueEntry[] = []

        for (const entry of queue) {
          // Aksi yang sudah diterapkan store secara optimistik hanya perlu
          // dikonfirmasi sebagai tercatat (hindari duplikasi / potong stok ganda
          // saat dieksekusi ulang setelah kembali online).
          if (isAckOnly(entry.action)) {
            ok++
            continue
          }

          const fn = (get() as unknown as Record<string, unknown>)[entry.action]
          try {
            if (typeof fn !== "function") {
              throw new Error(`Aksi ${entry.action} tidak tersedia`)
            }
            await (
              fn as (...args: unknown[]) => Promise<unknown>
            )(...entry.args)
            ok++
          } catch (e) {
            failed++
            const next = {
              ...entry,
              retries: entry.retries + 1,
              error:
                e instanceof Error ? e.message : "Gagal menyinkronkan",
            }
            if (next.retries < MAX_OFFLINE_RETRIES) remaining.push(next)
          }
        }

        set({ offlineQueue: remaining })
        return { ok, failed }
      },

      updateLastActivity: () => {
        const session = get().session
        if (session) {
          set({ session: { ...session, lastActivity: new Date().toISOString() } })
        }
      },

      findDuplicates: (nationalId, fullName) => {
        const nid = nationalId.trim().toLowerCase()
        const nm = fullName.trim().toLowerCase()
        return get().employees.filter(
          (e) =>
            (nid && e.nationalId === nationalId) ||
            (nm && e.fullName.toLowerCase() === nm)
        )
      },

      addEmployee: (input) => {
        const max = get().employees.reduce((acc, e) => {
          const n = parseInt(e.employeeId.replace(/\D/g, ""), 10)
          return Number.isNaN(n) ? acc : Math.max(acc, n)
        }, 0)
        const maxMrn = get().employees.reduce((acc, e) => {
          const n = parseInt(e.mrn.replace(/\D/g, ""), 10)
          return Number.isNaN(n) ? acc : Math.max(acc, n)
        }, 0)
        const id = uid("e")
        const employeeId = `EMP-${String(max + 1).padStart(4, "0")}`
        const mrn = `MRN-${String(maxMrn + 1).padStart(6, "0")}`
        const employee: Employee = {
          ...input,
          id,
          employeeId,
          mrn,
          employmentHistory: [
            {
              id: uid("eh"),
              departmentId: input.departmentId,
              locationId: input.locationId,
              jobTitle: input.jobTitle,
              from: today(),
              note: "Penempatan awal",
            },
          ],
          consentGiven: false,
          documents: [],
        }
        const user = resolveUser(get())
        set((s) => ({
          employees: [employee, ...s.employees],
          auditLogs: pushAudit(s.auditLogs, user?.id ?? "", user?.name ?? "", "CREATE_EMPLOYEE", "Employee", id, { after: employeeId }),
        }))
        if (!get().isOnline) {
          get().enqueueOfflineQueue("addEmployee", [input])
        }
        return id
      },

      updateEmployee: (id, patch) => {
        const user = resolveUser(get())
        set((s) => {
          const employees = s.employees.map((e) => {
            if (e.id !== id) return e
            const changed =
              (patch.departmentId && patch.departmentId !== e.departmentId) ||
              (patch.locationId && patch.locationId !== e.locationId) ||
              (patch.jobTitle && patch.jobTitle !== e.jobTitle)
            const history = changed
              ? [
                  {
                    id: uid("eh"),
                    departmentId: patch.departmentId ?? e.departmentId,
                    locationId: patch.locationId ?? e.locationId,
                    jobTitle: patch.jobTitle ?? e.jobTitle,
                    from: today(),
                    note: "Perubahan penempatan",
                  },
                  ...e.employmentHistory,
                ]
              : e.employmentHistory
            return { ...e, ...patch, employmentHistory: history }
          })
          return {
            employees,
            auditLogs: pushAudit(s.auditLogs, user?.id ?? "", user?.name ?? "", "UPDATE_EMPLOYEE", "Employee", id),
          }
        })
        if (!get().isOnline) {
          get().enqueueOfflineQueue("updateEmployee", [id, patch])
        }
      },

      giveConsent: (employeeId) => {
        const user = resolveUser(get())
        set((s) => ({
          employees: s.employees.map((e) =>
            e.id === employeeId
              ? { ...e, consentGiven: true, consentDate: today() }
              : e
          ),
          auditLogs: pushAudit(s.auditLogs, user?.id ?? "", user?.name ?? "", "GIVE_CONSENT", "Employee", employeeId),
        }))
      },

      addEmployeeDocument: (employeeId, name, type) => {
        const user = resolveUser(get())
        set((s) => ({
          employees: s.employees.map((e) =>
            e.id === employeeId
              ? {
                  ...e,
                  documents: [
                    ...e.documents,
                    { id: uid("edoc"), employeeId, name, type, uploadedAt: today() },
                  ],
                }
              : e
          ),
          auditLogs: pushAudit(s.auditLogs, user?.id ?? "", user?.name ?? "", "UPLOAD_DOCUMENT", "Employee", employeeId, { after: name }),
        }))
      },

      createMCU: (input) => {
        const max = get().mcus.reduce((acc, m) => {
          const n = parseInt(m.mcuNumber.replace(/\D/g, ""), 10)
          return Number.isNaN(n) ? acc : Math.max(acc, n)
        }, 0)
        const id = uid("mcu")
        const mcu: MCU = {
          id,
          mcuNumber: `MCU-${String(max + 1).padStart(4, "0")}`,
          employeeId: input.employeeId,
          type: input.type,
          examDate: input.examDate,
          facility: input.facility,
          result: { bloodPressure: "", heartRate: "", heightCm: "", weightKg: "", vision: "", hearing: "", notes: "" },
          documents: [],
          status: "Draft",
          history: [
            { id: uid("h"), status: "Draft", by: get().currentUserId ?? "", byName: resolveUser(get())?.name ?? "", at: new Date().toISOString() },
          ],
          createdAt: today(),
          createdBy: get().currentUserId ?? "",
        }
        set((s) => ({
          mcus: [mcu, ...s.mcus],
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "CREATE_MCU", "MCU", id, { after: mcu.mcuNumber }),
        }))
        return id
      },

      updateMCUResult: (id, result) => {
        set((s) => ({
          mcus: s.mcus.map((m) => (m.id === id ? { ...m, result } : m)),
        }))
      },

      addMCUDocument: (mcuId, name, type) => {
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === mcuId
              ? {
                  ...m,
                  documents: [...m.documents, { id: uid("doc"), mcuId, name, type, uploadedAt: today() }],
                }
              : m
          ),
        }))
      },

      submitMCU: (id) => {
        const mcu = get().mcus.find((m) => m.id === id)
        if (!mcu) return false
        const valid =
          mcu.result.bloodPressure !== "" &&
          mcu.result.heartRate !== "" &&
          mcu.result.heightCm !== "" &&
          mcu.result.weightKg !== ""
        if (!valid) return false
        const doctor = get().users.find((u) => u.role === "dokter-oh")
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === id
              ? {
                  ...m,
                  status: "Submitted",
                  history: [
                    { id: uid("h"), status: "Submitted", by: get().currentUserId ?? "", byName: resolveUser(get())?.name ?? "", at: new Date().toISOString() },
                    ...m.history,
                  ],
                }
              : m
          ),
          notifications: doctor
            ? [
                { id: uid("n"), userId: doctor.id, title: "MCU baru menunggu review", message: `${mcu.mcuNumber} telah disubmit.`, read: false, createdAt: new Date().toISOString(), link: "/mcu/review" },
                ...s.notifications,
              ]
            : s.notifications,
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "SUBMIT_MCU", "MCU", id, { before: "Draft", after: "Submitted" }),
        }))
        if (!get().isOnline) {
          get().enqueueOfflineQueue("submitMCU", [id])
        }
        return true
      },

      requestRevision: (id, note) => {
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === id
              ? {
                  ...m,
                  status: "Revision Required",
                  history: [
                    { id: uid("h"), status: "Revision Required", note, by: get().currentUserId ?? "", byName: resolveUser(get())?.name ?? "", at: new Date().toISOString() },
                    ...m.history,
                  ],
                }
              : m
          ),
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "REQUEST_REVISION", "MCU", id, { before: "Submitted", after: "Revision Required", reason: note }),
        }))
      },

      resubmitMCU: (id) => {
        const mcu = get().mcus.find((m) => m.id === id)
        const doctor = get().users.find((u) => u.role === "dokter-oh")
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === id
              ? {
                  ...m,
                  status: "Resubmitted",
                  history: [
                    { id: uid("h"), status: "Resubmitted", by: get().currentUserId ?? "", byName: resolveUser(get())?.name ?? "", at: new Date().toISOString() },
                    ...m.history,
                  ],
                }
              : m
          ),
          notifications: doctor
            ? [
                { id: uid("n"), userId: doctor.id, title: "MCU diresubmit", message: `${mcu?.mcuNumber ?? id} telah diresubmit.`, read: false, createdAt: new Date().toISOString(), link: "/mcu/review" },
                ...s.notifications,
              ]
            : s.notifications,
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "RESUBMIT_MCU", "MCU", id, { before: "Revision Required", after: "Resubmitted" }),
        }))
      },

      approveMCU: (id, decision, note, extra) => {
        const mcu = get().mcus.find((m) => m.id === id)
        if (!mcu) return
        const doctor = resolveUser(get())
        const whs: WorkHealthStatus = {
          id: uid("whs"),
          employeeId: mcu.employeeId,
          mcuId: id,
          status: decision,
          decisionDate: today(),
          validFrom: extra.validFrom,
          validUntil: extra.validUntil,
          restriction: extra.restriction,
          recommendation: extra.recommendation,
          reviewDate: extra.reviewDate,
          doctorId: doctor?.id ?? "u2",
          doctorName: doctor?.name ?? "dr. Siti Rahayu",
          createdAt: new Date().toISOString(),
        }
        const hrUsers = get().users.filter((u) => u.role === "hr")
        const workerUser = get().users.find((u) => u.employeeId === get().employees.find((e) => e.id === mcu.employeeId)?.employeeId)
        const notifs: AppNotification[] = [
          ...hrUsers.map((u) => ({
            id: uid("n"),
            userId: u.id,
            title: "Status kesehatan kerja ditetapkan",
            message: `${mcu.mcuNumber}: ${decision}.`,
            read: false,
            createdAt: new Date().toISOString(),
            link: "/health-status",
          })),
          ...(workerUser
            ? [{ id: uid("n"), userId: workerUser.id, title: "Hasil MCU ditetapkan", message: `${mcu.mcuNumber}: ${decision}.`, read: false, createdAt: new Date().toISOString(), link: "/my/mcu" }]
            : []),
        ]
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === id
              ? {
                  ...m,
                  status: "Approved",
                  reviewerId: doctor?.id,
                  decision,
                  decisionNote: note,
                  validFrom: extra.validFrom,
                  validUntil: extra.validUntil,
                  history: [
                    { id: uid("h"), status: "Approved", note, by: doctor?.id ?? "", byName: doctor?.name ?? "", at: new Date().toISOString() },
                    ...m.history,
                  ],
                }
              : m
          ),
          workHealthStatus: [whs, ...s.workHealthStatus],
          notifications: [...notifs, ...s.notifications],
          auditLogs: pushAudit(s.auditLogs, doctor?.id ?? "", doctor?.name ?? "", "APPROVE_MCU", "MCU", id, { before: "Submitted", after: "Approved", reason: note }),
        }))
      },

      rejectMCU: (id, note) => {
        const doctor = resolveUser(get())
        set((s) => ({
          mcus: s.mcus.map((m) =>
            m.id === id
              ? {
                  ...m,
                  status: "Rejected",
                  decisionNote: note,
                  history: [
                    { id: uid("h"), status: "Rejected", note, by: doctor?.id ?? "", byName: doctor?.name ?? "", at: new Date().toISOString() },
                    ...m.history,
                  ],
                }
              : m
          ),
          auditLogs: pushAudit(s.auditLogs, doctor?.id ?? "", doctor?.name ?? "", "REJECT_MCU", "MCU", id, { before: "Submitted", after: "Rejected", reason: note }),
        }))
      },

      registerVisit: (input) => {
        const maxVisit = get().visits.reduce((acc, v) => {
          const n = parseInt(v.visitNumber.replace(/\D/g, ""), 10)
          return Number.isNaN(n) ? acc : Math.max(acc, n)
        }, 0)
        const todaysQueue = get().visits.filter((v) => v.date === today()).length
        const id = uid("v")
        const visit: ClinicVisit = {
          id,
          visitNumber: `VIS-${String(maxVisit + 1).padStart(4, "0")}`,
          queueNumber: todaysQueue + 1,
          employeeId: input.employeeId,
          locationId: input.locationId,
          date: today(),
          time: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
          chiefComplaint: input.chiefComplaint,
          initialExam: "",
          diagnosisIds: [],
          diagnosisNote: "",
          treatment: "",
          doctorNote: "",
          status: "Registered",
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ visits: [visit, ...s.visits] }))
        if (!get().isOnline) {
          get().enqueueOfflineQueue("registerVisit", [input])
        }
        return id
      },

      updateVisit: (id, patch) => {
        set((s) => ({
          visits: s.visits.map((v) => (v.id === id ? { ...v, ...patch } : v)),
        }))
      },

      referVisit: (id, facility, reason) => {
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === id ? { ...v, status: "Referred", referralFacility: facility, referralReason: reason } : v
          ),
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "REFER_VISIT", "ClinicVisit", id, { after: facility }),
        }))
      },

      addReferral: (input) => {
        const id = uid("ref")
        const author = resolveUser(get())
        set((s) => ({
          referrals: [
            {
              id,
              ...input,
              status: "ISSUED" as const,
              createdAt: new Date().toISOString(),
              createdByName: author?.name ?? "",
            },
            ...s.referrals,
          ],
          visits: s.visits.map((v) =>
            v.id === input.visitId
              ? {
                  ...v,
                  status: "Referred",
                  referralFacility: input.destination,
                  referralReason: input.reason,
                }
              : v
          ),
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", author?.name ?? "", "CREATE_REFERRAL", "ExternalReferral", id, { after: input.destination }),
        }))
        return id
      },

      receiveStock: (input) => {
        const id = uid("b")
        set((s) => ({
          stockBatches: [
            { id, ...input, receivedAt: today() },
            ...s.stockBatches,
          ],
          stockTransactions: [
            { id: uid("st"), type: "receive", medicineId: input.medicineId, batchId: id, locationId: input.locationId, quantity: input.quantity, by: resolveUser(get())?.name ?? "", at: new Date().toISOString() },
            ...s.stockTransactions,
          ],
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "RECEIVE_STOCK", "Medicine", input.medicineId, { after: `+${input.quantity}` }),
        }))
      },

      dispense: (visitId, items) => {
        const { stockBatches, medicines, visits } = get()
        const visit = visits.find((v) => v.id === visitId)
        if (!visit) return { ok: false, error: "Visit tidak ditemukan" }

        for (const item of items) {
          const batch = stockBatches.find((b) => b.id === item.batchId)
          if (!batch) return { ok: false, error: "Batch tidak ditemukan" }
          if (batch.quantity < item.quantity) {
            const med = medicines.find((m) => m.id === item.medicineId)
            return { ok: false, error: `Stok ${med?.name ?? ""} tidak mencukupi` }
          }
        }

        const now = new Date().toISOString()
        const newDispensings: Dispensing[] = items.map((item) => ({
          id: uid("disp"),
          visitId,
          medicineId: item.medicineId,
          batchId: item.batchId,
          quantity: item.quantity,
          dispensedAt: today(),
          by: resolveUser(get())?.name ?? "",
        }))
        const newTx: StockTransaction[] = items.map((item) => ({
          id: uid("st"),
          type: "dispense",
          medicineId: item.medicineId,
          batchId: item.batchId,
          locationId: visit.locationId,
          quantity: item.quantity,
          relatedVisitId: visitId,
          by: resolveUser(get())?.name ?? "",
          at: now,
        }))

        const lowStock: AppNotification[] = []
        const nextBatches = get().stockBatches.map((b) => {
          const item = items.find((i) => i.batchId === b.id)
          if (!item) return b
          const newQty = b.quantity - item.quantity
          const med = medicines.find((m) => m.id === b.medicineId)
          if (med && newQty < med.minStock) {
            lowStock.push({
              id: uid("n"),
              userId: "u1",
              title: "Stok obat rendah",
              message: `Stok ${med.name} di ${get().locations.find((l) => l.id === b.locationId)?.name ?? ""} di bawah minimum (${newQty}).`,
              read: false,
              createdAt: now,
              link: "/medicine",
            })
          }
          return { ...b, quantity: newQty }
        })

        set((s) => ({
          stockBatches: nextBatches,
          stockTransactions: [...newTx, ...s.stockTransactions],
          dispensings: [...newDispensings, ...s.dispensings],
          visits: s.visits.map((v) => (v.id === visitId ? { ...v, status: "Completed" as const } : v)),
          notifications: [...lowStock, ...s.notifications],
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "DISPENSE_MEDICINE", "ClinicVisit", visitId, { after: `${items.length} item` }),
        }))
        if (!get().isOnline) {
          get().enqueueOfflineQueue("dispense", [visitId, items])
        }
        return { ok: true }
      },

      issueCertificate: (mcuId) => {
        const mcu = get().mcus.find((m) => m.id === mcuId)
        if (!mcu || mcu.status !== "Approved") return null
        const existing = get().certificates.find((c) => c.mcuId === mcuId)
        if (existing) return existing.id
        const whs = get().workHealthStatus.find((w) => w.mcuId === mcuId)
        const max = get().certificates.reduce((acc, c) => {
          const n = parseInt(c.certNumber.replace(/\D/g, ""), 10)
          return Number.isNaN(n) ? acc : Math.max(acc, n)
        }, 0)
        const id = uid("cert")
        const cert: HealthCertificate = {
          id,
          certNumber: `HC-2026-${String(max + 1).padStart(4, "0")}`,
          employeeId: mcu.employeeId,
          mcuId,
          healthStatus: whs?.status ?? mcu.decision ?? "Fit to Work",
          restrictions: whs?.restriction,
          doctorId: get().currentUserId ?? "u2",
          doctorName: resolveUser(get())?.name ?? "dr. Siti Rahayu",
          issuedAt: today(),
          validUntil: mcu.validUntil ?? "2027-09-22",
          status: "valid",
        }
        set((s) => ({
          certificates: [cert, ...s.certificates],
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "ISSUE_CERTIFICATE", "HealthCertificate", id, { after: cert.certNumber }),
        }))
        return id
      },

      revokeCertificate: (id) => {
        set((s) => ({
          certificates: s.certificates.map((c) => (c.id === id ? { ...c, status: "revoked" } : c)),
          auditLogs: pushAudit(s.auditLogs, get().currentUserId ?? "", resolveUser(get())?.name ?? "", "REVOKE_CERTIFICATE", "HealthCertificate", id, { before: "valid", after: "revoked" }),
        }))
      },

      markNotificationRead: (id) => {
        set((s) => ({
          notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        }))
      },

      markAllNotificationsRead: () => {
        set((s) => ({
          notifications: s.notifications.map((n) => ({ ...n, read: true })),
        }))
      },
    }),
    {
      name: "kodein-klinik-store",
      storage: createJSONStorage(() => localStorage),
      version: 3,
      // Migrasi data localStorage pengguna lama:
      //  - v2: token QR mentah pernah ikut tersimpan di sertifikat.
      //  - v3: data klinis/master tidak lagi dipersist (R-5); entri lama dari
      //    build sebelumnya dihapus agar tidak ada PHI/data demo yang tersisa.
      migrate: (persistedState, version) => {
        const state = persistedState as Record<string, unknown>;
        if (version < 2 && Array.isArray(state?.certificates)) {
          state.certificates = (state.certificates as Array<Record<string, unknown>>).map(
            (cert) => {
              const copy = { ...cert };
              delete copy.qrToken;
              return copy;
            }
          );
        }
        if (version < 3) {
          for (const key of NON_PERSISTED_CLINICAL_KEYS) {
            delete state[key];
          }
        }
        return persistedState as never;
      },
      partialize: (s) => ({
        currentUserId: s.currentUserId,
        offlineQueue: s.offlineQueue,
        session: s.session,
        orgScope: s.orgScope,
        activeSiteId: s.activeSiteId,
        activeSiteName: s.activeSiteName,
        // Hanya identitas sesi yang boleh menetap di localStorage. Data
        // klinis (employees, visits, mcus, SOAP, lab, sertifikat, audit) tidak
        // pernah ditulis ke localStorage; penyimpanan sementara offline ada
        // di IndexedDB (src/lib/offline/offline-db.ts).
        users: s.users,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true)
      },
    }
  )
)

/**
 * User aktif dari store.
 *
 * Dibaca lewat SATU selector agar `currentUserId` dan `users` selalu berasal
 * dari snapshot store yang sama. Versi lama memakai dua `useStore` terpisah —
 * saat rehidrasi belum selesai, `currentUserId` bisa masih `null` sementara
 * `users` sudah terisi (atau sebaliknya), sehingga guard sempat menganggap
 * pengguna belum login dan melempar ke /login saat halaman di-refresh.
 */
export function useCurrentUser(): User | null {
  return useStore((s) => (s.currentUserId ? s.users.find((u) => u.id === s.currentUserId) ?? null : null))
}

export function useCurrentRole(): Role | null {
  return useCurrentUser()?.role ?? null
}
