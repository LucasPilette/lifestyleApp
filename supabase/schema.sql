-- Grow (anciennement Eclipse) : profils, amis et messages.
-- À coller dans Supabase > SQL Editor > New query, puis « Run ». Ré-exécutable sans risque.
-- Prérequis : Authentication > Sign In / Providers > « Allow anonymous sign-ins » activé.
--
-- Sécurité (RLS) : chacun ne lit que son profil, ses liens d'amitié et ses messages.
-- Les profils des autres ne sont visibles qu'à travers les fonctions ci-dessous (nom, code,
-- et humeur / dernière séance seulement si l'ami a choisi de les partager).

-- --- Profils ------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  code text not null unique check (code ~ '^[0-9]{6}$'),
  name text not null default '' check (char_length(name) <= 40),
  share boolean not null default false,
  mood smallint check (mood between 1 and 5),
  mood_date date,
  last_workout_at timestamptz,
  perfect_date date,
  streak int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Colonnes ajoutées après la première version (installations existantes)
alter table public.profiles add column if not exists perfect_date date;
alter table public.profiles add column if not exists streak int;
alter table public.profiles add column if not exists avatar_url text check (avatar_url is null or char_length(avatar_url) <= 300);
alter table public.profiles enable row level security;
drop policy if exists "profil : lecture de soi" on public.profiles;
create policy "profil : lecture de soi" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "profil : modification de soi" on public.profiles;
create policy "profil : modification de soi" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- Le code ami n'est pas modifiable par l'app (créé par ensure_profile).
grant update (name, share, mood, mood_date, last_workout_at, perfect_date, streak, avatar_url, updated_at) on public.profiles to authenticated;

-- --- Amitiés ------------------------------------------------------------------
create table if not exists public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee);
alter table public.friendships enable row level security;
drop policy if exists "amitié : lecture des siennes" on public.friendships;
create policy "amitié : lecture des siennes" on public.friendships for select to authenticated
  using (auth.uid() in (requester, addressee));
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted' and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- --- Groupes de discussion ------------------------------------------------------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);

create or replace function public.is_member(g uuid, u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = u);
$$;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
drop policy if exists "groupe : lecture par ses membres" on public.groups;
create policy "groupe : lecture par ses membres" on public.groups for select to authenticated using (public.is_member(id, auth.uid()));
drop policy if exists "membres : lecture par les membres" on public.group_members;
create policy "membres : lecture par les membres" on public.group_members for select to authenticated using (public.is_member(group_id, auth.uid()));
revoke all on public.groups, public.group_members from anon, authenticated;
grant select on public.groups, public.group_members to authenticated;

-- --- Messages -----------------------------------------------------------------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists messages_pair on public.messages (sender, recipient, id);
create index if not exists messages_unread on public.messages (recipient) where read_at is null;
-- Cartes partagées (payload : flamme, objectif, record, séance, valeur du jour ; body = texte de repli),
-- réactions { "<id utilisateur>": "🔥" }, et updated_at pour récupérer réactions et « lu » en direct.
alter table public.messages add column if not exists payload jsonb;
-- Taille d'une carte : 16 Ko au plus (un programme complet partagé tient en 4 à 8 Ko).
alter table public.messages drop constraint if exists messages_payload_check;
alter table public.messages add constraint messages_payload_check
  check (payload is null or (jsonb_typeof(payload) = 'object' and pg_column_size(payload) < 16384));
alter table public.messages add column if not exists reactions jsonb not null default '{}'::jsonb;
alter table public.messages add column if not exists updated_at timestamptz not null default now();
create index if not exists messages_updated on public.messages (updated_at);
-- Message modifié après l'envoi (« modifié » à côté de l'heure), voir edit_message.
alter table public.messages add column if not exists edited_at timestamptz;
-- Message de groupe : group_id renseigné, recipient vide (l'un ou l'autre).
alter table public.messages alter column recipient drop not null;
alter table public.messages add column if not exists group_id uuid references public.groups (id) on delete cascade;
create index if not exists messages_group on public.messages (group_id, id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'messages_target') then
    alter table public.messages add constraint messages_target check ((recipient is null) <> (group_id is null));
  end if;
end $$;
alter table public.messages enable row level security;
drop policy if exists "messages : lecture des siens" on public.messages;
create policy "messages : lecture des siens" on public.messages for select to authenticated
  using (auth.uid() in (sender, recipient) or (group_id is not null and public.is_member(group_id, auth.uid())));
drop policy if exists "messages : envoi entre amis" on public.messages;
create policy "messages : envoi entre amis" on public.messages for insert to authenticated
  with check (sender = auth.uid() and (
    (group_id is null and recipient is not null and public.are_friends(sender, recipient))
    or (group_id is not null and recipient is null and public.is_member(group_id, sender))
  ));
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
grant insert (recipient, body, payload, group_id) on public.messages to authenticated;

-- --- Fonctions appelées par l'app ---------------------------------------------

-- Crée le profil (avec un code ami unique à 6 chiffres) ou met à jour le prénom.
create or replace function public.ensure_profile(p_name text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  new_code text;
begin
  if me is null then raise exception 'Non connecté.'; end if;
  if not exists (select 1 from profiles where id = me) then
    loop
      new_code := lpad(floor(random() * 1000000)::int::text, 6, '0');
      begin
        insert into profiles (id, code, name) values (me, new_code, coalesce(left(btrim(p_name), 40), ''));
        exit;
      exception when unique_violation then
        exit when exists (select 1 from profiles where id = me); -- créé en parallèle
      end;
    end loop;
  elsif p_name is not null then
    update profiles set name = left(btrim(p_name), 40), updated_at = now() where id = me;
  end if;
  return (select json_build_object('id', p.id, 'code', p.code, 'name', p.name, 'share', p.share) from profiles p where p.id = me);
end $$;

-- Demande d'ami par code. Si l'autre m'avait déjà demandé : amitié acceptée directement.
create or replace function public.request_friend(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  other profiles%rowtype;
  f friendships%rowtype;
  n int;
begin
  if me is null or not exists (select 1 from profiles where id = me) then raise exception 'Profil introuvable, réessaie.'; end if;
  select * into other from profiles where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  if not found then raise exception 'Aucun profil avec ce code.'; end if;
  if other.id = me then raise exception 'C’est ton propre code !'; end if;
  select * into f from friendships
    where (requester = me and addressee = other.id) or (requester = other.id and addressee = me);
  if found then
    if f.status = 'accepted' then return json_build_object('status', 'already', 'name', other.name, 'id', other.id); end if;
    if f.requester = other.id then
      update friendships set status = 'accepted', accepted_at = now() where requester = other.id and addressee = me;
      return json_build_object('status', 'accepted', 'name', other.name, 'id', other.id);
    end if;
    return json_build_object('status', 'pending', 'name', other.name, 'id', other.id);
  end if;
  select count(*) into n from friendships where requester = me and status = 'pending';
  if n >= 30 then raise exception 'Trop de demandes en attente.'; end if;
  insert into friendships (requester, addressee) values (me, other.id);
  return json_build_object('status', 'requested', 'name', other.name, 'id', other.id);
end $$;

-- Accepter ou refuser une demande reçue.
create or replace function public.respond_friend(p_other uuid, p_accept boolean) returns json
language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    update friendships set status = 'accepted', accepted_at = now()
      where requester = p_other and addressee = auth.uid() and status = 'pending';
  else
    delete from friendships where requester = p_other and addressee = auth.uid() and status = 'pending';
  end if;
  return json_build_object('ok', true);
end $$;

-- Retirer un ami (ou annuler une demande envoyée).
create or replace function public.remove_friend(p_other uuid) returns json
language sql security definer set search_path = public as $$
  delete from friendships
    where (requester = auth.uid() and addressee = p_other) or (requester = p_other and addressee = auth.uid());
  select json_build_object('ok', true);
$$;

-- Amis et demandes, avec dernier message, messages non lus et statut partagé.
-- (Redéfinie en fin de fichier : discussion effacée, streak à deux, vitrine.)
create or replace function public.my_friends() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.sort_at desc nulls last), '[]'::json) from (
    select
      p.id, p.name, p.code, p.avatar_url, f.status,
      case when f.requester = auth.uid() then 'out' else 'in' end as direction,
      case when f.status = 'accepted' and p.share then p.mood end as mood,
      case when f.status = 'accepted' and p.share then p.mood_date end as mood_date,
      case when f.status = 'accepted' and p.share then p.last_workout_at end as last_workout_at,
      case when f.status = 'accepted' and p.share then p.perfect_date end as perfect_date,
      case when f.status = 'accepted' and p.share then p.streak end as streak,
      (select count(*) from messages m where m.sender = p.id and m.recipient = auth.uid() and m.read_at is null)::int as unread,
      lm.body as last_body, lm.created_at as last_at, (lm.sender = auth.uid()) as last_mine,
      coalesce(lm.created_at, f.accepted_at, f.created_at) as sort_at
    from friendships f
    join profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
    left join lateral (
      select m.body, m.created_at, m.sender from messages m
      where (m.sender = auth.uid() and m.recipient = p.id) or (m.sender = p.id and m.recipient = auth.uid())
      order by m.id desc limit 1
    ) lm on true
    where auth.uid() in (f.requester, f.addressee)
  ) x;
