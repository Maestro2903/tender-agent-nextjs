import type { MetadataRoute } from "next";

/** Lets a phone keep Tender desk on its home screen, which iPhones need before they allow alerts. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tender desk", short_name: "Tender desk", description: "Government tenders, read and scored against your products", id: "/", start_url: "/inbox", scope: "/", display: "standalone",
    background_color: "#fafafa", theme_color: "#fafafa",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
  };
}
