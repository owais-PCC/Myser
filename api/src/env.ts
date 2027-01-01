export type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  /** The website and the web app. Only online; local development has its own server for them. */
  ASSETS?: { fetch(request: Request): Promise<Response> };
  API_ORIGIN: string;
  WEB_ORIGIN: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_CLIENT_SECRET?: string;
};