$$;

-- Messages échangés avec un ami : les 200 derniers, ou les nouveaux (id > p_after)
-- et ceux modifiés depuis p_since (réactions, lu).
drop function if exists public.conversation(uuid, bigint);
create or replace function public.conversation(p_other uuid, p_after bigint default 0, p_since timestamptz default null) returns json
language sql stable security invoker set search_path = public as $$
  select coalesce(json_agg(m order by m.id), '[]'::json) from (
    select id, sender, recipient, body, payload, reactions, created_at, read_at, updated_at from messages
    where ((sender = auth.uid() and recipient = p_other) or (sender = p_other and recipient = auth.uid()))
      and (id > coalesce(p_after, 0) or (p_since is not null and updated_at > p_since))
    order by id desc limit 200
  ) m;
$$;

-- Marquer comme lus les messages reçus d'un ami (l'expéditeur voit « Lu » apparaître).
create or replace function public.mark_read(p_other uuid) returns json
language sql security definer set search_path = public as $$
  update messages set read_at = now(), updated_at = now() where recipient = auth.uid() and sender = p_other and read_at is null;
  select json_build_object('ok', true);
$$;

-- Réagir à un message (le même émoji retire la réaction).
create or replace function public.react_message(p_id bigint, p_emoji text) returns json
language plpgsql security definer set search_path = public as $$
declare
  me text := auth.uid()::text;
  result jsonb;
begin
  if p_emoji is not null and (char_length(p_emoji) = 0 or char_length(p_emoji) > 16) then raise exception 'Réaction invalide.'; end if;
  update messages set
    reactions = case when p_emoji is null or reactions ->> me = p_emoji then reactions - me else reactions || jsonb_build_object(me, p_emoji) end,
    updated_at = now()
  where id = p_id and (
    (group_id is null and auth.uid() in (sender, recipient) and are_friends(sender, recipient))
    or (group_id is not null and is_member(group_id, auth.uid()))
  )
  returning reactions into result;
  if result is null then raise exception 'Message introuvable.'; end if;
  return result::json;
end $$;

-- Droits d'exécution : uniquement les utilisateurs connectés (comptes anonymes compris).
revoke execute on function public.are_friends(uuid, uuid), public.ensure_profile(text), public.request_friend(text),
  public.respond_friend(uuid, boolean), public.remove_friend(uuid), public.my_friends(),
  public.conversation(uuid, bigint, timestamptz), public.mark_read(uuid), public.react_message(bigint, text) from public, anon;
grant execute on function public.are_friends(uuid, uuid), public.ensure_profile(text), public.request_friend(text),
  public.respond_friend(uuid, boolean), public.remove_friend(uuid), public.my_friends(),
  public.conversation(uuid, bigint, timestamptz), public.mark_read(uuid), public.react_message(bigint, text) to authenticated;

-- --- Notifications push ---------------------------------------------------------
-- Les envois passent par la fonction Edge « push » (supabase/functions/push), avec la clé service.

-- Appareils abonnés (un par téléphone / navigateur). Pas d'accès direct depuis l'app : fonctions ci-dessous.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- Données internes (non exposées par l'API) : clés VAPID et journal anti-doublons.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.push_config (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_jwk jsonb not null
);
create table if not exists private.push_log (
  sender uuid not null,
  kind text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  primary key (sender, kind, ref)
);
revoke all on all tables in schema private from public, anon, authenticated;

-- Abonner / désabonner cet appareil (app).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then raise exception 'Profil introuvable.'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then raise exception 'Abonnement invalide.'; end if;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  return json_build_object('ok', true);
end $$;

create or replace function public.delete_push_subscription(p_endpoint text) returns json
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
  select json_build_object('ok', true);
$$;

-- Clés VAPID (fonction Edge uniquement).
create or replace function public.push_config() returns json
language sql stable security definer set search_path = public, private as $$
  select json_build_object('public_key', public_key, 'private_jwk', private_jwk) from private.push_config where id = 1;
$$;
create or replace function public.push_set_config(p_public text, p_private jsonb) returns json
language plpgsql security definer set search_path = public, private as $$
begin
  insert into private.push_config (id, public_key, private_jwk) values (1, p_public, p_private) on conflict (id) do nothing;
  return (select json_build_object('public_key', public_key, 'private_jwk', private_jwk) from private.push_config where id = 1);
end $$;

create or replace function public.push_drop(p_endpoint text) returns json
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint;
  select json_build_object('ok', true);
$$;

-- Grow : la plante selon ses jours de croissance (mêmes étapes que js/core/growth.js).
-- grow_stage(12, 'ta') = 'ta pousse' ; grow_stage(40, 'sa') = 'son arbuste'.
create or replace function public.grow_stage(n int, poss text default 'ta') returns text
language sql immutable set search_path = public as $$
  select case
    when coalesce(n, 0) >= 365 then case when poss = 'sa' then 'son' else 'ton' end || ' arbre-monde'
    when n >= 180 then case when poss = 'sa' then 'son' else 'ton' end || ' chêne'
    when n >= 90 then case when poss = 'sa' then 'son' else 'ton' end || ' arbre'
    when n >= 30 then case when poss = 'sa' then 'son' else 'ton' end || ' arbuste'
    when n >= 7 then case when poss = 'sa' then 'sa' else 'ta' end || ' pousse'
    else case when poss = 'sa' then 'sa' else 'ta' end || ' graine'
  end;
$$;
-- Nouvelle étape atteinte pile ce jour-là (sinon null).
create or replace function public.grow_new_stage(n int) returns text
language sql immutable set search_path = public as $$
  select case n when 7 then '🌱 une pousse' when 30 then '🌿 un arbuste' when 90 then '🌲 un arbre'
    when 180 then '🌳 un chêne' when 365 then '🌍 un arbre-monde' end;
$$;

-- Destinataires et texte d'une notification (fonction Edge uniquement).
-- Textes courts et humains : iOS ajoute déjà « from Grow » sous chaque notification.
-- null = rien à envoyer (pas ami, pas partagé, déjà notifié…).
create or replace function public.push_targets(p_sender uuid, p_kind text, p_other uuid default null) returns json
language plpgsql security definer set search_path = public, private as $$
declare
  s profiles%rowtype;
  who text;
  recipients uuid[];
  v_title text;
  v_body text;
  v_url text := './#/friends';
  v_tag text;
  v_ref text;
  m messages%rowtype;
  r profiles%rowtype;
  cm record; -- commentaire (table créée plus bas)
  ps record; -- publication (idem)
  rx record; -- réaction (idem)
  post_author uuid;
  n int;
  gname text;
