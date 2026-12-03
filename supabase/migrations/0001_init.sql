-- Snapbite: المخطط الأساسي + RLS
create extension if not exists pgcrypto;

-- ───────── profiles ─────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  sex text check (sex in ('male','female')),
  birth_year int,
  height_cm numeric,
  weight_kg numeric,
  goal text check (goal in ('lose','maintain','gain')) default 'maintain',
  activity text check (activity in ('low','light','moderate','high')) default 'light',
  kcal_goal int not null default 2000,
  protein_goal int not null default 140,
  carbs_goal int not null default 220,
  fat_goal int not null default 65,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────── foods (قاعدة الأكلات، لكل 100 جرام) ─────────
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  name_en text,
  kcal_100 numeric not null,
  protein_100 numeric not null default 0,
  carbs_100 numeric not null default 0,
  fat_100 numeric not null default 0,
  default_grams numeric not null default 100,
  barcode text unique,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index foods_name_idx on public.foods using gin (to_tsvector('simple', name_ar));
create index foods_name_trgm on public.foods (name_ar);

-- ───────── meals + items ─────────
create table public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  eaten_at timestamptz not null default now(),
  meal_type text check (meal_type in ('breakfast','lunch','dinner','snack')),
  title text not null,
  photo_path text,
  source text not null default 'manual' check (source in ('scan','manual','barcode')),
  created_at timestamptz not null default now()
);
create index meals_user_day on public.meals (user_id, eaten_at desc);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references public.meals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  grams numeric not null check (grams > 0),
  kcal numeric not null,
  protein numeric not null default 0,
  carbs numeric not null default 0,
  fat numeric not null default 0,
  food_id uuid references public.foods(id),
  confidence numeric
);
create index meal_items_meal on public.meal_items (meal_id);

-- ───────── وزن ─────────
create table public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  logged_on date not null default current_date,
  weight_kg numeric not null check (weight_kg between 20 and 400),
  unique (user_id, logged_on)
);

-- ───────── scan_usage (الحد اليومي، يكتبه السيرفر فقط) ─────────
create table public.scan_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);

-- ───────── entitlements (يكتبها webhook الخاص بـ RevenueCat فقط) ─────────
create table public.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_premium boolean not null default false,
  expires_at timestamptz,
  product_id text,
  updated_at timestamptz not null default now()
);

-- ───────── مجتمع ─────────
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  meal_id uuid references public.meals(id) on delete set null,
  created_at timestamptz not null default now()
);
create index posts_created on public.posts (created_at desc);

create table public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (post_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  comment_id uuid references public.comments(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);

create table public.blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  primary key (blocker_id, blocked_id)
);

-- عرض عام للمنشورات (اسم العرض + عدد الإعجابات) بدون كشف بيانات خاصة
create or replace view public.feed as
select p.id, p.user_id, p.body, p.created_at,
       coalesce(pr.display_name, 'مستخدم') as author,
       (select count(*) from public.post_likes l where l.post_id = p.id) as likes,
       (select count(*) from public.comments c where c.post_id = p.id) as comments,
       exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()) as liked
from public.posts p
join public.profiles pr on pr.id = p.user_id
where not exists (
  select 1 from public.blocks b
  where b.blocker_id = auth.uid() and b.blocked_id = p.user_id
);

-- ───────── RLS ─────────
alter table public.profiles enable row level security;
alter table public.foods enable row level security;
alter table public.meals enable row level security;
alter table public.meal_items enable row level security;
alter table public.weight_logs enable row level security;
alter table public.scan_usage enable row level security;
alter table public.entitlements enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;

create policy "profiles self read" on public.profiles for select using (auth.uid() = id);
create policy "profiles self update" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
-- اسم العرض للمجتمع: القراءة عبر view feed (security definer by default owner)، لا نفتح profiles.

create policy "foods read" on public.foods for select using (auth.role() = 'authenticated');
create policy "foods insert own" on public.foods for insert with check (auth.uid() = created_by);

create policy "meals own" on public.meals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "meal_items own" on public.meal_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "weight own" on public.weight_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- scan_usage و entitlements: قراءة فقط للمستخدم، الكتابة من service role
create policy "usage read" on public.scan_usage for select using (auth.uid() = user_id);
create policy "entitlement read" on public.entitlements for select using (auth.uid() = user_id);

