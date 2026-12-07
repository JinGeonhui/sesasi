-- Notes share the existing account records for monthly history, but have their
-- own server-only connector state, leases, and private interaction sessions.
create table private.sesasi_work_notes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{"links":{},"groups":[],"assets":{}}',
  lease uuid, lease_until timestamptz
);
create table private.sesasi_work_note_sessions (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  channel_id text not null, state jsonb not null,
  expires_at timestamptz not null default clock_timestamp() + interval '30 minutes'
);
alter table private.sesasi_work_notes enable row level security;
alter table private.sesasi_work_note_sessions enable row level security;
revoke all on private.sesasi_work_notes, private.sesasi_work_note_sessions from public, anon, authenticated;

create function public.sesasi_work_notes_read(p_user uuid) returns jsonb
language sql security definer set search_path = '' as $$
 select jsonb_build_object('state',coalesce((select state from private.sesasi_work_notes where user_id=p_user),'{"links":{},"groups":[],"assets":{}}'::jsonb),
 'records',coalesce((select jsonb_agg(jsonb_build_object('key',key,'value',value,'revision',revision)) from public.sesasi_records
 where user_id=p_user and collection='entries' and (value->>'kind'='note' or (value is null and key in (select jsonb_object_keys(state->'links') from private.sesasi_work_notes where user_id=p_user)))),'[]'::jsonb));
$$;
create function public.sesasi_work_notes_lock(p_user uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
 insert into private.sesasi_work_notes(user_id) values(p_user) on conflict do nothing;
 update private.sesasi_work_notes set lease=p_token,lease_until=clock_timestamp()+interval '150 seconds'
 where user_id=p_user and (lease is null or lease_until<clock_timestamp());
 if not found then raise exception 'NOTE_BUSY'; end if;
 return public.sesasi_work_notes_read(p_user);
end; $$;
create function public.sesasi_work_notes_commit(p_user uuid,p_token uuid,p_state jsonb,p_changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare item jsonb; current_row public.sesasi_records; expected bigint;
begin
 perform 1 from private.sesasi_work_notes where user_id=p_user and lease=p_token and lease_until>clock_timestamp() for update;
 if not found then raise exception 'NOTE_BUSY'; end if;
 for item in select * from jsonb_array_elements(p_changes) loop
   expected := (item->>'revision')::bigint;
   select * into current_row from public.sesasi_records where user_id=p_user and collection='entries' and key=item->>'key' for update;
   if expected is null or expected<0 or coalesce(current_row.revision,0)<>expected or (current_row.value is not null and current_row.value->>'kind' is distinct from 'note') then raise exception 'NOTE_CONFLICT'; end if;
   if item->'value' is null or (item->'value'<>'null'::jsonb and (item->'value'->>'kind' is distinct from 'note' or item->'value'->>'id' is distinct from item->>'key')) then raise exception 'NOTE_CONFLICT'; end if;
   insert into public.sesasi_records(user_id,collection,key,value,revision) values(p_user,'entries',item->>'key',nullif(item->'value','null'::jsonb),expected+1)
   on conflict(user_id,collection,key) do update set value=excluded.value,revision=excluded.revision,updated_at=clock_timestamp();
 end loop;
 update private.sesasi_work_notes set state=p_state,lease_until=clock_timestamp()+interval '150 seconds' where user_id=p_user and lease=p_token;
end; $$;
create function public.sesasi_work_notes_unlock(p_user uuid,p_token uuid) returns void
language sql security definer set search_path = '' as $$
 update private.sesasi_work_notes set lease=null,lease_until=null where user_id=p_user and lease=p_token;
$$;
create function public.sesasi_work_note_session(p_user uuid,p_id uuid,p_channel text,p_state jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb; expected bigint;
begin
 delete from private.sesasi_work_note_sessions where expires_at<clock_timestamp();
 if p_state is not null then
   expected:=coalesce((p_state->>'_revision')::bigint,0);
   if expected=0 then
     insert into private.sesasi_work_note_sessions(id,user_id,channel_id,state) values(p_id,p_user,p_channel,p_state||jsonb_build_object('_revision',1)) on conflict do nothing;
   else
     update private.sesasi_work_note_sessions set state=p_state||jsonb_build_object('_revision',expected+1)
     where id=p_id and user_id=p_user and channel_id=p_channel and (state->>'_revision')::bigint=expected;
   end if;
   if not found then raise exception 'NOTE_CONFLICT'; end if;
 end if;
 select state into result from private.sesasi_work_note_sessions where id=p_id and user_id=p_user and channel_id=p_channel and expires_at>clock_timestamp();
 return result;
end; $$;
revoke all on function public.sesasi_work_notes_read(uuid),public.sesasi_work_notes_lock(uuid,uuid),public.sesasi_work_notes_commit(uuid,uuid,jsonb,jsonb),public.sesasi_work_notes_unlock(uuid,uuid),public.sesasi_work_note_session(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.sesasi_work_notes_read(uuid),public.sesasi_work_notes_lock(uuid,uuid),public.sesasi_work_notes_commit(uuid,uuid,jsonb,jsonb),public.sesasi_work_notes_unlock(uuid,uuid),public.sesasi_work_note_session(uuid,uuid,text,jsonb) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('work-note-images','work-note-images',false,8388608,array['image/png','image/jpeg','image/gif','image/webp']) on conflict(id) do nothing;
create policy work_note_image_read on storage.objects for select to authenticated
using(bucket_id='work-note-images' and (storage.foldername(name))[1]=(select auth.uid())::text);

-- Old browser tabs cannot bypass the connector after a note has been linked.
create function public.sesasi_work_note_bound(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.sesasi_work_notes where user_id=auth.uid() and state->'links' ? p_key);
$$;
revoke all on function public.sesasi_work_note_bound(text) from public,anon;
grant execute on function public.sesasi_work_note_bound(text) to authenticated;
create policy work_note_browser_insert on public.sesasi_records as restrictive for insert to authenticated
with check(collection<>'entries' or (coalesce(value->>'noteVersion','')<>'1' and not public.sesasi_work_note_bound(key)));
create policy work_note_browser_update on public.sesasi_records as restrictive for update to authenticated
using(collection<>'entries' or not public.sesasi_work_note_bound(key))
with check(collection<>'entries' or (coalesce(value->>'noteVersion','')<>'1' and not public.sesasi_work_note_bound(key)));