begin
  select * into s from profiles where id = p_sender;
  if not found then return null; end if;
  who := coalesce(nullif(btrim(s.name), ''), 'Un ami');
  delete from private.push_log where created_at < now() - interval '60 days';

  if p_kind = 'message' then
    if p_other is null or not are_friends(p_sender, p_other) then return null; end if;
    select * into m from messages where sender = p_sender and recipient = p_other order by id desc limit 1;
    if not found or m.created_at < now() - interval '5 minutes' then return null; end if;
    recipients := array[p_other];
    v_title := who; v_body := left(m.body, 160); v_url := './#/friends/' || p_sender; v_tag := 'msg-' || p_sender; v_ref := m.id::text;
  elsif p_kind = 'group_message' then
    if p_other is null or not is_member(p_other, p_sender) then return null; end if;
    select * into m from messages where sender = p_sender and group_id = p_other order by id desc limit 1;
    if not found or m.created_at < now() - interval '5 minutes' then return null; end if;
    select name into gname from groups where id = p_other;
    recipients := array(select user_id from group_members where group_id = p_other and user_id <> p_sender);
    v_title := coalesce(gname, 'Groupe'); v_body := who || ' : ' || left(m.body, 150);
    v_url := './#/groups/' || p_other; v_tag := 'grp-' || p_other; v_ref := m.id::text;
  elsif p_kind = 'friend_request' then
    if p_other is null or not exists (select 1 from friendships where requester = p_sender and addressee = p_other and status = 'pending') then return null; end if;
    recipients := array[p_other];
    v_title := who; v_body := 'Veut t’ajouter en ami 👋'; v_tag := 'req-' || p_sender; v_ref := p_other::text;
  elsif p_kind = 'friend_accept' then
    if p_other is null or not are_friends(p_sender, p_other) then return null; end if;
    recipients := array[p_other];
    v_title := who; v_body := 'A accepté ta demande 🎉 Dis-lui bonjour !';
    v_url := './#/friends/' || p_sender; v_tag := 'acc-' || p_sender; v_ref := p_other::text;
  elsif p_kind = 'mood' then
    -- Humeur partagée « pas bien » ou « bof » (1 ou 2 sur 5), du jour (date du téléphone, à un jour près).
    if not s.share or s.mood is null or s.mood > 2 or s.mood_date is null or s.mood_date < current_date - 1 then return null; end if;
    v_title := who || ' n’a pas trop le moral'; v_body := 'Un petit mot de ta part lui ferait du bien 💬';
    v_url := './#/friends/' || p_sender; v_tag := 'mood-' || p_sender; v_ref := s.mood_date::text;
  elsif p_kind = 'perfect' then
    if not s.share or s.perfect_date is null or s.perfect_date < current_date - 1 then return null; end if;
    if grow_new_stage(s.streak) is not null then
      v_title := who || ' a maintenant ' || grow_new_stage(s.streak);
      v_body := 'Envoie-lui un bravo 👏';
    else
      v_title := '💧 ' || who || ' a arrosé ' || grow_stage(s.streak, 'sa');
      v_body := case when coalesce(s.streak, 0) > 1
        then upper(left(grow_stage(s.streak, 'sa'), 1)) || substr(grow_stage(s.streak, 'sa'), 2) || ' a ' || s.streak || ' jours. Un petit bravo ? 👏'
        else 'Un petit bravo ? 👏' end;
    end if;
    v_url := './#/friends/' || p_sender; v_tag := 'perfect-' || p_sender; v_ref := s.perfect_date::text;
  elsif p_kind = 'drop' then
    -- Goutte d'encouragement envoyée à l'instant (une notification par personne et par jour).
    if p_other is null or not exists (
      select 1 from drops where sender = p_sender and recipient = p_other and created_at > now() - interval '5 minutes'
    ) then return null; end if;
    select * into r from profiles where id = p_other;
    recipients := array[p_other];
    v_title := '💧 ' || who || ' t’envoie une goutte';
    v_body := 'Pour t’aider à arroser ' || case when coalesce(r.flame, 0) > 0 and r.flame_date >= current_date - 1
      then grow_stage(r.flame, 'ta') else 'ta graine' end || ' aujourd’hui. Courage 🌱';
    v_url := case when are_friends(p_sender, p_other) then './#/friends/' || p_sender else './' end;
    v_tag := 'drop-' || p_sender; v_ref := p_other::text || ':' || current_date;
  elsif p_kind = 'duo' then
    -- Graine à deux plantée à l'instant avec cet ami
    if p_other is null or not exists (
      select 1 from duos where a = least(p_sender, p_other) and b = greatest(p_sender, p_other)
        and created_by = p_sender and created_at > now() - interval '5 minutes'
    ) then return null; end if;
    recipients := array[p_other];
    v_title := '🌱 ' || who || ' a planté une graine à deux avec toi';
    v_body := 'Elle pousse chaque jour où vous arrosez tous les deux. À vous de jouer !';
    v_url := './#/friends/' || p_sender; v_tag := 'duo-' || p_sender; v_ref := p_other::text;
  elsif p_kind = 'comment' then
    -- Commentaire publié à l'instant : prévenir l'auteur de la publication (s'il n'est pas l'auteur du commentaire).
    select * into cm from post_comments where author = p_sender order by id desc limit 1;
    if not found or cm.created_at < now() - interval '5 minutes' then return null; end if;
    select author into post_author from posts where id = cm.post_id;
    if post_author is null or post_author = p_sender then return null; end if;
    recipients := array[post_author];
    v_title := '💬 ' || who || ' a commenté ta publication';
    v_body := left(cm.body, 160);
    v_url := './#/feed/notifs'; v_tag := 'comment-' || cm.post_id; v_ref := cm.id::text;
  elsif p_kind = 'post' then
    -- Publication à l'instant : prévenir tous ses amis (une fois par publication).
    select * into ps from posts where author = p_sender order by id desc limit 1;
    if not found or ps.created_at < now() - interval '5 minutes' then return null; end if;
    v_title := '📣 ' || who || ' a publié dans le feed';
    v_body := left(ps.body, 160);
    v_url := './#/feed'; v_tag := 'post-' || ps.id; v_ref := ps.id::text;
  elsif p_kind = 'react' then
    -- Réaction à l'instant : prévenir l'auteur de la publication (une fois par personne et par publication).
    select r.post_id, r.emoji, r.created_at, p.author, p.body into rx
    from post_reactions r join posts p on p.id = r.post_id
    where r.user_id = p_sender order by r.created_at desc limit 1;
    if not found or rx.created_at < now() - interval '5 minutes' or rx.author = p_sender then return null; end if;
    recipients := array[rx.author];
    -- Le feed n'a plus qu'un « J'aime » (❤️) ; les autres émojis viennent d'anciennes versions de l'app.
    v_title := case when rx.emoji = '❤️' then '❤️ ' || who || ' aime ta publication' else rx.emoji || ' ' || who || ' a réagi à ta publication' end;
    v_body := left(rx.body, 160);
    v_url := './#/feed/notifs'; v_tag := 'react-' || rx.post_id; v_ref := rx.post_id::text;
  else
    return null;
  end if;

  if recipients is null then
    recipients := array(
      select case when requester = p_sender then addressee else requester end
      from friendships where status = 'accepted' and p_sender in (requester, addressee)
    );
  end if;
  -- Une seule notification par événement (message, demande, jour…)
  insert into private.push_log (sender, kind, ref) values (p_sender, p_kind, v_ref) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return null; end if;
  return json_build_object(
    'title', v_title, 'body', v_body, 'url', v_url, 'tag', v_tag,
    'subs', coalesce((
      select json_agg(json_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth))
      from push_subscriptions where user_id = any(recipients)
    ), '[]'::json)
  );
end $$;

