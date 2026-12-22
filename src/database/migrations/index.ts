import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

type MigrationClass = new () => MigrationInterface;

function sqlMigration(name: string, file: string, prepare?: (qr: QueryRunner) => Promise<unknown>): MigrationClass {
  return class implements MigrationInterface {
    readonly name = name;

    async up(qr: QueryRunner): Promise<void> {
      if (prepare) await prepare(qr);
      await qr.query(readFileSync(join(__dirname, 'sql', file), 'utf8'));
    }

    async down(): Promise<void> {
      throw new Error('migrations are forward only');
    }
  };
}

export function migrations(appPassword: string): MigrationClass[] {
  return [
    sqlMigration('RolesAndGrants0000000000001', '001_roles_and_grants.sql', (qr) =>
      qr.query("SELECT set_config('virtue.app_password', $1, true)", [appPassword]),
    ),
    sqlMigration('Plans0000000000002', '002_plans.sql'),
    sqlMigration('Promotions0000000000003', '003_promotions.sql'),
    sqlMigration('Outbox0000000000004', '004_outbox.sql'),
    sqlMigration('PlanIncludedActivities0000000000005', '005_plan_included_activities.sql'),
    sqlMigration('PlanShownOnPage0000000000006', '006_plan_shown_on_page.sql'),
  ];
}
