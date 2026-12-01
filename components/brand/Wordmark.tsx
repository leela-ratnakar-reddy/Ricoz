import React from "react";
import Link from "next/link";
import { BrandMark } from "./BrandMark";

interface WordmarkProps {
  markSize?: number;
  textSize?: string;
  className?: string;
  withLink?: boolean;
  variant?: "dark" | "light" | "editorial";
}

export const Wordmark: React.FC<WordmarkProps> = ({
  markSize = 24,
  textSize = "text-lg md:text-xl",
  className = "",
  withLink = true,
  variant = "editorial",
}) => {
  const heightPx = Math.max(markSize + 4, 28);

  const content =
    variant === "dark" ? (
      <div className={`inline-flex items-center gap-2.5 group select-none ${className}`}>
        <BrandMark
          size={markSize}
          variant={variant}
          withGlow
          className="transition-transform duration-300 group-hover:scale-105"
        />
        <span className={`font-serif font-black tracking-tight text-white flex items-center ${textSize}`}>
          KRAFTYN
        </span>
      </div>
    ) : (
      <div className={`inline-flex items-center group select-none ${className}`}>
        <img
          src="/images/kraftyn-logo.png"
          alt="KRAFTYN"
          style={{ height: `${heightPx}px`, width: "auto" }}
          className="object-contain transition-transform duration-300 group-hover:scale-[1.02]"
        />
      </div>
    );

  if (withLink) {
    return (
      <Link href="/" className="inline-flex items-center">
        {content}
      </Link>
    );
  }

  return content;
};
