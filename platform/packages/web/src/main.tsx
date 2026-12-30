import { createRoot } from "react-dom/client";
import "@shopgrade/ui/styles.css";
import "./web.css";
import { App } from "./App";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("ShopGrade root element was not found.");
}

createRoot(rootElement).render(<App />);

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
