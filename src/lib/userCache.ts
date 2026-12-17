import { clearCache, loadCache, saveCache } from './offlineDb'

/** الأقسام المحفوظة للقراءة دون إنترنت، ولكل مستخدم مفاتيحه */
const SECTIONS = ['feed', 'messages', 'assignments', 'outbox', 'practice', 'selftest', 'practice_drafts', 'selftest_drafts'] as const
type Section = (typeof SECTIONS)[number]

const key = (section: Section, userId: string) => `${section}_v1_${userId}`

export const loadSection = <T>(section: Section, userId: string) => loadCache<T>(key(section, userId))
export const saveSection = <T>(section: Section, userId: string, data: T) => saveCache<T>(key(section, userId), data)

export function clearSections(userId: string): void {
  for (const section of SECTIONS) void clearCache(key(section, userId))
}
