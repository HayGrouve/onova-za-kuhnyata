import { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Онова за кухнята",
    short_name: "Кухнята",
    description:
      "Рецептите ти, планът за седмицата и списъкът за пазаруване на едно място.",
    lang: "bg",
    start_url: "/",
    display: "standalone",
    // Also the splash screen color on Android; matches the icon backdrop.
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    // "Споделяне" on Android: a link or text from another app opens in import.
    // Most apps put the link inside `text`, not `url`.
    share_target: {
      action: "/import",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    },
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
