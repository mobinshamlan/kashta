import type { MetadataRoute } from "next";

// Lets the site be added to a phone home screen and open full-screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "كشتة KASHTA",
    short_name: "كشتة",
    description: "أنسب ليلة ومكان للكشتة والتخييم في أنحاء المملكة",
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0e1424",
    theme_color: "#0e1424",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
