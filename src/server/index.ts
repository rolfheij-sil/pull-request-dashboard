import Fastify from 'fastify';
import { loadConfig } from '../config.js';
import { notificationsSupported } from '../notify/osascript.js';
import { discoverLocalRepos } from '../git/discover-repos.js';
import { openStore } from '../store/db.js';
import {
  describeAddressInUse,
  exitWhenOrphaned,
  findPortHolder,
  liveProcesses,
  ownSupervisors,
  printSync,
} from './lifecycle.js';
import { createSessionService, type SessionService } from '../sessions/service.js';
import { createSetupService } from '../setup/service.js';
import { createPoller } from './poller.js';
import { registerRoutes } from './routes.js';

const API_LABEL = { name: 'API', command: 'npm run dev' };

const config = loadConfig(process.env.PRD_CONFIG ?? 'config.json');
const store = openStore(process.env.PRD_DB ?? 'pr-dashboard.db', config.homeRepo);
const poller = createPoller(config, store);

const searched = [...(config.orgs ?? []), ...(config.repos ?? [])].join(', ');
const clones = discoverLocalRepos(
  config.localRepoRoots ?? [],
  config.localRepoPaths ?? [],
  { orgs: config.orgs ?? [], repos: config.repos ?? [] },
).size;
console.log(`Tracking ${config.me} across ${searched} (${clones} local clones)`);
if (!notificationsSupported()) {
  console.log(
    'Desktop notifications: open the board and click "Enable notifications" (browser notifications).',
  );
}

// Anything in config.json's `sessions` block wins over the panel's saved
// choices, which win over what is detected on this machine. The setup needs
// the live sessions (for clone discovery) and the sessions need the setup (for
// the CLI path), hence the late binding.
let sessionService: SessionService | undefined;
const setup = createSetupService({
  configSessions: config.sessions,
  repoPath: config.repoPath,
  store,
  liveSessions: () => sessionService?.snapshot().sessions ?? [],
});
await setup.redetect();
sessionService = createSessionService(() => setup.effective().sessions);

const app = Fastify({ logger: { level: 'warn' } });
registerRoutes(app, poller, store, { sessions: sessionService, setup });

poller.start();
sessionService.start();
// Once the first listing is in, look again so clones that live sessions run in are found.
void sessionService.refresh().then(() => setup.redetect());

// `run-p` cannot always stop us on its way out, and a surviving API keeps the
// port against the next `npm run dev`. Stop ourselves instead.
exitWhenOrphaned({
  supervisors: ownSupervisors(),
  liveProcesses,
  onOrphaned: () => {
    printSync('stdout', 'Whatever started this server is gone; shutting down.');
    process.exit(0);
  },
});

const port = Number(process.env.PORT ?? 5174);
try {
  await app.listen({ port, host: '127.0.0.1' });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
  printSync('stderr', describeAddressInUse(port, findPortHolder(port), API_LABEL));
  process.exit(1);
}
console.log(`PR dashboard API on http://127.0.0.1:${port}`);
