import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

export default function CopyEmailButton({
  email,
  className = '',
  compact = false,
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(email);
      } else {
        const input = document.createElement('input');
        input.value = email;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'E-mail copiado' : `Copiar e-mail ${email}`}
      title={copied ? 'E-mail copiado!' : `Copiar ${email}`}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        compact
          ? 'px-2.5 py-1.5 text-sm text-ink-muted hover:bg-panel-alt hover:text-ink'
          : 'border border-outline bg-panel/70 px-3.5 py-1.5 text-xs font-medium text-ink-muted hover:border-outline-strong hover:bg-panel hover:text-ink'
      } ${className}`}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? 'Copiado!' : 'Copiar e-mail'}</span>
    </button>
  );
}
