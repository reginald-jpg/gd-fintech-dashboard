export function apiBaseUrl(): string {
  // Client bundle can only see NEXT_PUBLIC_* envs.
  // Accept either the server origin (http://localhost:8080) or an /api base.
  const publicBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  let base = "";
  if (publicBase) base = publicBase.replace(/\/$/, "");
  else if (typeof window === "undefined" && process.env.VERCEL_URL?.trim()) {
    base = `https://${process.env.VERCEL_URL.replace(/\/$/, "")}`;
  } else {
    base = "http://localhost:8080";
  }
  if (!/\/api$/i.test(base)) base = `${base}/api`;
  return base;
}

