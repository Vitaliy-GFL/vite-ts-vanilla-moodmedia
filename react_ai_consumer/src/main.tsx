// First: wraps fetch and XMLHttpRequest before the Loader below loads mframe.json with them.
import "@/services/network-log";
import React from "react";
import ReactDOM from "react-dom/client";
import "mtemplate-loader/release/js/es6-shim.min.js";
import "mtemplate-loader/release/js/template-loader.js";

import ErrorBoundary from "@/components/ErrorBoundary";
import { installConsoleCapture } from "@/hooks/useConsoleCapture";
import { installDebugHandle } from "@/services/debug-handle";

import App from "./App";

installConsoleCapture();
installDebugHandle();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

// The bundle parsed and ran — tells the crash reporter in main.html not to show its overlay: from
// here on failures get their own screen (ErrorScreen).
if (window.mvCrashReport) window.mvCrashReport.started = true;
