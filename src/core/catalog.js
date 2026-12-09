/**
 * The catalog: every dev tool the plane can run.
 *
 * A tool is one shared instance of one image. The catalog says how to run it
 * (its Compose service) and how to reach it (its addresses). Everything else
 * in hud works from these definitions: `hud init` writes them into the plane's
 * Compose file, the HUD lists them, and the Compose provider starts the one a
 * project asks for.
 *
 * Rules every tool follows:
 * - One name, `<id>.<plane>.localhost`, which resolves to the container inside
 *   the network and to loopback on the host.
 * - Each port is the same number inside the container and on the host, so one
 *   address is correct in both places. Ports are published on 127.0.0.1 only.
 * - Passwords are generated inside the tool's own volume on first start. None
 *   is written to the host or into the container's environment.
 */

/** @typedef {import('./plane.js').PlaneConfig} PlaneConfig */

/**
 * @typedef {object} Tool
 * @property {string} id                 also the Compose service name, e.g. mongo-7
 * @property {'mongo' | 'postgres' | 'redis' | 'temporal' | 'mail'} kind
 * @property {string} name               e.g. MongoDB 7
 * @property {string} group              heading it is listed under
 * @property {string} summary            what it is for, one line
 * @property {string} image
 * @property {string} service
 * @property {string} container          e.g. hud-mongo-7
 * @property {string} host               e.g. mongo-7.hud.localhost
 * @property {number} port               the main port
 * @property {{ name: string, port: number }[]} ports
 * @property {string[]} volumes          Compose volume names
 * @property {{ label: string, value: string, link?: boolean, secret?: boolean }[]} connect
 * @property {boolean} databases         true when projects get their own database on it
 * @property {number} [major]            mongo, postgres
 * @property {string} [replSet]          mongo
 */

/** Mongo major versions the plane can run. Each needs `mongosh` in its image. */
export const MONGO_MAJORS = [6, 7, 8];

/** Where an instance keeps the root password it generated for itself. */
export const MONGO_ROOT_PASSWORD_FILE = '/data/configdb/hud-root-password';
export const POSTGRES_ROOT_PASSWORD_FILE = '/hud/root-password';

/** Shown in place of a password until the HUD is asked to reveal it. */
export const SECRET = '********';

const BASE_PORTS = {
  mongo: 27100, // + major version: 27107
  postgres: 54300, // + major version: 54316
  redis: 6300, // + major version: 6307
  temporal: 17233,
  temporalUi: 18233,
  smtp: 10025,
  mailUi: 15080,
};

// Probes run every 2s while a tool starts and once a minute afterwards, so a
// tool is reported ready quickly without a client process starting every few
// seconds for as long as it runs.
const HEALTH_TIMING = `      interval: 60s
      timeout: 15s
      retries: 3
      start_period: 90s
      start_interval: 2s`;

function base(config, id, fields) {
  return {
    id,
    service: id,
    container: `${config.plane}-${id}`,
    host: `${id}.${config.plane}.localhost`,
    databases: false,
    ...fields,
  };
}

/**
 * @param {PlaneConfig} config
 * @param {number} major
 * @returns {Tool}
 */
export function mongoInstance(config, major) {
  const id = `mongo-${major}`;
  const port = BASE_PORTS.mongo + major + config.portOffset;
  const tool = base(config, id, {
    kind: 'mongo',
    name: `MongoDB ${major}`,
    group: 'Databases',
    summary: 'A database and login per project, saved into the project folder.',
    image: `mongo:${major}`,
    major,
    port,
    ports: [{ name: 'mongodb', port }],
    volumes: [`${id}-data`, `${id}-config`],
    replSet: `${config.plane}-${id}`,
    databases: true,
  });
  tool.connect = [
    { label: 'Server', value: `${tool.host}:${port}` },
    {
      label: 'Admin URL',
      value: `mongodb://hud:${SECRET}@${tool.host}:${port}/?authSource=admin&replicaSet=${tool.replSet}`,
      secret: true,
    },
  ];
  return tool;
}

