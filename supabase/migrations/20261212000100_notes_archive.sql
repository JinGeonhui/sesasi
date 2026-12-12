-- Recover only actual original timestamps. Historical web notes remain time-unknown.
update public.sesasi_records r set value=r.value || jsonb_build_object('createdAt',w.state->'links'->r.key->'source'->'message'->>'timestamp'), revision=r.revision+1
from private.sesasi_work_notes w
where r.user_id=w.user_id and r.collection='entries' and r.value->>'kind'='note'
  and not r.value ? 'createdAt' and w.state->'links'->r.key->'source'->'message'->>'timestamp' is not null;

create table private.sesasi_archives (
 id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
 payload_hash text not null, receipt jsonb not null, expires_at timestamptz not null default clock_timestamp()+interval '24 hours',
 completed_at timestamptz
);
alter table private.sesasi_archives enable row level security;
revoke all on private.sesasi_archives from public,anon,authenticated;

create function public.sesasi_archive_snapshot(p_user uuid,p_scopes jsonb default '["notes","calendar","memos","stories","other"]'::jsonb) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('records',coalesce((select jsonb_agg(jsonb_build_object('collection',collection,'key',key,'value',value,'revision',revision) order by collection,key) from public.sesasi_records where user_id=p_user and value is not null and (collection in ('preferences','categories') or collection='archive' and p_scopes ? 'stories' or collection='entries' and (value->>'kind'='note' and p_scopes ? 'notes' or value->>'kind'='todo' and p_scopes ? 'memos' or value->>'kind'='event' and p_scopes ? 'calendar' or value->>'kind' not in ('note','todo','event') and p_scopes ? 'other'))),'[]'::jsonb),
 'workState',coalesce((select jsonb_strip_nulls(jsonb_build_object('graph',state->'graph','groups',coalesce(state->'groups','[]'),'assets','{}'::jsonb,'links',(select coalesce(jsonb_object_agg(key,jsonb_strip_nulls(jsonb_build_object('channel',value->'channel','message',value->'message','pending',value->'pending','source',jsonb_build_object('message',jsonb_build_object('timestamp',value->'source'->'message'->'timestamp'))))),'{}') from jsonb_each(state->'links')))) from private.sesasi_work_notes where user_id=p_user and p_scopes ? 'notes'),'{"links":{},"groups":[],"assets":{}}'::jsonb),
 'workFingerprint',coalesce((select md5(state::text) from private.sesasi_work_notes where user_id=p_user),''));
$$;
create function public.sesasi_archive_register(p_user uuid,p_id uuid,p_hash text,p_receipt jsonb) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare deadline timestamptz;
begin
 delete from private.sesasi_archives where user_id=p_user and expires_at<clock_timestamp();
 insert into private.sesasi_archives(id,user_id,payload_hash,receipt) values(p_id,p_user,p_hash,p_receipt) returning expires_at into deadline;
 return deadline;
end; $$;

