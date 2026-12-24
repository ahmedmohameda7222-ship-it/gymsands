begin;

-- Keep the existing per-connection write counter and RPC unchanged.
-- Both lanes use the same private, cascade-deleted row and serialize atomically.
alter table public.mcp_rate_limits
  add column read_request_count integer not null default 0,
  add column read_window_start timestamptz not null default now(),
  add column read_reset_at timestamptz not null default now();

create function public.consume_mcp_read_rate_limit(p_connection_id uuid)
returns table (allowed boolean, request_count integer, reset_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  counter public.mcp_rate_limits;
  v_now timestamptz := clock_timestamp();
begin
  if p_connection_id is null then
    raise exception 'invalid rate limit input';
  end if;

  insert into public.mcp_rate_limits as limits (
    connection_id, read_request_count, read_window_start, read_reset_at, updated_at
  ) values (p_connection_id, 1, v_now, v_now + interval '60 seconds', v_now)
  on conflict (connection_id) do update
  set read_request_count = case
        when limits.read_reset_at <= v_now then 1
        else limits.read_request_count + 1
      end,
      read_window_start = case
        when limits.read_reset_at <= v_now then v_now
        else limits.read_window_start
      end,
      read_reset_at = case
        when limits.read_reset_at <= v_now then v_now + interval '60 seconds'
        else limits.read_reset_at
      end,
      updated_at = v_now
  returning limits.* into counter;

  return query
  select counter.read_request_count <= 120, counter.read_request_count, counter.read_reset_at;
end;
$$;

revoke all on function public.consume_mcp_read_rate_limit(uuid) from public, anon, authenticated;
grant execute on function public.consume_mcp_read_rate_limit(uuid) to service_role;

commit;