/** @returns {Tool} */
function postgres(config, major) {
  const id = `postgres-${major}`;
  const port = BASE_PORTS.postgres + major + config.portOffset;
  const tool = base(config, id, {
    kind: 'postgres',
    name: `PostgreSQL ${major}`,
    group: 'Databases',
    summary: 'One shared server. Create a database per project with the login below.',
    image: `postgres:${major}-alpine`,
    major,
    port,
    ports: [{ name: 'postgres', port }],
    volumes: [`${id}-data`, `${id}-config`],
  });
  tool.connect = [
    { label: 'Server', value: `${tool.host}:${port}` },
    { label: 'URL', value: `postgres://hud:${SECRET}@${tool.host}:${port}/hud`, secret: true },
  ];
  return tool;
}

/** @returns {Tool} */
function redis(config, major) {
  const id = `redis-${major}`;
  const port = BASE_PORTS.redis + major + config.portOffset;
  const tool = base(config, id, {
    kind: 'redis',
    name: `Redis ${major}`,
    group: 'Databases',
    summary: 'One shared server with 64 numbered databases. Give each project its own number.',
    image: `redis:${major}-alpine`,
    major,
    port,
    ports: [{ name: 'redis', port }],
    volumes: [`${id}-data`],
  });
  tool.connect = [{ label: 'URL', value: `redis://${tool.host}:${port}/0` }];
  return tool;
}

/** @returns {Tool} */
function temporal(config) {
  const port = BASE_PORTS.temporal + config.portOffset;
  const uiPort = BASE_PORTS.temporalUi + config.portOffset;
  const tool = base(config, 'temporal', {
    kind: 'temporal',
    name: 'Temporal',
    group: 'Services',
    summary: 'One dev server for every project. Use a namespace per project.',
    image: 'temporalio/temporal:1.9.1',
    port,
    ports: [
      { name: 'grpc', port },
      { name: 'ui', port: uiPort },
    ],
    volumes: ['temporal-data'],
  });
  tool.connect = [
    { label: 'Address', value: `${tool.host}:${port}` },
    { label: 'Web UI', value: `http://${tool.host}:${uiPort}`, link: true },
  ];
  return tool;
}

/** @returns {Tool} */
function mail(config) {
  const port = BASE_PORTS.smtp + config.portOffset;
  const uiPort = BASE_PORTS.mailUi + config.portOffset;
  const tool = base(config, 'mail', {
    kind: 'mail',
    name: 'Mail catcher',
    group: 'Services',
    summary: 'smtp4dev. Catches everything your apps send and shows it in one inbox.',
    image: 'rnwood/smtp4dev:latest',
    port,
    ports: [
      { name: 'smtp', port },
      { name: 'ui', port: uiPort },
    ],
    volumes: ['mail-data'],
  });
  tool.connect = [
    { label: 'SMTP', value: `${tool.host}:${port}` },
    { label: 'Inbox', value: `http://${tool.host}:${uiPort}`, link: true },
  ];
  return tool;
}

/**
 * Every tool, in the order the HUD lists them.
 *
 * @param {PlaneConfig} config
 * @returns {Tool[]}
 */
export function catalog(config) {
  return [
    ...MONGO_MAJORS.map((major) => mongoInstance(config, major)).reverse(),
    postgres(config, 16),
    redis(config, 7),
    temporal(config),
    mail(config),
  ];
}

/** @returns {Tool | undefined} */
export function findTool(config, id) {
  return catalog(config).find((tool) => tool.id === id);
}

/**
 * The plane's Compose file. A pure function of the config, so `hud init` can
 * rewrite it at any time.
 *
 * @param {PlaneConfig} config
 */
export function renderCompose(config) {
  const tools = catalog(config);
  const volumes = tools.flatMap((tool) => tool.volumes).map((name) => `  ${name}:`);
  return `# Written by hud. Do not edit: hud overwrites this file.
# Settings that should last go in a .env file next to it, for example HUD_MONGO_CACHE_GB=1.
#
# Every service starts only when it is asked for, from the HUD or by a project.
name: ${config.plane}

networks:
  ${config.plane}:
    name: ${config.plane}
    external: true      # created once by hud; no Compose project owns it

volumes:
${volumes.join('\n')}

services:
${tools.map((tool) => SERVICES[tool.kind](config, tool)).join('\n')}`;
}

