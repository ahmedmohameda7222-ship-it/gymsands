export type UserRole = "member" | "admin";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: UserRole;
  avatar_url: string | null;
  goal?: string | null;
  weight_kg?: number | null;
  target_weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  gender?: string | null;
  activity_level?: string | null;
  training_level?: string | null;
  body_goal?: string | null;
  created_at: string;
  updated_at: string;
};

export type OnboardingAnswers = {
  id?: string;
  user_id: string;
  age?: number | null;
  age_range?: string;
  gender: string;
  height_cm: number | null;
  weight_kg: number | null;
  goal_weight_kg?: number | null;
  goal: string;
  goals?: string[];
  training_cycle?: string | null;
  training_level: string;
  training_place: string;
  training_days_per_week: number;
  workout_duration_minutes: number;
  min_workout_duration_minutes?: number;
  max_workout_duration_minutes?: number;
  desired_duration_weeks?: number;
  onboarding_duration?: number | null;
  barcode_scan_enabled?: boolean;
  available_equipment?: string[];
  nutrition_preferences: string[];
  allergies_limitations?: string | null;
  injuries_limitations?: string | null;
  training_preferences?: string | null;
  food_preferences?: string | null;
  lifestyle_notes?: string | null;
  workout_constraints?: string | null;
  coaching_notes?: string | null;
  setup_stage?: number;
  first_useful_job?: "training_plan" | "nutrition_plan" | "daily_execution";
  completed_at?: string | null;
};

export type FoodItem = {
  id: string;
  food_name: string;
  serving_size: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  category: string | null;
  cuisine: string | null;
  kitchen_id?: string | null;
  subcategory_id?: string | null;
  fiber_g?: number | null;
  sugar_g?: number | null;
  sodium_mg?: number | null;
  tags: string[] | null;
  notes: string | null;
  source_type: string;
  is_global: boolean;
  is_editable_by_user: boolean;
};

export type FoodKitchen = {
  id: string;
  user_id: string | null;
  name: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
};

export type FoodSubcategory = {
  id: string;
  kitchen_id: string;
  name: string;
  created_at: string;
  updated_at: string;
};

export type UserFoodItem = FoodItem & {
  user_id: string;
  is_global: false;
  is_editable_by_user: true;
};

export type FoodLog = {
  id: string;
  user_id: string;
  food_item_id: string | null;
  user_food_item_id: string | null;
  log_date: string;
  meal_type: string;
  food_name: string;
  serving_size: string;
  quantity: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  notes: string | null;
};

export type MealType = "Breakfast" | "Lunch" | "Snack" | "Dinner";

