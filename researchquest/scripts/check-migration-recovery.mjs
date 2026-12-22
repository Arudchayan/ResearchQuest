#!/usr/bin/env node
/**
 * Release-preparation check: every migration at or above the ledger's
 * `requiredFrom` links its rollback artifact or names its forward-only
 * recovery (#1066). No database, no network.
 *
 * Run: `pnpm run check:migration-recovery` (from researchquest/). CI runs it
 * without flags (an unrecorded migration is a warning); release preparation
 * runs `pnpm run check:migration-recovery -- --strict`, where it fails.
 */
import { formatRecoveryReceipt, loadRecoveryReceipt } from "./lib/migration-recovery.mjs";

const receipt = loadRecoveryReceipt({ strict: process.argv.includes("--strict") });
console.log(formatRecoveryReceipt(receipt));
process.exit(receipt.ok ? 0 : 1);
