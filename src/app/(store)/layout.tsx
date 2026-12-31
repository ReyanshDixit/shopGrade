import { Header } from "@/components/store/header";
import { Footer } from "@/components/store/footer";
import { CookieConsent } from "@/components/store/cookie-consent";
import { AssistantWidget } from "@/components/store/assistant-widget";

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <Footer />
      <AssistantWidget />
      <CookieConsent />
    </div>
  );
}
