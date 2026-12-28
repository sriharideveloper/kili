interface KiliLogoProps {
  size?: number;
  className?: string;
}

/**
 * Minimal black infographic silhouette of a small perched bird (kili).
 */
export function KiliLogo({ size = 24, className = '' }: KiliLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      className={`kili-logo-mark ${className}`}
      aria-hidden="true"
    >
      <path
        d="M27.6 10.6c-1.5-.3-2.6-.7-3.4-1.3-.9-2.7-3.4-4.5-6.2-4.5-3.3 0-6.1 2.4-6.7 5.7-.3 1.8-.9 3.4-2.1 4.8L3.4 20.6c-.5.5-.1 1.4.6 1.3l5.3-.5-2.6 2.8c-.4.5-.1 1.3.6 1.2l4.5-.6c1.5.5 3.1.8 4.8.8 5.2 0 9.4-4.1 9.4-9.3 0-1.1-.2-2.2-.6-3.2l2.5-1.5c.6-.3.4-1-.3-1z"
        fill="currentColor"
      />
      <circle cx="20.6" cy="9.9" r="1.25" fill="var(--bg, #ffffff)" />
      <path
        d="M12.2 25.5v2.4M16.2 25.6v2.3M10.4 27.9h3.4M14.8 27.9h3.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
