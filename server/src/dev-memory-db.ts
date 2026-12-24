/**
 * DEV-ONLY helper (never imported by the production entrypoint).
 *
 * Spins up a throwaway in-memory MongoDB on a FIXED port (27017) so
 * .env can point at it permanently:
 *
 *   MONGO_URI=mongodb://127.0.0.1:27017/liveroom
 *
 * Start it, then run the app in another terminal:
 *
 *   npm run memory-db --prefix server   (terminal 1)
 *   npm run dev                         (terminal 2)
 *
 * Trade-off: everything written to it disappears when the process
 * closes — by design (it's a dev stand-in for Atlas, not a real DB).
 * Phase 6 reuses this same package for automated tests.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';

async function main() {
  const mem = await MongoMemoryServer.create({
    instance: { port: 27017, dbName: 'liveroom' },
  });
  const uri = mem.getUri('liveroom');
  console.log('\n💾 In-memory MongoDB running at:', uri);
  console.log('Make sure .env has: MONGO_URI=' + uri);
  console.log('(Ctrl+C here discards all data.)');

  // Keep the process alive so the DB stays up.
  process.on('SIGINT', async () => {
    await mem.stop();
    process.exit(0);
  });
  process.on('SIGTERM', async () => {
    await mem.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Failed to start in-memory MongoDB:', err);
  console.error('(If port 27017 is already in use by a real MongoDB, stop that one first.)');
  process.exit(1);
});
