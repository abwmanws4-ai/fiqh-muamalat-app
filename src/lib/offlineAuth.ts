import type { Profile } from '../types'
import { clearCache } from './offlineDb'
import { clearSections } from './userCache'

const KEY = 'fiqh_auth_profile_v1'

export function readProfile(): Profile | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Profile) : null
  } catch {
    return null
  }
}

export function rememberProfile(profile: Profile): void {
  try {
    // الجهاز الذي دخل منه الأستاذ يصير جهاز تجربة للتحديثات، ويبقى كذلك بعد تسجيل الخروج
    if (profile.role === 'teacher') localStorage.setItem('fiqh_tester_device', '1')
    localStorage.setItem(KEY, JSON.stringify(profile))
  } catch {
    // تجاهل
  }
}

/** يمسح الملف الشخصي ودرجات الطالب المحفوظة محليًا */
export function forgetProfile(): void {
  const id = readProfile()?.id
  if (id) {
    void clearCache(`student_home_v1_${id}`)
    clearSections(id)
  }
  localStorage.removeItem(KEY)
}

export function removeStoredSession(): void {
  Object.keys(localStorage)
    .filter((k) => /^sb-.+-auth-token/.test(k))
    .forEach((k) => localStorage.removeItem(k))
}
