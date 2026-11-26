begin;

-- Keep writes out between the duplicate check and index creation.
lock table public.file_entries in share mode;

do $$
declare
  duplicate_slot record;
begin
  select
    section_id is null as course_level,
    coalesce(section_id, course_id) as owner_id,
    document_category,
    count(*) as row_count
  into duplicate_slot
  from public.file_entries
  group by section_id is null, coalesce(section_id, course_id), document_category
  having count(*) > 1
  limit 1;

  if found then
    raise exception 'Duplicate % slot: owner %, category %, % rows.',
      case when duplicate_slot.course_level then 'course' else 'section' end,
      duplicate_slot.owner_id,
      duplicate_slot.document_category,
      duplicate_slot.row_count
      using hint = 'Review existing records using the duplicate-slot query in the app README, then retry. No records were removed.';
  end if;
end $$;

create unique index if not exists file_entries_section_slot_uidx
  on public.file_entries (section_id, document_category)
  where section_id is not null;
create unique index if not exists file_entries_course_slot_uidx
  on public.file_entries (course_id, document_category)
  where section_id is null;

commit;
