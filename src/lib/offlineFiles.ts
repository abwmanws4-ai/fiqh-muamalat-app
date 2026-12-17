import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { FileOpener } from '@capacitor-community/file-opener'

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

/**
 * روابط التنزيل المحتملة بالترتيب. ملف «مستندات/عروض Google» يُصدَّر بصيغة Office،
 * أما ملف Word أو PowerPoint المرفوع كما هو فيُنزَّل مباشرة من Drive.
 */
export function downloadCandidates(rawUrl: string): string[] {
  const url = rawUrl.trim()
  const doc = url.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/)
  if (!doc) return [toDirectDownloadUrl(url)]
  const [, type, id] = doc
  const exportUrl =
    type === 'presentation'
      ? `https://docs.google.com/presentation/d/${id}/export/pptx`
      : `https://docs.google.com/${type}/d/${id}/export?format=${type === 'document' ? 'docx' : 'xlsx'}`
  return [exportUrl, `https://drive.google.com/uc?export=download&id=${id}`]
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
  const candidates = downloadCandidates(sourceUrl)

  // على الويندوز/المتصفح: فتح رابط التنزيل المباشر لحفظه في جهاز الطالب
  if (!isNativeAndroid()) {
    window.open(candidates[0], '_blank', 'noopener,noreferrer')
    return null
  }

  // على الأندرويد (Capacitor): تنزيل وحفظ داخل مجلد التطبيق الخاص بدون قيود CORS
  const safeId = materialId.replace(/[^a-zA-Z0-9_-]/g, '_')
  const fileName = `materials/${safeId}.pdf`

  let data = ''
  let problem = ''
  for (const url of candidates) {
    const response = await CapacitorHttp.get({ url, responseType: 'blob' })
    if (response.status < 200 || response.status >= 300 || !response.data) {
      problem = `فشل تنزيل الملف (${title}) — رمز الحالة: ${response.status}`
    } else if (/^(PCFET0|PCFkb2|PGh0bW|PEhUTU)/.test(String(response.data))) {
      // صفحة HTML (تسجيل دخول أو تأكيد) ليست ملف الدرس
      problem = `الرابط أعاد صفحة ويب لا ملفًا (${title})`
    } else {
      data = String(response.data)
      break
    }
  }
  if (!data) throw new Error(problem)

  const writeRes = await Filesystem.writeFile({
    path: fileName,
    data,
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

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}

/**
 * يفتح النسخة المحفوظة بتطبيق مثبّت على الهاتف.
 * الملفات القديمة حُفظت كلها بامتداد ‎.pdf، لذلك يُحدَّد النوع الحقيقي من المسار الأصلي أو من محتوى الملف
 * ثم تُنسخ نسخة مؤقتة بالامتداد الصحيح دون إعادة تنزيل.
 */
export async function openOfflineFile(materialId: string, sourcePath: string, isSlides: boolean): Promise<void> {
  const meta = getSavedFilesMap()[materialId]
  if (!meta) throw new Error('الملف غير محفوظ')

  let ext = sourcePath.split('?')[0].split('.').pop()?.toLowerCase() ?? ''
  if (!MIME[ext]) {
    const { data } = await Filesystem.readFile({ path: meta.fileName, directory: Directory.Data })
    const head = String(data).slice(0, 8)
    if (head.startsWith('UEsDB')) ext = isSlides ? 'pptx' : 'docx'
    else if (head.startsWith('0M8R4')) ext = isSlides ? 'ppt' : 'doc'
    else ext = 'pdf'
  }

  const target = meta.fileName.replace(/^materials\//, '').replace(/\.[^.]+$/, '') + '.' + ext
  const { uri } = await Filesystem.copy({
    from: meta.fileName,
    directory: Directory.Data,
    to: target,
    toDirectory: Directory.Cache,
  })
  await FileOpener.open({ filePath: uri, contentType: MIME[ext] })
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