create policy "posts read" on public.posts for select using (auth.role() = 'authenticated');
create policy "posts insert" on public.posts for insert with check (auth.uid() = user_id);
create policy "posts delete own" on public.posts for delete using (auth.uid() = user_id);

create policy "likes read" on public.post_likes for select using (auth.role() = 'authenticated');
create policy "likes own insert" on public.post_likes for insert with check (auth.uid() = user_id);
create policy "likes own delete" on public.post_likes for delete using (auth.uid() = user_id);

create policy "comments read" on public.comments for select using (auth.role() = 'authenticated');
create policy "comments insert" on public.comments for insert with check (auth.uid() = user_id);
create policy "comments delete own" on public.comments for delete using (auth.uid() = user_id);

create policy "reports insert" on public.reports for insert with check (auth.uid() = reporter_id);
create policy "blocks own" on public.blocks for all using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

-- ───────── دالة الحد اليومي (ذرّية، تُستدعى من Edge Function بـ service role) ─────────
create or replace function public.consume_scan(p_user uuid, p_limit int)
returns table (allowed boolean, used int)
language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  insert into scan_usage (user_id, day, count) values (p_user, current_date, 0)
  on conflict (user_id, day) do nothing;

  update scan_usage set count = count + 1
  where user_id = p_user and day = current_date and (p_limit < 0 or count < p_limit)
  returning count into v_count;

  if v_count is null then
    select count into v_count from scan_usage where user_id = p_user and day = current_date;
    return query select false, v_count;
  else
    return query select true, v_count;
  end if;
end $$;
revoke all on function public.consume_scan(uuid, int) from public, anon, authenticated;
grant execute on function public.consume_scan(uuid, int) to service_role;

-- رد الاستخدام لو فشل التحليل (حتى لا يخسر المستخدم مسحة)
create or replace function public.refund_scan(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update scan_usage set count = greatest(count - 1, 0) where user_id = p_user and day = current_date;
$$;
revoke all on function public.refund_scan(uuid) from public, anon, authenticated;
grant execute on function public.refund_scan(uuid) to service_role;

-- ───────── storage: صور الوجبات (خاصة) ─────────
insert into storage.buckets (id, name, public) values ('meal-photos', 'meal-photos', false)
on conflict (id) do nothing;
create policy "meal photos own" on storage.objects for all
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────── بيانات أولية: أكلات مصرية شائعة (لكل 100 جرام، تقديرية، راجعها) ─────────
insert into public.foods (name_ar, name_en, kcal_100, protein_100, carbs_100, fat_100, default_grams) values
 ('كشري', 'Koshari', 150, 4.5, 27, 2.8, 350),
 ('فول مدمس', 'Ful medames', 110, 7, 16, 2, 200),
 ('طعمية', 'Ta''amiya', 333, 13, 31, 18, 60),
 ('أرز أبيض مطبوخ', 'Cooked white rice', 130, 2.7, 28, 0.3, 150),
 ('عيش بلدي', 'Baladi bread', 270, 9, 55, 1.5, 80),
 ('فراخ مشوية', 'Grilled chicken', 190, 29, 0, 8, 150),
 ('كفتة مشوية', 'Grilled kofta', 250, 18, 3, 18, 120),
 ('ملوخية', 'Molokhia', 60, 4, 6, 2.5, 200),
 ('محشي كرنب', 'Stuffed cabbage', 140, 4, 22, 4, 150),
 ('بطاطس محمرة', 'Fried potatoes', 312, 3.4, 41, 15, 120),
 ('سلطة خضراء', 'Green salad', 25, 1.2, 4, 0.3, 120),
 ('مكرونة بالصلصة', 'Pasta with sauce', 160, 5, 30, 2, 250),
 ('بيضة مسلوقة', 'Boiled egg', 155, 13, 1.1, 11, 50),
 ('جبنة قريش', 'Areesh cheese', 72, 12, 3.5, 1, 100),
 ('زبادي', 'Yogurt', 61, 3.5, 4.7, 3.3, 150),
 ('موزة', 'Banana', 89, 1.1, 23, 0.3, 120);
