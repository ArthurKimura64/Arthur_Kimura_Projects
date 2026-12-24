import { useState } from 'react';

export default function ProfileAvatar({ src, alt, initials = 'AK' }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-outline bg-brand-soft shadow-xs sm:h-24 sm:w-24">
      {!imgFailed && src ? (
        <img
          src={src}
          alt={alt}
          loading="eager"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="grid h-full w-full place-items-center font-display text-2xl font-bold tracking-tight text-brand sm:text-3xl"
        >
          {initials}
        </div>
      )}
    </div>
  );
}
