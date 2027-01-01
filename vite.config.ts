import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  // JS/CSS tetap dalam index.html, tetapi aset 3D/atlas yang besar dikeluarkan
  // sebagai berkas dist terpisah. Memasukkan semua lima motor ke HTML membuat
  // Vite kehabisan memori dan menunda seluruh halaman hingga ~200 MB terunduh.
  base: "./",
  build: {
    assetsInlineLimit: 4096,
    assetsDir: "",
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  plugins: [react(), tailwindcss(), viteSingleFile({ useRecommendedBuildConfig: false })],
  // Izinkan host preview Arena; tidak mengubah host produksi Vercel.
  server: { allowedHosts: [".e2b.app"] },
  preview: { allowedHosts: [".e2b.app"] },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
