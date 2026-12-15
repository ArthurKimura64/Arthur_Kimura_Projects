import Link from "next/link";
import { ArrowUp, BriefcaseBusiness, Code2, Mail } from "lucide-react";
import { getActiveContacts } from "../data/profile";

const CONTACT_ICONS = {
  github: Code2,
  linkedin: BriefcaseBusiness,
  email: Mail,
};

export default function SiteFooter() {
  const contacts = getActiveContacts();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-outline bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-ink-muted sm:flex-row sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-panel-alt font-display text-xs font-bold text-ink">
            ak
          </span>
          <span>© {year} Arthur Kimura</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          {contacts.map((contact) => {
            const Icon = CONTACT_ICONS[contact.id] || Mail;
            return (
              <a
                key={contact.id}
                href={contact.href}
                target={contact.external ? "_blank" : undefined}
                rel={contact.external ? "noreferrer" : undefined}
                aria-label={contact.label}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 transition-colors hover:bg-panel-alt hover:text-ink"
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{contact.label}</span>
              </a>
            );
          })}
          <Link
            href="/ferramentas/"
            className="rounded-full px-2.5 py-1.5 transition-colors hover:bg-panel-alt hover:text-ink"
          >
            Ferramentas
          </Link>
          <a
            href="#inicio"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <span>Topo</span>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
