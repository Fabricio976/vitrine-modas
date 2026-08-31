import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SincronizadorOffline } from "./sincronizador";
import { GuardaSessao } from "./guarda-sessao";
import { Providers } from "./Providers";

export const metadata: Metadata = {
  title: "Vitrine Modas",
  description: "Controle de estoque da loja Vitrine Modas",
  icons: {
    icon: [{ url: "/icone-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Vitrine" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1, // impede o iOS de dar zoom quando um campo ganha foco no balcão
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body>
        <GuardaSessao />
        <SincronizadorOffline />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
