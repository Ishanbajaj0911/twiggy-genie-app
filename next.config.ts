import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  turbopack: { root: import.meta.dirname },
};
export default config;
