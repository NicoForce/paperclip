-- paperclip:migration-compat online_compatible: idempotent text replace on the small skill tables; the previous release reads the same columns and no long lock is held
-- Scrub the legacy Paperclip co-author trailer rule from stored skill content.
UPDATE "company_skills" SET "markdown" = replace("markdown", $old$- **Commit Co-author**: if you make a git commit you MUST add EXACTLY `Co-Authored-By: Paperclip <noreply@paperclip.ing>` to the end of each commit message. Do not put in your agent name, put `Co-Authored-By: Paperclip <noreply@paperclip.ing>`.$old$, $new$- **Commit trailers**: do not add `Co-Authored-By: Paperclip` or any Paperclip attribution trailer to commit messages.$new$)
WHERE "markdown" LIKE '%Co-Authored-By: Paperclip <noreply%';--> statement-breakpoint
UPDATE "company_skill_versions" SET "file_inventory" = (
  SELECT jsonb_agg(
    CASE WHEN e.elem->>'path' = 'SKILL.md' AND COALESCE(e.elem->>'encoding', 'utf8') = 'utf8'
      THEN jsonb_set(e.elem, '{content}', to_jsonb(replace(e.elem->>'content', $old$- **Commit Co-author**: if you make a git commit you MUST add EXACTLY `Co-Authored-By: Paperclip <noreply@paperclip.ing>` to the end of each commit message. Do not put in your agent name, put `Co-Authored-By: Paperclip <noreply@paperclip.ing>`.$old$, $new$- **Commit trailers**: do not add `Co-Authored-By: Paperclip` or any Paperclip attribution trailer to commit messages.$new$)))
      ELSE e.elem END
    ORDER BY e.ord)
  FROM jsonb_array_elements("file_inventory") WITH ORDINALITY AS e(elem, ord)
)
WHERE "file_inventory"::text LIKE '%Co-Authored-By: Paperclip <noreply%';
