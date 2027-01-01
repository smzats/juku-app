'use client';

import { useEffect, useState } from 'react';

export default function ContactAvatar({
  src,
  sizeClass,
}: {
  src?: string;
  sizeClass: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <span className={`${sizeClass} shrink-0 rounded-full bg-slate-300`} />;
  }

  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} shrink-0 rounded-full object-cover`}
    />
  );
}