export type MealItem = {
  id: string;
  meal_id: string;
  food_item_id: string | null;
  user_food_item_id: string | null;
  food_name: string;
  serving_size: string;
  quantity: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type CustomMeal = {
  id: string;
  user_id: string;
  meal_name: string;
  meal_category: string | null;
  notes: string | null;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
  items: MealItem[];
  totals: {
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  };
};

export type WaterLog = {
  id: string;
  user_id: string;
  log_date: string;
  amount_ml: number;
  created_at: string;
  updated_at?: string;
};

export type DailyNutritionSummary = {
  date: string;
  planned_calories: number;
  has_targets?: boolean;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  water_ml: number;
  logs: FoodLog[];
};

export type UserExerciseVideo = {
  id: string;
  user_id: string;
  exercise_id: string;
  custom_video_url: string;
  created_at: string;
  updated_at: string;
};

export type MealPlanItemStatus = "planned" | "done" | "skipped";

export type MealPlanItem = {
  id: string;
  user_id: string;
  plan_date: string;
  meal_type: MealType;
  food_item_id: string | null;
  user_food_item_id: string | null;
  food_name: string;
  serving_size: string;
  quantity: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  status: MealPlanItemStatus;
  food_log_id: string | null;
  completed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type Workout = {
  id: string;
  plan_exercise_id?: string | null;
  target_rir?: number | null;
  duration_seconds?: number | null;
  activity_kind?: string | null;
  name: string;
  category: string;
  target_muscle: string;
  equipment: string;
  difficulty: string;
  sets: number | null;
  reps: string | null;
  rest_seconds: number | null;
  instructions: string;
  notes: string | null;
  muscle_category?: string | null;
  equipment_required?: string | null;
  mechanics?: string | null;
  force_type?: string | null;
  experience_level?: string | null;
  secondary_muscles?: string[] | null;
  exercise_url?: string | null;
  video_url?: string | null;
  custom_video_url?: string | null;
  catalog_slug?: string | null;
  catalog_version?: string | null;
  catalog_source?: "external" | "legacy" | "custom" | null;
  catalog_degraded?: boolean;
  short_description?: string | null;
  movement_pattern?: string | null;
  instruction_steps?: Array<{ order: number; text: string }>;
  metric_schema?: {
    slug?: string;
    name?: string;
    fields?: Array<Record<string, unknown>>;
  } | null;
  is_global: boolean;
};

export type ExerciseVideo = {
  id: string;
  exercise_name: string;
  category_type: string | null;
  category: string | null;
  exercise_url: string;
  video_url: string | null;
  instructions: string | null;
  source: string | null;
  muscle_category?: string | null;
  equipment_required?: string | null;
  mechanics?: string | null;
  force_type?: string | null;
  experience_level?: string | null;
  secondary_muscles?: string[] | null;
  is_global: boolean;
};

export type ExerciseMetadata = {
  id: string;
  muscle_category: string;
  exercise_name: string;
  equipment_required: string;
  mechanics: string;
  force_type: string;
  experience_level: string;
  secondary_muscles: string;
  exercise_url: string;
};

export type WorkoutSessionStatus = "started" | "completed" | "skipped" | "cancelled";

export type WorkoutSession = {
  id: string;
  user_id: string;
  workout_id: string | null;
  plan_id?: string | null;
  plan_day_id?: string | null;
  plan_week_id?: string | null;
  plan_session_id?: string | null;
  workout_day_name?: string | null;
  workout_category?: string | null;
  workout_name: string;
  started_at: string;
  completed_at: string | null;
  skipped_at?: string | null;
  duration_minutes: number | null;
  notes: string | null;
  status: WorkoutSessionStatus;
};

export type WorkoutSessionExecutionSessionState = "active" | "paused" | "review";

export type WorkoutSessionExecutionViewState =
  | "set_entry"
  | "rest"
  | "exercise_complete"
  | "session_review";

export type WorkoutSessionExecutionBootstrapSource =
  | "session_start"
  | "legacy_backfill"
  | "client_cache_import";

export type WorkoutSessionExecutionState = {
  workout_session_id: string;
  user_id: string;
  state_version: 1;
  revision: number;
  session_state: WorkoutSessionExecutionSessionState;
  view_state: WorkoutSessionExecutionViewState;
  active_snapshot_item_id: string | null;
  active_item_order: number;
  active_set_number: number;
  session_elapsed_seconds: number;
  session_running_since: string | null;
  rest_started_at: string | null;
  rest_duration_seconds: number | null;
  rest_ends_at: string | null;
  activity_timer_kind: "timed_set" | "block" | null;
  activity_timer_elapsed_seconds: number;
  activity_timer_running_since: string | null;
  activity_timer_duration_seconds: number | null;
  activity_timer_ends_at: string | null;
  controller_device_id: string | null;
  bootstrap_source: WorkoutSessionExecutionBootstrapSource;
  created_at: string;
  updated_at: string;
};

export type WorkoutSessionExecutionStatePatch = Partial<Pick<
  WorkoutSessionExecutionState,
  | "session_state"
  | "view_state"
  | "active_snapshot_item_id"
  | "active_item_order"
  | "active_set_number"
  | "session_elapsed_seconds"
  | "session_running_since"
  | "rest_started_at"
  | "rest_duration_seconds"
  | "rest_ends_at"
  | "activity_timer_kind"
  | "activity_timer_elapsed_seconds"
  | "activity_timer_running_since"
  | "activity_timer_duration_seconds"
  | "activity_timer_ends_at"
  | "controller_device_id"
  | "bootstrap_source"
>>;

export type Weekday = "Sunday" | "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday";

export type ExerciseLog = {
  id: string;
  workout_session_id: string;
  plan_exercise_id: string | null;
  plan_activity_id?: string | null;
  source_workout_id?: string | null;
  exercise_order?: number | null;
  exercise_name: string;
  exercise_category?: string | null;
  planned_sets: number | null;
  planned_reps: string | null;
  planned_rest_seconds: number | null;
  set_number: number;
  reps: number | null;
  weight_kg: number | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
};

export type WorkoutSessionSummary = WorkoutSession & {
  exercise_logs: ExerciseLog[];
};

export type ScheduledWorkoutSessionStatus = "scheduled" | "started" | "completed" | "skipped";

export type UserExerciseLog = {
  id: string;
  user_workout_session_id: string;
  plan_exercise_id: string | null;
  plan_activity_id?: string | null;
  exercise_order: number;
  exercise_name: string;
  planned_sets: string | null;
  planned_reps: string | null;
  weight_kg: number | null;
  reps: number | null;
  notes: string | null;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at?: string;
};

export type UserWorkoutSession = {
  id: string;
  user_id: string;
  user_workout_plan_id: string;
  plan_day_id: string | null;
  plan_week_id?: string | null;
  plan_session_id?: string | null;
  week_index: number;
  day_index: number;
  session_number: number;
  scheduled_date: string;
  day_title: string;
  status: ScheduledWorkoutSessionStatus;
  started_at: string | null;
  completed_at: string | null;
  skipped_at: string | null;
  duration_minutes: number | null;
  notes: string | null;
  logs: UserExerciseLog[];
};

export type UserWorkoutPlanExercise = {
  id: string;
  plan_day_id: string;
  workout_id: string | null;
  source_workout_id: string | null;
  exercise_name: string;
  category: string | null;
  target_muscle: string | null;
  equipment: string | null;
  sets: number | null;
  reps: string | null;
  rest_seconds: number | null;
  instructions?: string | null;
  exercise_url?: string | null;
  video_url?: string | null;
  custom_video_url?: string | null;
  target_rir?: number | null;
  duration_seconds?: number | null;
  activity_kind?: string | null;
  sort_order: number;
  notes: string | null;
};

export type UserWorkoutPlanDay = {
  id: string;
  plan_id: string;
  day_number: number;
  day_name: string;
  weekday: Weekday | null;
  focus?:string|null;
  notes: string | null;
  program_phase_id?: string | null;
  phase_day_number?: number | null;
  session_duration_minutes?: number | null;
  exercises: UserWorkoutPlanExercise[];
};

export type WorkoutPlanDaySession = UserWorkoutPlanDay & {
  plan: Pick<UserWorkoutPlan, "id" | "name" | "user_id" | "is_active" | "is_default"> | null;
};

export type WorkoutProgramPhase = {
  id:string; phase_number:number; name:string; duration_weeks:number; start_week:number; start_date:string;
  min_session_duration_minutes:number|null; max_session_duration_minutes:number|null; target_rir:number|null;
  requires_recovery_approval:boolean; state:"approved"|"awaiting_recovery";
};

export type UserWorkoutPlan = {
  id: string;
  user_id: string;
  name: string;
  is_active: boolean;
  is_default?: boolean;
  source?: "manual" | "chatgpt" | "imported";
  goal?: string | null;
  description?: string | null;
  chatgpt_source?: boolean;
  session_duration_minutes?: number | null;
  archived_at?: string | null;
  program_duration_weeks?: number | null;
  days_per_week?: number | null;
  created_at: string;
  updated_at: string;
  program_start_date?: string | null;
  program_phases?: WorkoutProgramPhase[];
  days: UserWorkoutPlanDay[];
};

export type DailyFitTask = {
  id: string;
  user_id: string;
  task_date: string;
  title: string;
  notes: string | null;
  completed: boolean;
  created_at: string;
  updated_at: string;
};

export type FitnessHabit = {
  id: string;
  user_id: string;
  habit_date: string;
  name: string;
  completed: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type SleepRecoveryLog = {
  id: string;
  user_id: string;
  log_date: string;
  hours_slept: number | null;
  sleep_quality: string | null;
  bedtime?: string | null;
  wake_time?: string | null;
  stress_level?: string | null;
  recovery_level: string | null;
  fatigue_level: string | null;
  soreness_level: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type SupplementLog = {
  id: string;
  user_id: string;
  supplement_date: string;
  name: string;
  dose: string | null;
  time: string | null;
  reminder: string | null;
  taken_today: boolean;
  created_at: string;
  updated_at: string;
};

export type PersonalRecord = {
  id: string;
  user_id: string;
  exercise_name: string;
  record_type: string;
  weight_kg: number | null;
  reps: number | null;
  record_date: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type ProgressEntry = {
  id: string;
  user_id: string;
  entry_date: string;
  body_weight_kg: number | null;
  waist_cm: number | null;
  notes: string | null;
  measurements?: BodyMeasurement | null;
};

export type ProgressPhotoType = "front" | "side" | "back";

export type ProgressPhoto = {
  id: string;
  user_id: string;
  progress_entry_id: string | null;
  photo_type: ProgressPhotoType;
  taken_on: string;
  storage_path: string;
  created_at: string;
  updated_at?: string;
  signed_url?: string | null;
};

export type BodyMeasurement = {
  id: string;
  user_id: string;
  progress_entry_id: string | null;
  measured_at: string;
  waist_cm: number | null;
  hips_cm: number | null;
  chest_cm: number | null;
  bust_cm: number | null;
  underbust_cm: number | null;
  neck_cm: number | null;
  shoulders_cm: number | null;
  left_arm_cm: number | null;
  right_arm_cm: number | null;
  left_thigh_cm: number | null;
  right_thigh_cm: number | null;
  glutes_cm: number | null;
  calves_cm: number | null;
  body_fat_percent?: number | null;
  created_at: string;
  updated_at?: string;
};

export type WelcomeSettings = {
  popup_enabled: boolean;
  show_frequency: "every_login" | "once_per_day";
  default_message: string;
  is_custom_message?: boolean;
};

export type UserAiPermissionSettings = {
  id: string;
  user_id: string;
  access_mode: "full" | "custom";
  scopes: string[];
  created_at: string;
  updated_at: string;
};

export type AiPermissionSection =
  | "workouts"
  | "nutrition"
  | "meal_plans"
  | "hydration"
  | "wellness"
  | "progress"
  | "profile"
  | "settings";


export type AiActionType =
  | "build_meal_plan"
  | "replace_exercise"
  | "adjust_next_workout"
  | "rebalance_week"
  | "review_workout_session"
  | "adjust_for_low_readiness"
  | "explain_progression"
  | "reduce_workout_volume"
  | "reduce_workout_intensity"
  | "recovery_workout"
  | "reduce_next_session"
  | "regenerate_meal"
  | "make_meal_cheaper"
  | "make_meal_faster"
  | "make_meal_higher_protein"
  | "replace_meal_ingredient"
  | "make_meal_dairy_free"
  | "make_meal_gluten_free"
  | "make_meal_cuisine"
  | "build_grocery_list"
  | "review_week";




export type UserNutritionPreferenceProfile = {
  id: string;
  user_id: string;
  weekly_food_budget: number | null;
  budget_currency: string | null;
  max_cooking_time_minutes: number | null;
  meal_prep_days: string[];
  cooking_skill: string | null;
  kitchen_equipment: string[];
  preferred_cuisines: string[];
  disliked_foods: string[];
  allergies: string | null;
  repeat_tolerance: string | null;
  meals_per_day: number | null;
  ingredient_reuse_preference: string | null;
  grocery_style_preference: string | null;
  created_at: string;
  updated_at: string;
};

export type UserProgressionTarget = {
  id: string;
  user_id: string;
  plan_exercise_id: string;
  exercise_name: string;
  next_target_weight_kg: number | null;
  next_target_reps: string | null;
  next_target_sets: number | null;
  progression_note: string | null;
  ai_recommendation: string | null;
  last_reviewed_at: string | null;
  last_reviewed_by: "user" | "chatgpt" | "system" | null;
  created_at: string;
  updated_at: string;
};

export type ExerciseAlternativeReason =
  | "machine_taken"
  | "no_equipment"
  | "pain_or_discomfort"
  | "too_hard"
  | "home_alternative"
  | "same_muscle"
  | "lower_back_friendly"
  | "knee_friendly"
  | "shoulder_friendly"
  | "other";

export type UserExerciseAlternative = {
  id: string;
  user_id: string;
  plan_exercise_id: string;
  original_exercise_name: string;
  alternative_exercise_name: string;
  reason: ExerciseAlternativeReason;
  target_muscle: string | null;
  equipment: string | null;
  pain_friendly_note: string | null;
  created_by: "user" | "chatgpt";
  created_at: string;
  updated_at: string;
};

export type GroceryStoreSection = "Protein" | "Carbs" | "Vegetables" | "Fruits" | "Dairy" | "Pantry" | "Frozen" | "Drinks" | "Other";

export type UserGroceryItem = {
  id: string;
  user_id: string;
  week_start: string;
  source_meal_plan_item_id: string | null;
  item_name: string;
  quantity: number | null;
  unit: string | null;
  store_section: GroceryStoreSection;
  checked: boolean;
  already_have: boolean;
  notes: string | null;
  created_by: "manual" | "meal_plan" | "chatgpt";
  created_at: string;
  updated_at: string;
};

export type DailyCheckinType = "morning" | "evening";

export type UserDailyCheckin = {
  id: string;
  user_id: string;
  checkin_date: string;
  checkin_type: DailyCheckinType;
  sleep_hours: number | null;
  energy_level: string | null;
  soreness_level: string | null;
  stress_level: string | null;
  motivation_level: string | null;
  workout_readiness: string | null;
  today_main_goal: string | null;
  today_blocker: string | null;
  workout_done: boolean | null;
  protein_hit: boolean | null;
  calories_hit: boolean | null;
  water_hit: boolean | null;
  steps_or_movement_done: boolean | null;
  meal_plan_followed: boolean | null;
  main_blocker: string | null;
  tomorrow_note: string | null;
  created_at: string;
  updated_at: string;
};

export type NutritionTargetProfileType = "default_day" | "training_day" | "rest_day" | "high_activity_day";

export type UserNutritionTargetProfile = {
  id: string;
  user_id: string;
  target_type: NutritionTargetProfileType;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  water_ml: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};