create function public.sesasi_archive_purge(p_user uuid,p_id uuid,p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job private.sesasi_archives; item jsonb; current_row public.sesasi_records; work private.sesasi_work_notes; sync private.sesasi_discord;
 note_id text; day text; graph jsonb; threads jsonb; edges jsonb; positions jsonb; members jsonb;
 story jsonb; kept jsonb; parent text; parent_story jsonb; original jsonb; links jsonb;
begin
 select * into job from private.sesasi_archives where id=p_id and user_id=p_user for update;
 if not found or job.payload_hash<>p_hash or job.expires_at<clock_timestamp() then raise exception 'ARCHIVE_CONFLICT'; end if;
 if job.completed_at is not null then return jsonb_build_object('paths',job.receipt->'assets','already',true); end if;
 -- Fence ordinary note mutations and Discord delivery before changing any records.
 select * into work from private.sesasi_work_notes where user_id=p_user for update;
 if work.lease is not null and work.lease_until>clock_timestamp() then raise exception 'ARCHIVE_BUSY'; end if;
 select * into sync from private.sesasi_discord where user_id=p_user for update;
 if sync.lease_until>clock_timestamp() then raise exception 'ARCHIVE_BUSY'; end if;
 for note_id in select jsonb_array_elements_text(job.receipt->'noteIds') loop
  if coalesce((work.state->'links'->note_id->>'pending')::boolean,false) then raise exception 'ARCHIVE_PENDING'; end if;
 end loop;
 if jsonb_array_length(job.receipt->'noteIds')>0 and coalesce(md5(work.state::text),'')<>job.receipt->>'workFingerprint' then raise exception 'ARCHIVE_CONFLICT'; end if;
 for item in select * from jsonb_array_elements(job.receipt->'rows') loop
  select * into current_row from public.sesasi_records where user_id=p_user and collection='entries' and key=item->>'key' for update;
  if not found or current_row.value is null or current_row.revision<>(item->>'revision')::bigint then raise exception 'ARCHIVE_CONFLICT'; end if;
 end loop;
 for item in select * from jsonb_array_elements(job.receipt->'stories') loop
  select * into current_row from public.sesasi_records where user_id=p_user and collection='archive' and key=item->>'key' for update;
  if not found or current_row.revision<>(item->>'revision')::bigint then raise exception 'ARCHIVE_CONFLICT'; end if;
  original:=current_row.value; kept:='[]';
  for story in select * from jsonb_array_elements(original) loop
   if not item->'ids' ? (story->>'id') then
    parent:=story->>'parentId';
    while parent is not null and item->'ids' ? parent loop
     select value into parent_story from jsonb_array_elements(original) where value->>'id'=parent;
     parent:=parent_story->>'parentId';
    end loop;
    kept:=kept||jsonb_build_array(jsonb_set(story,'{parentId}',coalesce(to_jsonb(parent),'null')));
   end if;
  end loop;
  update public.sesasi_records set value=kept,revision=revision+1,updated_at=clock_timestamp() where user_id=p_user and collection='archive' and key=item->>'key';
 end loop;
 for item in select * from jsonb_array_elements(job.receipt->'rows') loop
  update public.sesasi_records set value=null,revision=revision+1,updated_at=clock_timestamp() where user_id=p_user and collection='entries' and key=item->>'key';
 end loop;
 if jsonb_array_length(job.receipt->'noteIds')>0 then
  links:=work.state->'links';
  for note_id in select jsonb_array_elements_text(job.receipt->'noteIds') loop
   if links ? note_id then
    links:=jsonb_set(links,array[note_id],jsonb_build_object('channel',links->note_id->>'channel','message',links->note_id->>'message','pending',false,'deleted',true,'archived',true,'error',''));
   end if;
  end loop;
  work.state:=jsonb_set(work.state,'{links}',links);
  graph:=work.state->'graph';
  if graph is not null then
   threads:='[]';
   for item in select * from jsonb_array_elements(graph->'threads') loop
    select coalesce(jsonb_agg(value),'[]') into members from jsonb_array_elements(item->'members') where not job.receipt->'noteIds' ? (value #>> '{}');
    select coalesce(jsonb_object_agg(key,value),'{}') into positions from jsonb_each(item->'positions') where not job.receipt->'noteIds' ? key;
    if jsonb_array_length(members)>0 or jsonb_array_length(item->'members')=0 then threads:=threads||jsonb_build_array(item||jsonb_build_object('members',members,'positions',positions)); end if;
   end loop;
   select coalesce(jsonb_agg(value),'[]') into edges from jsonb_array_elements(graph->'edges') where not job.receipt->'noteIds' ? (value->>'from') and not job.receipt->'noteIds' ? (value->>'to');
   work.state:=jsonb_set(work.state,'{graph}',jsonb_build_object('revision',(graph->>'revision')::bigint+1,'threads',threads,'edges',edges));
  end if;
  update private.sesasi_work_notes set state=work.state where user_id=p_user;
 end if;
 -- Detach old date posts: subsequent syncs cannot erase the archived Discord copies.
 -- Command snapshots contain original text; discard them when their source is archived.
 delete from private.sesasi_work_note_sessions where user_id=p_user and jsonb_array_length(job.receipt->'noteIds')>0;
 delete from private.sesasi_discord_actions a where a.user_id=p_user and job.receipt->'days' ? a.day;
 update private.sesasi_discord_imports s set state=jsonb_build_object('version',s.state->>'version','deleted',true,'rows',(select coalesce(jsonb_agg(jsonb_build_object('id',r->>'id')),'[]') from jsonb_array_elements(s.state->'rows') r)),revision=s.revision+1,updated_at=clock_timestamp()
 where s.user_id=p_user and exists(select 1 from jsonb_array_elements(s.state->'rows') r cross join jsonb_array_elements(job.receipt->'rows') x where r->>'id'=x->>'key');
 if sync.user_id is not null then
  for day in select jsonb_array_elements_text(job.receipt->'days') loop
   sync.state:=jsonb_set(sync.state,'{desired}',coalesce(sync.state->'desired','{}')-day);
   sync.state:=jsonb_set(sync.state,'{messages}',coalesce(sync.state->'messages','{}')-day);
  end loop;
  update private.sesasi_discord set state=sync.state,updated_at=clock_timestamp() where user_id=p_user;
 end if;
 update private.sesasi_archives set completed_at=clock_timestamp() where id=p_id;
 return jsonb_build_object('paths',job.receipt->'assets','already',false);
end; $$;
revoke all on function public.sesasi_archive_snapshot(uuid,jsonb),public.sesasi_archive_register(uuid,uuid,text,jsonb),public.sesasi_archive_purge(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.sesasi_archive_snapshot(uuid,jsonb),public.sesasi_archive_register(uuid,uuid,text,jsonb),public.sesasi_archive_purge(uuid,uuid,text) to service_role;
