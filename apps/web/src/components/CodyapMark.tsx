import type { SVGProps } from "react";

export function CodyapMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="12 12 40 40" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M44 20H28a12 12 0 0 0 0 24h16" fill="none" stroke="currentColor" strokeWidth="8" />
      <circle cx="44" cy="20" r="8" />
      <rect x="36" y="36" width="16" height="16" rx="3" />
    </svg>
  );
}
