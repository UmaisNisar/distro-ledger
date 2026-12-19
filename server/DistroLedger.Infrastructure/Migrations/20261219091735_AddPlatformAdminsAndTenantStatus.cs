using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DistroLedger.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddPlatformAdminsAndTenantStatus : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsSuspended",
                table: "Tenants",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "LastLoginAt",
                table: "Tenants",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "PasswordChangedAt",
                table: "Tenants",
                type: "timestamp with time zone",
                nullable: false,
                defaultValueSql: "now()");

            migrationBuilder.CreateTable(
                name: "PlatformAdmins",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Username = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    PasswordHash = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    PasswordChangedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    LastLoginAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlatformAdmins", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlatformAdmins_Username",
                table: "PlatformAdmins",
                column: "Username",
                unique: true);

            // Audit trail changes. Guarded so they are no-ops where AddAuditTriggers never ran.
            migrationBuilder.Sql(@"
DO $do$
BEGIN
    IF to_regclass('audit_logs') IS NULL THEN
        RETURN;
    END IF;
" + AuditCaptureV2 + @"
    -- Scrub password hashes already captured in row images.
    UPDATE audit_logs
    SET old_data = old_data - 'PasswordHash', new_data = new_data - 'PasswordHash'
    WHERE old_data ? 'PasswordHash' OR new_data ? 'PasswordHash';

    -- Unfiltered activity feed pages by (changed_at, id) descending.
    CREATE INDEX IF NOT EXISTS ix_audit_logs_time ON audit_logs (changed_at DESC, id DESC);
END;
$do$;
");

            // Neon forbids the DDL event trigger from AddAuditTriggers, so new tables must be
            // attached to the audit trail explicitly.
            migrationBuilder.Sql(@"
DO $$
BEGIN
    IF to_regprocedure('audit_apply_to_all()') IS NOT NULL THEN
        PERFORM audit_apply_to_all();
    END IF;
END;
$$;
");
        }

        /// <summary>
        /// audit_capture v2 (wrapped in EXECUTE so it can sit inside the guarded DO block):
        /// - stores '' for app.actor as NULL (the API always sets it; '' = no signed-in user)
        /// - skips UPDATEs whose only changed column is LastLoginAt (login noise)
        /// - strips PasswordHash from stored row images (the column name still appears in
        ///   changed_cols, so password changes remain visible)
        /// </summary>
        private const string AuditCaptureV2 = @"
    EXECUTE $fn$
CREATE OR REPLACE FUNCTION audit_capture() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_old     jsonb;
    v_new     jsonb;
    v_src     jsonb;
    v_pk      text[];
    v_rec_id  text;
    v_tenant  uuid;
    v_changed text[];
    v_by      text;
BEGIN
    IF (TG_OP = 'DELETE') THEN
        v_old := to_jsonb(OLD);
        v_src := v_old;
    ELSIF (TG_OP = 'INSERT') THEN
        v_new := to_jsonb(NEW);
        v_src := v_new;
    ELSE
        v_old := to_jsonb(OLD);
        v_new := to_jsonb(NEW);
        v_src := v_new;
        IF v_old = v_new THEN
            RETURN NEW;  -- nothing actually changed
        END IF;

        SELECT array_agg(key)
        INTO v_changed
        FROM jsonb_object_keys(v_new) AS key
        WHERE (v_new -> key) IS DISTINCT FROM (v_old -> key);

        IF v_changed <@ ARRAY['LastLoginAt'] THEN
            RETURN NEW;  -- login bookkeeping only
        END IF;
    END IF;

    -- primary key column names, in order
    SELECT array_agg(a.attname ORDER BY k.ord)
    INTO v_pk
    FROM pg_index i
    JOIN LATERAL unnest(string_to_array(i.indkey::text, ' ')::smallint[])
         WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    WHERE i.indrelid = TG_RELID AND i.indisprimary;

    IF v_pk IS NOT NULL THEN
        SELECT string_agg(coalesce(v_src ->> col, ''), '|' ORDER BY ord)
        INTO v_rec_id
        FROM unnest(v_pk) WITH ORDINALITY AS t(col, ord);
    END IF;

    -- tenant scope, when the row carries one
    IF v_src ? 'TenantId' THEN
        BEGIN
            v_tenant := (v_src ->> 'TenantId')::uuid;
        EXCEPTION WHEN others THEN
            v_tenant := NULL;
        END;
    END IF;

    -- actor set per connection by the API (SELECT set_config('app.actor', ..., false))
    v_by := nullif(current_setting('app.actor', true), '');

    INSERT INTO audit_logs
        (table_name, operation, record_id, tenant_id, old_data, new_data, changed_cols, changed_by)
    VALUES
        (TG_TABLE_NAME, TG_OP, v_rec_id, v_tenant,
         v_old - 'PasswordHash', v_new - 'PasswordHash', v_changed, v_by);

    RETURN COALESCE(NEW, OLD);
END;
$$
$fn$;
";

        /// <summary>audit_capture exactly as AddAuditTriggers created it (restored by Down).</summary>
        private const string AuditCaptureV1 = @"
CREATE OR REPLACE FUNCTION audit_capture() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_old     jsonb;
    v_new     jsonb;
    v_src     jsonb;
    v_pk      text[];
    v_rec_id  text;
    v_tenant  uuid;
    v_changed text[];
    v_by      text;
BEGIN
    IF (TG_OP = 'DELETE') THEN
        v_old := to_jsonb(OLD);
        v_src := v_old;
    ELSIF (TG_OP = 'INSERT') THEN
        v_new := to_jsonb(NEW);
        v_src := v_new;
    ELSE
        v_old := to_jsonb(OLD);
        v_new := to_jsonb(NEW);
        v_src := v_new;
        IF v_old = v_new THEN
            RETURN NEW;  -- nothing actually changed
        END IF;
    END IF;

    -- primary key column names, in order
    SELECT array_agg(a.attname ORDER BY k.ord)
    INTO v_pk
    FROM pg_index i
    JOIN LATERAL unnest(string_to_array(i.indkey::text, ' ')::smallint[])
         WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    WHERE i.indrelid = TG_RELID AND i.indisprimary;

    IF v_pk IS NOT NULL THEN
        SELECT string_agg(coalesce(v_src ->> col, ''), '|' ORDER BY ord)
        INTO v_rec_id
        FROM unnest(v_pk) WITH ORDINALITY AS t(col, ord);
    END IF;

    -- tenant scope, when the row carries one
    IF v_src ? 'TenantId' THEN
        BEGIN
            v_tenant := (v_src ->> 'TenantId')::uuid;
        EXCEPTION WHEN others THEN
            v_tenant := NULL;
        END;
    END IF;

    -- which columns changed (updates only)
    IF (TG_OP = 'UPDATE') THEN
        SELECT array_agg(key)
        INTO v_changed
        FROM jsonb_object_keys(v_new) AS key
        WHERE (v_new -> key) IS DISTINCT FROM (v_old -> key);
    END IF;

    -- optional actor: the app may set it per request via
    --   SET LOCAL app.actor = '<tenant slug or user>';
    -- (GUC name avoids the reserved word 'current_user').
    v_by := current_setting('app.actor', true);

    INSERT INTO audit_logs
        (table_name, operation, record_id, tenant_id, old_data, new_data, changed_cols, changed_by)
    VALUES
        (TG_TABLE_NAME, TG_OP, v_rec_id, v_tenant, v_old, v_new, v_changed, v_by);

    RETURN COALESCE(NEW, OLD);
END;
$$
";

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The PasswordHash scrub is not reversible.
            migrationBuilder.Sql(@"
DO $do$
BEGIN
    IF to_regclass('audit_logs') IS NOT NULL THEN
        DROP INDEX IF EXISTS ix_audit_logs_time;
        EXECUTE $fn$" + AuditCaptureV1 + @"$fn$;
    END IF;
END;
$do$;
");

            migrationBuilder.DropTable(
                name: "PlatformAdmins");

            migrationBuilder.DropColumn(
                name: "IsSuspended",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "LastLoginAt",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "PasswordChangedAt",
                table: "Tenants");
        }
    }
}
