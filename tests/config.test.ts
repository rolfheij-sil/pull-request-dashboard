import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';

const write = (obj: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), 'prd-'));
  const path = join(dir, 'config.json');
  writeFileSync(path, JSON.stringify(obj));
  return path;
};

const valid = {
  orgs: ['paranext', 'sillsdev'],
  me: 'jolierabideau', botLogins: ['devin-ai-integration'],
  pollIntervalMs: 180000, staleAfterHours: 48,
};

describe('loadConfig', () => {
  it('loads a valid config', () => {
    expect(loadConfig(write(valid))).toEqual(valid);
  });

  it('leaves quietAfterDays unset when omitted', () => {
    expect(loadConfig(write(valid)).quietAfterDays).toBeUndefined();
  });

  it('accepts a positive quietAfterDays', () => {
    expect(loadConfig(write({ ...valid, quietAfterDays: 14 })).quietAfterDays).toBe(14);
  });

  it.each([0, -3, '30', null])('rejects quietAfterDays %j, naming the field', (quietAfterDays) => {
    expect(() => loadConfig(write({ ...valid, quietAfterDays }))).toThrow(/quietAfterDays/);
  });

  it('names the missing field', () => {
    const { me, ...rest } = valid;
    expect(() => loadConfig(write(rest))).toThrow(/me/);
  });

  it('rejects a poll interval below 30s', () => {
    expect(() => loadConfig(write({ ...valid, pollIntervalMs: 1000 })))
      .toThrow(/pollIntervalMs/);
  });

  it('rejects a value still left as the example placeholder', () => {
    expect(() => loadConfig(write({ ...valid, me: '<your-github-login>' })))
      .toThrow(/me/);
  });

  it('rejects a config that names no orgs and no repos', () => {
    expect(() => loadConfig(write({ ...valid, orgs: [] }))).toThrow(/orgs.*repos|repos.*orgs/);
    const { orgs: _drop, ...noScope } = valid;
    expect(() => loadConfig(write(noScope))).toThrow(/orgs.*repos|repos.*orgs/);
  });

  it('accepts a single-repo config with no orgs', () => {
    const { orgs: _drop, ...rest } = valid;
    expect(loadConfig(write({ ...rest, repos: ['paranext/paranext-core'] })).repos)
      .toEqual(['paranext/paranext-core']);
  });

  it('accepts orgs and repos together', () => {
    expect(() => loadConfig(write({ ...valid, repos: ['sillsdev/fieldworks'] }))).not.toThrow();
  });

  it.each(['paranext', 'a/b/c', '/x', 'x/'])('rejects repos entry %s', (r) => {
    expect(() => loadConfig(write({ ...valid, repos: [r] }))).toThrow(/repos/);
  });

  it('rejects an orgs entry that is not a GitHub name', () => {
    expect(() => loadConfig(write({ ...valid, orgs: ['a/b'] }))).toThrow(/orgs/);
  });

  it('rejects orgs that is not an array', () => {
    expect(() => loadConfig(write({ ...valid, orgs: 'paranext' }))).toThrow(/orgs/);
  });

  it('tells a legacy single-repo config exactly what to write instead', () => {
    expect(() => loadConfig(write({ ...valid, owner: 'paranext', name: 'paranext-core', repoPath: tmpdir() })))
      .toThrow(/"repos": \["paranext\/paranext-core"\]/);
  });

  it('tells a legacy config to set homeRepo so Discord stamps carry forward', () => {
    expect(() => loadConfig(write({ ...valid, owner: 'paranext', name: 'paranext-core' })))
      .toThrow(/"homeRepo": "paranext\/paranext-core"/);
  });

  it('tells a legacy config with repoPath to use localRepoPaths', () => {
    const repoPath = tmpdir();
    expect(() => loadConfig(write({ ...valid, owner: 'paranext', name: 'paranext-core', repoPath })))
      .toThrow(/"localRepoPaths": \[/);
  });

  it('tells an org-scope legacy config to use orgs, not repos', () => {
    const run = () =>
      loadConfig(write({ ...valid, owner: 'paranext', name: 'paranext-core', scope: 'org' }));
    expect(run).toThrow(/"orgs": \["paranext"\]/);
    let message = '';
    try { run(); } catch (e) { message = (e as Error).message; }
    expect(message).not.toMatch(/"repos"/);
  });

  it.each(['name', 'repoPath', 'scope'])('rejects legacy key %s', (key) => {
    expect(() => loadConfig(write({ ...valid, [key]: 'x' }))).toThrow(/orgs/);
  });

  it('rejects a localRepoRoots entry that does not exist', () => {
    expect(() => loadConfig(write({ ...valid, localRepoRoots: ['/no/such/dir'] }))).toThrow(/localRepoRoots/);
  });

  it('rejects a localRepoPaths entry that does not exist', () => {
    expect(() => loadConfig(write({ ...valid, localRepoPaths: ['/no/such/clone'] }))).toThrow(/localRepoPaths/);
  });

  it('accepts existing localRepoRoots and localRepoPaths', () => {
    expect(() => loadConfig(write({ ...valid, localRepoRoots: [tmpdir()], localRepoPaths: [tmpdir()] })))
      .not.toThrow();
  });

  it('rejects a placeholder left inside an array', () => {
    expect(() => loadConfig(write({ ...valid, localRepoRoots: ['<absolute path>'] })))
      .toThrow(/placeholder/);
  });

  it('accepts a config with neither roots nor paths', () => {
    expect(loadConfig(write(valid)).localRepoRoots).toBeUndefined();
  });

  it('rejects a homeRepo that is not owner/name', () => {
    expect(() => loadConfig(write({ ...valid, homeRepo: 'paranext' }))).toThrow(/homeRepo/);
  });

  it('points at the example file when config.json is absent', () => {
    expect(() => loadConfig('/nonexistent/config.json'))
      .toThrow(/config\.example\.json/);
  });

  describe('sessions', () => {
    const sessions = {
      enabled: true,
      claudeCommand: '/usr/bin/claude',
      claudeDir: '~/.claude',
      repoPaths: { 'paranext/paranext-core': '/home/me/core' },
      startPrompt: 'Look at {url} ({title}) by {author} in {repo} #{number}.',
      openTerminalCommand: ['wt.exe', '--title', '{name}', '{claudeCommand}', 'attach', '{id}', '{cwd}', '{sessionId}'],
    };

    it('leaves sessions unset when omitted', () => {
      expect(loadConfig(write(valid)).sessions).toBeUndefined();
    });

    it('accepts a full sessions block unchanged', () => {
      expect(loadConfig(write({ ...valid, sessions })).sessions).toEqual(sessions);
    });

    it('accepts an empty sessions block', () => {
      expect(loadConfig(write({ ...valid, sessions: {} })).sessions).toEqual({});
    });

    it.each([
      ['not an object', 'yes'],
      ['an array', []],
      ['a non-boolean enabled', { enabled: 'yes' }],
      ['an empty claudeCommand', { claudeCommand: '' }],
      ['a non-string claudeDir', { claudeDir: 5 }],
      ['repoPaths as an array', { repoPaths: ['/x'] }],
      ['a non-string repoPaths value', { repoPaths: { 'a/b': 5 } }],
      ['an empty repoPaths value', { repoPaths: { 'a/b': '' } }],
      ['a non-string startPrompt', { startPrompt: 5 }],
      ['openTerminalCommand as a shell string', { openTerminalCommand: 'wt.exe -w 0' }],
      ['an empty openTerminalCommand', { openTerminalCommand: [] }],
      ['a non-string argv element', { openTerminalCommand: ['wt.exe', 5] }],
    ])('rejects sessions with %s, naming the field', (_label, block) => {
      expect(() => loadConfig(write({ ...valid, sessions: block }))).toThrow(/sessions/);
    });

    it('rejects an unknown placeholder in the terminal command, naming it', () => {
      expect(() => loadConfig(write({
        ...valid, sessions: { openTerminalCommand: ['term', '{title}'] },
      }))).toThrow(/\{title\}/);
    });

    it('rejects an unknown placeholder in the start prompt, naming it', () => {
      expect(() => loadConfig(write({
        ...valid, sessions: { startPrompt: 'Look at {cwd}' },
      }))).toThrow(/\{cwd\}/);
    });
  });
});
