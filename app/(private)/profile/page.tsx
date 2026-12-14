"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, ExternalLink, Save, ShieldCheck, UserRound } from "lucide-react";
import { PageHeading } from "@/components/layout/page-heading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toaster";
import { userSafeError } from "@/lib/error-formatting";
import { updateProfile } from "@/services/database/profile";

export default function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const savedName = (profile?.full_name ?? "").trim();
  const [fullName, setFullName] = useState(profile?.full_name ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<{ message: string; invalidName: boolean } | null>(null);
  const pending = useRef(false);
  const activeProfile = useRef(profile?.id);
  const nameInput = useRef<HTMLInputElement>(null);
  const trimmedName = fullName.trim();
  const hasChanges = trimmedName !== savedName;
  const initials = useMemo(() => {
    const source = savedName || profile?.email || "PL";
    return source
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "PL";
  }, [profile?.email, savedName]);

  useEffect(() => {
    setFullName(profile?.full_name ?? "");
    setError(null);
  }, [profile?.id, profile?.full_name]);

  useEffect(() => {
    activeProfile.current = profile?.id;
    return () => { activeProfile.current = undefined; };
  }, [profile?.id]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile?.id || pending.current || !hasChanges) return;
    if (trimmedName.length < 2) {
      setError({ message: "Enter at least two characters for your name.", invalidName: true });
      nameInput.current?.focus();
      return;
    }

    const ownerId = profile.id;
    pending.current = true;
    setIsSaving(true);
    setError(null);
    let saved = false;
    try {
      await updateProfile(ownerId, { fullName: trimmedName });
      saved = true;
      if (activeProfile.current !== ownerId) return;
      await refreshProfile();
      if (activeProfile.current !== ownerId) return;
      toast({ title: "Profile saved", description: "Your profile is up to date." });
    } catch (failure) {
      if (activeProfile.current === ownerId) setError({ message: saved ? "Your name was saved, but the profile could not be refreshed. Reload the page to verify it." : userSafeError(failure, "Profile update failed. Please try again. Your typed name has been kept."), invalidName: false });
    } finally {
      pending.current = false;
      setIsSaving(false);
    }
  }

  return (
    <>
      <PageHeading title="Profile" description="Your account identity and safety notes for a real fitness-tracking web app." />

      <Card data-ios-profile-card variant="glassStrong" className="mb-5 overflow-hidden border-primary/20">
        <CardContent data-ios-profile-content className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div data-ios-profile-identity className="flex items-center gap-4">
            <div data-ios-profile-avatar className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[var(--radius-lg)] bg-primary text-xl font-semibold text-primary-foreground shadow-soft">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Plaivra member</p>
              <h2 data-ios-profile-name className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl"><bdi>{savedName || "Complete your profile"}</bdi></h2>
              <p data-ios-profile-email className="mt-1 truncate text-sm text-muted-foreground"><bdi>{profile?.email ?? "Email loading..."}</bdi></p>
            </div>
          </div>
          <Button data-ios-profile-fitness-link asChild variant="secondary">
            <Link href="/onboarding?edit=true&returnTo=%2Fprofile">
              Edit fitness profile
              <ExternalLink className="h-4 w-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_0.9fr]">
        <Card className="border-border/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="h-5 w-5 text-primary" />
              Account details
            </CardTitle>
            <CardDescription>Your name is shown across the app. Email comes from your signed-in account.</CardDescription>
          </CardHeader>
          <CardContent>
            <form data-ios-profile-editor className="space-y-4" onSubmit={saveProfile} aria-busy={isSaving}>
              <div className="space-y-2">
                <Label htmlFor="profile-email">Email</Label>
                <Input id="profile-email" type="email" autoComplete="email" value={profile?.email ?? ""} disabled placeholder="Email" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="profile-name">Full name</Label>
                <Input ref={nameInput} id="profile-name" autoComplete="name" value={fullName} disabled={!profile?.id || isSaving} onChange={(event) => { setFullName(event.target.value); setError(null); }} placeholder="Your name, e.g. Ahmed" aria-invalid={Boolean(error?.invalidName)} aria-describedby={error ? "profile-save-error" : undefined} />
                {error ? <p id="profile-save-error" role="alert" className="text-sm text-destructive">{error.message}</p> : null}
              </div>
              <div data-ios-profile-editor-actions className="flex flex-col gap-2 sm:flex-row">
                <Button type="submit" disabled={!profile?.id || isSaving || !hasChanges} className="min-h-12">
                  <Save className="h-4 w-4" />
                  {isSaving ? "Saving..." : "Save profile"}
                </Button>
                <Button asChild variant="outline" className="min-h-12">
                  <Link href="/settings">Open settings</Link>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="border-success/30 bg-success/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-success" /> Safety and data notes</CardTitle>
            <CardDescription>Clear rules for a responsible pre-launch fitness app.</CardDescription>
          </CardHeader>
          <CardContent data-ios-profile-safety-notes className="space-y-3 text-sm text-foreground">
            {[
              "This app is for general fitness tracking only.",
              "It is not medical advice. Speak with a doctor if you have medical conditions.",
              "Do not train through serious pain.",
              "Nutrition values are approximate and may vary by preparation and portion size.",
              "ChatGPT can create structured plans through authorized Plaivra tools; direct Plaivra controls remain available for editing and correction."
            ].map((item) => (
              <div key={item} className="flex items-start gap-3 rounded-xl border border-success/20 bg-card/70 p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>{item}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Mobile bottom spacer for nav */}
      <div className="h-24 lg:hidden" />
    </>
  );
}
