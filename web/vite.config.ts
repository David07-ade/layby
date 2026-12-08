/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          web3: ["viem", "wagmi", "@tanstack/react-query"],
          ui: ["framer-motion", "embla-carousel-react", "embla-carousel-wheel-gestures", "@radix-ui/react-dialog", "@radix-ui/react-tooltip", "qrcode.react"],
        },
      },
    },
  },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
