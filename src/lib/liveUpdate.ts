import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { CapacitorUpdater } from '@capgo/capacitor-updater'

/** يُرفع هذا الرقم عند إضافة أي مكوّن أندرويد أصلي، فلا يصل التحديث الحي إلى APK قديم لا يدعمه */
export const NATIVE_LEVEL = 1
const BUILD = Number(import.meta.env.VITE_BUILD ?? 0)
const RELEASES = 'https://github.com/abwmanws4-ai/fiqh-muamalat-app/releases/download'

/** beta يصل إلى جهاز الأستاذ فور الرفع، وlive يصل إلى الطلاب بعد الاعتماد */
export function updateChannel(): 'beta' | 'live' {
  return localStorage.getItem('fiqh_tester_device') === '1' ? 'beta' : 'live'
}

export interface UpdateInfo {
  build: number
  native: number
  url: string
  checksum: string
}

/** يؤكد أن النسخة الحالية أقلعت سليمة، وإلا عاد التطبيق تلقائيًا إلى النسخة السابقة */
export function markAppReady(): void {
  if (Capacitor.isNativePlatform()) void CapacitorUpdater.notifyAppReady().catch(() => {})
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!Capacitor.isNativePlatform() || !BUILD || !navigator.onLine) return null
  try {
    const res = await CapacitorHttp.get({ url: `${RELEASES}/${updateChannel()}/update.json?t=${Date.now()}` })
    if (res.status !== 200) return null
    const info = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as UpdateInfo
    return info.build > BUILD ? info : null
  } catch {
    return null
  }
}

/** ينزّل التحديث ثم يعيد تشغيل الواجهة به */
export async function applyUpdate(info: UpdateInfo): Promise<void> {
  const bundle = await CapacitorUpdater.download({
    url: info.url,
    version: String(info.build),
    checksum: info.checksum,
  })
  await CapacitorUpdater.set({ id: bundle.id })
}
// trial channel test