revoke execute on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.delete_push_subscription(text) to authenticated;
revoke execute on function public.push_config(), public.push_set_config(text, jsonb), public.push_drop(text),
  public.push_targets(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.push_config(), public.push_set_config(text, jsonb), public.push_drop(text),
  public.push_targets(uuid, text, uuid) to service_role;

-- --- Rappels du soir (« ta pousse a soif ») -----------------------------------------
-- L'app envoie son fuseau horaire, l'heure de rappel choisie, ses jours de croissance (colonne flame)
-- et ce qu'il reste à faire, en toutes lettres (« ta nuit et ton humeur »).
-- Une tâche planifiée (pg_cron) appelle la fonction Edge « push » toutes les 15 minutes.
alter table public.profiles add column if not exists tz text;
alter table public.profiles add column if not exists remind_hour smallint check (remind_hour between 0 and 23);
alter table public.profiles add column if not exists remind_last date;
alter table public.profiles add column if not exists flame int;
alter table public.profiles add column if not exists flame_date date;
alter table public.profiles add column if not exists todo text check (char_length(todo) <= 200);
alter table public.profiles add column if not exists todo_date date;
grant update (name, share, mood, mood_date, last_workout_at, perfect_date, streak, avatar_url, tz, remind_hour, flame, flame_date, todo, todo_date, updated_at)
  on public.profiles to authenticated;

-- Secret partagé entre la tâche planifiée et la fonction Edge (créé une seule fois).
create table if not exists private.app_secrets (name text primary key, value text not null);
insert into private.app_secrets (name, value) values ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;
revoke all on all tables in schema private from public, anon, authenticated;

create or replace function public.cron_secret() returns text
language sql stable security definer set search_path = public, private as $$
  select value from private.app_secrets where name = 'cron';
$$;

-- Rappels à envoyer maintenant : heure locale atteinte, pas encore rappelé aujourd'hui, journée pas encore parfaite.
create or replace function public.push_reminders() returns json
language plpgsql security definer set search_path = public, private as $$
declare
  result json;
  recaps json;
begin
  with due as (
    select p.id, p.flame, p.flame_date, p.todo, p.todo_date, (now() at time zone p.tz)::date as local_day
    from profiles p
    where p.remind_hour is not null
      and p.tz in (select name from pg_timezone_names)
      and extract(hour from now() at time zone p.tz) >= p.remind_hour
      and (p.remind_last is null or p.remind_last < (now() at time zone p.tz)::date)
      and (p.perfect_date is null or p.perfect_date < (now() at time zone p.tz)::date)
      and exists (select 1 from push_subscriptions s where s.user_id = p.id)
  ), marked as (
    update profiles p set remind_last = d.local_day from due d where p.id = d.id returning p.id
  )
  select coalesce(json_agg(json_build_object(
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'url', './', 'tag', 'rappel',
    'title', case
      when coalesce(d.flame, 0) > 0 and d.flame_date >= d.local_day - 1
        then upper(left(grow_stage(d.flame, 'ta'), 1)) || substr(grow_stage(d.flame, 'ta'), 2) || ' a soif 💧'
      else 'Ta graine attend un peu d’eau 💧'
    end,
    'body', case
      when d.todo_date = d.local_day and coalesce(d.todo, '') <> '' then 'Encore ' || d.todo || ' pour l’arroser.'
      else 'Une minute pour remplir ta journée et l’arroser.'
    end
  )), '[]'::json) into result
  from due d
  join marked m on m.id = d.id
  join push_subscriptions s on s.user_id = d.id;

  -- Bilan du dimanche, à partir de 19 h (heure du téléphone), une fois par semaine, si l'app a servi cette semaine.
  with due as (
    select p.id, p.week_watered, p.week_start, (now() at time zone p.tz)::date as local_day
    from profiles p
    where p.tz in (select name from pg_timezone_names)
      and extract(isodow from now() at time zone p.tz) = 7
      and extract(hour from now() at time zone p.tz) >= 19
      and (p.recap_last is null or p.recap_last < (now() at time zone p.tz)::date)
      and p.updated_at > now() - interval '7 days'
      and exists (select 1 from push_subscriptions s where s.user_id = p.id)
  ), marked as (
    update profiles p set recap_last = d.local_day from due d where p.id = d.id returning p.id
  )
  select coalesce(json_agg(json_build_object(
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'url', './#/recap', 'tag', 'bilan',
    'title', 'Ton bilan de la semaine 🌿',
    'body', case
      when d.week_start = d.local_day - 6 and d.week_watered is not null
        then d.week_watered || case when d.week_watered > 1 then ' jours arrosés' else ' jour arrosé' end
          || ' sur 7. Viens voir comment ta plante a poussé.'
      else 'Viens voir comment ta plante a poussé cette semaine.'
    end
  )), '[]'::json) into recaps
  from due d
  join marked m on m.id = d.id
  join push_subscriptions s on s.user_id = d.id;
  return (coalesce(result::jsonb, '[]'::jsonb) || coalesce(recaps::jsonb, '[]'::jsonb))::json;
end $$;

revoke execute on function public.cron_secret(), public.push_reminders() from public, anon, authenticated;
grant execute on function public.cron_secret(), public.push_reminders() to service_role;

-- Tâche planifiée : toutes les 15 minutes (re-planifier avec le même nom met la tâche à jour).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
select cron.schedule(
  'eclipse-rappels',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://yrifaarzepdrzympudfe.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where name = 'cron')),
      body := '{"event":"reminders"}'::jsonb
    );
  $job$
);

-- --- Coach IA : limite de générations de programme par jour ------------------------
create table if not exists private.ai_usage (
  user_id uuid not null,
  day date not null,
  n int not null default 0,
  primary key (user_id, day)
);
revoke all on all tables in schema private from public, anon, authenticated;

create or replace function public.ai_take(p_user uuid, p_limit int) returns boolean
language plpgsql security definer set search_path = public, private as $$
declare
  used int;
begin
  insert into private.ai_usage (user_id, day, n) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set n = private.ai_usage.n + 1
  returning n into used;
  return used <= p_limit;
end $$;
revoke execute on function public.ai_take(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, int) to service_role;

-- --- Groupes : fonctions appelées par l'app ---------------------------------------

-- Créer un groupe avec des amis (le créateur en fait partie).
create or replace function public.create_group(p_name text, p_members uuid[]) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  gname text := btrim(coalesce(p_name, ''));
  valid uuid[];
  g uuid;
begin
  if me is null or not exists (select 1 from profiles where id = me) then raise exception 'Profil introuvable, réessaie.'; end if;
  if char_length(gname) not between 1 and 40 then raise exception 'Donne un nom au groupe (40 caractères au plus).'; end if;
  valid := array(select distinct m from unnest(coalesce(p_members, '{}')) m where m <> me and are_friends(me, m));
  if cardinality(valid) < 1 then raise exception 'Choisis au moins un ami.'; end if;
  if cardinality(valid) > 29 then raise exception 'Trente membres au plus.'; end if;
  insert into groups (name, created_by) values (gname, me) returning id into g;
  insert into group_members (group_id, user_id) select g, u from unnest(array_append(valid, me)) u;
  return json_build_object('id', g, 'name', gname);
end $$;

