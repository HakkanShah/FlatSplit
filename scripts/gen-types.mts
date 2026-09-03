/**
 * Generate `lib/supabase/database.types.ts` from the migrations themselves.
 *
 * The canonical tool is `supabase gen types typescript`, which needs Docker or
 * a linked cloud project. This script gets the same answer from the same
 * source of truth by applying `supabase/migrations/` to an in-process Postgres
 * (PGlite) and introspecting the result -- so the types cannot drift from the
 * schema even before the project is linked.
 *
 *   npm run db:types:local   -- this script, no Docker needed
 *   npm run db:types         -- the real Supabase generator, once linked
 *
 * Both should produce equivalent types. If they ever disagree, the Supabase
 * one wins and this script needs fixing.
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { createTestDb } from "../lib/db/test-harness.ts";

type ColumnRow = {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: "YES" | "NO";
  has_default: boolean;
  is_generated: boolean;
  relkind: string;
};

type EnumRow = { enum_name: string; labels: string[] };

type RelationshipRow = {
  constraint_name: string;
  table_name: string;
  columns: string[];
  referenced_relation: string;
  referenced_columns: string[];
  is_one_to_one: boolean;
};

type FunctionRow = {
  function_name: string;
  arg_names: string[];
  arg_types: string[];
  return_type: string;
  returns_set: boolean;
};

/** Postgres type -> TypeScript type. Anything unmapped falls back to `unknown`. */
function tsType(udt: string, enums: Map<string, string[]>): string {
  if (enums.has(udt)) return `Database["public"]["Enums"]["${udt}"]`;

  switch (udt) {
    case "uuid":
    case "text":
    case "varchar":
    case "bpchar":
    case "date":
    case "timestamptz":
    case "timestamp":
    case "time":
    case "daterange":
      return "string";

    // int8 crosses the wire from PostgREST as a JSON number. Every `*_paise`
    // column is one, and every one of them is converted to `Paise` at the
    // data-access boundary before any arithmetic touches it.
    case "int2":
    case "int4":
    case "int8":
    case "float4":
    case "float8":
    case "numeric":
      return "number";

    case "bool":
      return "boolean";

    case "json":
    case "jsonb":
      return "Json";

    case "_text":
      return "string[]";
    case "_uuid":
      return "string[]";

    default:
      return "unknown";
  }
}

const HEADER = `/**
 * Generated from supabase/migrations. Do not edit by hand.
 *
 * Regenerate with:
 *   npm run db:types:local   (no Docker -- applies the migrations to PGlite)
 *   npm run db:types         (the canonical Supabase generator, once linked)
 *
 * Note on money: every \`*_paise\` column is a Postgres \`bigint\` and appears
 * here as \`number\`, because that is what PostgREST puts on the wire. It is
 * converted to the branded \`Paise\` type at the data-access boundary
 * (\`lib/supabase/rows.ts\`) and must never be used in arithmetic before then.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];
`;

