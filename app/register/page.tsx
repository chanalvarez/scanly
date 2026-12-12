"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, ScanLine } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  friendlyAuthError,
  friendlyDbError,
  normalizeStoreCode,
  STORE_CODE_PATTERN,
  validateCredentials,
  validateStoreDetails,
} from "@/lib/validation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type Mode = "create_store" | "join";

function safeNext(value: string | null): string {
  if (value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return value;
  return "/";
}

function RegisterForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<Mode>("create_store");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", store_name: "", address: "", contact_number: "", store_code: "" });
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (f: string) => (error?.field === f ? error.message : null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const creds = validateCredentials({ full_name: form.full_name, email: form.email, password: form.password }, true);
    if (!creds.ok) return setError({ field: creds.field, message: creds.error });

    let metadata: Record<string, string>;
    if (mode === "create_store") {
      const store = validateStoreDetails({ store_name: form.store_name, address: form.address, contact_number: form.contact_number });
      if (!store.ok) return setError({ field: store.field, message: store.error });
      metadata = {
        mode,
        full_name: creds.values.full_name,
        store_name: store.values.store_name,
        address: store.values.address ?? "",
        contact_number: store.values.contact_number ?? "",
      };
    } else {
      const code = normalizeStoreCode(form.store_code);
      if (!STORE_CODE_PATTERN.test(code)) return setError({ field: "store_code", message: "Store codes look like SCN-7KQ2. Check the code your admin gave you." });
      metadata = { mode, full_name: creds.values.full_name, store_code: code };
    }
    if (!navigator.onLine) return setError({ field: "form", message: "You're offline. Connect to the internet to create an account." });

    setBusy(true);
    if (mode === "join") {
      // Friendly error before sign-up: the sign-up trigger's own error text is hidden by Supabase Auth.
      const { data: exists, error: codeError } = await supabase.rpc("check_store_code", { p_code: metadata.store_code });
      if (codeError) {
        setBusy(false);
        return setError({ field: "form", message: friendlyDbError(codeError) });
      }
      if (!exists) {
        setBusy(false);
        return setError({ field: "store_code", message: "That store code doesn't exist. Ask your admin for the right one." });
      }
    }

    const { data, error: authError } = await supabase.auth.signUp({
      email: creds.values.email,
      password: form.password,
      options: { data: metadata, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (authError) {
      setBusy(false);
      return setError({ field: "form", message: friendlyAuthError(authError) });
    }
    if (!data.session) {
      // "Confirm email" is on in Supabase: the account exists but needs the link in the inbox.
      setBusy(false);
      return setConfirmEmail(true);
    }
    window.location.assign(next);
  };

  if (confirmEmail) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-center">
        <h2 className="text-lg font-semibold">Check your email</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          We sent a confirmation link to <span className="font-medium text-foreground">{form.email.trim()}</span>. Open it, then sign in.
        </p>
        <Button asChild className="mt-4">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1" role="tablist">
        {(
          [
            ["create_store", "Create a store"],
            ["join", "Join a store"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={cn("rounded-md px-3 py-2 text-sm font-medium transition-colors", mode === m ? "bg-background text-foreground shadow" : "text-muted-foreground")}
          >
            {label}
          </button>
        ))}
      </div>

      <Field label="Full name" htmlFor="full_name" error={err("full_name")}>
        <Input id="full_name" autoComplete="name" value={form.full_name} onChange={set("full_name")} maxLength={100} />
      </Field>
      <Field label="Email" htmlFor="email" error={err("email")}>
        <Input id="email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={err("password")} hint="At least 8 characters.">
        <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
      </Field>

      {mode === "create_store" ? (
        <>
          <Field label="Store name" htmlFor="store_name" error={err("store_name")}>
            <Input id="store_name" value={form.store_name} onChange={set("store_name")} maxLength={100} />
          </Field>
          <Field label="Address (optional)" htmlFor="address" error={err("address")}>
            <Input id="address" autoComplete="street-address" value={form.address} onChange={set("address")} maxLength={255} />
          </Field>
          <Field label="Contact number (optional)" htmlFor="contact_number" error={err("contact_number")}>
            <Input id="contact_number" type="tel" autoComplete="tel" value={form.contact_number} onChange={set("contact_number")} maxLength={20} />
          </Field>
          <p className="text-xs text-muted-foreground">You&apos;ll be the admin of this store. You can invite staff with a store code afterwards.</p>
        </>
      ) : (
        <Field label="Store code" htmlFor="store_code" error={err("store_code")} hint="Ask your store admin. It looks like SCN-7KQ2.">
          <Input id="store_code" autoCapitalize="characters" autoComplete="off" value={form.store_code} onChange={set("store_code")} maxLength={12} placeholder="SCN-XXXX" />
        </Field>
      )}

      {err("form") && (
        <p role="alert" className="text-sm text-red-400">
          {err("form")}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {mode === "create_store" ? "Create store & account" : "Join store"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} className="text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export default function RegisterPage() {
  return (
    <div className="flex min-h-screen flex-col justify-center gap-6 px-6 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
          <ScanLine className="h-7 w-7 text-primary" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
      </div>
      {isSupabaseConfigured ? (
        <Suspense>
          <RegisterForm />
        </Suspense>
      ) : (
        <p className="text-center text-sm text-muted-foreground">Supabase isn&apos;t configured. See the README.</p>
      )}
    </div>
  );
}
