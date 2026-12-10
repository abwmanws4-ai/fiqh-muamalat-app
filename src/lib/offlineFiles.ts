import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

const META_KEY = 'fiqh_offline_files_meta_v1'

export interface OfflineFileMeta {
  id: string
  fileName: string
  localUri: string
  savedAt: number
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

/** تحويل رابط معاينة Google Drive إلى رابط تنزيل مباشر */
export function toDirectDownloadUrl(rawUrl: string): string {
  const url = rawUrl.trim()
  const match = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/)
  if (match && match[1]) {
    return `https://drive.google.com/uc?export=download&id=${match[1]}`
  }
  const idMatch = url.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/)
  if (idMatch && idMatch[1]) {
    return `https://drive.google.com/uc?export=download&id=${idMatch[1]}`
  }
  return url
}

export function getSavedFilesMap(): Record<string, OfflineFileMeta> {
  try {
    const raw = localStorage.getItem(META_KEY)
    return raw ? (JSON.parse(raw) as Record<string, OfflineFileMeta>) : {}
  } catch {
    return {}
  }
}

function saveFilesMap(map: Record<string, OfflineFileMeta>): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(map))
  } catch {
    // تجاهل
  }
}

export async function downloadMaterialOffline(
  materialId: string,
  title: string,
  sourceUrl: string
): Promise<OfflineFileMeta | null> {
  const directUrl = toDirectDownloadUrl(sourceUrl)

  // على الويندوز/المتصفح: فتح رابط التنزيل المباشر لحفظه في جهاز الطالب
  if (!isNativeAndroid()) {
    window.open(directUrl, '_blank', 'noopener,noreferrer')
    return null
  }

  // على الأندرويد (Capacitor): تنزيل وحفظ داخل مجلد التطبيق الخاص بدون قيود CORS
  const safeId = materialId.replace(/[^a-zA-Z0-9_-]/g, '_')
  const fileName = `materials/${safeId}.pdf`

  const response = await CapacitorHttp.get({
    url: directUrl,
    responseType: 'blob',
  })

  if (response.status < 200 || response.status >= 300 || !response.data) {
    throw new Error(`فشل تنزيل الملف (${title}) — رمز الحالة: ${response.status}`)
  }

  const writeRes = await Filesystem.writeFile({
    path: fileName,
    data: String(response.data),
    directory: Directory.Data,
    recursive: true,
  })

  const meta: OfflineFileMeta = {
    id: materialId,
    fileName,
    localUri: writeRes.uri,
    savedAt: Date.now(),
  }

  const map = getSavedFilesMap()
  map[materialId] = meta
  saveFilesMap(map)
  return meta
}

export async function getOfflineFileUrl(materialId: string): Promise<string | null> {
  const map = getSavedFilesMap()
  const meta = map[materialId]
  if (!meta) return null

  if (!isNativeAndroid()) return null

  try {
    const uriRes = await Filesystem.getUri({
      path: meta.fileName,
      directory: Directory.Data,
    })
    return Capacitor.convertFileSrc(uriRes.uri)
  } catch {
    return null
  }
}

export async function removeOfflineFile(materialId: string): Promise<void> {
  const map = getSavedFilesMap()
  const meta = map[materialId]
  if (!meta) return

  if (isNativeAndroid()) {
    try {
      await Filesystem.deleteFile({
        path: meta.fileName,
        directory: Directory.Data,
      })
    } catch {
      // تجاهل إن كان محذوفًا مسبقًا
    }
  }
  delete map[materialId]
  saveFilesMap(map)
}