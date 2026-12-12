import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";
import { componentTagger } from "lovable-tagger";
import { validateVapidPublicKey } from "./scripts/vapid-public-key.mjs";

// https://vitejs.dev/config/
export default defineConfig(({ mode, command }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  const vapidPublicKey = process.env.VITE_VAPID_PUBLIC_KEY || fileEnv.VITE_VAPID_PUBLIC_KEY;

  // Vite substitutes VITE_* values at build time. Fail closed for production
  // builds so a deployment cannot silently publish a frontend without Web Push.
  if (command === "build" && mode === "production") {
    try {
      validateVapidPublicKey(vapidPublicKey);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "valor ausente ou inválido";
      throw new Error(
        `Build de produção bloqueado: VITE_VAPID_PUBLIC_KEY ${reason}. Configure a chave pública VAPID nas variáveis de ambiente do projeto de deployment. O valor não será impresso nos logs.`,
      );
    }
  }

  return {
    base: "/",
    server: {
      host: "::",
      port: 8080,
      strictPort: true,
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("/node_modules/")) return;

            if (/\\/node_modules\\/(react|react-dom|scheduler)\\//.test(id)) return "framework";
            if (/\\/node_modules\\/@supabase\\//.test(id)) return "supabase";
            if (/\\/node_modules\\/(leaflet|react-leaflet|mapbox-gl|react-map-gl|@mapbox|@react-google-maps)\\//.test(id)) return "maps";
            if (/\\/node_modules\\/(recharts|d3-[^/]+)\\//.test(id)) return "charts";
            if (/\\/node_modules\\/(jspdf|html2canvas|canvg|dompurify)\\//.test(id)) return "documents";
            if (/\\/node_modules\\/@fortawesome\\//.test(id)) return "icons";
            if (/\\/node_modules\\/framer-motion\\//.test(id)) return "motion";
            if (/\\/node_modules\\/(react-slick|slick-carousel)\\//.test(id)) return "carousel";
            if (/\\/node_modules\\/@radix-ui\\//.test(id)) return "radix-ui";
          },
        },
      },
    },
  };
});
