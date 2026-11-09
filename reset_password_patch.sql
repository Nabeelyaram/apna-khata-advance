-- ==============================================================================
-- APNA KHATA ADVANCE — SECURE PASSWORD & PIN RESET PATCH (v6)
-- Run this in Supabase SQL Editor: https://supabase.com/dashboard/project/yzhrhgcbpbhpotropcbg
-- Enables users to securely reset their forgotten password / PIN
-- ==============================================================================

create or replace function public.app_reset_password(
  input_phone text,
  input_name text default null,
  input_join_code text default null,
  input_new_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  clean_phone text;
  clean_code text;
  clean_name text;
  v_user record;
  v_fam record;
begin
  clean_phone := regexp_replace(input_phone, '[^0-9+]', '', 'g');
  clean_code := upper(trim(coalesce(input_join_code, '')));
  clean_name := lower(trim(coalesce(input_name, '')));

  if length(clean_phone) < 10 then
    return jsonb_build_object('success', false, 'error', 'Sahi mobile number likhein (kam az kam 10 digits)');
  end if;

  if length(coalesce(input_new_password, '')) < 4 then
    return jsonb_build_object('success', false, 'error', 'Naya password kam az kam 4 characters ya digits ka hona chahiye');
  end if;

  -- 1. Find user by mobile number (handles 0300... vs +92300...)
  select id, name, phone, family_id, is_active
  into v_user
  from public.app_users
  where phone = clean_phone and is_active = true;

  if v_user.id is null then
    select id, name, phone, family_id, is_active
    into v_user
    from public.app_users
    where (phone = clean_phone or phone like '%' || right(clean_phone, 10)) and is_active = true
    order by created_at desc
    limit 1;
  end if;

  if v_user.id is null then
    return jsonb_build_object('success', false, 'error', 'Yeh mobile number registered nahi hai. Number check karein.');
  end if;

  -- 2. Lookup family
  select family_name, invite_code into v_fam from public.families where id = v_user.family_id;

  -- 3. Security verification check (Must provide Registered Name OR Family Invite Code)
  if clean_code = '' and clean_name = '' then
    return jsonb_build_object('success', false, 'error', 'Security tasdeeq ke liye apna Registered Naam ya Family Invite Code zaroor darj karein.');
  end if;

  if clean_code != '' and upper(coalesce(v_fam.invite_code, '')) != clean_code then
    return jsonb_build_object('success', false, 'error', 'Family Invite Code record se match nahi ho raha.');
  end if;

  if clean_name != '' and lower(v_user.name) not like '%' || clean_name || '%' and clean_name not like '%' || lower(v_user.name) || '%' then
    return jsonb_build_object('success', false, 'error', 'Aap ka Registered Naam record se match nahi ho raha.');
  end if;

  -- 4. Securely update password using bcrypt
  update public.app_users
  set password_hash = crypt(input_new_password, gen_salt('bf', 8))
  where id = v_user.id;

  -- 5. Invalidate existing sessions for security
  delete from public.app_sessions where user_id = v_user.id;

  return jsonb_build_object(
    'success', true,
    'message', 'Password kamyabi se reset ho gaya hai! Ab naye password se login karein.'
  );
end;
$$;

-- Grant execution permission to anonymous and authenticated users
grant execute on function public.app_reset_password(text, text, text, text) to anon, authenticated;