create or replace function public.rename_group(p_group uuid, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare
  gname text := btrim(coalesce(p_name, ''));
begin
  if not is_member(p_group, auth.uid()) then raise exception 'Groupe introuvable.'; end if;
  if char_length(gname) not between 1 and 40 then raise exception 'Donne un nom au groupe (40 caractères au plus).'; end if;
  update groups set name = gname where id = p_group;
  return json_build_object('id', p_group, 'name', gname);
end $$;

-- Ajouter des amis à un groupe dont on fait partie.
create or replace function public.add_group_members(p_group uuid, p_members uuid[]) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  added int;
begin
  if not is_member(p_group, me) then raise exception 'Groupe introuvable.'; end if;
  if (select count(*) from group_members where group_id = p_group) + cardinality(coalesce(p_members, '{}')) > 30 then raise exception 'Trente membres au plus.'; end if;
  insert into group_members (group_id, user_id)
    select p_group, m from unnest(coalesce(p_members, '{}')) m where are_friends(me, m)
    on conflict do nothing;
  get diagnostics added = row_count;
  return json_build_object('added', added);
end $$;

-- Quitter un groupe (supprimé quand il n'a plus de membres).
create or replace function public.leave_group(p_group uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  delete from group_members where group_id = p_group and user_id = auth.uid();
  delete from groups where id = p_group and not exists (select 1 from group_members where group_id = p_group);
  return json_build_object('ok', true);
end $$;

-- Mes groupes : membres, dernier message, messages non lus.
create or replace function public.my_groups() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.sort_at desc), '[]'::json) from (
    select g.id, g.name, g.created_by,
      (select json_agg(json_build_object('id', p.id, 'name', p.name, 'avatar_url', p.avatar_url) order by gm2.joined_at)
         from group_members gm2 join profiles p on p.id = gm2.user_id where gm2.group_id = g.id) as members,
      (select count(*) from messages m where m.group_id = g.id and m.sender <> auth.uid() and m.created_at > gm.last_read_at)::int as unread,
      lm.body as last_body, lm.created_at as last_at, lp.name as last_sender, (lm.sender = auth.uid()) as last_mine,
      coalesce(lm.created_at, g.created_at) as sort_at
    from group_members gm
    join groups g on g.id = gm.group_id
    left join lateral (select m.body, m.created_at, m.sender from messages m where m.group_id = g.id order by m.id desc limit 1) lm on true
    left join profiles lp on lp.id = lm.sender
    where gm.user_id = auth.uid()
  ) x;
$$;

-- Messages d'un groupe : nouveaux (id > p_after) et modifiés depuis p_since.
create or replace function public.group_conversation(p_group uuid, p_after bigint default 0, p_since timestamptz default null) returns json
language sql stable security invoker set search_path = public as $$
  select coalesce(json_agg(m order by m.id), '[]'::json) from (
    select id, sender, group_id, body, payload, reactions, created_at, updated_at from messages
    where group_id = p_group and (id > coalesce(p_after, 0) or (p_since is not null and updated_at > p_since))
    order by id desc limit 200
  ) m;
$$;

create or replace function public.mark_group_read(p_group uuid) returns json
language sql security definer set search_path = public as $$
  update group_members set last_read_at = now() where group_id = p_group and user_id = auth.uid();
  select json_build_object('ok', true);
$$;

revoke execute on function public.is_member(uuid, uuid), public.create_group(text, uuid[]), public.rename_group(uuid, text),
  public.add_group_members(uuid, uuid[]), public.leave_group(uuid), public.my_groups(),
  public.group_conversation(uuid, bigint, timestamptz), public.mark_group_read(uuid) from public, anon;
grant execute on function public.is_member(uuid, uuid), public.create_group(text, uuid[]), public.rename_group(uuid, text),
  public.add_group_members(uuid, uuid[]), public.leave_group(uuid), public.my_groups(),
  public.group_conversation(uuid, bigint, timestamptz), public.mark_group_read(uuid) to authenticated;

-- --- Photos de profil (Supabase Storage, dossier public « avatars ») ---------------
-- Chacun dépose sa photo dans « <son id>/avatar.jpg » ; lecture publique par l'adresse de la photo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 307200, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "avatars : lecture de sa photo" on storage.objects;
create policy "avatars : lecture de sa photo" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars : dépôt de sa photo" on storage.objects;
create policy "avatars : dépôt de sa photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars : remplacement de sa photo" on storage.objects;
create policy "avatars : remplacement de sa photo" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars : suppression de sa photo" on storage.objects;
create policy "avatars : suppression de sa photo" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- --- Grow : bilan du dimanche, gouttes, arbre de groupe, sauvegarde en ligne, statistiques ---------

-- Bilan du dimanche : jours arrosés de la semaine en cours (envoyés par l'app) et date du dernier bilan envoyé.
alter table public.profiles add column if not exists week_watered smallint check (week_watered between 0 and 7);
alter table public.profiles add column if not exists week_start date;
alter table public.profiles add column if not exists recap_last date;
grant update (week_watered, week_start) on public.profiles to authenticated;

-- Jours arrosés (les 14 derniers, renvoyés par l'app) : servent à l'arbre de groupe et aux statistiques.
-- Lisibles seulement par leur auteur ; les autres membres d'un groupe n'en voient que le résultat (group_tree).
create table if not exists public.waterings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index if not exists waterings_day on public.waterings (day);
alter table public.waterings enable row level security;
drop policy if exists "arrosages : lecture des siens" on public.waterings;
create policy "arrosages : lecture des siens" on public.waterings for select to authenticated using (user_id = auth.uid());
revoke all on public.waterings from anon, authenticated;
grant select on public.waterings to authenticated;

-- Remplace mes jours arrosés à partir de p_from (40 jours en arrière au plus) par p_days.
create or replace function public.sync_waterings(p_from date, p_days date[]) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  lo date := greatest(p_from, current_date - 40);
begin
  if me is null or not exists (select 1 from profiles where id = me) then raise exception 'Profil introuvable.'; end if;
  if cardinality(coalesce(p_days, '{}')) > 45 then raise exception 'Trop de jours.'; end if;
  delete from waterings where user_id = me and day >= lo;
  insert into waterings (user_id, day)
    select me, d from unnest(coalesce(p_days, '{}')) d where d >= lo and d <= current_date + 1
    on conflict do nothing;
  return json_build_object('ok', true);
end $$;

-- Amis, ou membres d'un même groupe.
create or replace function public.are_close(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select are_friends(a, b) or exists (
    select 1 from group_members x join group_members y on y.group_id = x.group_id where x.user_id = a and y.user_id = b
  );
$$;

-- Gouttes d'encouragement : une par personne et par jour (jour du téléphone de l'expéditeur).
create table if not exists public.drops (
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (sender, recipient, day),
  check (sender <> recipient)
);
create index if not exists drops_recipient on public.drops (recipient) where seen_at is null;
alter table public.drops enable row level security;
revoke all on public.drops from anon, authenticated;

create or replace function public.send_drop(p_other uuid, p_day date default current_date) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d date := least(greatest(coalesce(p_day, current_date), current_date - 1), current_date + 1);
  n int;
begin
  if me is null or p_other is null or p_other = me or not are_close(me, p_other) then raise exception 'Ami introuvable.'; end if;
  insert into drops (sender, recipient, day) values (me, p_other, d) on conflict do nothing;
  get diagnostics n = row_count;
  return json_build_object('status', case when n = 1 then 'sent' else 'already' end);
end $$;

-- Gouttes reçues pas encore vues (aussitôt marquées vues) : prénom de qui les a envoyées.
create or replace function public.take_drops() returns json
language sql security definer set search_path = public as $$
  with taken as (
    update drops set seen_at = now()
    where recipient = auth.uid() and seen_at is null and created_at > now() - interval '7 days'
    returning sender, created_at
  )
  select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name, 'at', t.created_at) order by t.created_at), '[]'::json)
  from taken t join profiles p on p.id = t.sender;
$$;

-- Arbre de groupe : il pousse d'un jour chaque fois que tous les membres (2 au moins) ont arrosé leur plante.
-- Les membres arrivés plus tard ne comptent qu'à partir de leur arrivée.
create or replace function public.group_tree(p_group uuid, p_today date default current_date) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  created date;
  d_today date := least(greatest(coalesce(p_today, current_date), current_date - 1), current_date + 1);
  total int;
  last_day date;
begin
  if auth.uid() is null or not is_member(p_group, auth.uid()) then raise exception 'Groupe introuvable.'; end if;
  select created_at::date into created from groups where id = p_group;
  select count(*), max(day) into total, last_day from (
    select s.day::date as day
    from generate_series(created::timestamp, d_today::timestamp, interval '1 day') s (day)
    join group_members gm on gm.group_id = p_group and gm.joined_at::date <= s.day::date
    left join waterings w on w.user_id = gm.user_id and w.day = s.day::date
    group by s.day
    having count(gm.user_id) >= 2 and count(w.user_id) = count(gm.user_id)
  ) perfect;
  return json_build_object(
    'days', coalesce(total, 0),
    'last_day', last_day,
    'watered_today', coalesce((
      select json_agg(gm.user_id) from group_members gm
      join waterings w on w.user_id = gm.user_id and w.day = d_today
      where gm.group_id = p_group
    ), '[]'::json)
  );
end $$;

-- Sauvegarde en ligne (comptes sécurisés par e-mail seulement) : les données de l'app, compressées.
create table if not exists public.backups (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  format text not null default 'json' check (format in ('json', 'gz64')),
  data text not null check (char_length(data) <= 8000000),
  size int,
  updated_at timestamptz not null default now()
);
alter table public.backups enable row level security;
drop policy if exists "sauvegarde : lecture de la sienne" on public.backups;
create policy "sauvegarde : lecture de la sienne" on public.backups for select to authenticated using (user_id = auth.uid());
drop policy if exists "sauvegarde : dépôt de la sienne" on public.backups;
create policy "sauvegarde : dépôt de la sienne" on public.backups for insert to authenticated
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
drop policy if exists "sauvegarde : mise à jour de la sienne" on public.backups;
create policy "sauvegarde : mise à jour de la sienne" on public.backups for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
drop policy if exists "sauvegarde : suppression de la sienne" on public.backups;
create policy "sauvegarde : suppression de la sienne" on public.backups for delete to authenticated using (user_id = auth.uid());
revoke all on public.backups from anon, authenticated;
grant select, insert, update, delete on public.backups to authenticated;

