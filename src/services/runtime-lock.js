const { randomUUID } = require("node:crypto");
const { getPool } = require("../database/postgres");

const LOCK_ID = "chryna-bot-runtime";
const LEASE_MS = 60_000;
const RENEW_INTERVAL_MS = 20_000;

async function acquireRuntimeLock(onLost) {
  const pool = getPool();
  const owner = randomUUID();
  const acquire = await pool.query(
    `INSERT INTO runtime_locks (lock_id, owner, lease_until, updated_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 millisecond'), NOW())
     ON CONFLICT (lock_id) DO UPDATE
       SET owner = EXCLUDED.owner, lease_until = EXCLUDED.lease_until, updated_at = NOW()
       WHERE runtime_locks.lease_until <= NOW() OR runtime_locks.owner = EXCLUDED.owner
     RETURNING owner`,
    [LOCK_ID, owner, LEASE_MS]
  );
  if (acquire.rowCount !== 1 || acquire.rows[0].owner !== owner) {
    throw new Error("Another Chryna bot instance already holds the runtime lock.");
  }

  console.log("[Chryna] Acquired the single-instance PostgreSQL runtime lock.");
  let released = false;
  let lost = false;
  let heartbeatBusy = false;

  const heartbeat = setInterval(async () => {
    if (released || lost || heartbeatBusy) return;
    heartbeatBusy = true;
    try {
      const result = await pool.query(
        `UPDATE runtime_locks
         SET lease_until = NOW() + ($3 * INTERVAL '1 millisecond'), updated_at = NOW()
         WHERE lock_id = $1 AND owner = $2 AND lease_until > NOW()
         RETURNING owner`,
        [LOCK_ID, owner, LEASE_MS]
      );
      if (result.rowCount !== 1) {
        lost = true;
        clearInterval(heartbeat);
        console.error("[Chryna] Runtime lock ownership was lost.");
        if (typeof onLost === "function") await onLost();
      }
    } catch (error) {
      console.error("[Chryna] Runtime lock heartbeat failed; retrying:", error.message);
    } finally {
      heartbeatBusy = false;
    }
  }, RENEW_INTERVAL_MS);
  heartbeat.unref?.();

  return async function releaseRuntimeLock() {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    await pool.query("DELETE FROM runtime_locks WHERE lock_id = $1 AND owner = $2", [LOCK_ID, owner]);
    console.log("[Chryna] Released the PostgreSQL runtime lock.");
  };
}
module.exports = { acquireRuntimeLock };
