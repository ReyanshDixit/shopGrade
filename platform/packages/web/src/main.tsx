import { createRoot } from "react-dom/client";
import "@shopgrade/ui/styles.css";
import "./web.css";
import { App } from "./App";
import { normalizeLegacyHashUrl } from "./lib/router";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("ShopGrade root element was not found.");
}

if (normalizeLegacyHashUrl()) {
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}

createRoot(rootElement).render(<App />);

window.addEventListener("hashchange", () => {
  if (normalizeLegacyHashUrl()) {
    window.dispatchEvent(new Event("shopgrade:navigate"));
  }
});

const params = new URLSearchParams(window.location.search);
const serviceWorkerAllowed =
  import.meta.env.PROD &&
  !params.has("nosw") &&
  !params.has("backend") &&
  !navigator.webdriver &&
  "serviceWorker" in navigator;

if (serviceWorkerAllowed) {
  window.addEventListener("load", () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    void navigator.serviceWorker.register(swUrl).catch(() => undefined);
  });
}