-- Statistiques anonymes (désactivables dans l'app) : jours d'ouverture par compte, et compteurs du jour sans compte
-- (onboardings commencés et terminés). Rien de ce que l'utilisateur note n'y figure.
create table if not exists public.app_opens (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.app_opens enable row level security;
revoke all on public.app_opens from anon, authenticated;
create table if not exists private.app_counters (day date not null, kind text not null, n int not null default 0, primary key (day, kind));
-- Qui peut voir le tableau de bord (grow_stats). Pour t'y ajouter, avec ton code ami :
--   insert into private.app_admins select id from public.profiles where code = '123456' on conflict do nothing;
create table if not exists private.app_admins (user_id uuid primary key);
revoke all on all tables in schema private from public, anon, authenticated;

create or replace function public.app_open(p_day date default current_date) returns json
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  insert into app_opens (user_id, day)
    values (auth.uid(), least(greatest(coalesce(p_day, current_date), current_date - 1), current_date + 1))
    on conflict do nothing;
  return json_build_object('ok', true);
end $$;

create or replace function public.app_ping(p_kind text) returns json
language plpgsql security definer set search_path = public, private as $$
begin
  if p_kind is null or p_kind not in ('intro', 'onboarded', 'login') then return null; end if;
  insert into private.app_counters (day, kind, n) values (current_date, p_kind, 1)
    on conflict (day, kind) do update set n = private.app_counters.n + 1;
  return json_build_object('ok', true);
end $$;

-- Tableau de bord : null sauf pour les administrateurs (private.app_admins).
-- Rétention « J+n » : part des comptes revenus au moins une fois n jours ou plus après leur premier jour.
create or replace function public.grow_stats() returns json
language plpgsql stable security definer set search_path = public, private as $$
declare
  ret json;
begin
  if auth.uid() is null or not exists (select 1 from private.app_admins where user_id = auth.uid()) then return null; end if;
  with firsts as (
    select user_id, min(day) as d0, max(day) as d1 from app_opens group by user_id
  ), cohort as (
    select * from firsts where d0 >= current_date - 180
  )
  select json_build_object(
    'd1', json_build_object('n', count(*) filter (where d0 <= current_date - 1), 'back', count(*) filter (where d0 <= current_date - 1 and d1 >= d0 + 1)),
    'd7', json_build_object('n', count(*) filter (where d0 <= current_date - 7), 'back', count(*) filter (where d0 <= current_date - 7 and d1 >= d0 + 7)),
    'd30', json_build_object('n', count(*) filter (where d0 <= current_date - 30), 'back', count(*) filter (where d0 <= current_date - 30 and d1 >= d0 + 30))
  ) into ret from cohort;
  return json_build_object(
    'accounts', (select count(*) from profiles),
    'secured', (select count(*) from auth.users where coalesce(is_anonymous, false) = false),
    'active_1', (select count(distinct user_id) from app_opens where day >= current_date),
    'active_7', (select count(distinct user_id) from app_opens where day >= current_date - 6),
    'active_30', (select count(distinct user_id) from app_opens where day >= current_date - 29),
    'intro_30', (select coalesce(sum(n), 0) from private.app_counters where kind = 'intro' and day >= current_date - 29),
    'onboarded_30', (select coalesce(sum(n), 0) from private.app_counters where kind = 'onboarded' and day >= current_date - 29),
    'retention', ret,
    'watered_7', (select count(*) from waterings where day >= current_date - 6),
    'waterers_7', (select count(distinct user_id) from waterings where day >= current_date - 6),
    'drops_7', (select count(*) from drops where created_at >= now() - interval '7 days'),
    'groups', (select count(*) from groups),
    'stages', (
      select json_build_object(
        'seed', count(*) filter (where coalesce(flame, 0) < 7), 'sprout', count(*) filter (where flame >= 7 and flame < 30),
        'shrub', count(*) filter (where flame >= 30 and flame < 90), 'tree', count(*) filter (where flame >= 90 and flame < 180),
        'oak', count(*) filter (where flame >= 180 and flame < 365), 'world', count(*) filter (where flame >= 365))
      from profiles where flame_date >= current_date - 2
    )
  );
end $$;

revoke execute on function public.sync_waterings(date, date[]), public.are_close(uuid, uuid), public.send_drop(uuid, date),
  public.take_drops(), public.group_tree(uuid, date), public.app_open(date), public.grow_stats(), public.app_ping(text) from public, anon;
grant execute on function public.sync_waterings(date, date[]), public.are_close(uuid, uuid), public.send_drop(uuid, date),
  public.take_drops(), public.group_tree(uuid, date), public.app_open(date), public.grow_stats() to authenticated;
-- Compteurs d'onboarding : appelés avant la création du compte.
grant execute on function public.app_ping(text) to anon, authenticated;

-- --- Feed : ce que l'on partage avec tous ses amis (cartes, réactions, commentaires) ---------------
create table if not exists public.posts (
  id bigint generated always as identity primary key,
  author uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  payload jsonb check (payload is null or (jsonb_typeof(payload) = 'object' and pg_column_size(payload) < 16384)),
  reactions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists posts_author on public.posts (author, id desc);
-- Publication modifiée après coup (voir edit_post).
alter table public.posts add column if not exists edited_at timestamptz;
create table if not exists public.post_comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts (id) on delete cascade,
  author uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post on public.post_comments (post_id, id);
-- Réactions datées (pour l'onglet Notifications et les notifications push). posts.reactions reste la référence
-- pour l'affichage ; cette table n'est lue et écrite que par les fonctions ci-dessous (aucun accès direct).
create table if not exists public.post_reactions (
  post_id bigint not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_reactions_user on public.post_reactions (user_id, created_at desc);
alter table public.post_reactions enable row level security;
revoke all on public.post_reactions from anon, authenticated;

-- Une publication est visible par son auteur et ses amis.
create or replace function public.can_see_post(p_post bigint, u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts p where p.id = p_post and (p.author = u or are_friends(p.author, u)));
$$;

alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
drop policy if exists "publications : lecture par les amis" on public.posts;
create policy "publications : lecture par les amis" on public.posts for select to authenticated
  using (author = auth.uid() or public.are_friends(author, auth.uid()));
drop policy if exists "publications : publier" on public.posts;
create policy "publications : publier" on public.posts for insert to authenticated with check (author = auth.uid());
drop policy if exists "publications : supprimer les siennes" on public.posts;
create policy "publications : supprimer les siennes" on public.posts for delete to authenticated using (author = auth.uid());
drop policy if exists "commentaires : lecture" on public.post_comments;
create policy "commentaires : lecture" on public.post_comments for select to authenticated using (public.can_see_post(post_id, auth.uid()));
drop policy if exists "commentaires : écrire" on public.post_comments;
create policy "commentaires : écrire" on public.post_comments for insert to authenticated
  with check (author = auth.uid() and public.can_see_post(post_id, auth.uid()));
drop policy if exists "commentaires : supprimer" on public.post_comments;
create policy "commentaires : supprimer" on public.post_comments for delete to authenticated
  using (author = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.author = auth.uid()));
revoke all on public.posts, public.post_comments from anon, authenticated;
grant select, delete on public.posts, public.post_comments to authenticated;
grant insert (body, payload) on public.posts to authenticated;
grant insert (post_id, body) on public.post_comments to authenticated;

-- Fil : mes publications et celles de mes amis, les plus récentes d'abord (p_before : pour charger la suite).
create or replace function public.my_feed(p_before bigint default null, p_limit int default 30) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.id desc), '[]'::json) from (
    select p.id, p.author, pr.name, pr.avatar_url, p.body, p.payload, p.reactions, p.created_at, p.edited_at,
      (select count(*) from post_comments c where c.post_id = p.id)::int as comments
    from posts p join profiles pr on pr.id = p.author
    where (p.author = auth.uid() or are_friends(p.author, auth.uid()))
      and (p_before is null or p.id < p_before)
    order by p.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 50)
  ) x;
$$;

-- Commentaires d'une publication (avec le prénom et la photo de leur auteur).
create or replace function public.post_comments_of(p_post bigint) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', c.id, 'author', c.author, 'name', pr.name, 'avatar_url', pr.avatar_url,
    'body', c.body, 'created_at', c.created_at) order by c.id), '[]'::json)
  from post_comments c join profiles pr on pr.id = c.author
  where c.post_id = p_post and can_see_post(p_post, auth.uid());
$$;

-- Réagir à une publication (le même émoji retire la réaction). Renvoie les réactions à jour.
create or replace function public.react_post(p_id bigint, p_emoji text) returns json
language plpgsql security definer set search_path = public as $$
declare
  me text := auth.uid()::text;
  result jsonb;
begin
  if p_emoji is not null and (char_length(p_emoji) = 0 or char_length(p_emoji) > 16) then raise exception 'Réaction invalide.'; end if;
  if not can_see_post(p_id, auth.uid()) then raise exception 'Publication introuvable.'; end if;
  update posts set reactions = case when p_emoji is null or reactions ->> me = p_emoji then reactions - me else reactions || jsonb_build_object(me, p_emoji) end
  where id = p_id returning reactions into result;
  -- Trace datée : ajoutée ou mise à jour, retirée avec la réaction.
  if result ? me then
    insert into post_reactions (post_id, user_id, emoji) values (p_id, auth.uid(), result ->> me)
    on conflict (post_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  else
    delete from post_reactions where post_id = p_id and user_id = auth.uid();
  end if;
  return result::json;
end $$;

-- Onglet Notifications du feed, les plus récentes d'abord :
--   'react'   un ami a réagi à ma publication
--   'comment' un ami a commenté ma publication
--   'reply'   un ami a commenté après moi une publication que j'ai commentée
--   'post'    un ami a publié
-- post_author : pour ouvrir les commentaires ; post_body : extrait de la publication concernée.
create or replace function public.feed_activity(p_limit int default 60) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.at desc), '[]'::json) from (
    select * from (
      select 'react' as kind, p.id as post_id, p.author as post_author, left(p.body, 90) as post_body,
        r.user_id as actor, pr.name, pr.avatar_url, r.emoji, null::text as body, r.created_at as at
      from post_reactions r join posts p on p.id = r.post_id join profiles pr on pr.id = r.user_id
      where p.author = auth.uid() and r.user_id <> auth.uid()
      union all
      select 'comment', p.id, p.author, left(p.body, 90), c.author, pr.name, pr.avatar_url, null, left(c.body, 160), c.created_at
      from post_comments c join posts p on p.id = c.post_id join profiles pr on pr.id = c.author
      where p.author = auth.uid() and c.author <> auth.uid()
      union all
      select 'reply', p.id, p.author, left(p.body, 90), c.author, pr.name, pr.avatar_url, null, left(c.body, 160), c.created_at
      from post_comments c join posts p on p.id = c.post_id join profiles pr on pr.id = c.author
      where p.author <> auth.uid() and c.author <> auth.uid() and are_friends(p.author, auth.uid())
        and exists (select 1 from post_comments mine where mine.post_id = c.post_id and mine.author = auth.uid() and mine.id < c.id)
      union all
      select 'post', p.id, p.author, left(p.body, 90), p.author, pr.name, pr.avatar_url, null, null, p.created_at
      from posts p join profiles pr on pr.id = p.author
      where p.author <> auth.uid() and are_friends(p.author, auth.uid()) and p.created_at > now() - interval '30 days'
    ) u
    where u.at > now() - interval '60 days'
    order by u.at desc
    limit least(greatest(coalesce(p_limit, 60), 1), 100)
  ) x;
