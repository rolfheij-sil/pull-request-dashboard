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
import { createSessionService } from '../sessions/service.js';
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

const sessionsConfig = config.sessions?.enabled === false ? undefined : config.sessions;
const sessionService = sessionsConfig === undefined ? undefined : createSessionService(sessionsConfig);

const app = Fastify({ logger: { level: 'warn' } });
registerRoutes(app, poller, store, {
  sessions: sessionService === undefined || sessionsConfig === undefined
    ? undefined
    : { service: sessionService, config: sessionsConfig },
});

poller.start();
sessionService?.start();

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
