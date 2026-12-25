// Entry point. Inside a host frame it connects as an MCP App; served by vikalpa
// in browser mode it shows that card; opened directly in a browser (no parent
// frame) it shows the demo gallery for local testing.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { Demo } from "./demo.js";
import { Standalone, type Boot } from "./Standalone.js";
import "./styles.css";

const boot = (window as { __VIKALPA__?: Boot }).__VIKALPA__;
const inFrame = window.parent !== window;
createRoot(document.getElementById("root")!).render(
  <StrictMode>{boot ? <Standalone boot={boot} /> : inFrame ? <App /> : <Demo />}</StrictMode>,
);
