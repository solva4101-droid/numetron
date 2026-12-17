import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.numetron.mobile',
  appName: 'Numetron',
  webDir: 'dist',
  // Skema https agar origin WebView stabil (IndexedDB/localStorage persisten antar-update).
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#f4f7fb',
  },
};

export default config;
