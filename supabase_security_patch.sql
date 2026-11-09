-- ==============================================================================
-- APNA KHATA ADVANCE — PRODUCTION SECURITY HARDENING PATCH (v5)
-- Based on: "5 Security Checks Before You Launch Your App"
-- Fixes: Critical Supabase RLS Data Leak, IDOR Vulnerabilities, and Session Exposure
-- ==============================================================================

-- 1. SECURE APP_SESSIONS TABLE (PREVENTS TOKEN HIJACKING)
alter table public.app_sessions enable row level security;
revoke all on public.app_sessions from anon, authenticated;

-- Ensure sessions can only be read/written by secure RPC functions
drop policy if exists sessions_isolation on public.app_sessions;
create policy sessions_isolation on public.app_sessions for all using (false);


-- 2. SECURE APP_USERS TABLE (PREVENTS PHONE & BCRYPT HASH DUMP)
alter table public.app_users enable row level security;

drop policy if exists users_select on public.app_users;
drop policy if exists users_insert on public.app_users;
drop policy if exists users_update on public.app_users;
drop policy if exists users_delete on public.app_users;

-- Users can only see themselves and their own verified family members
create policy users_select on public.app_users for select using (
  id = public.current_app_user_id()
  or (family_id is not null and family_id = public.current_app_family_id() and is_active = true)
);

-- Users can only update their own profile (avatar, name)
create policy users_update on public.app_users for update using (
  id = public.current_app_user_id()
) with check (
  id = public.current_app_user_id()
);

-- Direct user creation and deletion MUST happen via app_register and app_delete_profile RPCs
create policy users_insert on public.app_users for insert with check (false);
create policy users_delete on public.app_users for delete using (false);


-- 3. SECURE KHATA_ENTRIES (PREVENTS LOAN/FINANCE DATA THEFT & IDOR DELETION)
alter table public.khata_entries enable row level security;

drop policy if exists khata_select on public.khata_entries;
drop policy if exists khata_insert on public.khata_entries;
drop policy if exists khata_update on public.khata_entries;
drop policy if exists khata_delete on public.khata_entries;

-- User can only view their own private entries OR shared entries of their own family
create policy khata_select on public.khata_entries for select using (
  (user_id = public.current_app_user_id())
  or
  (family_id is not null and family_id = public.current_app_family_id() and is_private = false)
);

-- User can only insert entries under their own authenticated user_id
create policy khata_insert on public.khata_entries for insert with check (
  user_id = public.current_app_user_id()
  and (family_id is null or family_id = public.current_app_family_id())
);

-- User can only update their own entries or shared family entries
create policy khata_update on public.khata_entries for update using (
  user_id = public.current_app_user_id()
  or (family_id is not null and family_id = public.current_app_family_id() and is_private = false)
);

-- Only entry owner can delete their entry (Blocks IDOR attacks)
create policy khata_delete on public.khata_entries for delete using (
  user_id = public.current_app_user_id()
);


-- 4. SECURE HOUSEHOLD_FINANCE (AAMDAN & KHARCH)
alter table public.household_finance enable row level security;

drop policy if exists hf_select on public.household_finance;
drop policy if exists hf_insert on public.household_finance;
drop policy if exists hf_update on public.household_finance;
drop policy if exists hf_delete on public.household_finance;

create policy hf_select on public.household_finance for select using (
  (user_id = public.current_app_user_id())
  or
  (family_id is not null and family_id = public.current_app_family_id() and is_private = false)
);

create policy hf_insert on public.household_finance for insert with check (
  user_id = public.current_app_user_id()
  and (family_id is null or family_id = public.current_app_family_id())
);

create policy hf_update on public.household_finance for update using (
  user_id = public.current_app_user_id()
  or (family_id is not null and family_id = public.current_app_family_id() and is_private = false)
);

create policy hf_delete on public.household_finance for delete using (
  user_id = public.current_app_user_id()
);


-- 5. SECURE COMMITTEES (KAMETI GROUPS & RECORDS)
alter table public.committees enable row level security;
alter table public.committee_records enable row level security;

drop policy if exists comm_select on public.committees;
drop policy if exists comm_insert on public.committees;
drop policy if exists comm_update on public.committees;
drop policy if exists comm_delete on public.committees;

create policy comm_select on public.committees for select using (
  (user_id = public.current_app_user_id())
  or
  (family_id is not null and family_id = public.current_app_family_id() and is_private = false)
);

create policy comm_insert on public.committees for insert with check (
  user_id = public.current_app_user_id()
  and (family_id is null or family_id = public.current_app_family_id())
);

create policy comm_update on public.committees for update using (
  user_id = public.current_app_user_id()
);

create policy comm_delete on public.committees for delete using (
  user_id = public.current_app_user_id()
);

drop policy if exists cr_select on public.committee_records;
drop policy if exists cr_insert on public.committee_records;
drop policy if exists cr_update on public.committee_records;
drop policy if exists cr_delete on public.committee_records;

create policy cr_select on public.committee_records for select using (
  exists (
    select 1 from public.committees c
    where c.id = committee_id
    and (c.user_id = public.current_app_user_id() or (c.family_id = public.current_app_family_id() and c.is_private = false))
  )
);

create policy cr_insert on public.committee_records for insert with check (
  user_id = public.current_app_user_id()
);

create policy cr_update on public.committee_records for update using (
  user_id = public.current_app_user_id()
);

create policy cr_delete on public.committee_records for delete using (
  user_id = public.current_app_user_id()
);


-- 6. SECURE FAMILIES & MONTHLY ROLLOVERS
alter table public.families enable row level security;
alter table public.month_rollovers enable row level security;

drop policy if exists fam_select on public.families;
drop policy if exists fam_insert on public.families;
drop policy if exists fam_update on public.families;
drop policy if exists fam_delete on public.families;

create policy fam_select on public.families for select using (
  id = public.current_app_family_id()
);

create policy fam_insert on public.families for insert with check (false);
create policy fam_update on public.families for update using (false);
create policy fam_delete on public.families for delete using (false);

drop policy if exists roll_select on public.month_rollovers;
drop policy if exists roll_insert on public.month_rollovers;
drop policy if exists roll_update on public.month_rollovers;
drop policy if exists roll_delete on public.month_rollovers;

create policy roll_select on public.month_rollovers for select using (
  user_id = public.current_app_user_id()
  or family_id = public.current_app_family_id()
);

create policy roll_insert on public.month_rollovers for insert with check (
  user_id = public.current_app_user_id()
);

create policy roll_update on public.month_rollovers for update using (
  user_id = public.current_app_user_id()
);

create policy roll_delete on public.month_rollovers for delete using (
  user_id = public.current_app_user_id()
);
