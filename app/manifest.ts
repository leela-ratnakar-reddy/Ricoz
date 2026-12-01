import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KRAFTYN — Curated Creative Direction & Design Mandates",
    short_name: "KRAFTYN",
    description:
      "KRAFTYN connects visionary enterprises with premier Creative Directors, Brand Architects, and Specialized Design Teams for high-impact rebrands and product mandates.",
    start_url: "/",
    display: "standalone",
    background_color: "#FBF6F0",
    theme_color: "#FBF6F0",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/images/kraftyn-mark.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
