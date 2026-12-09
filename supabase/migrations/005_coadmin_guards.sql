-- ============================================================================
-- NEXORA TRYOUT V2 — PATCH 005 (OPSIONAL / PENGAMAN TAMBAHAN DATABASE):
-- Kunci level database agar Co-Admin tidak bisa mengubah checkout_url produk
-- maupun mempromosikan kolom role pada tabel profiles secara langsung.
-- ============================================================================

-- 1. Cegah siapa pun selain Admin Utama / service_role mengubah kolom role di profiles
create or replace function public.guard_profile_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if coalesce(auth.role(), '') <> 'service_role'
       and not public.is_owner_admin()
       and session_user not in ('postgres', 'supabase_admin') then
      raise exception 'Hanya Admin Utama yang dapat mengubah peran pengguna.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role_change on public.profiles;
create trigger trg_guard_profile_role_change
  before update on public.profiles
  for each row execute function public.guard_profile_role_change();

-- 2. Cegah Co-Admin mengubah checkout_url di tabel payment_products
create or replace function public.guard_coadmin_product_url()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.checkout_url, '') <> ''
       and coalesce(auth.role(), '') <> 'service_role'
       and not public.is_owner_admin()
       and session_user not in ('postgres', 'supabase_admin') then
      raise exception 'Co-Admin tidak diizinkan mengisi atau mengubah URL checkout produk.';
    end if;
  elsif tg_op = 'UPDATE' then
    if coalesce(new.checkout_url, '') is distinct from coalesce(old.checkout_url, '')
       and coalesce(auth.role(), '') <> 'service_role'
       and not public.is_owner_admin()
       and session_user not in ('postgres', 'supabase_admin') then
      raise exception 'Hanya Admin Utama yang dapat mengubah URL checkout produk.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_coadmin_product_url on public.payment_products;
create trigger trg_guard_coadmin_product_url
  before insert or update on public.payment_products
  for each row execute function public.guard_coadmin_product_url();
