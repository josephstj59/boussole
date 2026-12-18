-- ============================================================================
-- Boussole — comptes, synchronisation et Google Agenda (Supabase / PostgreSQL)
--
-- À exécuter dans Supabase : SQL Editor → New query → coller tout ce fichier → Run.
-- Le script est idempotent : vous pouvez le relancer sans effacer les données.
--
-- Tables créées :
--   1. boussole_sync_documents : données Boussole synchronisées (une ligne par
--      clé locale et par compte : favoris, historique, notes, tâches, budgets…).
--   2. boussole_google_calendar : jeton Google Agenda CHIFFRÉ (AES-256-GCM par
--      le Worker Cloudflare) et réglages de synchronisation du compte.
--   3. boussole_calendar_links : correspondance entre un événement Boussole et
--      l'événement Google Agenda créé (empreinte locale + date de mise à jour).
--
-- Sécurité : RLS activée sur les 3 tables. Chaque utilisateur authentifié ne
-- peut lire et modifier que les lignes dont user_id = auth.uid().
-- La clé service_role n'est jamais utilisée par Boussole.
-- ============================================================================

create table if not exists public.boussole_sync_documents (
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_key text not null check (char_length(doc_key) between 1 and 200),
  value text,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  device_id text,
  primary key (user_id, doc_key),
  constraint boussole_sync_documents_value_check
    check ((deleted and value is null) or (not deleted and value is not null))
);

comment on table public.boussole_sync_documents is
  'Boussole : données locales synchronisées par utilisateur (clé localStorage → valeur texte ou suppression).';

create index if not exists boussole_sync_documents_user_updated_idx
  on public.boussole_sync_documents (user_id, updated_at desc);

create table if not exists public.boussole_google_calendar (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token_encrypted text not null,
  scope text not null default '',
  calendar_timezone text not null default 'Europe/Paris',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sync_at timestamptz
);

comment on table public.boussole_google_calendar is
  'Boussole : jeton de rafraîchissement Google Agenda chiffré (AES-256-GCM) et état de connexion.';

create table if not exists public.boussole_calendar_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  local_key text not null check (char_length(local_key) between 1 and 300),
  google_event_id text not null,
  local_hash text not null,
  google_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, local_key)
);

comment on table public.boussole_calendar_links is
  'Boussole : correspondance entre un événement local et sa copie Google Agenda (synchronisation bidirectionnelle).';

create index if not exists boussole_calendar_links_event_idx
  on public.boussole_calendar_links (user_id, google_event_id);

-- Met automatiquement updated_at à l'heure du serveur (aucune confiance dans
-- l'horloge du navigateur pour les conflits de synchronisation).
create or replace function public.boussole_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists boussole_sync_documents_touch on public.boussole_sync_documents;
create trigger boussole_sync_documents_touch
  before insert or update on public.boussole_sync_documents
  for each row execute function public.boussole_touch_updated_at();

drop trigger if exists boussole_google_calendar_touch on public.boussole_google_calendar;
create trigger boussole_google_calendar_touch
  before insert or update on public.boussole_google_calendar
  for each row execute function public.boussole_touch_updated_at();

drop trigger if exists boussole_calendar_links_touch on public.boussole_calendar_links;
create trigger boussole_calendar_links_touch
  before insert or update on public.boussole_calendar_links
  for each row execute function public.boussole_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Sécurité au niveau des lignes (RLS)
-- ---------------------------------------------------------------------------
alter table public.boussole_sync_documents enable row level security;
alter table public.boussole_google_calendar enable row level security;
alter table public.boussole_calendar_links enable row level security;

drop policy if exists "boussole_sync_documents_owner" on public.boussole_sync_documents;
create policy "boussole_sync_documents_owner"
  on public.boussole_sync_documents
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "boussole_google_calendar_owner" on public.boussole_google_calendar;
create policy "boussole_google_calendar_owner"
  on public.boussole_google_calendar
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "boussole_calendar_links_owner" on public.boussole_calendar_links;
create policy "boussole_calendar_links_owner"
  on public.boussole_calendar_links
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Aucun accès anonyme. Seuls les utilisateurs connectés (JWT Supabase) passent.
revoke all on table public.boussole_sync_documents from anon;
revoke all on table public.boussole_google_calendar from anon;
revoke all on table public.boussole_calendar_links from anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.boussole_sync_documents to authenticated;
grant select, insert, update, delete on table public.boussole_google_calendar to authenticated;
grant select, insert, update, delete on table public.boussole_calendar_links to authenticated;