/** The part every service shares. */
function head(config, tool) {
  return `  ${tool.service}:
    image: ${tool.image}
    container_name: ${tool.container}
    restart: unless-stopped
    ports:
${tool.ports.map(({ port }) => `      - "127.0.0.1:${port}:${port}"`).join('\n')}
    networks:
      ${config.plane}:
        aliases: [${tool.host}]`;
}

const SERVICES = {
  /**
   * One mongod as a single-node replica set with access control.
   *
   * The wrapper creates the replica-set keyfile and the root password inside
   * the config volume on first start. The health check doubles as the one-time
   * `rs.initiate`, and reports healthy only when the node accepts writes.
   */
  mongo: (config, tool) => `${head(config, tool)}
    environment:
      MONGO_INITDB_ROOT_USERNAME: hud
      MONGO_INITDB_ROOT_PASSWORD_FILE: ${MONGO_ROOT_PASSWORD_FILE}
    entrypoint: ["bash", "-c"]
    command:
      - |
        C=/data/configdb
        [ -f $$C/keyfile ] || { head -c 756 /dev/urandom | base64 -w0 > $$C/keyfile; chmod 400 $$C/keyfile; }
        [ -f ${MONGO_ROOT_PASSWORD_FILE} ] || { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \\n' > ${MONGO_ROOT_PASSWORD_FILE}; chmod 400 ${MONGO_ROOT_PASSWORD_FILE}; }
        exec docker-entrypoint.sh mongod --port ${tool.port} --bind_ip_all \\
          --replSet ${tool.replSet} --keyFile $$C/keyfile --wiredTigerCacheSizeGB \${HUD_MONGO_CACHE_GB:-0.5}
    volumes:
      - ${tool.id}-data:/data/db
      - ${tool.id}-config:/data/configdb
    healthcheck:
      test:
        - CMD-SHELL
        - >
          mongosh --quiet --port ${tool.port} -u hud -p "$$(cat ${MONGO_ROOT_PASSWORD_FILE})" --authenticationDatabase admin --eval
          'try { rs.status() } catch (e) { rs.initiate({_id: "${tool.replSet}", members: [{_id: 0, host: "${tool.host}:${tool.port}"}]}) }
          quit(db.hello().isWritablePrimary ? 0 : 1)'
${HEALTH_TIMING}
`,

  /** The superuser is "hud"; its password is generated into its own small volume. */
  postgres: (config, tool) => `${head(config, tool)}
    environment:
      POSTGRES_USER: hud
      POSTGRES_PASSWORD_FILE: ${POSTGRES_ROOT_PASSWORD_FILE}
    entrypoint: ["sh", "-c"]
    command:
      - |
        [ -f ${POSTGRES_ROOT_PASSWORD_FILE} ] || { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \\n' > ${POSTGRES_ROOT_PASSWORD_FILE}; chmod 400 ${POSTGRES_ROOT_PASSWORD_FILE}; }
        exec docker-entrypoint.sh postgres -p ${tool.port}
    volumes:
      - ${tool.id}-data:/var/lib/postgresql/data
      - ${tool.id}-config:/hud
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -q -h 127.0.0.1 -p ${tool.port} -U hud"]
${HEALTH_TIMING}
`,

  redis: (config, tool) => `${head(config, tool)}
    command: ["redis-server", "--port", "${tool.port}", "--databases", "64", "--save", "60", "1"]
    volumes:
      - ${tool.id}-data:/data
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -p ${tool.port} ping | grep -q PONG"]
${HEALTH_TIMING}
`,

  temporal: (config, tool) => `${head(config, tool)}
    command: ["server", "start-dev", "--ip", "0.0.0.0", "--port", "${tool.ports[0].port}", "--ui-port", "${tool.ports[1].port}", "--db-filename", "/home/temporal/temporal.db"]
    volumes:
      - temporal-data:/home/temporal
    healthcheck:
      test: ["CMD", "temporal", "operator", "cluster", "health", "--address", "127.0.0.1:${tool.ports[0].port}"]
${HEALTH_TIMING}
`,

  mail: (config, tool) => `${head(config, tool)}
    command: ["--urls=http://*:${tool.ports[1].port}", "--smtpport=${tool.ports[0].port}", "--imapport=", "--hostname=${tool.host}"]
    volumes:
      - mail-data:/smtp4dev
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS -o /dev/null http://127.0.0.1:${tool.ports[1].port}/"]
${HEALTH_TIMING}
`,
};
