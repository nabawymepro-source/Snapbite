-- Snapbite: تصليحات بعد المراجعة الأولى. آمن يتشغّل بعد 0001.

-- ───────── 1) قاعدة الأكلات يكتبها السيرفر بس ─────────
-- قبل كده أي مستخدم كان يقدر يضيف أكلة للقاعدة العامة، والأكلات دي بتدخل في مطابقة
-- نتايج المسح عند كل المستخدمين. الإضافة دلوقتي من لوحة Supabase أو بالـ service role.
drop policy if exists "foods insert own" on public.foods;

-- ───────── 2) اليوم بتوقيت مصر بدل UTC ─────────
-- الحد اليومي للمسح كان بيتصفّر الساعة 2–3 الفجر بتوقيت مصر.
create or replace function public.app_today() returns date
language sql stable as $$ select (now() at time zone 'Africa/Cairo')::date $$;

create or replace function public.consume_scan(p_user uuid, p_limit int)
returns table (allowed boolean, used int)
language plpgsql security definer set search_path = public as $$
declare v_count int; v_day date := public.app_today();
begin
  insert into scan_usage (user_id, day, count) values (p_user, v_day, 0)
  on conflict (user_id, day) do nothing;

  update scan_usage set count = count + 1
  where user_id = p_user and day = v_day and (p_limit < 0 or count < p_limit)
  returning count into v_count;

  if v_count is null then
    select count into v_count from scan_usage where user_id = p_user and day = v_day;
    return query select false, v_count;
  else
    return query select true, v_count;
  end if;
end $$;
revoke all on function public.consume_scan(uuid, int) from public, anon, authenticated;
grant execute on function public.consume_scan(uuid, int) to service_role;

create or replace function public.refund_scan(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update scan_usage set count = greatest(count - 1, 0) where user_id = p_user and day = public.app_today();
$$;
revoke all on function public.refund_scan(uuid) from public, anon, authenticated;
grant execute on function public.refund_scan(uuid) to service_role;

-- عدد مسحات المستخدم النهارده (بنفس تعريف اليوم اللي السيرفر بيستخدمه)
create or replace function public.scans_used_today() returns int
language sql stable set search_path = public as $$
  select coalesce((select count from scan_usage where user_id = auth.uid() and day = public.app_today()), 0);
$$;
revoke all on function public.scans_used_today() from public, anon;
grant execute on function public.scans_used_today() to authenticated;

-- ───────── 3) بحث عربي يتجاهل الهمزات والتشكيل والتاء المربوطة و"ال" ─────────
-- لازم تفضل متطابقة مع normAr في supabase/functions/_shared/logic.ts
create or replace function public.norm_ar(s text) returns text
language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(
    translate(lower(coalesce(s, '')), 'أإآةى', 'اااهي'),
    '[ً-ْـ]', '', 'g'),
    '(^|\s)ال(\S{2,})', '\1\2', 'g'),
    '\s+', ' ', 'g'));
$$;

create or replace function public.search_foods(q text)
returns setof public.foods
language sql stable set search_path = public as $$
  select f.* from public.foods f
  where public.norm_ar(f.name_ar) like '%' || public.norm_ar(q) || '%'
     or f.name_en ilike '%' || trim(q) || '%'
  order by public.norm_ar(f.name_ar) = public.norm_ar(q) desc,
           public.norm_ar(f.name_ar) like public.norm_ar(q) || '%' desc,
           f.name_ar
  limit 15;
$$;
revoke all on function public.search_foods(text) from public, anon;
grant execute on function public.search_foods(text) to authenticated;

-- ───────── 4) المجتمع مش مقروء من غير تسجيل دخول ─────────
-- الـ view بيشتغل بصلاحيات صاحبه (عشان يجيب اسم العرض من profiles)، فكان ممكن
-- يتقري بالمفتاح العام من غير حساب.
create or replace view public.feed as
select p.id, p.user_id, p.body, p.created_at,
       coalesce(pr.display_name, 'مستخدم') as author,
       (select count(*) from public.post_likes l where l.post_id = p.id) as likes,
       (select count(*) from public.comments c where c.post_id = p.id) as comments,
       exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()) as liked
from public.posts p
join public.profiles pr on pr.id = p.user_id
where auth.uid() is not null
  and not exists (
    select 1 from public.blocks b
    where b.blocker_id = auth.uid() and b.blocked_id = p.user_id
  );
revoke all on public.feed from anon;
