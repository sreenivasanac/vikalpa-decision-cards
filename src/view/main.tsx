// Entry point. Inside a host frame it connects as an MCP App; opened directly
// in a browser (no parent frame) it shows the demo gallery for local testing.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { Demo } from "./demo.js";
import "./styles.css";

const standalone = window.parent === window;
createRoot(document.getElementById("root")!).render(<StrictMode>{standalone ? <Demo /> : <App />}</StrictMode>);
