import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * Pin the workspace root. Without it Turbopack walks up and finds an
   * unrelated package-lock.json in the parent directory, then warns that it is
   * ignoring it -- and would resolve dependencies from the wrong place if that
   * file ever mattered.
   */
  turbopack: {
    root: import.meta.dirname,
  },
};

export default nextConfig;