async function main(): Promise<void> {
  const t = await createTestDb();

  const enumRows = await t.query<EnumRow>(`
    select ty.typname as enum_name,
           array_agg(e.enumlabel order by e.enumsortorder) as labels
    from pg_type ty
    join pg_enum e on e.enumtypid = ty.oid
    join pg_namespace n on n.oid = ty.typnamespace
    where n.nspname = 'public'
    group by ty.typname
    order by ty.typname
  `);
  const enums = new Map(enumRows.map((r) => [r.enum_name, r.labels]));

  const columns = await t.query<ColumnRow>(`
    select c.relname as table_name,
           a.attname as column_name,
           format_type(a.atttypid, a.atttypmod) as data_type,
           ty.typname as udt_name,
           case when a.attnotnull then 'NO' else 'YES' end as is_nullable,
           (pg_get_expr(ad.adbin, ad.adrelid) is not null) as has_default,
           (a.attgenerated <> '') as is_generated,
           c.relkind::text as relkind
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_type ty on ty.oid = a.atttypid
    left join pg_attrdef ad on ad.adrelid = c.oid and ad.adnum = a.attnum
    where n.nspname = 'public'
      and c.relkind in ('r', 'v')
      and a.attnum > 0
      and not a.attisdropped
    order by c.relname, a.attnum
  `);

  const functions = await t.query<FunctionRow>(`
    select p.proname as function_name,
           coalesce(p.proargnames, array[]::text[]) as arg_names,
           coalesce(
             (select array_agg(ty.typname order by ord)
              from unnest(p.proargtypes) with ordinality as a(oid, ord)
              join pg_type ty on ty.oid = a.oid),
             array[]::text[]
           ) as arg_types,
           rt.typname as return_type,
           p.proretset as returns_set
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_type rt on rt.oid = p.prorettype
    where n.nspname = 'public'
      and p.prokind = 'f'
    order by p.proname
  `);

  // Foreign keys, so PostgREST's embedded selects (`meals ( meal_line_items
  // ( ... ) )`) resolve to real types instead of a "could not find the
  // relation" error type.
  const relationships = await t.query<RelationshipRow>(`
    select con.conname as constraint_name,
           src.relname as table_name,
           (select array_agg(a.attname order by k.ord)
            from unnest(con.conkey) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum) as columns,
           tgt.relname as referenced_relation,
           (select array_agg(a.attname order by k.ord)
            from unnest(con.confkey) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum) as referenced_columns,
           exists (
             select 1 from pg_index i
             where i.indrelid = con.conrelid
               and i.indisunique
               and i.indkey::int2[] @> con.conkey
               and con.conkey @> i.indkey::int2[]
           ) as is_one_to_one
    from pg_constraint con
    join pg_class src on src.oid = con.conrelid
    join pg_class tgt on tgt.oid = con.confrelid
    join pg_namespace n on n.oid = src.relnamespace
    where con.contype = 'f' and n.nspname = 'public'
    order by src.relname, con.conname
  `);

  const relsByTable = new Map<string, RelationshipRow[]>();
  for (const rel of relationships) {
    const list = relsByTable.get(rel.table_name) ?? [];
    list.push(rel);
    relsByTable.set(rel.table_name, list);
  }

  const renderRelationships = (name: string): string[] => {
    const rels = relsByTable.get(name) ?? [];
    if (rels.length === 0) return ["        Relationships: [];"];

    const body = rels.map(
      (r) =>
        `          {\n` +
        `            foreignKeyName: ${JSON.stringify(r.constraint_name)};\n` +
        `            columns: [${r.columns.map((c) => JSON.stringify(c)).join(", ")}];\n` +
        `            isOneToOne: ${r.is_one_to_one};\n` +
        `            referencedRelation: ${JSON.stringify(r.referenced_relation)};\n` +
        `            referencedColumns: [${r.referenced_columns.map((c) => JSON.stringify(c)).join(", ")}];\n` +
        `          },`,
    );
    return ["        Relationships: [", ...body, "        ];"];
  };

  const tables = new Map<string, ColumnRow[]>();
  const views = new Map<string, ColumnRow[]>();
  for (const col of columns) {
    const target = col.relkind === "v" ? views : tables;
    const list = target.get(col.table_name) ?? [];
    list.push(col);
    target.set(col.table_name, list);
  }

  const lines: string[] = [HEADER, "export type Database = {", "  public: {", "    Tables: {"];

  for (const [name, cols] of [...tables].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`      ${name}: {`);

    lines.push("        Row: {");
    for (const c of cols) {
      const nullable = c.is_nullable === "YES" ? " | null" : "";
      lines.push(`          ${c.column_name}: ${tsType(c.udt_name, enums)}${nullable};`);
    }
    lines.push("        };");

    lines.push("        Insert: {");
    for (const c of cols) {
      // Optional on insert when the database can supply it: a default, a
      // generated expression, or a nullable column.
      const optional = c.has_default || c.is_generated || c.is_nullable === "YES" ? "?" : "";
      const nullable = c.is_nullable === "YES" ? " | null" : "";
      lines.push(`          ${c.column_name}${optional}: ${tsType(c.udt_name, enums)}${nullable};`);
    }
    lines.push("        };");

    lines.push("        Update: {");
    for (const c of cols) {
      const nullable = c.is_nullable === "YES" ? " | null" : "";
      lines.push(`          ${c.column_name}?: ${tsType(c.udt_name, enums)}${nullable};`);
    }
    lines.push("        };");

    // supabase-js resolves embedded selects through this key. It is required
    // by `GenericTable`; without it the whole schema fails to match and every
    // query silently degrades to `never`.
    lines.push(...renderRelationships(name));
    lines.push("      };");
  }
  lines.push("    };");

  lines.push("    Views: {");
  for (const [name, cols] of [...views].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`      ${name}: {`);
    lines.push("        Row: {");
    for (const c of cols) {
      // View columns are always nullable as far as the planner is concerned.
      lines.push(`          ${c.column_name}: ${tsType(c.udt_name, enums)} | null;`);
    }
    lines.push("        };");
    lines.push(...renderRelationships(name));
    lines.push("      };");
  }
  lines.push("    };");

  // RPC signatures, so `supabase.rpc("create_meal", ...)` is typechecked
  // rather than being an untyped hole in an otherwise typed data layer.
  lines.push("    Functions: {");
  for (const fn of functions) {
    const args = fn.arg_names
      .map((argName, i) => {
        const argType = fn.arg_types[i];
        return `        ${argName}: ${argType === undefined ? "unknown" : tsType(argType, enums)};`;
      })
      .join("\n");

    lines.push(`      ${fn.function_name}: {`);
    lines.push(`        Args: ${fn.arg_names.length === 0 ? "Record<string, never>" : `{\n${args}\n        }`};`);
    lines.push(
      `        Returns: ${
        tables.has(fn.return_type)
          ? `Database["public"]["Tables"]["${fn.return_type}"]["Row"]`
          : tsType(fn.return_type, enums)
      }${fn.returns_set ? "[]" : ""};`,
    );
    lines.push("      };");
  }
  lines.push("    };");
  lines.push("    CompositeTypes: Record<string, never>;");

  lines.push("    Enums: {");
  for (const [name, labels] of [...enums].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`      ${name}: ${labels.map((l) => JSON.stringify(l)).join(" | ")};`);
  }
  lines.push("    };");

  lines.push("  };");
  lines.push("};");
  lines.push("");

  // Convenience aliases so app code says `Tables<"meals">` rather than
  // spelling out the full path every time.
  lines.push(`export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

export type Views<T extends keyof Database["public"]["Views"]> =
  Database["public"]["Views"][T]["Row"];

export type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];
`);

  const out = path.join(process.cwd(), "lib", "supabase", "database.types.ts");
  await writeFile(out, lines.join("\n"), "utf8");
  await t.close();

  console.log(
    `wrote ${out}\n  ${tables.size} tables, ${views.size} views, ${enums.size} enums`,
  );
}

await main();
