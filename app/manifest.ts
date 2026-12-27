import type { MetadataRoute } from "next";

/** Lets people install Twiggy Genie on a phone or computer. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Twiggy Genie", short_name: "Twiggy Genie", description: "Order food by saying what you feel like eating.",
    id: "/", start_url: "/", display: "standalone", background_color: "#ffffff", theme_color: "#2b1338",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
