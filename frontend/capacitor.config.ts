import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.rriyansh.ressoagent",
  appName: "Reso Agent",
  webDir: "out",
  server: {
    hostname: "localhost",
    androidScheme: "https",
    iosScheme: "capacitor",
    cleartext: false,
    allowNavigation: [],
  },
  plugins: {
    Keyboard: {
      resize: "native",
      resizeOnFullScreen: true,
    },
    CapacitorUpdater: {
      autoUpdate: false,
      // Builds use bundled assets; no automatic update or stats endpoint.
      updateUrl: "",
      statsUrl: "",
      allowModifyUrl: false,
    },
  },
};

export default config;
