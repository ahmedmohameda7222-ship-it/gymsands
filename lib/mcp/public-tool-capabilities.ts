// Schema-free catalog metadata shared by the client prompt runtime and MCP server.
// Server authorization, input/output validation and execution stay in the MCP server.
export const MCP_PUBLIC_TOOL_RISK = {
  get_plaivra_status: "read",
  get_training_planning_context: "read",
  get_nutrition_planning_context: "read",
  get_daily_execution_context: "read",
  get_progress_context: "read",
  get_workout_adjustment_context: "read",
  search_foods: "read",
  add_food_log: "low",
  get_food_logs_by_date: "read",
  update_food_log: "medium",
  delete_food_log: "high",
  create_custom_food: "medium",
  create_custom_meal: "medium",
  create_day_meal_plan: "medium",
  create_week_meal_plan: "medium",
  get_meal_plan_for_date: "read",
  get_meal_plan_for_week: "read",
  update_meal_plan_item: "medium",
  delete_meal_plan_item: "high",
  mark_meal_plan_item_done: "low",
  generate_shopping_list: "read",
  add_water_log: "low",
  get_water_summary: "read",
  create_custom_workout_plan: "medium",
  get_workout_plan_by_id: "read",
  activate_workout_plan: "medium",
  delete_workout_plan: "high",
  start_workout: "low",
  log_exercise_sets: "low",
  complete_workout: "low",
  skip_workout: "low",
  add_weight_entry: "low",
  add_body_measurement: "low",
  add_sleep_recovery_log: "low",
} as const;

export type PublicMcpToolName = keyof typeof MCP_PUBLIC_TOOL_RISK;

export const MCP_PUBLIC_TOOL_NAMES: readonly PublicMcpToolName[] = Object.freeze(
  Object.keys(MCP_PUBLIC_TOOL_RISK) as PublicMcpToolName[],
);
export const MCP_PUBLIC_WRITE_TOOL_NAMES: readonly PublicMcpToolName[] = Object.freeze(
  MCP_PUBLIC_TOOL_NAMES.filter((name) => MCP_PUBLIC_TOOL_RISK[name] !== "read"),
);
