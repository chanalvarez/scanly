"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, ScanLine } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyAuthError, validateCredentials } from "@/lib/validation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

/** Only same-site relative paths are allowed after sign-in (stops open redirects). */
function safeNext(value: string | null): string {
  if (value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return value;
  return "/";
}

function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const deactivated = params.get("reason") === "deactivated";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const check = validateCredentials({ email, password }, false);
    if (!check.ok) return setError({ field: check.field, message: check.error });
    if (!navigator.onLine) return setError({ field: "form", message: "You're offline. Connect to the internet to sign in." });
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword({ email: check.values.email, password });
    if (authError) {
      setBusy(false);
      return setError({ field: "form", message: friendlyAuthError(authError) });
    }
    // Full navigation so middleware and the provider pick up the fresh session cookie
    window.location.assign(next);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {deactivated && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
          Your account has been deactivated. Ask an admin of your store to reactivate it.
        </p>
      )}
      <Field label="Email" htmlFor="email" error={error?.field === "email" ? error.message : null}>
        <Input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password" error={error?.field === "password" ? error.message : null}>
        <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error?.field === "form" && (
        <p role="alert" className="text-sm text-red-400">
          {error.message}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Sign in
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href={next === "/" ? "/register" : `/register?next=${encodeURIComponent(next)}`} className="text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col justify-center gap-8 px-6 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
          <ScanLine className="h-7 w-7 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sign in to Scanly</h1>
          <p className="mt-1 text-sm text-muted-foreground">Inventory for your store</p>
        </div>
      </div>
      {isSupabaseConfigured ? (
        <Suspense>
          <LoginForm />
        </Suspense>
      ) : (
        <p className="text-center text-sm text-muted-foreground">
          Supabase isn&apos;t configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.
        </p>
      )}
    </div>
  );
}
