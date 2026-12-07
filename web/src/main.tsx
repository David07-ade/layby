import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { MotionConfig } from "framer-motion";
import { wagmiConfig } from "./app/wagmi";
import { AppProvider, readDemoFlag } from "./app/AppContext";
import { ToastProvider } from "./app/toasts";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 8_000, retry: 2, refetchOnWindowFocus: false } },
});
const demo = readDemoFlag();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}>
        <MotionConfig reducedMotion="user">
          <Tooltip.Provider>
            <ToastProvider>
              <BrowserRouter>
                <AppProvider demo={demo}>
                  <ErrorBoundary>
                    <App />
                  </ErrorBoundary>
                </AppProvider>
              </BrowserRouter>
            </ToastProvider>
          </Tooltip.Provider>
        </MotionConfig>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>,
);
