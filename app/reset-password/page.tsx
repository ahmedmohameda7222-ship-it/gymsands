"use client";

import Link from "next/link";
import { FormEvent, useRef, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, XCircle } from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InlineFeedback } from "@/components/motion";
import { supabase } from "@/lib/supabase/client";
import { getPublicCopy } from "@/lib/i18n/public-copy";
import { useTranslation } from "@/lib/i18n/use-translation";

export default function ResetPasswordPage() {
  const { language } = useTranslation();
  const copy = getPublicCopy(language);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const pending = useRef(false);
  const [complete, setComplete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "info" | "error"; message: string } | null>(null);
  const passwordRequirements = {
    minLength: password.length >= 8,
    uppercase: /\p{Lu}/u.test(password),
    lowercase: /\p{Ll}/u.test(password),
    special: /[^\p{L}\p{N}\s]/u.test(password)
  };
  const passwordIsValid = Object.values(passwordRequirements).every(Boolean);
  const valid = passwordIsValid && password === confirmPassword;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!supabase) {
      setFeedback({ type: "error", message: copy.passwordUpdateUnavailable });
      return;
    }
    if (!valid) {
      setFeedback({ type: "error", message: passwordIsValid ? copy.passwordsMustMatch : copy.resetDescription });
      return;
    }

    pending.current = true;
    setIsSaving(true);
    setFeedback(null);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setComplete(true);
      setFeedback({ type: "info", message: copy.passwordUpdated });
    } catch (error) {
      setFeedback({ type: "error", message: error instanceof Error ? error.message : copy.passwordUpdateRetry });
    } finally {
      pending.current = false;
      setIsSaving(false);
    }
  }

  return (
    <main id="main-content" data-ios-auth-flow="password-reset" data-ios-auth-state="ready" className="premium-page-bg flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md">
        <Brand className="mb-6" />
        <Card variant="glassStrong">
          <CardHeader>
            <h1 data-ios-auth-heading className="text-xl font-bold">{copy.resetTitle}</h1>
            <CardDescription>{copy.resetDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            {complete ? (
              <div className="space-y-4 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
                <InlineFeedback message={feedback?.message ?? copy.passwordUpdated} />
                <Button asChild className="min-h-12 w-full"><Link href="/login">{copy.backToLogin}</Link></Button>
              </div>
            ) : (
              <form className="space-y-4" onSubmit={save}>
                <div className="space-y-2">
                  <Label htmlFor="new-password">{copy.newPassword}</Label>
                  <div className="relative">
                    <Input
                      id="new-password"
                      type={showPassword ? "text" : "password"}
                      className="h-12 pe-12"
                      autoComplete="new-password"
                      disabled={isSaving}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                    <Button
                      type="button"
                      disabled={isSaving}
                      variant="ghost"
                      size="icon"
                      className="absolute end-0 top-0 h-12 w-12"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                  <div className="grid gap-1.5 pt-1" aria-live="polite">
                    <PasswordRequirement met={passwordRequirements.minLength} label={copy.minEight} />
                    <PasswordRequirement met={passwordRequirements.uppercase} label={copy.uppercase} />
                    <PasswordRequirement met={passwordRequirements.lowercase} label={copy.lowercase} />
                    <PasswordRequirement met={passwordRequirements.special} label={copy.special} />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirm-new-password">{copy.confirmPassword}</Label>
                  <div className="relative">
                    <Input
                      id="confirm-new-password"
                      type={showConfirmPassword ? "text" : "password"}
                      className="h-12 pe-12"
                      autoComplete="new-password"
                      disabled={isSaving}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                    />
                    <Button
                      type="button"
                      disabled={isSaving}
                      variant="ghost"
                      size="icon"
                      className="absolute end-0 top-0 h-12 w-12"
                      onClick={() => setShowConfirmPassword((value) => !value)}
                      aria-label={showConfirmPassword ? copy.hideConfirmPassword : copy.showConfirmPassword}
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>

                <InlineFeedback message={feedback?.message} variant={feedback?.type === "error" ? "error" : "info"} onClose={() => setFeedback(null)} />
                <Button type="submit" className="min-h-12 w-full" disabled={!valid || isSaving}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {copy.updatePassword}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

function PasswordRequirement({ met, label }: { met: boolean; label: string }) {
  const Icon = met ? CheckCircle2 : XCircle;
  return (
    <p className={`flex items-center gap-2 text-xs font-medium ${met ? "text-success" : "text-destructive"}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </p>
  );
}
