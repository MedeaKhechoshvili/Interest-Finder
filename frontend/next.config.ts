import type { NextConfig } from "next";

let outputDirectory = ".next";
if (process.env.NEXT_DIST_DIR) {
  outputDirectory = process.env.NEXT_DIST_DIR;
}

const nextConfig: NextConfig = {
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  async rewrites() {
    if (process.env.NEXT_OUTPUT !== "standalone") {
      return [];
    }

    // serve catalog artwork through the same port as the app
    const images = ["movies", "books", "music", "attractions"].map((category) => ({
      source: `/catalog-images/${category}/images/:image`,
      destination: `http://catalog-${category}:8000/images/:image`,
    }));
    return [
      ...images,
      {
        source: "/catalog-images/music/release-group/:id/front-250",
        destination: "http://catalog-music:8000/release-group/:id/front-250",
      },
    ];
  },
  // integration checks use a separate build directory from normal development
  distDir: outputDirectory,
  // hide the development badge so it does not cover the form
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
