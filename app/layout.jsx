import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import Script from "next/script";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata = {
  title: {
    default: "Arthur Issao Kimura — Portfólio e Ferramentas",
    template: "%s — Arthur Issao Kimura",
  },
  description:
    "Portfólio pessoal de Arthur Issao Kimura, estudante de Ciências da Computação na Universidade Anhembi Morumbi. Projetos, ferramentas web gratuitas e trajetória acadêmica.",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Arthur Issao Kimura",
    title: "Arthur Issao Kimura — Portfólio e Ferramentas",
    description:
      "Ferramentas web gratuitas no navegador (SlidePDF Studio, IL2CPP Studio, Editor de Mapa SVG) e trajetória acadêmica.",
  },
  twitter: {
    card: "summary",
    title: "Arthur Issao Kimura — Portfólio e Ferramentas",
    description:
      "Portfólio e ferramentas web criadas por Arthur Issao Kimura.",
  },
};

export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fa" },
    { media: "(prefers-color-scheme: dark)", color: "#131314" },
  ],
};

const themeInitScript = `
(() => {
  try {
    const saved = localStorage.getItem("ak_theme");
    if (saved === "dark" || saved === "light") {
      document.documentElement.dataset.theme = saved;
    } else {
      const prefersDark =
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      document.documentElement.dataset.theme = prefersDark ? "dark" : "light";
    }
  } catch {}
})();
`;

export default function RootLayout({ children }) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${inter.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-surface font-sans text-ink antialiased selection:bg-brand-soft selection:text-brand">
        <Script id="theme-init" strategy="afterInteractive">
          {themeInitScript}
        </Script>
        {children}
      </body>
    </html>
  );
}