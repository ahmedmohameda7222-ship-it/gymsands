-- OAuth refresh pairs retain opaque, keyed digests only. Existing access-only
-- credentials remain valid until expiry; no previously issued token is extended.
alter table public.mcp_oauth_access_tokens
  add column refresh_token_hash text unique,
  add column refresh_expires_at timestamptz,
  add column refresh_used_at timestamptz,
  add constraint mcp_oauth_refresh_pair check (
    (refresh_token_hash is null and refresh_expires_at is null and refresh_used_at is null)
    or (refresh_token_hash is not null and refresh_token_hash ~ '^[0-9a-f]{64}$' and refresh_expires_at is not null)
  );

-- Lock the owning connection before the grant, so disconnect and refresh serialize.
-- An authenticated replay of an already-used token invalidates that connection.
create function public.rotate_mcp_oauth_refresh_token(
  p_refresh_hash text, p_client_id text, p_resource text, p_issuer text,
  p_scope text[], p_new_access_hash text, p_new_refresh_hash text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  old_token public.mcp_oauth_access_tokens%rowtype;
  connection_row public.chatgpt_connections%rowtype;
begin
  select * into old_token from public.mcp_oauth_access_tokens
    where refresh_token_hash = p_refresh_hash and client_id = p_client_id
      and resource = p_resource and issuer = p_issuer;
  if not found then return jsonb_build_object('status','invalid'); end if;
  select * into connection_row from public.chatgpt_connections
    where id = old_token.connection_id and user_id = old_token.user_id
      and oauth_client_id = p_client_id for update;
  if not found or connection_row.is_active is distinct from true or connection_row.revoked_at is not null then
    return jsonb_build_object('status','invalid');
  end if;
  select * into old_token from public.mcp_oauth_access_tokens
    where refresh_token_hash = p_refresh_hash and client_id = p_client_id
      and resource = p_resource and issuer = p_issuer for update;
  if not found or old_token.refresh_expires_at is null or old_token.refresh_expires_at <= now() then
    return jsonb_build_object('status','invalid');
  end if;
  if old_token.refresh_used_at is not null then
    update public.chatgpt_connections set is_active = false, revoked_at = now() where id = connection_row.id;
    update public.mcp_oauth_access_tokens set revoked_at = coalesce(revoked_at,now()) where connection_id = connection_row.id;
    return jsonb_build_object('status','invalid');
  end if;
  if old_token.revoked_at is not null or coalesce(cardinality(p_scope),0) = 0
    or not (p_scope <@ old_token.scope) or not (p_scope <@ connection_row.scopes)
    or p_new_access_hash is null or p_new_access_hash !~ '^[0-9a-f]{64}$'
    or p_new_refresh_hash is null or p_new_refresh_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status','invalid');
  end if;
  update public.mcp_oauth_access_tokens set refresh_used_at = now(), revoked_at = now() where id = old_token.id;
  insert into public.mcp_oauth_access_tokens(token_hash, refresh_token_hash, refresh_expires_at, connection_id, user_id, client_id, resource, issuer, scope, not_before, expires_at)
    values(p_new_access_hash,p_new_refresh_hash,now()+interval '90 days',old_token.connection_id,old_token.user_id,p_client_id,p_resource,p_issuer,p_scope,now(),now()+interval '7 days');
  return jsonb_build_object('status','rotated');
end;
$$;
revoke all on function public.rotate_mcp_oauth_refresh_token(text,text,text,text,text[],text,text) from public, anon, authenticated;
grant execute on function public.rotate_mcp_oauth_refresh_token(text,text,text,text,text[],text,text) to service_role;

create function public.revoke_mcp_oauth_refresh_token(p_refresh_hash text,p_client_id text)
returns void language plpgsql set search_path = '' as $$
declare grant_row public.mcp_oauth_access_tokens%rowtype;
begin
  select * into grant_row from public.mcp_oauth_access_tokens where refresh_token_hash=p_refresh_hash and client_id=p_client_id;
  if not found then return; end if;
  perform 1 from public.chatgpt_connections where id=grant_row.connection_id and user_id=grant_row.user_id and oauth_client_id=p_client_id for update;
  if not found then return; end if;
  update public.chatgpt_connections set is_active=false,revoked_at=coalesce(revoked_at,now()) where id=grant_row.connection_id;
  update public.mcp_oauth_access_tokens set revoked_at=coalesce(revoked_at,now()) where connection_id=grant_row.connection_id;
end;
$$;
revoke all on function public.revoke_mcp_oauth_refresh_token(text,text) from public, anon, authenticated;
grant execute on function public.revoke_mcp_oauth_refresh_token(text,text) to service_role;

-- Preserve refresh pairs and replay evidence until grant expiry. Keep the existing
-- owner-approved cleanup policy, dry-run default and batch size unchanged.
create or replace function public.cleanup_expired_mcp_oauth_artifacts_v2(
  p_batch_size integer,
  p_code_hours integer,
  p_access_token_days integer,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  safe_batch integer := greatest(1, least(coalesce(p_batch_size, 1000), 5000));
  code_count integer := 0;
  token_count integer := 0;
  assertion_count integer := 0;
begin
  if p_code_hours < 1 or p_access_token_days < 1 then
    raise exception 'OAuth retention periods must be positive owner-approved values';
  end if;
  select count(*) into code_count from (
    select 1 from public.mcp_oauth_authorization_codes
    where expires_at < now() - make_interval(hours => p_code_hours)
       or used_at < now() - make_interval(hours => p_code_hours)
    limit safe_batch
  ) candidates;
  select count(*) into token_count from (
    select 1 from public.mcp_oauth_access_tokens
    where (expires_at < now() - make_interval(days => p_access_token_days)
       or revoked_at < now() - make_interval(days => p_access_token_days))
      and (refresh_expires_at is null or refresh_expires_at < now() - make_interval(days => p_access_token_days)
        or exists (select 1 from public.chatgpt_connections c where c.id = mcp_oauth_access_tokens.connection_id and not c.is_active))
    limit safe_batch
  ) candidates;
  select count(*) into assertion_count from (
    select 1 from public.mcp_oauth_client_assertions
    where expires_at < now() - make_interval(hours => p_code_hours)
    limit safe_batch
  ) candidates;
  if not p_dry_run then
    delete from public.mcp_oauth_authorization_codes where id in (
      select id from public.mcp_oauth_authorization_codes
      where expires_at < now() - make_interval(hours => p_code_hours)
         or used_at < now() - make_interval(hours => p_code_hours)
      order by expires_at limit safe_batch
    );
    delete from public.mcp_oauth_access_tokens where id in (
      select id from public.mcp_oauth_access_tokens
      where (expires_at < now() - make_interval(days => p_access_token_days)
         or revoked_at < now() - make_interval(days => p_access_token_days))
        and (refresh_expires_at is null or refresh_expires_at < now() - make_interval(days => p_access_token_days)
          or exists (select 1 from public.chatgpt_connections c where c.id = mcp_oauth_access_tokens.connection_id and not c.is_active))
      order by expires_at limit safe_batch
    );
    delete from public.mcp_oauth_client_assertions where id in (
      select id from public.mcp_oauth_client_assertions
      where expires_at < now() - make_interval(hours => p_code_hours)
      order by expires_at limit safe_batch
    );
  end if;
  return jsonb_build_object(
    'dry_run', p_dry_run,
    'authorization_codes', code_count,
    'access_tokens', token_count,
    'client_assertions', assertion_count
  );
end;
$$;

revoke all on function public.cleanup_expired_mcp_oauth_artifacts_v2(integer, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.cleanup_expired_mcp_oauth_artifacts_v2(integer, integer, integer, boolean)
  to service_role;
revoke execute on function public.cleanup_expired_mcp_oauth_artifacts(integer) from service_role;
