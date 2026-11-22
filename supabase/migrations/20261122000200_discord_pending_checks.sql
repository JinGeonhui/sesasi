-- Checking is one-way completion. Old selection receipts cannot uncheck a
-- completed plan, even when a previous client still displays that option.
create or replace function public.sesasi_discord_action_apply(p_user uuid, p_session uuid, p_action text, p_index integer) returns text
language plpgsql security definer set search_path = '' as $$
declare s private.sesasi_discord_actions; item jsonb; changed bigint;
begin
  select * into s from private.sesasi_discord_actions where id=p_session and user_id=p_user for update;
  if not found or s.expires_at <= clock_timestamp() then raise exception 'ACTION_EXPIRED'; end if;
  if s.consumed then return 'duplicate'; end if;
  if p_action='cancel' then
    update private.sesasi_discord_actions set consumed=true where id=p_session;
    return 'cancelled';
  end if;
  if p_index is null or p_index < 0 or p_index >= jsonb_array_length(s.items) then raise exception 'INVALID_ACTION'; end if;
  item := s.items->p_index;
  if p_action='select' and s.mode='trash' then
    update private.sesasi_discord_actions set selected=p_index where id=p_session;
    return 'selected';
  end if;
  if p_action='trash' and s.mode='trash' and s.selected=p_index then
    update public.sesasi_records set value=null, revision=revision+1, updated_at=clock_timestamp()
      where user_id=p_user and collection='entries' and key=item->>'key'
        and revision=(item->>'revision')::bigint and value->>'kind'='todo' returning revision into changed;
  elsif p_action='check' and s.mode='check' and (item->>'planned')::boolean and not (item->>'done')::boolean then
    update public.sesasi_records set value=jsonb_set(value,'{done}','true'::jsonb), revision=revision+1, updated_at=clock_timestamp()
      where user_id=p_user and collection='entries' and key=item->>'key'
        and revision=(item->>'revision')::bigint and value->>'kind'='todo' returning revision into changed;
  else raise exception 'INVALID_ACTION';
  end if;
  if changed is null then raise exception 'RECORD_CONFLICT'; end if;
  update private.sesasi_discord_actions set consumed=true where id=p_session;
  return 'applied';
end;
$$;
