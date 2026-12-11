import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import { BrandLogo } from "@/components/BrandLogo";
import { BRAND } from "@/lib/brand";

const loginSchema = z.object({
  email: z.string().trim().email("Invalid email").max(255),
  password: z.string().min(6, "At least 6 characters").max(100),
});

const signupSchema = loginSchema.extend({
  displayName: z.string().trim().min(1, "Name required").max(100),
});

const friendlyError = (error: unknown) => {
  const msg = error instanceof Error ? error.message : String(error);
  if (/load failed|failed to fetch|network|timed out|timeout/i.test(msg)) {
    return "Couldn't reach the server. Check your connection and try again in a moment.";
  }
  return msg;
};

// Retries once on transient network failures (e.g. backend waking up)
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/load failed|failed to fetch|network/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 1500));
      return await fn();
    }
    throw e;
  }
}

export default function Auth() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: "", password: "", displayName: "" });
  const [showForgot, setShowForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState("");

  useEffect(() => {
    if (user) navigate("/dashboard", { replace: true });
  }, [user, navigate]);


  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = loginSchema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setBusy(true);
    try {
      const { error } = await withRetry(() => supabase.auth.signInWithPassword({
        email: parsed.data.email, password: parsed.data.password,
      }));
      if (error) { toast.error(friendlyError(error)); return; }
      toast.success("Welcome back");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = signupSchema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setBusy(true);
    try {
      const { error } = await withRetry(() => supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
          data: { display_name: parsed.data.displayName },
        },
      }));
      if (error) {
        if (error.message.includes("registered")) toast.error("Account exists. Please sign in.");
        else toast.error(friendlyError(error));
        return;
      }
      toast.success("Account created — signing you in.");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    const email = z.string().trim().email().safeParse(form.email);
    if (!email.success) { toast.error("Enter your email above first"); return; }
    setBusy(true);
    try {
      const { error } = await withRetry(() => supabase.auth.resend({
        type: "signup",
        email: email.data,
        options: { emailRedirectTo: `${window.location.origin}/` },
      }));
      if (error) {
        if (/already confirmed/i.test(error.message)) { toast.success("This email is already verified — just sign in."); return; }
        toast.error(friendlyError(error));
        return;
      }
      toast.success("Verification email sent — check your inbox");
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = z.string().email().safeParse(resetEmail);
    if (!email.success) { toast.error("Enter a valid email"); return; }
    setBusy(true);
    try {
      const { error } = await withRetry(() => supabase.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${window.location.origin}/reset-password`,
      }));
      if (error) { toast.error(friendlyError(error)); return; }
      toast.success("Reset link sent — check your inbox");
    } catch (err) {
      toast.error(friendlyError(err));
      return;
    } finally {
      setBusy(false);
    }

    setShowForgot(false);
  };


  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-8 animate-fade-in">
        <div className="text-center space-y-3">
          <BrandLogo tone="auto" variant="hero" className="justify-center text-left" />
          <h1 className="sr-only">{BRAND.product}</h1>
        </div>

        <Card className="border-hairline shadow-elegant bg-card/80 backdrop-blur">
          {showForgot ? (
            <form onSubmit={handleForgot}>
              <CardHeader>
                <CardTitle className="font-serif">Reset password</CardTitle>
                <CardDescription>Enter your email and we'll send a reset link.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input id="reset-email" type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} required />
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-2">
                <Button type="submit" disabled={busy} className="w-full">
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send reset link
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowForgot(false)} className="w-full">Back to sign in</Button>
              </CardFooter>
            </form>
          ) : (
            <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
              <CardHeader>
                <TabsList className="grid grid-cols-2 w-full">
                  <TabsTrigger value="login">Sign in</TabsTrigger>
                  <TabsTrigger value="signup">Create account</TabsTrigger>
                </TabsList>
              </CardHeader>

              <TabsContent value="login">
                <form onSubmit={handleLogin}>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="signin-email">Email</Label>
                      <Input id="signin-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required autoComplete="email" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signin-password">Password</Label>
                      <Input id="signin-password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="current-password" />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <button type="button" onClick={() => setShowForgot(true)} className="text-xs text-primary hover:underline">
                        Forgot password?
                      </button>
                      <button type="button" disabled={busy} onClick={handleResendVerification} className="text-xs text-primary hover:underline disabled:opacity-50">
                        Resend verification email
                      </button>
                    </div>
                  </CardContent>
                  <CardFooter>
                    <Button type="submit" disabled={busy} className="w-full">
                      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Sign in
                    </Button>
                  </CardFooter>

                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignup}>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="signup-name">Full name</Label>
                      <Input id="signup-name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-email">Email</Label>
                      <Input id="signup-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required autoComplete="email" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-password">Password</Label>
                      <Input id="signup-password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" />
                      <p className="text-xs text-muted-foreground">Minimum 6 characters. Compromised passwords are blocked.</p>
                    </div>
                  </CardContent>
                  <CardFooter className="flex flex-col gap-2">
                    <Button type="submit" disabled={busy} className="w-full">
                      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create account
                    </Button>
                    <button type="button" disabled={busy} onClick={handleResendVerification} className="text-xs text-primary hover:underline disabled:opacity-50">
                      Didn't get the email? Resend verification
                    </button>
                  </CardFooter>

                </form>
              </TabsContent>
            </Tabs>
          )}
        </Card>

        <p className="text-center text-xs text-muted-foreground">
          By continuing you agree to our terms. Your data is securely encrypted.
        </p>
      </div>
    </div>
  );
}
