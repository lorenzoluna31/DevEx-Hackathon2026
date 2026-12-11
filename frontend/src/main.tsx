import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "./index.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root to mount the app in");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