$$;

revoke execute on function public.can_see_post(bigint, uuid), public.my_feed(bigint, int), public.post_comments_of(bigint), public.react_post(bigint, text),
  public.feed_activity(int) from public, anon;
grant execute on function public.can_see_post(bigint, uuid), public.my_feed(bigint, int), public.post_comments_of(bigint), public.react_post(bigint, text),
  public.feed_activity(int) to authenticated;

-- --- Discussions effacées, streak à deux, vitrine du profil --------------------------------------

-- Vitrine : ce que l'utilisateur choisit de montrer à ses amis sur son profil (plante, objectifs, cibles). Vide par défaut.
alter table public.profiles add column if not exists showcase jsonb
  check (showcase is null or (jsonb_typeof(showcase) = 'object' and pg_column_size(showcase) < 4096));
grant update (showcase) on public.profiles to authenticated;

-- Discussion effacée de son côté : les messages plus anciens ne s'affichent plus (l'autre les garde).
-- peer = l'ami ou le groupe.
create table if not exists public.chat_clears (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  peer uuid not null,
  cleared_at timestamptz not null default now(),
  primary key (user_id, peer)
);
alter table public.chat_clears enable row level security;
drop policy if exists "effacements : lecture des siens" on public.chat_clears;
create policy "effacements : lecture des siens" on public.chat_clears for select to authenticated using (user_id = auth.uid());
revoke all on public.chat_clears from anon, authenticated;
grant select on public.chat_clears to authenticated;

create or replace function public.clear_chat(p_peer uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté.'; end if;
  insert into chat_clears (user_id, peer, cleared_at) values (auth.uid(), p_peer, now())
    on conflict (user_id, peer) do update set cleared_at = now();
  -- Plus rien de non lu dans ce qui vient d'être effacé
  update messages set read_at = now(), updated_at = now() where recipient = auth.uid() and sender = p_peer and read_at is null;
  update group_members set last_read_at = now() where group_id = p_peer and user_id = auth.uid();
  return json_build_object('ok', true);
end $$;

-- Streak à deux : une graine commune avec un ami, qui pousse les jours où vous arrosez tous les deux.
create table if not exists public.duos (
  a uuid not null references public.profiles (id) on delete cascade,
  b uuid not null references public.profiles (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
alter table public.duos enable row level security;
drop policy if exists "duos : lecture des siens" on public.duos;
create policy "duos : lecture des siens" on public.duos for select to authenticated using (auth.uid() in (a, b));
revoke all on public.duos from anon, authenticated;
grant select on public.duos to authenticated;

create or replace function public.start_duo(p_other uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n int;
begin
  if me is null or p_other is null or p_other = me or not are_friends(me, p_other) then raise exception 'Ami introuvable.'; end if;
  insert into duos (a, b, created_by) values (least(me, p_other), greatest(me, p_other), me) on conflict do nothing;
  get diagnostics n = row_count;
  return json_build_object('status', case when n = 1 then 'started' else 'already' end);
end $$;

create or replace function public.stop_duo(p_other uuid) returns json
language sql security definer set search_path = public as $$
  delete from duos where a = least(auth.uid(), p_other) and b = greatest(auth.uid(), p_other);
  select json_build_object('ok', true);
$$;

-- Jours de la graine à deux : jours, depuis sa création, où les deux ont arrosé ; et qui a arrosé aujourd'hui.
create or replace function public.duo_info(u uuid, v uuid, p_today date default current_date) returns json
language sql stable security definer set search_path = public as $$
  select case when d.a is null then null else json_build_object(
    'since', d.created_at,
    'days', (select count(*) from waterings w1 join waterings w2 on w2.day = w1.day and w2.user_id = v
             where w1.user_id = u and w1.day >= d.created_at::date),
    'me_today', exists (select 1 from waterings where user_id = u and day = p_today),
    'them_today', exists (select 1 from waterings where user_id = v and day = p_today)
  ) end
  from (select 1) x left join duos d on d.a = least(u, v) and d.b = greatest(u, v);
$$;

-- Amis et demandes : dernier message et non lus après l'éventuel effacement, streak à deux, vitrine.
create or replace function public.my_friends() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.sort_at desc nulls last), '[]'::json) from (
    select
      p.id, p.name, p.code, p.avatar_url, f.status,
      case when f.requester = auth.uid() then 'out' else 'in' end as direction,
      case when f.status = 'accepted' and p.share then p.mood end as mood,
      case when f.status = 'accepted' and p.share then p.mood_date end as mood_date,
      case when f.status = 'accepted' and p.share then p.last_workout_at end as last_workout_at,
      case when f.status = 'accepted' and p.share then p.perfect_date end as perfect_date,
      case when f.status = 'accepted' and p.share then p.streak end as streak,
      case when f.status = 'accepted' then p.showcase end as showcase,
      case when f.status = 'accepted' then duo_info(auth.uid(), p.id) end as duo,
      (select count(*) from messages m where m.sender = p.id and m.recipient = auth.uid() and m.read_at is null
         and m.created_at > coalesce(cc.cleared_at, '-infinity'))::int as unread,
      lm.body as last_body, lm.created_at as last_at, (lm.sender = auth.uid()) as last_mine,
      coalesce(lm.created_at, f.accepted_at, f.created_at) as sort_at
    from friendships f
    join profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
    left join chat_clears cc on cc.user_id = auth.uid() and cc.peer = p.id
    left join lateral (
      select m.body, m.created_at, m.sender from messages m
      where ((m.sender = auth.uid() and m.recipient = p.id) or (m.sender = p.id and m.recipient = auth.uid()))
        and m.created_at > coalesce(cc.cleared_at, '-infinity')
      order by m.id desc limit 1
    ) lm on true
    where auth.uid() in (f.requester, f.addressee)
  ) x;
$$;

-- Messages avec un ami, sans ceux effacés de son côté.
create or replace function public.conversation(p_other uuid, p_after bigint default 0, p_since timestamptz default null) returns json
language sql stable security invoker set search_path = public as $$
  select coalesce(json_agg(m order by m.id), '[]'::json) from (
    select id, sender, recipient, body, payload, reactions, created_at, read_at, updated_at, edited_at from messages
    where ((sender = auth.uid() and recipient = p_other) or (sender = p_other and recipient = auth.uid()))
      and (id > coalesce(p_after, 0) or (p_since is not null and updated_at > p_since))
      and created_at > coalesce((select cleared_at from chat_clears where user_id = auth.uid() and peer = p_other), '-infinity')
    order by id desc limit 200
  ) m;
$$;

-- Mes groupes, sans les messages effacés de son côté.
create or replace function public.my_groups() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.sort_at desc), '[]'::json) from (
    select g.id, g.name, g.created_by,
      (select json_agg(json_build_object('id', p.id, 'name', p.name, 'avatar_url', p.avatar_url) order by gm2.joined_at)
         from group_members gm2 join profiles p on p.id = gm2.user_id where gm2.group_id = g.id) as members,
      (select count(*) from messages m where m.group_id = g.id and m.sender <> auth.uid() and m.created_at > gm.last_read_at
         and m.created_at > coalesce(cc.cleared_at, '-infinity'))::int as unread,
      lm.body as last_body, lm.created_at as last_at, lp.name as last_sender, (lm.sender = auth.uid()) as last_mine,
      coalesce(lm.created_at, g.created_at) as sort_at
    from group_members gm
    join groups g on g.id = gm.group_id
    left join chat_clears cc on cc.user_id = auth.uid() and cc.peer = g.id
    left join lateral (select m.body, m.created_at, m.sender from messages m
      where m.group_id = g.id and m.created_at > coalesce(cc.cleared_at, '-infinity') order by m.id desc limit 1) lm on true
    left join profiles lp on lp.id = lm.sender
    where gm.user_id = auth.uid()
  ) x;
