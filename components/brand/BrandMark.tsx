import React from "react";

interface BrandMarkProps {
  size?: number;
  className?: string;
  withGlow?: boolean;
  variant?: "dark" | "light" | "editorial";
  accentColor?: "burgundy" | "lime" | "red";
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 28,
  className = "",
  withGlow = false,
}) => {
  const glowColor = "rgba(174, 85, 55, 0.16)";

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      {withGlow && (
        <div
          className="absolute inset-0 rounded-full blur-md opacity-30 pointer-events-none"
          style={{ backgroundColor: glowColor }}
        />
      )}
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10"
        aria-label="KRAFTYN Mark"
      >
        {/* KRAFTYN Geometric Folded K Mark */}
        {/* Warm Taupe Lower Inner & Base Facets */}
        <path
          d="M10.47 21.77 L16.9 28 L27.5 28"
          stroke="#BAA78C"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16.9 15.06 L16.9 28"
          stroke="#BAA78C"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Sage Olive Left & Upper Structure */}
        <path
          d="M4.5 4 L4.5 28"
          stroke="#8D9B82"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M4.5 16 L15.3 4 L27.5 4"
          stroke="#8D9B82"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M4.5 16 L10.47 21.77"
          stroke="#8D9B82"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M4.5 28 L10.47 21.77"
          stroke="#8D9B82"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Terracotta Rust Dynamic Diagonals */}
        <path
          d="M10.47 21.77 L27.5 4"
          stroke="#AE5537"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16.9 15.06 L27.5 28"
          stroke="#AE5537"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
