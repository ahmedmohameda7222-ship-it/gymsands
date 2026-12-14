"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Save, ShieldCheck, Utensils } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TagInput } from "@/components/ui/tag-input";
import { FoodPreferencesForm } from "@/components/meals/my-meal-plan/food-preferences-form";
import { useToast } from "@/components/ui/toaster";
import { userSafeError } from "@/lib/error-formatting";
import {
  getFitnessConstraints,
  upsertFitnessConstraints,
  type FitnessConstraintInput
} from "@/services/database/execution-layer";

const emptyConstraints: FitnessConstraintInput = {
  injury_or_limitation_labels: [],
  areas_to_protect: [],
  movement_restrictions: null,
  nutrition_restrictions: null,
  legacy_context_notes: null
};

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  multiline = false,
  disabled = false
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  multiline?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <textarea
          id={id}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="min-h-24 w-full rounded-[14px] border border-input bg-card px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : (
        <Input
          id={id}
          type={type}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
        />
      )}
    </div>
  );
}

function ProfileSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section data-ios-context-section className="rounded-[18px] border border-border/70 bg-card p-4 sm:p-5">
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function FitnessConstraintsCard() {
  const { user } = useAuth();
  return <FitnessConstraintsEditor key={user?.id ?? "signed-out"} userId={user?.id} />;
}

