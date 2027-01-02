'use client';

import React, { useState } from 'react';
import { generateStrongPassword } from '@/lib/password-utils';

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  helperText?: string;
  allowSuggest?: boolean;
}

/**
 * Reusable password input with an inline flex Show/Hide toggle and optional strong password generator.
 */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder = 'Minimum 8 characters',
  error,
  helperText,
  allowSuggest = true,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1.5 w-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[#1f1f1f] font-sans">
          {label}
        </label>
        {allowSuggest && (
          <button
            type="button"
            onClick={() => {
              onChange(generateStrongPassword());
              setVisible(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f0f4f9] hover:bg-[#d3e3fd] border border-[#e2e7ee] hover:border-[#c2d7fa] text-[11px] font-medium text-[#0b57d0] transition-colors"
          >
            <span>Suggest Strong Password</span>
          </button>
        )}
      </div>

      <div
        className={`flex items-center w-full h-11 bg-white border rounded-xl overflow-hidden transition-all focus-within:ring-2 ${
          error
            ? 'border-[#b3261e] focus-within:border-[#b3261e] focus-within:ring-[#b3261e]/15'
            : 'border-[#c4c7c5] focus-within:border-[#0b57d0] focus-within:ring-[#0b57d0]/15'
        }`}
      >
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="new-password"
          className="flex-1 min-w-0 h-full px-3.5 bg-transparent border-0 text-sm text-[#1f1f1f] placeholder-[#747775] focus:outline-none font-sans"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="h-full px-3.5 flex items-center gap-1.5 bg-[#f8fafd] hover:bg-[#f0f4f9] border-l border-[#e2e7ee] text-xs font-medium text-[#444746] hover:text-[#0b57d0] transition-colors flex-shrink-0 cursor-pointer"
        >
          {visible ? (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
              />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
              />
            </svg>
          )}
          <span>{visible ? 'Hide' : 'Show'}</span>
        </button>
      </div>

      {error ? (
        <span className="text-xs text-[#b3261e] font-medium block">{error}</span>
      ) : helperText ? (
        <span className="text-[11px] text-[#444746] block">{helperText}</span>
      ) : null}
    </div>
  );
}

