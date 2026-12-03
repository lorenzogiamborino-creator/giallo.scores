-- Aggregate-only ranking of teams with saved favorites.
-- It never returns account IDs, emails, or profile names.
-- Small groups are suppressed until at least three accounts favor a team.
begin;

create or replace function public.get_favorite_team_ranking()
returns table (
  rank bigint,
  team_id bigint,
  team_name text,
  fan_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with totals as (
    select f.team_id, max(f.team_name) as team_name, count(*)::bigint as fan_count
    from public.favorites as f
    group by f.team_id
    having count(*) >= 3
  )
  select dense_rank() over (order by t.fan_count desc) as rank,
         t.team_id,
         t.team_name,
         t.fan_count
  from totals as t
  order by t.fan_count desc, t.team_name asc
  limit 50;
$$;

revoke all on function public.get_favorite_team_ranking() from public, anon;
grant execute on function public.get_favorite_team_ranking() to authenticated;

commit;