$$;

create or replace function public.group_conversation(p_group uuid, p_after bigint default 0, p_since timestamptz default null) returns json
language sql stable security invoker set search_path = public as $$
  select coalesce(json_agg(m order by m.id), '[]'::json) from (
    select id, sender, group_id, body, payload, reactions, created_at, updated_at, edited_at from messages
    where group_id = p_group and (id > coalesce(p_after, 0) or (p_since is not null and updated_at > p_since))
      and created_at > coalesce((select cleared_at from chat_clears where user_id = auth.uid() and peer = p_group), '-infinity')
    order by id desc limit 200
  ) m;
$$;

revoke execute on function public.clear_chat(uuid), public.start_duo(uuid), public.stop_duo(uuid), public.duo_info(uuid, uuid, date) from public, anon;
grant execute on function public.clear_chat(uuid), public.start_duo(uuid), public.stop_duo(uuid) to authenticated;
-- duo_info n'est appelée que par my_friends (sinon on lirait les arrosages de n'importe qui).
revoke execute on function public.duo_info(uuid, uuid, date) from authenticated;

-- --- Messages et publications modifiables -------------------------------------------------------

-- Modifier un message envoyé (par son auteur, tant qu'il peut encore écrire à ce destinataire ou ce groupe).
-- p_body : le texte affiché (bulle, aperçu, notification) ; pour une carte, sa légende ou à défaut son texte de repli.
-- p_note : la légende d'une carte (payload.note), vide pour la retirer. Renvoie le message à jour.
create or replace function public.edit_message(p_id bigint, p_body text, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  m messages%rowtype;
  t text := btrim(coalesce(p_body, ''));
  n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if char_length(t) not between 1 and 1000 or char_length(coalesce(n, '')) > 1000 then raise exception 'Message vide ou trop long.'; end if;
  select * into m from messages where id = p_id and sender = auth.uid();
  if not found or not ((m.group_id is null and are_friends(m.sender, m.recipient)) or (m.group_id is not null and is_member(m.group_id, m.sender))) then
    raise exception 'Message introuvable.';
  end if;
  update messages set
    body = t,
    payload = case when payload is null then null when n is null then payload - 'note' else payload || jsonb_build_object('note', n) end,
    edited_at = now(), updated_at = now()
  where id = p_id
  returning * into m;
  return json_build_object('id', m.id, 'sender', m.sender, 'recipient', m.recipient, 'group_id', m.group_id, 'body', m.body,
    'payload', m.payload, 'reactions', m.reactions, 'created_at', m.created_at, 'read_at', m.read_at,
    'updated_at', m.updated_at, 'edited_at', m.edited_at);
end $$;

-- Modifier une publication (par son auteur) : son texte, ou pour une carte sans texte son texte de repli.
create or replace function public.edit_post(p_id bigint, p_body text) returns json
language plpgsql security definer set search_path = public as $$
declare
  t text := btrim(coalesce(p_body, ''));
  r posts%rowtype;
begin
  if char_length(t) not between 1 and 1000 then raise exception 'Texte vide ou trop long.'; end if;
  update posts set body = t, edited_at = now() where id = p_id and author = auth.uid() returning * into r;
  if not found then raise exception 'Publication introuvable.'; end if;
  return json_build_object('id', r.id, 'body', r.body, 'edited_at', r.edited_at);
end $$;

revoke execute on function public.edit_message(bigint, text, text), public.edit_post(bigint, text) from public, anon;
grant execute on function public.edit_message(bigint, text, text), public.edit_post(bigint, text) to authenticated;

-- --- Fin du repos : notification pendant une séance (téléphone verrouillé) ---------------------------
-- L'app programme une notification pour la fin de chaque repos (fonction Edge « push », event 'rest') et l'annule
-- si le repos est passé ou si l'app est à l'écran à la fin. Une tâche planifiée vérifie toutes les 5 secondes
-- s'il y a un repos qui se termine et appelle alors la fonction Edge, qui envoie la notification.
-- Un repos par utilisateur (le dernier programmé remplace le précédent). Rien n'est exposé à l'app.
create table if not exists private.rest_timers (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  fire_at timestamptz not null,
  body text not null default '',
  endpoint text, -- appareil de la séance (sinon tous ceux de l'utilisateur)
  created_at timestamptz not null default now()
);
create index if not exists rest_timers_fire on private.rest_timers (fire_at);
revoke all on all tables in schema private from public, anon, authenticated;

-- Programme (ou remplace) le repos de cet utilisateur ; une heure absurde l'annule.
create or replace function public.rest_timer_set(p_user uuid, p_at timestamptz, p_body text default '', p_endpoint text default null) returns json
language plpgsql security definer set search_path = public, private as $$
begin
  if p_at is null or p_at < now() - interval '5 seconds' or p_at > now() + interval '30 minutes' then
    delete from private.rest_timers where user_id = p_user;
    return json_build_object('ok', false);
  end if;
  insert into private.rest_timers (user_id, fire_at, body, endpoint)
  values (p_user, p_at, left(coalesce(p_body, ''), 160), left(p_endpoint, 1000))
  on conflict (user_id) do update set fire_at = excluded.fire_at, body = excluded.body, endpoint = excluded.endpoint, created_at = now();
  return json_build_object('ok', true);
end $$;

create or replace function public.rest_timer_clear(p_user uuid) returns json
language sql security definer set search_path = public, private as $$
  delete from private.rest_timers where user_id = p_user;
  select json_build_object('ok', true);
$$;

-- Repos qui se terminent (dans la seconde qui vient : la tâche passe toutes les 5 s), retirés de la liste, avec les
-- appareils à prévenir : celui de la séance, ou tous ceux de l'utilisateur s'il n'est plus abonné.
-- Un repos fini depuis plus de 2 minutes (tâche en retard) est oublié sans notification.
create or replace function public.rest_timers_due() returns json
language plpgsql security definer set search_path = public, private as $$
declare
  result json;
begin
  with due as (
    delete from private.rest_timers where fire_at <= now() + interval '1 second' returning *
  )
  select coalesce(json_agg(json_build_object(
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
    'title', 'Repos terminé ⏱️', 'body', coalesce(nullif(d.body, ''), 'C’est reparti 💪'), 'url', './#/workout', 'tag', 'repos'
  )), '[]'::json) into result
  from due d
  join push_subscriptions s on s.user_id = d.user_id
    and (d.endpoint is null or s.endpoint = d.endpoint
      or not exists (select 1 from push_subscriptions x where x.user_id = d.user_id and x.endpoint = d.endpoint))
  where d.fire_at > now() - interval '2 minutes';
  return result;
end $$;

revoke execute on function public.rest_timer_set(uuid, timestamptz, text, text), public.rest_timer_clear(uuid), public.rest_timers_due()
  from public, anon, authenticated;
grant execute on function public.rest_timer_set(uuid, timestamptz, text, text), public.rest_timer_clear(uuid), public.rest_timers_due()
  to service_role;

-- Appelée par la tâche planifiée : n'appelle la fonction Edge que s'il y a un repos qui se termine.
create or replace function private.rest_tick() returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if exists (select 1 from private.rest_timers where fire_at <= now() + interval '1 second') then
    perform net.http_post(
      url := 'https://yrifaarzepdrzympudfe.supabase.co/functions/v1/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where name = 'cron')),
      body := '{"event":"rest_due"}'::jsonb
    );
  end if;
end $$;
revoke execute on function private.rest_tick() from public, anon, authenticated;

-- Toutes les 5 secondes (pg_cron 1.5+) ; sinon toutes les minutes, moins précis.
do $$
begin
  perform cron.schedule('grow-repos', '5 seconds', 'select private.rest_tick()');
exception when others then
  perform cron.schedule('grow-repos', '* * * * *', 'select private.rest_tick()');
end $$;
-- Le journal des tâches planifiées grossit vite avec une tâche toutes les 5 s : on n'en garde que 2 jours.
select cron.schedule('grow-menage-cron', '17 3 * * *', $job$ delete from cron.job_run_details where end_time < now() - interval '2 days' $job$);
