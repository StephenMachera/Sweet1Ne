/** The Sweet1NE mark glowing inside a ring that fills like a progress dial,
   shown between leaving an email and seeing the menu. */
export function BrandLoader({ duration, label }: { duration: number; label: string }) {
  return (
    <div className="brand-loader" role="status" aria-label={label}>
      <div className="brand-loader-dial">
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle className="brand-loader-track" cx="60" cy="60" r="54" />
          <circle
            className="brand-loader-fill"
            cx="60"
            cy="60"
            r="54"
            pathLength={100}
            style={{ animationDuration: `${duration}ms` }}
          />
        </svg>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/brand/logo.png" alt="" />
      </div>
      <p>{label}</p>
    </div>
  );
}
