'use client';

import React from 'react';
import Link from 'next/link';

interface BackButtonProps {
  label?: string;
  href?: string;
  onClick?: () => void;
  variant?: 'default' | 'tonal' | 'inverse';
  className?: string;
}

/**
 * Consistent Google Material 3 pill back button shared across platform and school portal views.
 */
export function BackButton({
  label = 'Back',
  href,
  onClick,
  variant = 'default',
  className = '',
}: BackButtonProps) {
  const variantClasses =
    variant === 'inverse'
      ? 'bg-white/15 hover:bg-white/25 border-white/25 text-white'
      : variant === 'tonal'
      ? 'bg-[#f0f4f9] hover:bg-[#d3e3fd] border-[#e2e7ee] hover:border-[#c2d7fa] text-[#444746] hover:text-[#0b57d0]'
      : 'bg-white hover:bg-[#d3e3fd] border-[#e2e7ee] hover:border-[#c2d7fa] text-[#444746] hover:text-[#0b57d0]';

  const baseClasses = `group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-all cursor-pointer select-none w-fit ${variantClasses} ${className}`;

  const content = (
    <>
      <svg
        className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5 flex-shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M10 19l-7-7m0 0l7-7m-7 7h18"
        />
      </svg>
      <span>{label}</span>
    </>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className={baseClasses}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" onClick={onClick} className={baseClasses}>
      {content}
    </button>
  );
}

