import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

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
  variable: "--font-mono",
  display: "swap",
});

export const metadata = {
  title: {
    default: "Arthur Issao Kimura — Portfólio e Ferramentas",
    template: "%s — Arthur Issao Kimura",
  },
  description:
    "Portfólio pessoal de Arthur Issao Kimura, estudante de Ciências da Computação na Universidade Anhembi Morumbi. Projetos, ferramentas web e trajetória acadêmica.",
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
      document.documentElement.dataset.theme = "light";
    }
  } catch {}
})();
`;

export default function RootLayout({ children }) {
  return (
    <html
      lang="pt-BR"
      data-theme="light"
      className={`${inter.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-surface font-sans text-ink antialiased selection:bg-brand-soft selection:text-brand">
        {children}
      </body>
    </html>
  );
}
