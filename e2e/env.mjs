// Shared by the e2e scripts: local stack URLs and a locally signed anon key (never a real project key).
import crypto from "node:crypto";

export const SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const head = b64({ alg: "HS256", typ: "JWT" });
const body = b64({ role: "anon", iss: "supabase-local", iat: 1700000000, exp: 4102444800 });
export const ANON_KEY = `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
export const SUPABASE_URL = "http://127.0.0.1:55421";
export const APP_URL = "http://localhost:3100";