function FitnessConstraintsEditor({ userId }: { userId?: string }) {
  const { toast } = useToast();
  const [form, setForm] = useState<FitnessConstraintInput>(emptyConstraints);
  const [savedForm, setSavedForm] = useState<FitnessConstraintInput>(emptyConstraints);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const requestId = useRef(0);
  const pending = useRef(false);
  const isDirty = JSON.stringify(form) !== JSON.stringify(savedForm);

  useEffect(() => {
    const request = ++requestId.current;
    if (!userId) {
      setLoadError("Sign in again to load fitness constraints.");
      setIsLoading(false);
      return;
    }
    void getFitnessConstraints(userId)
      .then(saved => {
        if (requestId.current !== request) return;
        const value = saved ?? emptyConstraints;
        setForm(value);
        setSavedForm(value);
      })
      .catch(error => {
        if (requestId.current === request) setLoadError(userSafeError(error, "Fitness constraints could not be loaded. Retry before editing or saving."));
      })
      .finally(() => { if (requestId.current === request) setIsLoading(false); });
    return () => { requestId.current += 1; };
  }, [userId, revision]);

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  function retry() {
    setIsLoading(true);
    setLoadError(null);
    setRevision(value => value + 1);
  }

  async function save() {
    if (!userId || isLoading || loadError || !isDirty || pending.current) return;
    const request = requestId.current;
    pending.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const saved = await upsertFitnessConstraints(userId, form);
      if (requestId.current !== request) return;
      setForm(saved);
      setSavedForm(saved);
      setSavedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      toast({
        title: "Fitness constraints saved",
        description: "ChatGPT can use them only when you grant the relevant profile permission."
      });
    } catch (error) {
      if (requestId.current === request) setSaveError(userSafeError(error, "Fitness constraints could not be saved. Your changes have been kept."));
    } finally {
      pending.current = false;
      if (requestId.current === request) setIsSaving(false);
    }
  }

  return (
    <Card data-ios-coaching-fitness>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" /> Fitness constraints
        </CardTitle>
        <p className="text-sm leading-6 text-muted-foreground">
          Save practical context once so ChatGPT can avoid unsuitable movements or food suggestions. Plaivra stores what you enter; it does not diagnose a condition or provide treatment.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">Loading fitness constraints...</p>
        ) : loadError ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">{loadError}</p>
            {userId ? <Button className="min-h-12" onClick={retry}>Retry</Button> : null}
          </div>
        ) : (
          <>
            <fieldset data-ios-context-fields className="min-w-0 space-y-4" disabled={isSaving} aria-label="Fitness constraints fields">
              <ProfileSection
                title="Training constraints"
                description="Use your own words. These fields describe what ChatGPT should respect during fitness planning; they are not a medical assessment."
              >
                <TagInput
                  disabled={isSaving}
                  id="injury-or-limitation-labels"
                  label="Injury or limitation labels"
                  value={form.injury_or_limitation_labels}
                  onChange={(injury_or_limitation_labels) => setForm((current: FitnessConstraintInput) => ({ ...current, injury_or_limitation_labels }))}
                  placeholder="For example: shoulder injury"
                />
                <TagInput
                  disabled={isSaving}
                  id="areas-to-protect"
                  label="Areas to protect"
                  value={form.areas_to_protect}
                  onChange={(areas_to_protect) => setForm((current: FitnessConstraintInput) => ({ ...current, areas_to_protect }))}
                  placeholder="For example: right shoulder"
                />
                <div className="sm:col-span-2">
                  <Field
                    multiline
                    disabled={isSaving}
                    label="Movements or activities to avoid"
                    value={form.movement_restrictions ?? ""}
                    onChange={(value) => setForm((current: FitnessConstraintInput) => ({ ...current, movement_restrictions: value || null }))}
                    placeholder="For example: avoid overhead pressing and painful shoulder ranges"
                  />
                </div>
              </ProfileSection>

              {form.legacy_context_notes || savedForm.legacy_context_notes ? (
                <ProfileSection
                  title="Imported onboarding notes"
                  description="These notes were retained from an earlier setup flow. Review, edit, or clear them when they are no longer useful."
                >
                  <div className="sm:col-span-2">
                    <Field
                      multiline
                      disabled={isSaving}
                      label="Legacy functional context"
                      value={form.legacy_context_notes ?? ""}
                      onChange={(value) => setForm((current: FitnessConstraintInput) => ({ ...current, legacy_context_notes: value || null }))}
                    />
                  </div>
                </ProfileSection>
              ) : null}

              <ProfileSection
                title="Food-planning constraints"
                description="Add only practical constraints ChatGPT should respect when creating meals. Confirmed allergies remain in Food preferences."
              >
                <div className="sm:col-span-2">
                  <Field
                    multiline
                    disabled={isSaving}
                    label="Nutrition constraints"
                    value={form.nutrition_restrictions ?? ""}
                    onChange={(value) => setForm((current: FitnessConstraintInput) => ({ ...current, nutrition_restrictions: value || null }))}
                    placeholder="For example: avoid very large meals before evening training"
                  />
                </div>
              </ProfileSection>
            </fieldset>

            <div className="rounded-[16px] border border-primary/20 bg-primary/5 p-4 text-sm leading-6 text-muted-foreground">
              This context stays in your Plaivra account. Saving it does not automatically share it with ChatGPT; the active Plaivra connection and profile permissions control access.
            </div>

            {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
            <div data-ios-context-actions className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-[14px] border bg-card/95 p-3 shadow-lg sm:bottom-3 sm:flex-row sm:items-center sm:justify-between">
              <p role="status" className={`text-sm font-medium ${isDirty ? "text-warning" : "text-primary"}`}>
                {isDirty
                  ? "You have unsaved fitness-constraint changes."
                  : savedAt
                    ? `Fitness constraints saved at ${savedAt}.`
                    : "Fitness constraints are up to date."}
              </p>
              <Button onClick={save} disabled={isSaving || !isDirty}>
                <Save className="h-4 w-4" /> {isSaving ? "Saving..." : "Save fitness constraints"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}


// The meal-plan and coaching routes edit the same saved food preference profile.
// Keep one validated form and one service contract for both entry points.
export function NutritionPreferenceCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Utensils className="h-5 w-5 text-primary" /> Food preferences
        </CardTitle>
      </CardHeader>
      <CardContent>
        <FoodPreferencesForm />
      </CardContent>
    </Card>
  );
}
