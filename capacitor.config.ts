import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'edu.ust.fiqhmuamalat',
  appName: 'فقه المعاملات',
  webDir: 'dist',
  plugins: {
    // التحديث الحي يدوي من داخل التطبيق، دون خدمة Capgo السحابية ولا إحصاءاتها
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: '',
      resetWhenUpdate: true,
    },
    CapacitorHttp: {
      enabled: true,
    },
  },
}

export default config