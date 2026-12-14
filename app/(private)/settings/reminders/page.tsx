"use client";

import { type ComponentType, useRef, useState } from "react";
import {
  Camera,
  Droplets,
  Dumbbell,
  Moon,
  Scale,
  VolumeX
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, type SelectOption } from "@/components/ui/select-field";
import { SettingsPageShell } from "@/components/settings/settings-page-shell";
import { SettingsToggleRow } from "@/components/settings/settings-toggle-row";
import { type UserAppSettings } from "@/services/database/user-settings";
import { useUserSettings } from "@/lib/settings/user-settings-context";
import { useTranslation } from "@/lib/i18n/use-translation";

 type IconComponent = ComponentType<{ className?: string }>;

function ReminderSelectRow({
  icon: Icon,
  label,
  value,
  onChange,
  options,
  disabled,
  widthClass = "w-36"
}: {
  icon: IconComponent;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  widthClass?: string;
}) {
  const { t } = useTranslation();
  return (
    <div data-ios-settings-select-row className="group flex min-h-[56px] items-center justify-between gap-3 rounded-2xl border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/45">
      <span data-ios-settings-select-copy className="flex min-w-0 items-center gap-3">
        <span data-ios-settings-select-icon className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 font-semibold text-foreground">{label}</span>
      </span>
      <div data-ios-settings-select-control className={`${widthClass} shrink-0`}>
        <Select disabled={disabled} aria-label={label} value={value} onChange={onChange} options={options} placeholder={t("common.select")} />
      </div>
    </div>
  );
}

type ReminderSaveStatus = "idle" | "saving" | "saved" | "error" | "load-error";

function SaveStatus({ status, accountBacked }: { status: ReminderSaveStatus; accountBacked: boolean }) {
  const { t } = useTranslation();
  if (status === "idle") return null;
  const failed = status === "error" || status === "load-error";
  const message = status === "load-error" ? t("common.settingsLoadFailed") : status === "error" ? t("common.saveFailed") : status === "saving" ? t("common.savingSettings") : accountBacked ? t("common.savedAccount") : t("common.updatedSession");
  return <p role={failed ? "alert" : "status"} className={`text-center text-sm ${failed ? "text-destructive" : "text-muted-foreground"}`}>{message}</p>;
}

export default function RemindersPage() {
  const { settings, isLoadingSettings, isSavingSettings, saveError, updateSettings } = useUserSettings();
  const { t } = useTranslation();
  const [status, setStatus] = useState<ReminderSaveStatus>("idle");
  const pending = useRef(false);
  const hasLoadIssue = Boolean(saveError && status === "idle");
  const controlsDisabled = isSavingSettings || status === "saving" || hasLoadIssue;

  async function updateSetting<Key extends keyof UserAppSettings>(key: Key, value: UserAppSettings[Key]) {
    if (pending.current || controlsDisabled) return;
    pending.current = true;
    setStatus("saving");
    try {
      await updateSettings({ [key]: value } as Partial<UserAppSettings>);
      setStatus("saved");
    } catch {
      // The settings provider restores the previous authoritative value.
      setStatus("error");
    } finally {
      pending.current = false;
    }
  }

  if (isLoadingSettings) {
    return (
      <SettingsPageShell title={t("settings.reminders")} description={t("settings.remindersDesc")}>
        <p className="text-sm text-muted-foreground">{t("common.loadingSettings")}</p>
      </SettingsPageShell>
    );
  }

  return (
    <SettingsPageShell title={t("settings.reminders")} description={t("settings.remindersDesc")}>
      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.workoutReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableWorkoutReminders")} checked={settings.workoutReminders} onChange={(value) => void updateSetting("workoutReminders", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={Dumbbell} label={t("settings.preferredTime")} value={settings.workoutTime ?? ""} onChange={(value) => void updateSetting("workoutTime", value)} options={[{ value: "morning", label: t("settings.morning") }, { value: "afternoon", label: t("settings.afternoon") }, { value: "evening", label: t("settings.evening") }]} />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.mealReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableMealReminders")} checked={settings.mealReminders} onChange={(value) => void updateSetting("mealReminders", value)} />
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.remindBeforeMeals")} checked={settings.remindBeforeMeals} onChange={(value) => void updateSetting("remindBeforeMeals", value)} />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.hydrationReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableHydrationReminders")} checked={settings.hydrationReminders} onChange={(value) => void updateSetting("hydrationReminders", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={Droplets} label={t("settings.reminderInterval")} value={settings.hydrationInterval ?? ""} onChange={(value) => void updateSetting("hydrationInterval", value)} options={[{ value: "30", label: t("option.everyThirtyMinutes") }, { value: "60", label: t("option.everyOneHour") }, { value: "120", label: t("option.everyTwoHours") }]} widthClass="w-40" />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.sleepReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableBedtimeReminder")} checked={settings.bedtimeReminder} onChange={(value) => void updateSetting("bedtimeReminder", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={Moon} label={t("settings.bedtime")} value={settings.bedtime ?? ""} onChange={(value) => void updateSetting("bedtime", value)} options={[{ value: "21:00", label: t("option.ninePm") }, { value: "22:00", label: t("option.tenPm") }, { value: "23:00", label: t("option.elevenPm") }, { value: "00:00", label: t("option.midnight") }]} widthClass="w-32" />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.supplementReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableSupplementReminders")} checked={settings.supplementReminders} onChange={(value) => void updateSetting("supplementReminders", value)} />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.weighInReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableWeighInReminder")} checked={settings.weighInReminder} onChange={(value) => void updateSetting("weighInReminder", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={Scale} label={t("settings.preferredDay")} value={settings.weighInDay ?? ""} onChange={(value) => void updateSetting("weighInDay", value)} options={[{ value: "daily", label: t("option.daily") }, { value: "weekly", label: t("option.weekly") }]} widthClass="w-32" />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.progressPhotoReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enablePhotoReminder")} checked={settings.photoReminder} onChange={(value) => void updateSetting("photoReminder", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={Camera} label={t("settings.frequency")} value={settings.photoFrequency ?? ""} onChange={(value) => void updateSetting("photoFrequency", value)} options={[{ value: "weekly", label: t("option.weekly") }, { value: "monthly", label: t("option.monthly") }]} widthClass="w-32" />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.habitReminders")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableHabitReminders")} checked={settings.habitReminders} onChange={(value) => void updateSetting("habitReminders", value)} />
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader><CardTitle className="text-base">{t("settings.quietHours")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <SettingsToggleRow disabled={controlsDisabled} label={t("settings.enableQuietHours")} checked={settings.quietHours} onChange={(value) => void updateSetting("quietHours", value)} />
          <ReminderSelectRow disabled={controlsDisabled} icon={VolumeX} label={t("settings.startTime")} value={settings.quietStart ?? ""} onChange={(value) => void updateSetting("quietStart", value)} options={[{ value: "21:00", label: t("option.ninePm") }, { value: "22:00", label: t("option.tenPm") }, { value: "23:00", label: t("option.elevenPm") }]} widthClass="w-32" />
          <ReminderSelectRow disabled={controlsDisabled} icon={VolumeX} label={t("settings.endTime")} value={settings.quietEnd ?? ""} onChange={(value) => void updateSetting("quietEnd", value)} options={[{ value: "06:00", label: t("option.sixAm") }, { value: "07:00", label: t("option.sevenAm") }, { value: "08:00", label: t("option.eightAm") }]} widthClass="w-32" />
        </CardContent>
      </Card>

      <SaveStatus status={hasLoadIssue ? "load-error" : status} accountBacked={Boolean(settings.userId)} />
    </SettingsPageShell>
  );
}
