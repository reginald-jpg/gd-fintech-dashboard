const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker sets NEXT_OUTPUT_STANDALONE=1. Vercel uses the default Next output.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  // This app lives in frontend/ beside the API lockfile. Trace from this directory.
  outputFileTracingRoot: path.join(__dirname)
};

module.exports = nextConfig;
