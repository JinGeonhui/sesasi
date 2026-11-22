-- Short-lived, owner-scoped UI snapshots. Buttons never carry record IDs or
-- trusted revisions; all mutations use the server's original selection.
create table private.sesasi_discord_actions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('check','trash')),
  day text not null,
  items jsonb not null,
  selected integer,
  consumed boolean not null default false,
  expires_at timestamptz not null default clock_timestamp() + interval '15 minutes'
);
alter table private.sesasi_discord_actions enable row level security;
revoke all on private.sesasi_discord_actions from public, anon, authenticated;

create function public.sesasi_discord_action_records(p_user uuid, p_day text) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(jsonb_build_object('key',key,'revision',revision,'value',value))
      from public.sesasi_records where user_id=p_user and collection='entries' and value->>'kind'='todo' and value->>'date'=p_day), '[]'::jsonb),
    'categories', coalesce((select jsonb_object_agg(key,value) from public.sesasi_records where user_id=p_user and collection='categories'), '{}'::jsonb)
  );
$$;
create function public.sesasi_discord_action_create(p_user uuid, p_session uuid, p_mode text, p_day text, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.sesasi_discord_actions where expires_at < clock_timestamp();
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then raise exception 'INVALID_ACTION'; end if;
  insert into private.sesasi_discord_actions(id,user_id,mode,day,items) values(p_session,p_user,p_mode,p_day,p_items);
end;
$$;
create function public.sesasi_discord_action_read(p_user uuid, p_session uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('id',id,'mode',mode,'day',day,'items',items) from private.sesasi_discord_actions
    where id=p_session and user_id=p_user and not consumed and expires_at > clock_timestamp();
$$;
create function public.sesasi_discord_action_apply(p_user uuid, p_session uuid, p_action text, p_index integer) returns text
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
  elsif p_action='check' and s.mode='check' and (item->>'planned')::boolean then
    update public.sesasi_records set value=jsonb_set(value,'{done}',to_jsonb(not (item->>'done')::boolean)), revision=revision+1, updated_at=clock_timestamp()
      where user_id=p_user and collection='entries' and key=item->>'key'
        and revision=(item->>'revision')::bigint and value->>'kind'='todo' returning revision into changed;
  else raise exception 'INVALID_ACTION';
  end if;
  if changed is null then raise exception 'RECORD_CONFLICT'; end if;
  update private.sesasi_discord_actions set consumed=true where id=p_session;
  return 'applied';
end;
$$;
revoke all on function public.sesasi_discord_action_records(uuid,text), public.sesasi_discord_action_create(uuid,uuid,text,text,jsonb), public.sesasi_discord_action_read(uuid,uuid), public.sesasi_discord_action_apply(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.sesasi_discord_action_records(uuid,text), public.sesasi_discord_action_create(uuid,uuid,text,text,jsonb), public.sesasi_discord_action_read(uuid,uuid), public.sesasi_discord_action_apply(uuid,uuid,text,integer) to service_role;
