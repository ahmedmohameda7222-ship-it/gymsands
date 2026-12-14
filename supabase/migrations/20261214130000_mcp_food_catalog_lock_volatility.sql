begin;

-- A lock-acquiring function cannot run under STABLE/read-only semantics.
-- Preserve the existing function bodies, SECURITY DEFINER, search_path, ACLs,
-- account-purge advisory lock, and account-access FOR SHARE lock.
alter function private.food_catalog_owner_for_mcp_connection_v1(uuid) volatile;
alter function private.food_catalog_get_current_personal_override_for_owner_v1(uuid, uuid) volatile;
alter function public.food_catalog_get_current_personal_override_v1(uuid) volatile;
alter function public.food_catalog_get_current_personal_override_for_mcp_v1(uuid, uuid) volatile;
alter function public.search_food_catalog_v2_for_mcp_v1(uuid, text, text, text, text, text, integer, text, text, text, jsonb) volatile;

commit;
